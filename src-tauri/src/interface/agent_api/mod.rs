//! 本地智能体端点（Path B/C 合体）：把已闸门的 `canvas_ops` 动作面透传给外部 AI 客户端。
//!
//! 为什么存在：Phase 3 的「外部操控说明书」（`agent-api/`）只告诉外部智能体"能调什么"，
//! 本模块让它们真正"可调用"——在同一进程里起一个**只绑 127.0.0.1** 的 HTTP 服务：
//!
//!   - `POST /canvas-ops`：原始 canvas_ops 透传（HTTP 原生接口 + OpenAPI 文档目标）。
//!   - `POST /mcp`：手写 MCP JSON-RPC（initialize / tools/list / tools/call / ping），
//!     把 Registry 里的全部动作暴露成 MCP tools（动作数由 actions.json 编译期决定）。
//!   - `GET /health` / `GET /openapi.json`：只读元数据。
//!
//! 安全纪律（与反推闸门同源）：
//!   - 只绑 127.0.0.1，绝不 0.0.0.0 → 不经过网络、不暴露给 LAN。
//!   - **来源边界（P1-9，默认开启）**：写端点要求请求的 Host 标识是本机地址
//!     且端口匹配、Origin 主机名是本机（详见 `guard` 模块）。这是挡
//!     **DNS rebinding** 的唯一可靠防线 —— rebinding 时浏览器的同源判断
//!     会失效，跨源限制与 `Sec-Fetch-Site` 全都拦不住。
//!   - **可选 `WEBCRAFT_AGENT_TOKEN`**：设了则 `/canvas-ops`、`/mcp` 需
//!     `Authorization: Bearer`，比较走**恒定时间**比较（`guard::ct_eq`）。
//!     未设 token 时仍然匿名可用（不打断默认可用性），此时靠来源边界兜底。
//!   - 所有调用仍过前端 `canvas_ops` 执行器闸门（键闸门 / 锁定拒写 / plan 批处理限制），
//!     本服务只是把"AI 工具调用"换成"网络调用"，无越权、无直连 Rust 命令、无代码执行。
//!
//! 防漂移：动作清单由 `build.rs` 从 `agent-api/actions.json`（TS 真相源）编译成
//! `CANVAS_OPS_ACTIONS` 常量，Rust 端零硬编码；`OPENAPI_JSON` 同样 include 进去。

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Json, Query, State},
    http::{
        HeaderMap, HeaderValue, StatusCode,
        header::CONTENT_TYPE,
    },
    response::{IntoResponse, Response},
    routing::{get, post},
    Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::app::licensing::LicensingService;
use crate::infra::storage::database::Database;

// 共享内核住在 crate::canvas_ops，不挂在 ai_agent 插件下：
// 外部端点运行时与内置 AI 的 provider / api_key / 模型配置毫无依赖，结构上也该如此。
use crate::canvas_ops::{
    capture_preview_window, dispatch_canvas_op, list_windows_data, PendingCanvasOps,
};

// ── 由 build.rs 生成：ActionEntry + CANVAS_OPS_ACTIONS（与 TS 真相源同序同源） ──
// 放在 pub 子模块里，让应用内 AI 工具与 HTTP/MCP 共用同一张表（不再各持一份词表）。
pub mod capabilities;
pub mod guard;
pub mod guardrails;
pub mod native;
pub mod project_context;
use capabilities::{CANVAS_OPS_ACTIONS, find_action};
use guard::{AuthConfig, SourcePolicy};
// ── 由 build.rs 拷入 OUT_DIR 的 OpenAPI 文档（include_str! 自动处理 UTF-8/转义） ──
const OPENAPI_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/openapi.json"));
// ── 由 build.rs 拷入 OUT_DIR 的「导入项目契约副本」：原始 actions.json 与 README ──
// （这些是从打包后的二进制里嵌出来的，保证导入项目时拿到的契约与运行期编辑器同版本）
const CONTRACT_ACTIONS: &str = include_str!(concat!(env!("OUT_DIR"), "/contract-actions.json"));
const CONTRACT_README: &str = include_str!(concat!(env!("OUT_DIR"), "/contract-readme.md"));
const CONTRACT_COMPONENT_BRIEF: &str = include_str!(concat!(env!("OUT_DIR"), "/contract-component-brief.json"));

pub const DEFAULT_PORT: u16 = 18755;
const DEFAULT_WAIT_SECS: u64 = 30;

#[derive(Clone)]
pub struct AgentApiState {
    app: AppHandle,
    pending: Arc<PendingCanvasOps>,
    /// 鉴权配置（token 可选；未配置时默认匿名放行，靠来源边界兜底）。
    auth: AuthConfig,
    /// 来源边界策略（Host / Origin 白名单 + **实际**监听端口）。
    policy: SourcePolicy,
}

#[derive(Debug, Deserialize)]
struct CanvasOpsBody {
    #[serde(default)]
    request_id: Option<String>,
    action: String,
    #[serde(default)]
    args: Option<Value>,
    #[serde(default)]
    target: Option<String>,
    #[serde(default)]
    wait_secs: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct JsonRpcBody {
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Option<Value>,
}

/// 与工具 `execute()` 同口径的 Rust 原生路由：window_list 由 Rust 直接列窗口；
/// preview_screenshot 尝试真截预览窗口像素图，失败（无预览窗口 / 未授权）则退化为
/// preview_snapshot 结构化文本 —— 避免 HTTP/MCP 入口把这两个动作错误地转发到前端被拒
/// （WC_CANVAS_ROUTED_IN_RUST）。其余动作照旧经 `dispatch_canvas_op` 转发前端执行端。
/// Tell the caller exactly how to obtain pixels when the capture failed.
/// The previous implementation swallowed the error and returned a plain text
/// snapshot with `ok=true`, which made external agents believe they had looked
/// at the site when they had only read a component tree.
pub(crate) fn preview_fix_hint(err: &str) -> String {
    if err.contains("WC_CANVAS_NO_PREVIEW") {
        "先调 preview_open {sceneId} 生成产物并打开 preview-* 窗口，再用返回的 windowLabel 作为 target；也可先调 window_list 看现有窗口 label。".to_string()
    } else if err.contains("WC_CANVAS_NO_WINDOW") {
        "target 不是现存窗口 label；先调 window_list 获取真实 label，或省略 target 由系统自动选择 preview-*/live-* 窗口。".to_string()
    } else if err.contains("CAPTURE") {
        "检查 macOS「系统设置 → 隐私与安全性 → 屏幕录制」是否已授权本应用，且预览窗口未最小化；授权后重试。".to_string()
    } else {
        "检查预览窗口是否已打开（preview_open / window_list），并按 captureError 的原因处理后重试。".to_string()
    }
}

/// P1-1: the frontend gate only sees the active view. When it reports an id as
/// missing, look the id up in the persisted source of truth and append the view
/// it actually lives in, so an external agent can self-correct with view_switch.
/// Only `WC_CANVAS_NOT_FOUND` is touched; every other reply passes through.
///
/// **P1-7**: 主语实体由**动作**决定（组件 / 视图 / 图层 / 数据源 / 事件 / 场景），
/// 补救路随实体而变 —— 给错路比不给路更糟。
pub(crate) fn enrich_not_found(
    app: &AppHandle,
    action: &str,
    args: &Value,
    result: Result<Value, String>,
) -> Result<Value, String> {
    match result {
        Err(e) if e.contains("WC_CANVAS_NOT_FOUND") => {
            Err(native::explain_missing_entity(app, action, args, &e))
        }
        other => other,
    }
}

async fn route_canvas_op(
    app: &AppHandle,
    pending: &std::sync::Arc<PendingCanvasOps>,
    action: &'static str,
    args: &Value,
    target: Option<String>,
    wait: u64,
    source: &str,
) -> Result<Value, String> {
    if action == "window_list" {
        return Ok(list_windows_data(app));
    }
    // Architecture Phase 3: self-service control plane. These three need no
    // CanvasOpsHost, so an external agent can discover the app, read the
    // persisted source of truth and boot the editor from a cold start.
    if action == "capabilities" {
        // 外部 Agent 冷启动的第一个动作就得能拿到项目绝对路径：它还没进过工作目录，
        // 读不到 agent-api/project.json。与 GET /health 同源、每次从 SQLite 现读；
        // 没有绑定目录时如实回 null，绝不编一个像绝对路径的值。
        let mut snap = native::capabilities_snapshot();
        snap["projectContext"] = project_context::health_project_context(app).unwrap_or(Value::Null);
        snap["projectContextFile"] = json!("agent-api/project.json");
        return Ok(snap);
    }
    if action == "scene_read" {
        return native::scene_read(app, args);
    }
    if action == "stage_editor" {
        return native::stage_editor(app, args, wait).await;
    }
    if action == "audit_read" {
        return crate::canvas_ops::audit::audit_read(app, args);
    }
    if action == "preview_open" {
        return native::preview_open(app, args, wait).await;
    }
    // Phase 7: an external agent entering an existing workdir otherwise reads
    // a stale contract. Refresh it from the embedded copy, no editor host needed.
    if action == "contract_sync" {
        return native::contract_sync(app, args);
    }
    // 全局配置读写（api_get / api_set）：Rust 原生直读直写 SQLite，外部 Agent
    // 冷启动即可接手动态站的 baseUrl / 认证 / 头部配置，无需先拉起编辑器。
    // api_set 写后广播 webcraft:api-config-updated，编辑器开着同一场景会重载
    // （否则编辑器整场景落库会用旧内存态覆盖本次写入）。应用内 AI 工具不走这里
    // （canvas_ops_tool 不拦 → 前端执行器，语义同源、gate 对拍测试锁定）。
    if action == "api_get" {
        return native::api_get(app, args);
    }
    if action == "api_set" {
        // 外部写动作留审计（与 scene_delete 同口径：成败均记）。
        // 只记键名不记值：defaultHeaders 可能携带凭证，审计流水不落敏感原文。
        let result = native::api_set(app, args);
        let keys: Vec<String> = args
            .get("api")
            .and_then(|a| a.as_object())
            .map(|m| m.keys().cloned().collect())
            .unwrap_or_default();
        let _ = crate::canvas_ops::audit::append_audit(
            app,
            &json!({
                "guardId": format!("native-guard-api-set-{}", crate::canvas_ops::audit::unix_secs()),
                "ts": crate::canvas_ops::audit::unix_secs(),
                "source": source,
                "action": action,
                "sceneId": args.get("sceneId"),
                "keys": keys,
                "ok": result.is_ok(),
                "error": result.as_ref().err().map(|s| json!(s)).unwrap_or(Value::Null),
                "note": "全局配置外部写入审计：只记键名不记值（defaultHeaders 可能含凭证），写入值以 scene_read / api_get 现读为准。",
            }),
        );
        return result;
    }
    if action == "preview_screenshot" {
        // `target` inside args; the capture helper documents `windowLabel`;
        // and the HTTP body has always had a top-level `target`. Accept all
        // three so every published contract tells the truth instead of
        // silently falling back to a text snapshot with ok=true.
        let args_label = args
            .get("target")
            .or_else(|| args.get("windowLabel"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let label = target.clone().or(args_label);
        match capture_preview_window(app, label.clone()).await {
            Ok(url) => {
                return Ok(json!({
                    "image": url,
                    "source": "preview_screenshot",
                    "fallback": false,
                    "target": label.unwrap_or_default(),
                    "note": "pixel screenshot of the requested window (vision feedback)",
                }))
            }
            Err(capture_error) => {
                // Falling back is allowed, but it must never masquerade as a
                // successful pixel capture. Keep the structured snapshot and
                // surface the real reason plus the exact remediation.
                // Even if the structured snapshot is unavailable too (cold
                // start, no CanvasOpsHost yet), the caller must still learn why
                // there are no pixels and what to do about it. Never let a
                // secondary failure swallow the primary diagnosis.
                let snapshot = match dispatch_canvas_op(
                    app, pending, "preview_snapshot", args, target, wait, source,
                )
                .await
                {
                    Ok(v) => v,
                    Err(e) => json!({ "snapshotError": e }),
                };
                let mut data = snapshot;
                let fix = preview_fix_hint(&capture_error);
                let note = "未取得像素图：本次返回的是 preview_snapshot 结构化快照（组件树 + 几何），不是截图。像素链路已实现，原因见 captureError，修复步骤见 howToFix。";
                if let Some(obj) = data.as_object_mut() {
                    obj.insert("fallback".to_string(), json!(true));
                    obj.insert("captureError".to_string(), json!(&capture_error));
                    obj.insert("howToFix".to_string(), json!(&fix));
                    obj.insert("note".to_string(), json!(note));
                } else {
                    data = json!({
                        "fallback": true,
                        "captureError": &capture_error,
                        "howToFix": &fix,
                        "note": note,
                        "snapshot": &data,
                    });
                }
                return Ok(data);
            }
        }
    }
    // Architecture P0: scene lifecycle — pure SQLite, no editor host needed.
    // scene_create / scene_rename 非破坏性，直接走 native。
    if action == "scene_create" {
        return native::scene_create(app, args);
    }
    if action == "scene_rename" {
        return native::scene_rename(app, args);
    }
    // scene_duplicate 非破坏性（复制不删不覆盖），直接走 native。
    if action == "scene_duplicate" {
        return native::scene_duplicate(app, args);
    }
    // scene_delete 是 destructive:true —— 必须先过 guardrails::check_confirm
    // （和 run_guarded 同口径的 confirm 闸门）。不走 run_guarded 因为删的是
    // DB 记录不需要 editor host snapshot；但手动补审计日志（和 run_guarded
    // 同口径的 append_audit），失败也要记。
    if action == "scene_delete" {
        if let Err(e) = guardrails::check_confirm(action, args) {
            return Ok(json!({ "ok": false, "error": e }));
        }
        let result = native::scene_delete(app, args);
        let _ = crate::canvas_ops::audit::append_audit(
            app,
            &json!({
                "guardId": format!("native-guard-scene-delete-{}", crate::canvas_ops::audit::unix_secs()),
                "ts": crate::canvas_ops::audit::unix_secs(),
                "source": source,
                "action": action,
                "confirm": true,
                "args": args,
                "ok": result.is_ok(),
                "error": result.as_ref().err().map(|s| json!(s)).unwrap_or(Value::Null),
                "note": "DB 层删除，跳过 checkpoint（scene_reset 可清空编辑器内存态）。恢复需从 SQLite 备份或项目工作目录。",
            }),
        );
        return result;
    }
    // Architecture Phase 4: destructive calls go through snapshot + confirm +
    // audit. Only the external HTTP/MCP entry is guarded; the in-app AI tool
    // keeps its own permission card, so editor usage is unchanged.
    if guardrails::needs_guard(action, args) {
        let guarded =
            guardrails::run_guarded(app, pending, action, args, target, wait, source).await;
        return enrich_not_found(app, action, args, guarded);
    }
    let result = dispatch_canvas_op(app, pending, action, args, target, wait, source).await;
    enrich_not_found(app, action, args, result)
}

async fn canvas_ops_handler(
    State(state): State<AgentApiState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<CanvasOpsBody>,
) -> Response<Body> {
    if !guard::check_auth(&headers, &query, &state.auth) {
        return guard::unauthorized_response();
    }
    let action: &'static str = match find_action(body.action.as_str()) {
        Some(e) => e.name, // &'static str，可直接传给 dispatch_canvas_op
        None => {
            return Json(json!({
                "requestId": body.request_id,
                "ok": false,
                "error": format!(
                    "WC_CANVAS_UNKNOWN_ACTION: 未知动作 {:?}（合法动作见 /openapi.json 的 x-webcraft-actions）",
                    body.action
                )
            }))
            .into_response();
        }
    };
    let args = body.args.unwrap_or(Value::Null);
    let wait = body.wait_secs.unwrap_or(DEFAULT_WAIT_SECS);
    match route_canvas_op(
        &state.app,
        &state.pending,
        action,
        &args,
        body.target,
        wait,
        "http",
    )
    .await
    {
        Ok(data) => Json(json!({
            "requestId": body.request_id,
            "ok": true,
            "data": data
        }))
        .into_response(),
        Err(e) => Json(json!({
            "requestId": body.request_id,
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

/// Build the MCP `tools/call` result for a successful canvas op.
///
/// `preview_screenshot` returns `data:image/png;base64,...` inside `data.image`.
/// Emitting that inside a single `type:"text"` block means a third-party vision
/// agent receives hundreds of kilobytes of base64 *text* and never actually sees
/// the pixels. MCP clients expect a dedicated `type:"image"` content block, so
/// split it out and keep only a compact textual summary beside it. A failed or
/// text-only screenshot falls through to the original text-only shape.
fn mcp_success_content(data: &Value) -> Value {
    let parsed = data
        .get("image")
        .and_then(|v| v.as_str())
        .and_then(|u| {
            let rest = u.strip_prefix("data:")?;
            let (mime, payload) = rest.split_once(";base64,")?;
            if payload.is_empty() || !mime.starts_with("image/") {
                return None;
            }
            Some((mime.to_string(), payload.to_string()))
        });
    match parsed {
        Some((mime, payload)) => {
            let mut summary = data.clone();
            if let Some(obj) = summary.as_object_mut() {
                obj.insert(
                    "image".to_string(),
                    json!("<image attached as a separate image content block>"),
                );
            }
            json!({
                "content": [
                    { "type": "image", "data": payload, "mimeType": mime },
                    { "type": "text", "text": serde_json::to_string_pretty(
                        &json!({ "ok": true, "data": summary })
                    ).unwrap_or_default() }
                ],
                "isError": false
            })
        }
        None => json!({
            "content": [{
                "type": "text",
                "text": serde_json::to_string_pretty(
                    &json!({ "ok": true, "data": data })
                ).unwrap_or_default()
            }],
            "isError": false
        }),
    }
}

async fn mcp_handler(
    State(state): State<AgentApiState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(rpc): Json<JsonRpcBody>,
) -> Response<Body> {
    if !guard::check_auth(&headers, &query, &state.auth) {
        return guard::unauthorized_response();
    }
    let id = rpc.id.clone();
    let params = rpc.params.clone().unwrap_or(Value::Null);
    let result = match rpc.method.as_str() {
        "initialize" => {
            // 回显客户端声明的协议版本（兼容性：多数客户端要求服务端回同样的版本）
            let pv = params.get("protocolVersion").cloned().unwrap_or(json!("2024-11-05"));
            json!({
                "protocolVersion": pv,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "agent-api", "version": env!("CARGO_PKG_VERSION") }
            })
        }
        "ping" => json!({}),
        "tools/list" => {
            let tools: Vec<Value> = CANVAS_OPS_ACTIONS
                .iter()
                .map(|e| {
                    // The real argument schema is compiled from ACTION_ARGS by
                    // build.rs; no hand-maintained parameter docs can drift.
                    let mut args_schema: Value = serde_json::from_str(e.args_schema)
                        .unwrap_or_else(|_| json!({ "type": "object" }));
                    if let Some(obj) = args_schema.as_object_mut() {
                        obj.insert(
                            "description".to_string(),
                            json!("动作入参；形状见 action_schema / openapi.json 的 x-action-schemas，与运行期闸门同源"),
                        );
                    }
                    // The description now comes from the capability registry
                    // (what the action actually does), not from a bare name.
                    // Guardrail class is advertised up front so an external
                    // agent knows it must pass confirm:true.
                    let guard = if e.destructive {
                        " [破坏性：需 args.confirm=true，执行前自动快照并写审计]"
                    } else {
                        ""
                    };
                    json!({
                        "name": e.name,
                        "description": format!("[{}] {} — {}{}", e.category, e.name, e.purpose, guard),
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "args": args_schema,
                                "target": {
                                    "type": "string",
                                    "description": "指定投递的编辑器窗口 label；省略则广播给当前加载了场景的窗口"
                                },
                                "waitSecs": {
                                    "type": "integer",
                                    "description": "等待前端应答的超时秒数（默认 30）"
                                }
                            },
                            "required": ["args"]
                        }
                    })
                })
                .collect();
            json!({ "tools": tools })
        }
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let entry = CANVAS_OPS_ACTIONS.iter().find(|e| e.name == name);
            match entry {
                None => {
                    return rpc_error(id, -32602, format!("未知工具：{name}")).into_response();
                }
                Some(e) => {
                    let arguments = params.get("arguments").cloned().unwrap_or(Value::Null);
                    let args = arguments.get("args").cloned().unwrap_or(Value::Null);
                    let target = arguments
                        .get("target")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let wait = arguments
                        .get("waitSecs")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(DEFAULT_WAIT_SECS);
                    match route_canvas_op(
                        &state.app,
                        &state.pending,
                        e.name,
                        &args,
                        target,
                        wait,
                        "mcp",
                    )
                    .await
                    {
                        Ok(data) => mcp_success_content(&data),
                        Err(er) => json!({
                            "content": [{ "type": "text", "text": er }],
                            "isError": true
                        }),
                    }
                }
            }
        }
        other => {
            return rpc_error(id, -32601, format!("方法不支持：{other}")).into_response();
        }
    };
    Json(json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    }))
    .into_response()
}

fn rpc_error(id: Option<Value>, code: i64, message: String) -> Json<Value> {
    Json(json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    }))
}

/// `GET /health`：只读元数据 + **当前的保护边界**。
///
/// 为什么要把保护边界写进响应：外部 Agent（和它们的宿主应用）需要知道
/// 「我现在要不要带 token」「这个端口到底靠什么防护」—— 契约里写一句
/// 「没配 token 就是不鉴权」会让人误以为端口是安全的；应由服务端如实声明。
async fn health_handler(State(state): State<AgentApiState>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "service": "agent-api",
        // 其他应用（desk-craft 等）也可能在 18755 上自称 service="agent-api"。
        // 外部 Agent 必须核对这两个身份字段，端口通 ≠ 连对了服务。
        "serviceName": "web-craft",
        "productName": "WebCraft",
        "version": env!("CARGO_PKG_VERSION"),
        // Read-only identity check: compare with agent-api/actions.json ->
        // contractDigest before trusting any file in that directory.
        "contractDigest": capabilities::CANVAS_OPS_CONTRACT_DIGEST,
        "actionCount": CANVAS_OPS_ACTIONS.len(),
        "port": state.policy.port,
        "baseUrl": format!("http://127.0.0.1:{}", state.policy.port),
        "endpointHint": "默认 18755 被占用时自动顺延 +1…+10，也可用 WEBCRAFT_AGENT_PORT 显式指定；工作目录 agent-api/project.json 的 endpoint.baseUrl 给出本进程实际地址。连接后必须核对 serviceName='web-craft' 且 contractDigest 与 actions.json 一致，否则说明连到了其他应用。",
        "authRequired": state.auth.auth_required(),
        "allowAnon": state.auth.allow_anon,
        "protection": guard::protection_summary(&state.auth, &state.policy),
        // 外部 Agent 进门第一件事是「我到底在哪个项目里」。三份内嵌契约是静态副本，
        // 不可能带运行时路径；这里从 SQLite 现读，动态给出完整绝对路径。
        "projectContext": project_context::health_project_context(&state.app),
        "projectContextFile": "agent-api/project.json",
        "projectContextHint": "每个工作目录的 agent-api/project.json 带 workDir / referenceDir（参考网站只读源）/ sceneFile / contractDir 的完整绝对路径；外部 Agent 一进目录先读它，不要猜项目根。绑定目录变更后 contract_sync 会重刷。",
        "endpoints": {
            "canvasOps": "POST /canvas-ops",
            "mcp": "POST /mcp",
            "openapi": "GET /openapi.json",
            "health": "GET /health",
        }
    }))
}

async fn openapi_handler() -> Response<Body> {
    let mut r = Response::new(Body::from(OPENAPI_JSON));
    *r.status_mut() = StatusCode::OK;
    r.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    r
}

/// 绑定 127.0.0.1 并启动 axum 服务（端口被占用时递增尝试 +10）。
async fn bind_and_serve(
    app: AppHandle,
    pending: Arc<PendingCanvasOps>,
    port: u16,
    auth: AuthConfig,
    extra_hosts: Vec<String>,
    licensing: Arc<LicensingService>,
) -> std::io::Result<()> {
    // 先绑定再构造 state：Host / Origin 校验要用**实际**监听端口
    // （端口被占用时会 +1…+10 递增；用配置端口校验会将合法请求全部误判）。
    let mut listener = None;
    let mut last_err = None;
    for p in port..=port + 10 {
        match tokio::net::TcpListener::bind(("127.0.0.1", p)).await {
            Ok(l) => {
                listener = Some((p, l));
                break;
            }
            Err(e) => {
                last_err = Some(e);
            }
        }
    }
    let (actual_port, listener) = match listener {
        Some(x) => x,
        None => {
            return Err(last_err.unwrap_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::AddrInUse, "bind 127.0.0.1 失败")
            }));
        }
    };

    // 绑定成功才上报：默认端口被其他应用占用时顺延后的真实端口要能写进
    // 工作目录的 agent-api/project.json，否则外部 Agent 只能猜测 18755 并可能连错服务。
    project_context::publish_agent_port(actual_port);
    let policy = SourcePolicy {
        port: actual_port,
        extra_hosts,
    };
    let state = AgentApiState {
        app,
        pending,
        auth: auth.clone(),
        policy: policy.clone(),
    };
    // 只给两个**写**端点挂来源边界中间件；/health 与 /openapi.json 是只读元数据，
    // 放行（探活、契约查阅不该被拦）。
    let router = Router::new()
        .route(
            "/canvas-ops",
            post(canvas_ops_handler)
                .route_layer(axum::middleware::from_fn_with_state(
                    licensing.clone(),
                    guard::pro_guard_middleware,
                ))
                .route_layer(axum::middleware::from_fn_with_state(
                    state.policy.clone(),
                    guard::source_guard_middleware,
                )),
        )
        .route(
            "/mcp",
            post(mcp_handler)
                .route_layer(axum::middleware::from_fn_with_state(
                    licensing.clone(),
                    guard::pro_guard_middleware,
                ))
                .route_layer(axum::middleware::from_fn_with_state(
                    state.policy.clone(),
                    guard::source_guard_middleware,
                )),
        )
        .route("/health", get(health_handler))
        .route("/openapi.json", get(openapi_handler))
        .with_state(state);

    tracing::info!(
        "[agent_api] 本地智能体端点已启动：http://127.0.0.1:{}/  （/canvas-ops · /mcp · /health · /openapi.json）",
        actual_port
    );
    for line in guard::protection_summary(&auth, &policy) {
        tracing::info!("[agent_api] 保护边界：{line}");
    }

    axum::serve(listener, router).await
}

/// 在 Tauri `setup` 里调用：起一个后台任务跑本地智能体端点。
/// 失败仅告警，不影响主程序。返回的任务句柄可忽略（随进程退出而结束）。
pub fn start_agent_api(
    app: AppHandle,
    pending: Arc<PendingCanvasOps>,
    port: u16,
    auth: AuthConfig,
    extra_hosts: Vec<String>,
    licensing: Arc<LicensingService>,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        if let Err(e) = bind_and_serve(app, pending, port, auth, extra_hosts, licensing).await {
            tracing::warn!("[agent_api] 启动失败（不影响主程序）：{e}");
        }
    })
}

/// 把 Agent API 契约落进「导入项目」的根目录，供外部 AI Agent 在反推 /
/// 优化该项目时直接识别接口（用户诉求：导入即顺带放置 action 契约）。
///
/// 写位置 = 绑定返回的 `output_dir`（= 项目根，managed / adopted 同处）。
/// 落地内容是**轻量契约四联**：`actions.json`（动作词表，用户点名的 "action 点 json"）
/// + `openapi.json`（端点文档）+ `README.md`（调用说明）+ `component-brief.json`
/// （冷启动组件能力摘要）。**不**写 2MB 的 `component-api.json` 与 600KB 的
/// `COMPONENT_API.md`（那是人类/全量机器契约，留给仓库根）。
///
/// 该子目录（`agent-api/`）是工具托管的元数据，**不触碰用户源码**；
/// adopted 只读语义下同样允许（与 `manifest_only` 写策略同族：工具自管理目录）。
///
/// **best-effort**：任何失败仅告警、绝不影响绑定 / 反推主流程。
/// 根目录入口文件名：第三方 AI 客户端（Cursor / Claude Code / Codex 等）落到工作目录
/// 后**必然先读**的引导文件。agent-api/ 中的契约再完整，也需要入口引导。
pub const AGENTS_ENTRY_FILE: &str = "AGENTS.md";

/// 根目录 AGENTS.md 的内容模板。只做**指路**与**硬规则**浓缩，细节一律指向
/// agent-api/project.json（目录上下文）与 agent-api/README.md（调用契约）——
/// 单一事实源在契约侧，这里重复展开必然漂移。
const AGENTS_ENTRY_CONTENT: &str = r#"# AGENTS.md — 第三方 AI 助手入口（WebCraft 托管建站项目）

本目录是 WebCraft（网站编辑器）托管的建站项目：`scene.json` 是页面结构的唯一事实源，
生成的站点产物（dist / src）是衍生物，不直接手改。

## 进目录第一件事

1. 读 `agent-api/project.json` — 目录上下文：workDir / referenceDir（参考网站，只读源）/
   sceneFile / contractDir 绝对路径、场景清单、站点性质（siteMode 三件套）、建站工作流（howToUse）。
2. 读 `agent-api/README.md` — 调用契约：HTTP 端点与请求形态、动作词表（`actions.json`）、
   各动作参数口径、闸门规则、组件事件/数据能力普查。

## 标准工作流（九步；详细口径见 project.json 的 howToUse）

① 分析参考站（可选：reverse_inspect / reverse_from_dir）→ ② 划视图 view_add →
③ 定画布 canvas_set → ④ 建图层 layer_add → ⑤ 装配组件 component_add（先 component_catalog
查询组件目录、component_schema 查询配置键）→ ⑥ 数据接入 datasource_add + api_set（静态站跳过）→
⑦ 事件 event_definition_add 先定义、event_bind 再绑定 → ⑧ 验证 preview_open + preview_dom →
⑨ 发布 site_deploy_check → site_deploy

## 硬性规则（由服务端闸门强制执行）

- 事件先定义、再绑定：`event_definition_add` 定义 → `event_bind` 带 definitionId 绑定；
  内联绑定会被回包警告。
- 组件配置键不得虚构：写前必查 `component_schema`；不在 schema 的键会被丢弃并回执 droppedKeys。
- `state` 触发源未实现，绑定/定义会被拒绝；数据触发（data/threshold）仅限动态站。
- 装配/复刻后运行 `scene_inspect`：`viewIntegrity` 有发现时按其指引修正（view_add /
  component_reparent / reverse_remap）。
- 不直接修改 `agent-api/` 与 `.webcraft/` 内的工具托管文件；契约过期运行 `contract_sync` 刷新。
"#;

/// 把根目录 AGENTS.md 入口写入 `output_dir`。best-effort：失败仅告警。
/// 幂等覆盖——每次契约刷新都重写，保证引导内容与当前契约版本同步。
fn write_agents_entry(output_dir: &Path) {
    let target = output_dir.join(AGENTS_ENTRY_FILE);
    match fs::write(&target, AGENTS_ENTRY_CONTENT) {
        Ok(()) => tracing::info!("[agent_api] 已写入根目录入口 {:?}", target),
        Err(e) => tracing::warn!("[agent_api] 写根目录入口 {:?} 失败（已跳过）：{}", target, e),
    }
}

pub fn write_agent_api_contract(output_dir: &Path) {
    let dir = output_dir.join("agent-api");
    if let Err(e) = fs::create_dir_all(&dir) {
        tracing::warn!("[agent_api] 创建契约目录 {:?} 失败（已跳过）：{}", dir, e);
        return;
    }
    // 根目录入口（AGENTS.md）与契约同轮刷新：它是指路文件，内容浓缩自契约，
    // 必须与契约版本保持同步。
    write_agents_entry(output_dir);
    let files: [(&str, &str); 4] = [
        ("actions.json", CONTRACT_ACTIONS),
        ("openapi.json", OPENAPI_JSON),
        ("README.md", CONTRACT_README),
        ("component-brief.json", CONTRACT_COMPONENT_BRIEF),
    ];
    for (name, content) in files {
        let target = dir.join(name);
        match fs::write(&target, content) {
            Ok(()) => tracing::info!("[agent_api] 已将 Agent API 契约写入 {:?}", target),
            Err(e) => tracing::warn!("[agent_api] 写契约文件 {:?} 失败（已跳过）：{}", target, e),
        }
    }
}

/// Tauri 命令包装：把 Agent API 契约落进指定目录。供复刻工作台「设置输出目录」时调用，
/// 让外部本地 AI 客户端（Cursor / Claude Desktop 等）进入输出目录即可调用本服务，
/// 并理解生成代码与编辑器面板的映射关系。
///
/// 返回 `Result<(), String>`：目录创建失败（权限 / 路径非法 / 磁盘问题）时回 `Err`，
/// 让前端能如实显示「未写入 + 重设目录可重试」，而不是假成功。逐文件写入仍 best-effort
/// （个别文件失败仅服务端告警），不影响主流程。
#[tauri::command]
pub fn write_agent_api_contract_command(
    output_dir: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    let trimmed = output_dir.trim();
    if trimmed.is_empty() {
        return Err("输出目录为空，未写入 Agent API 契约".into());
    }
    let dir = Path::new(trimmed).join("agent-api");
    if let Err(e) = fs::create_dir_all(&dir) {
        return Err(format!("创建契约目录 {:?} 失败：{e}", dir));
    }
    // 目录可建，复用核心落盘（逐文件 best-effort，失败仅告警）
    write_agent_api_contract(Path::new(trimmed));
    // 三份内嵌契约是**静态副本**，不带任何运行时路径。这一份从 SQLite 现读，
    // 带上 workDir / referenceDir / sceneFile 的完整绝对路径 —— 外部 Agent 靠它定位项目。
    project_context::write_project_context(Some(db.inner().as_ref()), Path::new(trimmed))
        .map_err(|e| format!("Agent API 项目目录上下文未落盘：{e}"))?;
    // 对外命令必须诚实：目录创建成功 ≠ 契约文件都落盘。内部调用可以
    // best-effort，但前端会据此显示「✓ 已写入」，缺少任一文件即为假成功。
    // 这里读回校验，让 `writeAgentApiContract()` 能抛出真实失败并触发橙字重试提示。
    for name in [
        "actions.json",
        "openapi.json",
        "README.md",
        "component-brief.json",
        project_context::PROJECT_CONTEXT_FILE,
    ] {
        let target = dir.join(name);
        let meta = fs::metadata(&target)
            .map_err(|e| format!("Agent API 契约 {} 未落盘：{e}", name))?;
        if meta.len() == 0 {
            return Err(format!(
                "Agent API 契约 {} 是空文件：{:?}（重新设置输出目录即可重试）",
                name, target
            ));
        }
    }
    Ok(())
}

/// Tauri 命令：把「参考项目（只读源）」显式绑定到工作目录。
///
/// 写 `{outputDir}/.webcraft/reverse/source.json` —— 这是**根级绑定文件**，不是
/// 某个反推作业的 source.json。历史作业扫描用 `is_dir()` 过滤，不会把它误当作业；
/// 读取由 `project_context::bound_reference_of()` 负责，优先级高于任何历史作业。
///
/// 写完立即重刷 `agent-api/project.json`，保证外部 Agent 读到的 `referenceDir`
/// 带 `referenceDirConfidence=explicit`。`reference_dir` 本身只读，本命令绝不写它。
#[tauri::command]
pub fn write_reference_binding_command(
    output_dir: String,
    reference_dir: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    let out = output_dir.trim();
    let reference = reference_dir.trim();
    if out.is_empty() {
        return Err("输出目录为空，未写入参考项目绑定".into());
    }
    if reference.is_empty() {
        return Err("参考项目目录为空，未写入绑定".into());
    }
    let reverse_dir = Path::new(out).join(".webcraft").join("reverse");
    fs::create_dir_all(&reverse_dir)
        .map_err(|e| format!("创建 {:?} 失败：{e}", reverse_dir))?;
    let target = reverse_dir.join("source.json");
    let bound_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let payload = json!({
        "schema": "web-craft/reference-binding@1",
        "kind": "bound-reference",
        "referenceDir": reference,
        "outputDir": out,
        "readOnly": true,
        "boundAtUnix": bound_at,
    });
    let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    fs::write(&target, text).map_err(|e| format!("写 {:?} 失败：{e}", target))?;
    // 读回校验：写成功 ≠ 内容完整。前端据本命令的 Ok 显示「已绑定」，不能假成功。
    let reread: Value = fs::read_to_string(&target)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .ok_or_else(|| format!("参考项目绑定读回失败：{:?}", target))?;
    if reread.get("referenceDir").and_then(Value::as_str) != Some(reference) {
        return Err(format!("参考项目绑定落盘内容与输入不一致：{:?}", target));
    }
    // 绑定是 project.json 的真源之一：写完必须重刷，否则外部 Agent 读到的还是旧值。
    project_context::write_project_context(Some(db.inner().as_ref()), Path::new(out))
        .map_err(|e| format!("Agent API 项目目录上下文未落盘：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod mcp_content_tests {
    use super::*;

    #[test]
    fn screenshot_becomes_image_content_not_base64_text() {
        let data = json!({
            "image": "data:image/png;base64,AAAA",
            "source": "preview_screenshot",
            "fallback": false
        });
        let out = mcp_success_content(&data);
        let content = out["content"].as_array().expect("content array");
        assert_eq!(content.len(), 2);
        assert_eq!(content[0]["type"], "image");
        assert_eq!(content[0]["data"], "AAAA");
        assert_eq!(content[0]["mimeType"], "image/png");
        // the text block must not repeat the base64 payload
        let text = content[1]["text"].as_str().unwrap_or_default();
        assert!(!text.contains("base64,AAAA"));
        assert!(text.contains("preview_screenshot"));
        assert_eq!(out["isError"], false);
    }

    #[test]
    fn fallback_and_non_image_data_stay_text_only() {
        let cases = vec![
            json!({ "fallback": true, "captureError": "no preview window", "structured": {} }),
            json!({ "image": "not-a-data-url" }),
            json!({ "image": "data:text/plain;base64,AAAA" }),
            json!({ "image": "data:image/png;base64," }),
        ];
        for data in cases {
            let out = mcp_success_content(&data);
            let content = out["content"].as_array().expect("content array");
            assert_eq!(content.len(), 1, "data={data}");
            assert_eq!(content[0]["type"], "text", "data={data}");
        }
    }

    /// 根目录入口：写契约时必须同轮产出 AGENTS.md，内容带指路锚点与硬性规则。
    /// 幂等：目录里已有旧文件也被覆盖。
    #[test]
    fn contract_write_emits_root_agents_entry() {
        let tmp = std::env::temp_dir().join(format!("wc_agents_entry_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).expect("tmp dir");
        // 预置一个旧入口，验证幂等覆盖
        std::fs::write(tmp.join(AGENTS_ENTRY_FILE), "stale").expect("stale entry");

        write_agent_api_contract(&tmp);

        let entry = tmp.join(AGENTS_ENTRY_FILE);
        let text = std::fs::read_to_string(&entry).expect("AGENTS.md written at workDir root");
        assert!(!text.contains("stale"), "旧入口应被覆盖");
        // 指路锚点：两个契约文件都必须被点到
        assert!(text.contains("agent-api/project.json"), "必须指向目录上下文");
        assert!(text.contains("agent-api/README.md"), "必须指向调用契约");
        // 硬性规则浓缩：定义先行 / 配置键不虚构 / siteMode / viewIntegrity / contract_sync
        assert!(text.contains("event_definition_add"));
        assert!(text.contains("component_schema"));
        assert!(text.contains("siteMode"));
        assert!(text.contains("viewIntegrity"));
        assert!(text.contains("contract_sync"));
        // agent-api/ 目录本体仍是 5 份契约文件，AGENTS.md 不落在里面
        let api_dir = std::fs::read_dir(tmp.join("agent-api")).expect("agent-api dir");
        let names: Vec<String> = api_dir
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert!(!names.iter().any(|n| n == "AGENTS.md"), "入口在根目录，不进 agent-api/");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
