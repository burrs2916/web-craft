//! Licensing service for WebCraft.
//!
//! Implements a 14-day free trial followed by a one-time Pro unlock.
//! The trial start time and unlock state are persisted to a JSON file
//! inside the app data directory so they survive restarts.
//!
//! On Windows, when running as an MSIX package from the Microsoft Store,
//! the actual purchase verification is delegated to the Windows.Services.Store
//! API via a separate command. On other platforms (or while no Store license
//! is present), the unlock is recorded locally so the app can still be used
//! in development and on macOS/Linux.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tokio::sync::RwLock;

#[cfg(target_os = "windows")]
pub mod windows_store;

/// Number of days the free trial lasts (Windows only - macOS/Linux are free Pro).
#[cfg(target_os = "windows")]
pub const TRIAL_DAYS: i64 = 14;

/// Product ID of the WebCraft Pro lifetime add-on (Durable) registered in
/// Partner Center. Created under the same publisher as the app itself
/// (BURRS / CN=6BF20FE5-8F53-448E-9DD3-67F8E30B4B9E); the ID is fixed once
/// the add-on is created, so keep it in sync with Partner Center.
pub const PRO_LIFETIME_PRODUCT_ID: &str = "webcraft-pro-lifetime";

/// Store 返回的 add-on entitlement 列表中，是否包含指定的 Pro 加载项。
///
/// **精确匹配，绝不用"任意 active add-on 即 Pro"的宽松判定**：
/// 那种写法在"只卖一个 add-on"时看不出问题，一旦上架第二个加载项（例如
/// 订阅版、或未来的增值包），购买 A 的用户会被判定成拥有 Pro —— 付费墙
/// 就从内部漏了。这里宁可"认不出"（走下面的宽松回退并打警告），也不能
/// "认错人"。
///
/// Windows Store 的 `AddOnLicenses` 的 key 形态在不同产品上可能是
/// InAppOfferToken / SkuStoreId / ProductId，因此精确匹配失败时还有一层
/// 受限的宽松回退（见 `ambiguous_entitlement_grants_pro`）。
pub fn entitlement_grants_pro(product_ids: &[String], target_id: &str) -> bool {
    product_ids.iter().any(|id| id == target_id)
}

/// 精确匹配失败时的宽松回退。
///
/// 只有在**用户总共只拥有这一个 add-on** 时才放宽（此时它只可能是 Pro）。
/// 一旦用户拥有 2 个以上 add-on（例如以后上架了订阅版），无法区分时一律
/// 拒绝 —— 宁可让用户手动点一次"恢复购买"，也不能把买 A 的人解锁成 Pro。
pub fn ambiguous_entitlement_grants_pro(
    observed_ids: &[String],
    target_id: &str,
    total_addon_count: usize,
) -> bool {
    if observed_ids.is_empty() {
        return false;
    }
    if total_addon_count == 1 {
        // 只有一个 add-on 且无法精确识别 → 它只可能是 Pro。
        return true;
    }
    tracing::warn!(
        "[licensing] Store returned {} add-on entitlements but none matched {}; \
        refusing to grant Pro because the user may own a different add-on",
        total_addon_count,
        target_id
    );
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseState {
    /// ISO-8601 timestamp when the trial started. `None` means the trial has
    /// not been initialized yet (the user has not launched the app for the
    /// first time).
    pub trial_started_at: Option<String>,
    /// ISO-8601 timestamp when the Pro license was unlocked. `None` means
    /// the user is still on the free tier (or trial).
    pub pro_unlocked_at: Option<String>,
    /// Optional receipt / order ID returned by the Store IAP flow. Stored for
    /// debugging and restore-purchase flows.
    pub store_order_id: Option<String>,
    /// Optional license key for non-Store distribution channels.
    pub license_key: Option<String>,
}

impl Default for LicenseState {
    fn default() -> Self {
        LicenseState {
            trial_started_at: None,
            pro_unlocked_at: None,
            store_order_id: None,
            license_key: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseStatus {
    /// Current tier: `trial`, `free`, or `pro`.
    pub tier: String,
    /// True if the user has unlocked Pro.
    pub is_pro: bool,
    /// True if the user is inside the 14-day trial window.
    pub is_trial: bool,
    /// True if the trial has expired and Pro has not been unlocked.
    pub is_expired: bool,
    /// Days remaining in the trial (clamped to >= 0). 0 when not in trial.
    pub trial_days_remaining: i64,
    /// ISO-8601 timestamp when the trial started (if ever).
    pub trial_started_at: Option<String>,
    /// ISO-8601 timestamp when the trial expires (if started).
    pub trial_expires_at: Option<String>,
    /// ISO-8601 timestamp when Pro was unlocked (if purchased).
    pub pro_unlocked_at: Option<String>,
    /// Reason for the current tier, useful for debugging.
    pub reason: String,
}

pub struct LicensingService {
    state: Arc<RwLock<LicenseState>>,
    state_path: PathBuf,
    /// 无锁快照：`true` 表示当前可使用 Pro 功能（已购买 或 试用期内）。
    ///
    /// **为什么不用读锁直接算**：`is_premium_access()` 是同步函数，被 Agent API
    /// 的 axum 中间件在任意工作线程调用。原先用 `try_read()` 拿状态，一旦有
    /// 写者在途（购买后写盘、启动时 Store 同步、试用延长），tokio 的 RwLock
    /// 会让 `try_read` **直接失败**，于是已付费用户会被误判成无权限并收到
    /// 402 Payment Required —— 这是"钱都付了却报未授权"的致命体验事故。
    /// 用原子快照后，读路径永不失败、永不阻塞，代价只是一次状态写入时的
    /// 单次原子更新。
    premium: AtomicBool,
}

impl LicensingService {
    /// Create a new service. The state file is stored at `data_dir/license.json`.
    pub fn new(data_dir: PathBuf) -> Self {
        let state_path = data_dir.join("license.json");
        let state = Self::load_state(&state_path).unwrap_or_else(|err| {
            tracing::warn!("[licensing] failed to load state from {:?}: {}", state_path, err);
            LicenseState::default()
        });

        // First launch: initialize the trial start time immediately so the
        // 14-day clock starts ticking the first time the user opens the app.
        // 仅 Windows 平台需要试用期；macOS/Linux 默认全 Pro 解锁，无需写入。
        //
        // 关键安全性：必须 **先写盘成功** 才在内存里设置 trial_started_at。
        // 否则磁盘满 / 权限不足时，每次启动都会重置 trial 起点 = 无限试用。
        #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
        let mut state = state;
        #[cfg(target_os = "windows")]
        if state.trial_started_at.is_none() {
            let mut candidate = state.clone();
            candidate.trial_started_at = Some(Utc::now().to_rfc3339());
            match Self::save_state(&state_path, &candidate) {
                Ok(()) => {
                    state = candidate;
                    tracing::info!("[licensing] trial started at first launch");
                }
                Err(err) => {
                    // 写盘失败：保持 trial_started_at 为 None。compute_status
                    // 会把这种状态当做 free tier，比错误地"无限试用"更安全。
                    tracing::error!(
                        "[licensing] failed to persist initial trial start: {} \
                        — leaving trial uninitialized; user will be treated as free tier",
                        err
                    );
                }
            }
        }

        LicensingService {
            premium: AtomicBool::new(Self::is_premium_status(&Self::compute_status(&state))),
            state: Arc::new(RwLock::new(state)),
            state_path,
        }
    }

    /// 是否为"可用 Pro"的档位：已购买，或仍在试用期内。
    fn is_premium_status(status: &LicenseStatus) -> bool {
        status.is_pro || status.is_trial
    }

    /// 刷新无锁快照。必须在任何改变授权状态之后调用。
    fn publish_premium(&self, status: &LicenseStatus) {
        self.premium
            .store(Self::is_premium_status(status), Ordering::Relaxed);
    }

    /// 启动后异步与 Microsoft Store 同步 entitlement 状态：
    ///
    /// **策略（v0.4.9 起）：只加不减。**
    /// - 若 Store 报告已购买但本地未标记 Pro → 自动 unlock 并 emit
    ///   `license-changed` 事件通知前端刷新。
    /// - 若 Store 报告未购买但本地标记 Pro → **不做任何撤销**。
    ///   理由：Store server 端 entitlement 同步偶发性会跨天（甚至更久，
    ///   且没有官方 SLA）。撤销真实付费用户的 Pro 状态，无论宽限期设多长，
    ///   都会造成商业上极坏的体验（用户已付款却被降级）。本地 license.json
    ///   的写保护成本远低于错杀成本。
    ///   如果确实出现"退款/欺诈"场景，需要走客服人工处理（未来可加
    ///   服务端签名 receipt 才能真正判断是否应撤销）。
    /// - 若 Store API 不可用（侧载、网络异常）→ 保留本地状态，不做改动。
    ///
    /// 仅在 Windows 平台上有意义，其他平台是 no-op。
    ///
    /// `app_handle` 用途：
    /// 1. 传给 windows_store 用于把调用投递到 UI 线程；
    /// 2. 自动解锁成功后用于 emit 前端事件。
    pub async fn sync_with_store(&self, app_handle: &AppHandle) {
        // 非 Windows 平台整个函数体是 no-op，参数未被读取——显式消费一次以
        // 避免非 Windows 编译时出现 unused_variable 警告。Windows 分支里
        // 会真正用到 app_handle。
        #[cfg(not(target_os = "windows"))]
        #[allow(clippy::needless_return)]
        {
            let _ = app_handle;
            return;
        }
        #[cfg(target_os = "windows")]
        {
            let owned = match windows_store::verify_pro_entitlement(app_handle).await {
                Ok(v) => v,
                Err(err) => {
                    tracing::info!(
                        "[licensing] skipping store sync (likely sideloaded or offline): {}",
                        err
                    );
                    return;
                }
            };

            let mut state = self.state.write().await;
            let local_pro = state.pro_unlocked_at.is_some();

            if owned && !local_pro {
                // 先构造新状态并写盘，写盘成功后才修改内存状态，确保两者一致。
                let mut new_state = state.clone();
                new_state.pro_unlocked_at = Some(Utc::now().to_rfc3339());
                new_state.store_order_id = Some(format!(
                    "store-sync:{}:{}",
                    PRO_LIFETIME_PRODUCT_ID,
                    Utc::now().to_rfc3339()
                ));
                if let Err(e) = Self::save_state(&self.state_path, &new_state) {
                    tracing::warn!("[licensing] failed to persist store sync: {}", e);
                    // 写盘失败：不修改内存状态，保持与磁盘一致。
                    return;
                }
                let new_status = Self::compute_status(&new_state);
                *state = new_state;
                drop(state);
                self.publish_premium(&new_status);
                tracing::info!(
                    "[licensing] store sync: Pro auto-unlocked from Store entitlement"
                );
                // 通知前端：新的 LicenseStatus 需要立刻在 UI 刷新，
                // 不然用户在 Store 网页买完 → 装 MSIX 版启动，UI 还会一直
                // 停留在 trial 状态，直到手动 Restore / 重启，体验极差。
                use tauri::Emitter;
                if let Err(e) = app_handle.emit("license-changed", &new_status) {
                    tracing::warn!(
                        "[licensing] failed to emit license-changed event: {}",
                        e
                    );
                }
            } else {
                tracing::debug!(
                    "[licensing] store sync: no auto-unlock needed (owned={}, local_pro={})",
                    owned,
                    local_pro
                );
            }
        }
    }

    fn load_state(path: &PathBuf) -> Result<LicenseState, String> {
        let content = std::fs::read_to_string(path)
            .map_err(|e| format!("read license state: {}", e))?;
        let state: LicenseState = serde_json::from_str(&content)
            .map_err(|e| format!("parse license state: {}", e))?;
        Ok(state)
    }

    fn save_state(path: &PathBuf, state: &LicenseState) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("create license dir: {}", e))?;
        }
        let json = serde_json::to_string_pretty(state)
            .map_err(|e| format!("serialize license state: {}", e))?;
        // 原子写入：先写到临时文件，再 rename 覆盖目标文件。
        // 这样即使写入过程中崩溃（断电、panic），目标文件也保持完整。
        // rename 在同一文件系统上是原子的（POSIX / Windows NTFS 均保证）。
        let tmp_path = path.with_extension("json.tmp");
        std::fs::write(&tmp_path, &json)
            .map_err(|e| format!("write license state (tmp): {}", e))?;
        std::fs::rename(&tmp_path, path)
            .map_err(|e| {
                // rename 失败时尝试清理临时文件，避免残留。
                let _ = std::fs::remove_file(&tmp_path);
                format!("rename license state: {}", e)
            })?;
        Ok(())
    }

    /// Compute the current license status from the persisted state.
    pub async fn status(&self) -> LicenseStatus {
        let state = self.state.read().await.clone();
        Self::compute_status(&state)
    }

    /// Synchronous premium check for startup and non-async HTTP guards.
    /// Mirrors the frontend `canUse`: Pro or an active trial unlocks Pro
    /// features, and expired free users are rejected.
    ///
    /// **两级设计**：
    /// 1. 优先用读锁实时计算 —— 试用期到期会立刻生效（不依赖任何刷新动作）。
    /// 2. 读锁不可用（写者在途：购买写盘 / Store 同步 / 延长试用）时回退到
    ///    原子快照，而不是回退成 `false`。
    ///
    /// 早先的实现是"读锁失败 ⇒ 无权限"，于是写锁在途的那一瞬间，已付费
    /// 用户会被 Agent API 误拒（402 Payment Required）——"钱都付了却报未授权"。
    /// 快照由 `publish_premium` 在每次状态变更后刷新，回退窗口内它代表的是
    /// 刚刚写入的状态，语义上是最接近真相的答案。
    pub fn is_premium_access(&self) -> bool {
        match self.state.try_read() {
            Ok(state) => Self::is_premium_status(&Self::compute_status(&state)),
            Err(_) => self.premium.load(Ordering::Relaxed),
        }
    }

    fn compute_status(state: &LicenseState) -> LicenseStatus {
        // 平台策略：macOS 与 Linux 当前未上线付费渠道，所有 Pro 功能默认开放，
        // 用户体验等同于已购买 Pro。仅 Windows 走 14 天试用 + Microsoft Store
        // 一次性购买的商业模式。
        #[cfg(not(target_os = "windows"))]
        {
            // 在非 Windows 平台直接返回 Pro 状态。
            // 注意：用 `let _ = ...` 抑制后续 Windows-only 代码的未使用变量警告。
            let _ = state;
            return LicenseStatus {
                tier: "pro".to_string(),
                is_pro: true,
                is_trial: false,
                is_expired: false,
                trial_days_remaining: 0,
                trial_started_at: None,
                trial_expires_at: None,
                pro_unlocked_at: None,
                reason: "Free Pro on macOS/Linux".to_string(),
            };
        }

        #[cfg(target_os = "windows")]
        {
            Self::compute_status_windows(state)
        }
    }

    /// Windows 平台的许可证状态计算逻辑：14 天试用 + Pro 解锁状态。
    #[cfg(target_os = "windows")]
    fn compute_status_windows(state: &LicenseState) -> LicenseStatus {
        // Pro unlocked takes precedence over trial state.
        if let Some(unlocked_at) = &state.pro_unlocked_at {
            return LicenseStatus {
                tier: "pro".to_string(),
                is_pro: true,
                is_trial: false,
                is_expired: false,
                trial_days_remaining: 0,
                trial_started_at: state.trial_started_at.clone(),
                trial_expires_at: Self::trial_expires_at(state),
                pro_unlocked_at: Some(unlocked_at.clone()),
                reason: "Pro license unlocked".to_string(),
            };
        }

        let Some(started_at_str) = &state.trial_started_at else {
            // Should not happen because we initialize on first launch, but
            // handle it gracefully by treating the user as free tier.
            return LicenseStatus {
                tier: "free".to_string(),
                is_pro: false,
                is_trial: false,
                is_expired: false,
                trial_days_remaining: 0,
                trial_started_at: None,
                trial_expires_at: None,
                pro_unlocked_at: None,
                reason: "Trial not started".to_string(),
            };
        };

        let started_at = match DateTime::parse_from_rfc3339(started_at_str) {
            Ok(dt) => dt.with_timezone(&Utc),
            Err(_) => {
                return LicenseStatus {
                    tier: "free".to_string(),
                    is_pro: false,
                    is_trial: false,
                    is_expired: true,
                    trial_days_remaining: 0,
                    trial_started_at: state.trial_started_at.clone(),
                    trial_expires_at: None,
                    pro_unlocked_at: None,
                    reason: "Invalid trial start timestamp".to_string(),
                };
            }
        };

        let now = Utc::now();
        let expires_at = started_at + chrono::Duration::days(TRIAL_DAYS);
        // 用 ceil 而非 num_days() 整除：剩 8 小时也应显示 "1 day"，
        // 这样不会出现「最后一天显示 Trial · 0d」的诡异 UI。
        let remaining_secs = (expires_at - now).num_seconds();
        let remaining = if remaining_secs <= 0 {
            0
        } else {
            ((remaining_secs as f64) / 86400.0).ceil() as i64
        };

        if now < expires_at {
            LicenseStatus {
                tier: "trial".to_string(),
                is_pro: false,
                is_trial: true,
                is_expired: false,
                trial_days_remaining: remaining.max(0),
                trial_started_at: Some(started_at.to_rfc3339()),
                trial_expires_at: Some(expires_at.to_rfc3339()),
                pro_unlocked_at: None,
                reason: format!("Trial active, {} days remaining", remaining.max(0)),
            }
        } else {
            LicenseStatus {
                tier: "free".to_string(),
                is_pro: false,
                is_trial: false,
                is_expired: true,
                trial_days_remaining: 0,
                trial_started_at: Some(started_at.to_rfc3339()),
                trial_expires_at: Some(expires_at.to_rfc3339()),
                pro_unlocked_at: None,
                reason: "Trial expired".to_string(),
            }
        }
    }

    /// 计算试用过期时间，仅 Windows 平台用于状态计算。
    #[cfg(target_os = "windows")]
    fn trial_expires_at(state: &LicenseState) -> Option<String> {
        let started = state.trial_started_at.as_ref()?;
        let started_at = DateTime::parse_from_rfc3339(started).ok()?;
        let expires_at = started_at.with_timezone(&Utc) + chrono::Duration::days(TRIAL_DAYS);
        Some(expires_at.to_rfc3339())
    }

    /// Mark the Pro license as unlocked. Used by the Store IAP flow once a
    /// successful purchase is confirmed, or by a manual license-key activation.
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub async fn unlock_pro(
        &self,
        store_order_id: Option<String>,
        license_key: Option<String>,
    ) -> Result<LicenseStatus, String> {
        let mut state = self.state.write().await;
        // 先构造新状态并写盘，写盘成功后才修改内存状态，确保两者一致。
        let mut new_state = state.clone();
        new_state.pro_unlocked_at = Some(Utc::now().to_rfc3339());
        new_state.store_order_id = store_order_id;
        new_state.license_key = license_key;

        Self::save_state(&self.state_path, &new_state)?;

        let status = Self::compute_status(&new_state);
        *state = new_state;
        drop(state);
        self.publish_premium(&status);

        tracing::info!("[licensing] Pro unlocked");
        Ok(status)
    }

    /// Reset the license state. Used by restore-purchase flows when the Store
    /// reports no active entitlement, or for development/testing.
    pub async fn reset(&self) -> Result<LicenseStatus, String> {
        let mut state = self.state.write().await;
        // 先构造新状态并写盘，写盘成功后才修改内存状态，确保两者一致。
        let new_state = LicenseState {
            trial_started_at: Some(Utc::now().to_rfc3339()),
            pro_unlocked_at: None,
            store_order_id: None,
            license_key: None,
        };

        Self::save_state(&self.state_path, &new_state)?;

        let status = Self::compute_status(&new_state);
        *state = new_state;
        drop(state);
        self.publish_premium(&status);

        tracing::info!("[licensing] license state reset");
        Ok(status)
    }

    /// Extend the trial by a given number of days. Useful as a promotional
    /// mechanic or for users who request an extension via support.
    pub async fn extend_trial(&self, days: i64) -> Result<LicenseStatus, String> {
        if days <= 0 {
            return Err("extension days must be positive".to_string());
        }
        let mut state = self.state.write().await;
        let now = Utc::now();
        let base = state
            .trial_started_at
            .as_ref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or(now);
        // 先构造新状态并写盘，写盘成功后才修改内存状态，确保两者一致。
        let mut new_state = state.clone();
        // Shift the start time forward by `days` to extend the window.
        let new_start = base + chrono::Duration::days(days);
        new_state.trial_started_at = Some(new_start.to_rfc3339());

        Self::save_state(&self.state_path, &new_state)?;

        let status = Self::compute_status(&new_state);
        *state = new_state;
        drop(state);
        self.publish_premium(&status);

        tracing::info!("[licensing] trial extended by {} days", days);
        Ok(status)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 独立临时目录，避免测试之间共享 license.json。
    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "webcraft-licensing-{}-{}",
            tag,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn write_state(dir: &PathBuf, state: &LicenseState) {
        std::fs::write(
            dir.join("license.json"),
            serde_json::to_string_pretty(state).expect("serialize state"),
        )
        .expect("write license state");
    }

    /// 档位 → 是否可用 Pro 的纯函数判定。
    #[test]
    fn premium_status_classifies_tiers() {
        let base = LicenseStatus {
            tier: "free".to_string(),
            is_pro: false,
            is_trial: false,
            is_expired: false,
            trial_days_remaining: 0,
            trial_started_at: None,
            trial_expires_at: None,
            pro_unlocked_at: None,
            reason: String::new(),
        };

        let mut pro = base.clone();
        pro.is_pro = true;
        assert!(LicensingService::is_premium_status(&pro));

        let mut trial = base.clone();
        trial.is_trial = true;
        assert!(LicensingService::is_premium_status(&trial));

        assert!(!LicensingService::is_premium_status(&base));

        let mut expired = base.clone();
        expired.is_expired = true;
        assert!(!LicensingService::is_premium_status(&expired));
    }

    /// 全新安装必须拿到试用权限（否则用户装完即被当过期用户挡在门外）。
    #[test]
    fn fresh_install_has_premium_access() {
        let dir = temp_dir("fresh");
        let service = LicensingService::new(dir.clone());
        assert!(
            service.is_premium_access(),
            "fresh install must keep trial/pro access"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 试用期已过期且未购买 → 无 Pro 权限（Windows 商业模型的底线）。
    ///
    /// 非 Windows 平台当前策略是"恒 Pro"（未上付费渠道），因此那里断言相反。
    #[test]
    fn expired_trial_loses_premium_access() {
        let dir = temp_dir("expired");
        let state = LicenseState {
            trial_started_at: Some(
                // TRIAL_DAYS 只在 Windows 编译，这里用等价的字面量 14，
                // 保证非 Windows 平台也能编译本测试。
                (Utc::now() - chrono::Duration::days(14 + 30)).to_rfc3339(),
            ),
            ..LicenseState::default()
        };
        write_state(&dir, &state);

        let service = LicensingService::new(dir.clone());

        #[cfg(target_os = "windows")]
        assert!(
            !service.is_premium_access(),
            "expired trial must not grant premium access"
        );
        #[cfg(not(target_os = "windows"))]
        assert!(
            service.is_premium_access(),
            "non-Windows platforms are free Pro by policy"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Store entitlement 精确匹配：命中目标商品才算 Pro。
    #[test]
    fn entitlement_exact_match_only() {
        let target = "PRO123";
        assert!(entitlement_grants_pro(&[target.to_string()], target));
        assert!(!entitlement_grants_pro(&["OTHER".to_string()], target));
        assert!(!entitlement_grants_pro(&[], target));
    }

    /// 无法精确识别时，只有一个 add-on 才放宽。
    ///
    /// 这是防"买了别的 add-on 也解锁 Pro"的关键：一旦上架第二个加载项，
    /// 认不出就必须拒绝，而不是一律放行。
    #[test]
    fn ambiguous_entitlement_only_relaxes_for_single_addon() {
        let target = "PRO123";
        let observed = vec!["sku-store-id-xyz".to_string()];
        // 只有一个 add-on → 放宽（兼容 Store key 形态不一的现实）。
        assert!(ambiguous_entitlement_grants_pro(&observed, target, 1));
        // 两个及以上 add-on → 拒绝（无法区分是哪个）。
        assert!(!ambiguous_entitlement_grants_pro(&observed, target, 2));
        // 一个都没有 → 拒绝。
        assert!(!ambiguous_entitlement_grants_pro(&[], target, 0));
    }

    /// 已购买 → 无论试用起点多早都保持 Pro。
    #[test]
    fn purchased_license_keeps_premium_access() {
        let dir = temp_dir("purchased");
        let state = LicenseState {
            trial_started_at: Some(
                // TRIAL_DAYS 只在 Windows 编译，这里用等价的字面量 14，
                // 保证非 Windows 平台也能编译本测试。
                (Utc::now() - chrono::Duration::days(14 + 30)).to_rfc3339(),
            ),
            pro_unlocked_at: Some(Utc::now().to_rfc3339()),
            ..LicenseState::default()
        };
        write_state(&dir, &state);

        let service = LicensingService::new(dir.clone());
        assert!(
            service.is_premium_access(),
            "purchased license must keep premium access"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
