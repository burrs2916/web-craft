//! SSL 证书自动续期调度器。
//!
//! 语义：证书自生成/上次续期起计数，到期剩余 ≤1 天时自动执行
//! `certbot renew`，无需用户手动点击。每小时扫描一次全部站点；
//! 每站点每自然日最多尝试一次（certbot 有官方速率限制，避免撞限）。
//!
//! 执行复用内置脚本 `ops-cert-renew`，运行历史照常落库（审计一致）。
//! 开关 `deploy_config_json.autoRenewSsl` 缺省视为开启（自动化优先），
//! 显式 `false` 才关闭。

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;

use super::OpsService;
use crate::infra::storage::database::Database;
use crate::infra::storage::site_repo::SiteRepo;

/// 证书剩余有效天数 ≤ 该值时触发自动续期。
pub const RENEW_THRESHOLD_DAYS: i64 = 1;
/// 扫描周期：1 小时。
const SCAN_INTERVAL_SECS: u64 = 3600;
/// 一天的毫秒数（自然日防抖粒度）。
const DAY_MS: i64 = 86_400_000;

/// 是否需要续期（纯函数）。
/// 锁定语义：证书文件存在且剩余天数 ≤ 阈值才触发；文件不存在（未部署过
/// 证书）不触发，避免对无证书站点反复执行无效命令。
pub fn is_due(cert_exists: bool, days_remaining: i64) -> bool {
    cert_exists && days_remaining <= RENEW_THRESHOLD_DAYS
}

/// 当前毫秒时间戳对应的自然日序号（纯函数，UTC epoch day）。
pub fn epoch_day(now_ms: i64) -> i64 {
    now_ms.div_euclid(DAY_MS)
}

/// 从站点数据解析续期目标（纯函数）。
/// 锁定语义：
/// - 域名优先取 `deploy_config_json.domain`，为空回退 `site.domain`；
///   两者皆空返回 None（无域名无法定位证书）。
/// - `autoRenewSsl` 缺省开启，仅显式 `false` 关闭。
pub fn resolve_target(deploy_config_json: &str, site_domain: &str) -> Option<(String, bool)> {
    let cfg: Value = serde_json::from_str(deploy_config_json).unwrap_or(Value::Null);
    let domain = cfg
        .get("domain")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim().to_string())
        .or_else(|| {
            let d = site_domain.trim();
            (!d.is_empty()).then(|| d.to_string())
        })?;
    let auto_enabled = !matches!(cfg.get("autoRenewSsl"), Some(Value::Bool(false)));
    Some((domain, auto_enabled))
}

/// 启动后台调度任务：进程存活期间每小时扫描一次。
pub fn spawn(db: Arc<Database>, ops: Arc<OpsService>) {
    tauri::async_runtime::spawn(async move {
        let mut last_attempt: HashMap<String, i64> = HashMap::new();
        let mut ticker = tokio::time::interval(Duration::from_secs(SCAN_INTERVAL_SECS));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            if let Err(e) = scan_once(&db, &ops, &mut last_attempt).await {
                tracing::warn!("[cert-autorenew] 扫描失败: {}", e);
            }
        }
    });
}

/// 单次扫描：筛站点 → 查证书剩余天数 → 临期则自动续期。
async fn scan_once(
    db: &Database,
    ops: &OpsService,
    last_attempt: &mut HashMap<String, i64>,
) -> crate::core::error::Result<()> {
    let today = epoch_day(super::now_ms());
    let summaries = SiteRepo::list_summaries(db)?;

    for summary in summaries {
        let site = &summary.site;
        if site.status != "active" {
            continue;
        }
        let Some(connection_id) = site.connection_id.as_deref().filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some((domain, auto_enabled)) = resolve_target(&site.deploy_config_json, &site.domain)
        else {
            continue;
        };
        if !auto_enabled {
            continue;
        }
        // 每站点每自然日只尝试一次：续期命令本身可能很慢，失败次日重试。
        if last_attempt.get(&site.id).copied() == Some(today) {
            continue;
        }

        let cert_path = format!("/etc/letsencrypt/live/{}/fullchain.pem", domain);
        let info = match ops.get_cert_info(db, connection_id, &cert_path).await {
            Ok(info) => info,
            Err(e) => {
                tracing::warn!("[cert-autorenew] 站点 {} 证书查询失败: {}", site.name, e);
                continue;
            }
        };
        if !is_due(info.exists, info.days_remaining) {
            continue;
        }

        // 先记尝试日再执行：无论成败当日不重复触发，次日重试。
        last_attempt.insert(site.id.clone(), today);
        tracing::info!(
            "[cert-autorenew] 站点 {} 证书剩余 {} 天，自动续期（域名 {}）",
            site.name,
            info.days_remaining,
            domain
        );
        let mut params = HashMap::new();
        params.insert("domain".to_string(), domain);
        match ops.run(db, "ops-cert-renew", &params, connection_id).await {
            Ok(result) => {
                tracing::info!(
                    "[cert-autorenew] 站点 {} 续期完成: success={} exit={} duration={}ms",
                    site.name,
                    result.success,
                    result.exit_code,
                    result.duration_ms
                );
            }
            Err(e) => {
                tracing::warn!("[cert-autorenew] 站点 {} 续期失败: {}", site.name, e);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // 锁定：剩余天数阈值语义 —— ≤1 天触发，>1 天不触发。
    #[test]
    fn is_due_by_days_remaining() {
        assert!(is_due(true, 1));
        assert!(is_due(true, 0));
        assert!(is_due(true, -1), "已过期（负天数）必须触发");
        assert!(!is_due(true, 2));
        assert!(!is_due(true, 30));
        assert!(!is_due(false, 0), "证书文件不存在不触发");
    }

    // 锁定：自然日防抖粒度 —— 同一天不同时刻同序号，跨天换序号。
    #[test]
    fn epoch_day_boundaries() {
        assert_eq!(epoch_day(0), 0);
        assert_eq!(epoch_day(86_399_999), 0);
        assert_eq!(epoch_day(86_400_000), 1);
        assert_eq!(epoch_day(86_400_000 + 86_399_999), 1);
        assert_eq!(epoch_day(-1), -1);
    }

    // 锁定：域名取值顺序 deploy_config_json.domain 优先，site.domain 回退，
    // 两者皆空为 None（无法定位证书）。
    #[test]
    fn resolve_target_domain_fallback() {
        let (d, on) = resolve_target(r#"{"domain":"a.com"}"#, "b.com").unwrap();
        assert_eq!(d, "a.com");
        assert!(on);

        let (d, _) = resolve_target(r#"{"remote_path":"/opt/x"}"#, "b.com").unwrap();
        assert_eq!(d, "b.com");

        assert!(resolve_target("{}", "").is_none());
        assert!(resolve_target(r#"{"domain":""}"#, "  ").is_none());
    }

    // 锁定：autoRenewSsl 开关语义 —— 缺省开启，显式 false 才关闭。
    #[test]
    fn resolve_target_autorenew_default_on() {
        let (_, on) = resolve_target("{}", "d.com").unwrap();
        assert!(on, "缺省必须开启（自动化优先）");
        let (_, on) = resolve_target(r#"{"autoRenewSsl":true}"#, "d.com").unwrap();
        assert!(on);
        let (_, on) = resolve_target(r#"{"autoRenewSsl":false}"#, "d.com").unwrap();
        assert!(!on, "仅显式 false 关闭");
        // 非法 JSON 按无配置处理：域名走回退，开关缺省开启。
        let (d, on) = resolve_target("not-json", "d.com").unwrap();
        assert_eq!(d, "d.com");
        assert!(on);
    }
}
