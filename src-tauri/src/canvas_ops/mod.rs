//! canvas_ops 共享内核 —— 内置 AI 助手与外部 Agent API 共用的**唯一**派发链路。
//!
//! ## 为什么住在这里（解耦）
//! 这一层原先在 `plugins/ai_agent/canvas_ops_tool.rs`，于是 `interface/agent_api/*`
//! 与 `interface/commands/canvas_ops.rs` 都得 `use plugins::ai_agent::...` 才能收发请求。
//! 结果是「外部 Agent 能不能用」在代码结构上挂在了「内置 AI 插件」名下，
//! 而实际上外部端点（`lib.rs` 的 `start_agent_api`）既不读 provider、也不读 api_key、
//! 更不读模型配置，运行时早就与内置 AI 无关。本模块把这件事在结构上也说清楚：
//!
//! ```text
//! 内置 AI 工具 (plugins/ai_agent/canvas_ops_tool.rs) ─┐
//! 外部 HTTP / MCP (interface/agent_api/*)            ─┼─▶ canvas_ops（本模块）
//! 界面自检探针 (interface/commands/canvas_ops.rs)     ─┘        │
//!                                                              ▼
//!                             canvas-ops-request → CanvasOpsHost → executor
//! ```
//!
//! 单一真相源不拆散：同一个 `PendingCanvasOps`、同一个事件名、同一个 `requestId`
//! 生成器、同一份超时口径、同一份审计流水。另起一条「看起来一样」的通道会让
//! 在途登记分叉成两套事实。
//!
//! ## 来源（source）
//! 每个入口都带自己的 `source`（`http` / `mcp` / `in-app` / `probe`）并写进下发 payload，
//! 前端执行器与检查点因此能分清「谁改了场景」。这是可追溯性的起点，不是权限判据。

pub mod audit;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Cursor;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

// build.rs 从 TS Registry 编译出的词表：ActionEntry 表与这里同源，Rust 零硬编码。
pub use crate::interface::agent_api::capabilities::{
    find_action, is_read_action, CANVAS_OPS_ACTION_NAMES as CANVAS_OPS_ACTIONS,
};

/// 请求事件名（前端 CanvasOpsHost 监听同名）。
pub const CANVAS_OPS_EVENT: &str = "canvas-ops-request";
/// AI 侧默认等待前端应答的秒数（编辑器页就绪即秒回；超时即"没有编辑器在消费"）。
pub const DEFAULT_WAIT_SECS: u64 = 25;
/// 失败回包附带数据的字符预算（刀 62-C）：既不撑爆模型上下文，也不删事故现场。
pub const REJECTED_DATA_MAX_CHARS: usize = 20_000;

/// 写给模型看的"都有哪些动作"这一句必须由词表生成，不能手抄（会停在旧版本）。
pub fn action_enum_help() -> String {
    CANVAS_OPS_ACTIONS.join(" | ")
}

/// 校验动作词表（错误信息带全量词表，模型可自纠）。
pub fn normalize_action(raw: Option<&str>) -> Result<&'static str, String> {
    match raw {
        Some(a) => CANVAS_OPS_ACTIONS
            .iter()
            .find(|v| *v == &a)
            .copied()
            .ok_or_else(|| {
                format!(
                    "WC_CANVAS_BAD_ACTION: 未知动作 {:?}，词表 = {:?}",
                    a, CANVAS_OPS_ACTIONS
                )
            }),
        None => Err(format!(
            "WC_CANVAS_NO_ACTION: 缺少 action，词表 = {:?}",
            CANVAS_OPS_ACTIONS
        )),
    }
}

/// 生成下发给前端的请求负载（纯函数，可单测）：args 原样透传，裁决在执行器。
/// `source` 是入口身份，写入 payload 供前端检查点 / 审计归因使用。
/// `target` 是定向窗口的 label（无则 `None`）；前端据此判断"这条写动作是否经 windowLabel 精确投递"，
/// 从而拒绝未定向的写动作（P0-1：避免无 target 时整进程广播、多编辑器窗口各执行一次写、互相覆盖）。
pub fn build_request_payload(
    request_id: &str,
    action: &str,
    args: &Value,
    source: &str,
    target: Option<&str>,
) -> Value {
    json!({
        "requestId": request_id,
        "action": action,
        "args": if args.is_null() { json!({}) } else { args.clone() },
        "source": source,
        "target": target,
    })
}

/// 探针（自检）可用动作：**读动作 − `window_list`**。
///
/// 为什么砍掉 `window_list`：它由 Rust 就地应答，根本不经过前端执行端。探针要证的恰恰是
/// "前端接得住"，把它算成通过就是拿 Rust 的应答冒充前端的应答 —— 假阳性，比红灯更坏。
///
/// 为什么写动作一律拒（`WC_PROBE_WRITE_FORBIDDEN`）：探针是**诊断**，不是第二条写通道。
pub fn is_probe_allowed(action: &str) -> bool {
    is_read_action(action) && action != "window_list"
}

// ───────────────────────── 在途请求注册表 ─────────────────────────

/// 在途 canvas_ops 请求：requestId → (应答通道, 指定应答窗口)。
///
/// 刀 45 补的是"错窗抢答"这一洞：`app.emit` 是广播，多个编辑器窗口都挂了 host，
/// 谁先醒谁答 —— 于是 AI 可能改到另一个站点的场景上。现在：
/// - 调用方可带 `windowLabel` 指定目标窗口（Rust 侧单点投递 + 这里校验来源）；
/// - 来源不符时**不消费**登记项（错的应答被丢弃，对的窗口仍可继续回答）；
/// - 未指定时保持原广播语义，但幂等不变（首个合法应答即 remove）。
#[derive(Default)]
pub struct PendingCanvasOps {
    inner: tokio::sync::Mutex<HashMap<String, (oneshot::Sender<Value>, Option<String>)>>,
}

/// 投递结果（命令层据此回布尔值，前端无须理解差异）。
#[derive(Debug, PartialEq, Eq)]
pub enum ResolveOutcome {
    /// 命中并已投递
    Delivered,
    /// 未知/已消费的 id（幂等吞掉重复应答）
    Unknown,
    /// 窗口不匹配：应答被丢弃，登记项保留等待正确窗口
    Mismatch,
}

impl PendingCanvasOps {
    pub fn new() -> Self {
        Self::default()
    }

    /// 登记请求，返回应答接收端。`expected_window=Some(l)` 时只接受窗口 l 的应答。
    pub async fn register(
        &self,
        request_id: &str,
        expected_window: Option<String>,
    ) -> oneshot::Receiver<Value> {
        let (tx, rx) = oneshot::channel();
        self.inner
            .lock()
            .await
            .insert(request_id.to_string(), (tx, expected_window));
        rx
    }

    /// 投递应答。`from_label` 来自 Tauri 注入的调用窗口（前端伪造不了）。
    pub async fn resolve(
        &self,
        request_id: &str,
        from_label: &str,
        reply: Value,
    ) -> ResolveOutcome {
        let mut map = self.inner.lock().await;
        match map.get(request_id) {
            None => ResolveOutcome::Unknown,
            Some((_, Some(expected))) if expected != from_label => ResolveOutcome::Mismatch,
            Some(_) => {
                let (tx, _) = map.remove(request_id).expect("刚刚 get 命中，remove 必中");
                if tx.send(reply).is_ok() {
                    ResolveOutcome::Delivered
                } else {
                    ResolveOutcome::Unknown
                }
            }
        }
    }

    /// 超时清理：请求者放弃等待后移除条目，晚到的应答自然落空。
    pub async fn cancel(&self, request_id: &str) {
        self.inner.lock().await.remove(request_id);
    }
}

// ───────────────────────── 窗口 / 像素（两个入口共用） ─────────────────────────

/// 截取预览窗口的像素图，返回 `data:image/png;base64,...`。
///
/// 目标窗口解析：显式 `windowLabel` 优先；否则自动挑 `preview-*` / `live-*` 预览窗口。
/// 几何取自 Tauri（物理像素，已含 scale factor），再借 xcap 在**同一坐标系**里裁出窗口矩形。
/// 失败一律返回 `Err`（调用方不许静默降级成文本还回 ok=true）。
pub async fn capture_preview_window(
    app: &AppHandle,
    target: Option<String>,
) -> Result<String, String> {
    // 1. 解析目标窗口（与 window_list 的判定口径一致：preview-*/live-* 是渲染产物窗口）
    let label = match target {
        Some(l) => l,
        None => {
            let wins = app.webview_windows();
            let found = wins
                .values()
                .find(|w| {
                    let lab = w.label();
                    lab.starts_with("preview-") || lab.starts_with("live-")
                })
                .map(|w| w.label().to_string());
            match found {
                Some(l) => l,
                None => {
                    return Err(
                        "WC_CANVAS_NO_PREVIEW: 没有打开的预览窗口（期望 label 以 preview- 或 live- 开头）。\
请先打开目标站点的预览窗口，或给 preview_screenshot 传 windowLabel 指定。"
                            .to_string(),
                    )
                }
            }
        }
    };
    let win = match app.get_webview_window(&label) {
        Some(w) => w,
        None => {
            return Err(format!(
                "WC_CANVAS_NO_WINDOW: 窗口 {:?} 不存在（先用 window_list 看现有窗口）",
                label
            ))
        }
    };
    // xcap captures *screen* pixels, not a per-window surface: if another app
    // covers the target window, the crop contains that app's UI and a vision
    // model is misled by a perfectly valid PNG. Raise the window and let the
    // compositor present it before reading geometry / grabbing.
    let _ = win.set_focus();
    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
    // 2. 取窗口物理几何（Tauri v2 返回物理像素，已含 scale factor / Retina）
    let pos = win
        .outer_position()
        .map_err(|e| format!("WC_CANVAS_GEOMETRY: {}", e))?;
    let size = win
        .outer_size()
        .map_err(|e| format!("WC_CANVAS_GEOMETRY: {}", e))?;
    let wx = pos.x;
    let wy = pos.y;
    let ww = size.width;
    let wh = size.height;
    // 3. 用 xcap 取包含该窗口的显示器并整屏截图。
    let monitors = xcap::Monitor::all().map_err(|e| format!(
        "WC_CANVAS_CAPTURE: 枚举显示器失败（macOS 需在「系统设置→隐私与安全性→屏幕录制」授权本应用）：{}",
        e
    ))?;
    let picked = monitors
        .into_iter()
        .filter_map(|m| {
            let mx = m.x().ok()?; // i32
            let my = m.y().ok()?; // i32
            let mw = m.width().ok()?; // u32
            let mh = m.height().ok()?; // u32
            Some((m, mx, my, mw, mh))
        })
        .find(|(_, mx, my, mw, mh)| {
            wx >= *mx && wx < *mx + *mw as i32 && wy >= *my && wy < *my + *mh as i32
        })
        .ok_or_else(|| {
            "WC_CANVAS_CAPTURE: 找不到包含预览窗口的显示器（窗口是否最小化或移出屏幕？）"
                .to_string()
        })?;
    let monitor = picked.0;
    let mx = picked.1;
    let my = picked.2;
    let mw = picked.3;
    let mh = picked.4;
    let img = monitor.capture_image().map_err(|e| format!(
        "WC_CANVAS_CAPTURE: 截图失败（检查是否已授予「屏幕录制」权限，且预览窗口未被最小化）：{}",
        e
    ))?;
    // 4. 按窗口物理矩形从整屏图中裁出（坐标落在 xcap 同一坐标系，零运行时测量）
    let crop_x = ((wx - mx) as u32).max(0);
    let crop_y = ((wy - my) as u32).max(0);
    let avail_w = mw.saturating_sub(crop_x);
    let avail_h = mh.saturating_sub(crop_y);
    let cw = (ww as u32).min(avail_w);
    let ch = (wh as u32).min(avail_h);
    if cw == 0 || ch == 0 {
        return Err("WC_CANVAS_CAPTURE: 裁剪区域为空（预览窗口几何异常）".to_string());
    }
    let mut dyn_img = image::DynamicImage::ImageRgba8(img);
    let cropped = image::imageops::crop(&mut dyn_img, crop_x, crop_y, cw, ch).to_image();
    // 5. 编码 PNG → base64 → data URL
    let mut buf: Vec<u8> = Vec::new();
    image::DynamicImage::ImageRgba8(cropped)
        .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
        .map_err(|e| format!("WC_CANVAS_ENCODE: {}", e))?;
    let b64 = BASE64.encode(&buf);
    Ok(format!("data:image/png;base64,{}", b64))
}

/// Panic-safe webview URL read.
///
/// On macOS WKWebView, `webview.URL()` returns `None` (and wry internally
/// unwraps it → panic) while the webview is still blank. A transient blank state
/// must never crash the process, so we catch the panic and return an empty URL.
fn safe_window_url_str(w: &tauri::WebviewWindow) -> String {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| w.url())) {
        Ok(Ok(u)) => u.as_str().to_string(),
        _ => String::new(),
    }
}

/// window_list 纯 Rust 应答：列窗口不需要惊动前端，也不该占用前端应答窗口。
pub fn list_windows_data(app: &AppHandle) -> Value {
    let mut rows: Vec<Value> = app
        .webview_windows()
        .values()
        .map(|w| {
            let url = safe_window_url_str(w);
            let label = w.label().to_string();
            json!({
                "label": label.clone(),
                "title": w.title().unwrap_or_default(),
                "url": url.clone(),
                "editor_candidate": url.contains("#/editor") || label.contains("editor"),
                "focused": w.is_focused().unwrap_or(false),
            })
        })
        .collect();
    rows.sort_by(|a, b| {
        a["label"]
            .as_str()
            .unwrap_or_default()
            .cmp(b["label"].as_str().unwrap_or_default())
    });
    json!({
        "count": rows.len(),
        "windows": rows,
        "howToUse": "有多个窗口时把目标窗口的 label 放进 canvas_ops 的 windowLabel 参数；不确定就先在编辑器里只留一个站点的窗口。"
    })
}

// ───────────────────────── 派发（全系统唯一的一份） ─────────────────────────

/// 请求 id：进程号 + 毫秒时戳 + 递增序号（同毫秒连发也不撞）。
fn next_request_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let n = SEQ.fetch_add(1, Ordering::SeqCst);
    format!(
        "canvas-{}-{}-{}",
        std::process::id(),
        chrono::Local::now().timestamp_millis(),
        n
    )
}

/// 把前端回包翻译成 `Result` —— **失败时不许把 data 丢掉**。
///
/// `plan_apply` 的 `failed[]`、`rolledBack`、`soft[]` 都在失败回包的 data 里，
/// 派发层没权利替调用方删证据。截断只截附带 JSON，不截错误文案。
pub fn reply_to_result(reply: &Value) -> Result<Value, String> {
    let ok = reply.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    let data = reply
        .get("data")
        .cloned()
        .unwrap_or_else(|| serde_json::Value::Null);
    if ok {
        return Ok(if data.is_null() { json!({}) } else { data });
    }
    let err = match reply.get("error") {
        Some(v) if v.is_string() => v.as_str().unwrap_or_default().to_string(),
        Some(v) if !v.is_null() => v.to_string(),
        _ => "（前端回包没有 error 文案）".to_string(),
    };
    let data_is_empty = data.is_null()
        || data.as_object().map(|m| m.is_empty()).unwrap_or(false)
        || data.as_array().map(|a| a.is_empty()).unwrap_or(false);
    if data_is_empty {
        return Err(format!("WC_CANVAS_FRONTEND_REJECTED: {}", err));
    }
    let text = data.to_string();
    let budget = REJECTED_DATA_MAX_CHARS;
    let attached = if text.chars().count() <= budget {
        text
    } else {
        let kept: String = text.chars().take(budget).collect();
        format!(
            "{}…（附带数据已按 {} 字符截断，完整账目请用对应读动作重查）",
            kept, budget
        )
    };
    Err(format!(
        "{} | 前端同时附回了现场数据（JSON，别忽略它）：{}",
        format!("WC_CANVAS_FRONTEND_REJECTED: {}", err),
        attached
    ))
}

/// 派发一次 canvas_ops 请求并等前端应答 —— **这条链路是全系统唯一的一份**。
///
/// `source` 只用于标注入口身份并随 payload 下发；它不改变权限、不改变路由。
/// 刀 45：指定窗口 = 单点投递（拿不到该窗口就直接报错，绝不退回广播）。
pub async fn dispatch_canvas_op(
    app: &AppHandle,
    pending: &Arc<PendingCanvasOps>,
    action: &'static str,
    args: &Value,
    target: Option<String>,
    wait_secs: u64,
    source: &str,
) -> Result<Value, String> {
    let request_id = next_request_id();
    let payload = build_request_payload(&request_id, action, args, source, target.as_deref());
    let mut rx = pending.register(&request_id, target.clone()).await;
    let emitted = match &target {
        Some(label) => match app.get_webview_window(label) {
            Some(w) => w.emit(CANVAS_OPS_EVENT, &payload),
            None => {
                pending.cancel(&request_id).await;
                return Err(format!(
                    "WC_CANVAS_NO_WINDOW: 窗口 {:?} 不存在（先用 window_list 看现有窗口，别拿旧 label 重试）",
                    label
                ));
            }
        },
        None => app.emit(CANVAS_OPS_EVENT, &payload),
    };
    if let Err(e) = emitted {
        pending.cancel(&request_id).await;
        return Err(format!("WC_CANVAS_EMIT: {}", e));
    }
    let dur = std::time::Duration::from_secs(wait_secs);
    let reply = tokio::time::timeout(dur, &mut rx).await;
    let reply = match reply {
        Ok(Ok(v)) => v,
        Ok(Err(_)) => {
            return Err("WC_CANVAS_REPLY_DROPPED: 应答通道被回收".to_string());
        }
        Err(_) => {
            pending.cancel(&request_id).await;
            let hint = "WC_CANVAS_NO_EDITOR: 未在限时内收到前端应答 —— 没有打开且加载了场景的网站编辑器窗口消费请求。请让用户在「我的网站」打开目标站点的编辑器后重试，不要盲目重试";
            return Err(format!("{}（等待 {}s）", hint, wait_secs));
        }
    };
    reply_to_result(&reply)
}
