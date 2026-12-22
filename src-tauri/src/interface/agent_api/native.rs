//! Rust-native control plane for the Agent API (architecture Phase 3).
//!
//! Why this module exists: `CanvasOpsHost` only lives inside `/editor`. Every
//! other action therefore times out when no editor window happens to be open,
//! including `scene_open` — the very action that is supposed to open one. An
//! external agent standing outside the app had no way to bootstrap itself and
//! no way to read anything about the site before that.
//!
//! These actions are answered entirely in Rust and need no frontend host:
//!   - `capabilities`  – full self-description of the control plane
//!   - `scene_read`    – read the persisted source of truth (SQLite + workdir)
//!   - `stage_editor`  – ask the main window to open a scene (ReverseStagingHost
//!                       is mounted on AppLayout, i.e. on every main-window route)
//!
//! `stage_editor` reuses the app's existing staging event/ack line; it does not
//! add a second loading path. The ack means "accepted", not "host ready" — the
//! caller confirms readiness with `overview`, exactly like the in-app reverse
//! studio does.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Listener, Manager};
use tokio::sync::oneshot;

use crate::core::types::PersistedScene;
use crate::infra::storage::database::Database;
use crate::infra::storage::scene_repo::SceneRepo;
use crate::interface::commands::active_framework::read_active_framework_from;

use super::capabilities::{CANVAS_OPS_ACTIONS, CANVAS_OPS_CONTRACT_DIGEST};

const STAGE_EVENT: &str = "reverse-studio:stage-editor";
const STAGE_ACK_EVENT: &str = "reverse-studio:stage-ack";
// Phase 6: same emit/ack line, different job — build the preview artefact and
// open the preview-* window that capture_preview_window() looks for.
const PREVIEW_OPEN_EVENT: &str = "reverse-studio:preview-open";
const PREVIEW_OPEN_ACK_EVENT: &str = "reverse-studio:preview-ack";

fn native_request_id() -> String {
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("wc-native-{n:x}-{}", std::process::id())
}

/// Parse one persisted JSON-string column. A malformed cell is reported, never
/// silently turned into an empty object — an external agent must be able to
/// tell "no data" from "data I could not read".
fn json_or_null(raw: &Option<String>, field: &str, unparsed: &mut Vec<String>) -> Value {
    match raw {
        Some(s) if !s.trim().is_empty() => match serde_json::from_str::<Value>(s) {
            Ok(v) => v,
            Err(e) => {
                unparsed.push(format!("{field}: {e}"));
                Value::Null
            }
        },
        _ => Value::Null,
    }
}

fn as_array(v: &Value) -> &[Value] {
    v.as_array().map(|a| a.as_slice()).unwrap_or(&[])
}

fn count(v: &Value) -> usize {
    v.as_array().map(|a| a.len()).unwrap_or(0)
}

/// Full capability table, compiled from the TS registry by build.rs.
pub fn capabilities_snapshot() -> Value {
    let actions: Vec<Value> = CANVAS_OPS_ACTIONS
        .iter()
        .map(|e| {
            let schema: Value =
                serde_json::from_str(e.args_schema).unwrap_or_else(|_| json!({ "type": "object" }));
            json!({
                "action": e.name,
                "category": e.category,
                "purpose": e.purpose,
                "sideEffect": e.side_effect,
                "executor": e.executor,
                "planForbidden": e.plan_forbidden,
                "sceneWrite": e.scene_write,
                "destructive": e.destructive,
                "confirmRequired": e.confirm_required,
                "argsHint": e.args_hint,
                "argsSchema": schema,
            })
        })
        .collect();
    json!({
        "source": "src/canvasops/capabilities.ts -> agent-api/actions.json -> build.rs",
        "count": actions.len(),
        "actions": actions,
        "note": "executor=rust 的动作无需编辑器窗口；frontend/orchestrated 需要 /editor 已打开。destructive=true 的两条入口均需确认（外部入口 args.confirm=true，内置入口权限卡），且均写入同一份 audit.jsonl。反推主线：reverse_from_dir / reverse_remap 产出磁盘草稿（不建场景、不落库，DB WRITE RULE）→ reverse_inspect 读取 draft + fidelity（结构化 needs-review）+ ruleStale；草稿装配二选一：reverse_apply 直接落库为可编辑场景（推荐优先执行），或全程使用 canvas_ops 按源码事实直接搭建站点。plan_apply 不是反推草稿的装配入口。",
        "contract": {
            "expectedActionCount": actions.len(),
            "workdirFiles": ["actions.json", "openapi.json", "README.md", "component-brief.json", "project.json"],
            "syncAction": "contract_sync {dir?} 或 contract_sync {sceneId?}",
            "note": "工作目录的 agent-api/ 仅在绑定目录时写入一次，可能停留在旧版本；请先执行 contract_sync 再读文档，或直接以本响应为准。其中 project.json 是**运行时动态生成**的目录上下文（非编译期内嵌），包含 workDir / referenceDir / sceneFile / contractDir 的完整绝对路径 —— 外部 Agent 进入目录后应首先读取它定位项目，不要猜测路径。本 capabilities 响应与 GET /health 亦动态携带 projectContext，冷启动无需先寻找目录。contract_sync 还会在工作目录根刷新 AGENTS.md 入口引导（路径指引 + 硬性规则摘要），第三方 AI 客户端进入项目根时应先读取它。",
        },
        "workflow": [
            "1 capabilities —— 获取全部动作、参数 schema 与护栏标记，并直接返回 projectContext（workDir / referenceDir / sceneFile 完整绝对路径）",
            "2 contract_sync —— 将最新契约写入工作目录 agent-api/，同时刷新 project.json 目录上下文",
            "3 memory_read {latestOnly:true} —— 读取 {workDir}/agent-memory/ 中上一次的推进记忆，在前次进度基础上继续，而非重新开始",
            "4 scene_read {detail:'list'} —— 获取 sceneId（无需编辑器窗口）",
            "5 stage_editor {sceneId} —— 启动场景编辑器 host",
            "6 design_guide —— 【必读，全站复刻方法论】响应 workflow 为七阶段流程：①绑定+记忆 ②分析参考项目 ③规划视图清单 ④确定画布 ⑤组件组合与布局（结构期，不做联动）⑥联动与跳转（结构完成后才开始）⑦验收与修正回路（用户反馈→定位→调整）。另含画布规则（全站宽度统一 1440、高度按内容自适应、footer 置底收尾）、视图推导方法、组件组合模式/图层组织、review 反馈映射表。不按阶段执行 = 盲目复刻，效果不可预期",
            "6b 【阶段②铁律：先读源码全貌，IR 仅作骨架】直接读取 projectContext.referenceDir 源码目录——路由文件、数据模块（如 src/lib/projects.ts 的业务数据/外链）、组件模板，取得页面清单与业务目标链接。referenceDir 是源码根=全貌真源；site.ir.json / source.json 中 localPath、deployRoot 指向的 .svelte-kit/cloudflare 等构建产物仅用于起服务采集，不是参考项目本身，不得当作源码阅读。IR 仅是采集到的 DOM 骨架采样（补充实测坐标/尺寸/主题），不含源码中的业务数据模块，绝不能当作全貌——仅读 IR 会遗漏整站内容与引导购买类链接",
            "7 scene_inspect —— 实时整站全貌：所有视图 + 全字段组件/图层/事件 + digest",
            "8 reverse_inspect {jobId, detail:'full'} —— 读取参考项目反推产物；viewPlan 给出视图规划草案（slug/name/path/来源），每信息块的 provenance.sourceRect 是布局实测尺寸（不要目测估算）；fidelity 是结构化保真度账本（needsReview 逐条带 code/severity、droppedKeys、styleless 证据、ruleVersion），ruleStale.stale=true 表示旧规则产物——按 howToRefresh 先执行 reverse_remap {jobId, forceRuleRemap:true}，不要将旧 needs-review 当作当前能力限制",
            "9 装配草稿二选一：① reverse_apply {jobId} 直接落库为可编辑场景（推荐先建立基础场景，响应 ok:false 时阅读 howToContinue）；② 按 viewPlan 用 view_add 建视图（建前先 checkpoint_save：view_add 会清空 undo 栈），逐个 view_switch + canvas_set 确定画布（宽统一/高按内容/背景色取自 reverse_inspect.backgrounds）。选择②时开工前先执行第 10 步的 reset——旧场景残留必须在装配组件前清除",
            "10 scene_reset 的时机由装配路径决定：路径②（旧场景手工搭建）必须在第 9 步②开工前先 reset（先清理后搭建，README 九步版第 7 步即此顺序）——残留旧视图会进入 preview.html 的 hash 合并页，污染像素对照；路径①（reverse_apply 直接落库的新场景）在装配后清理残留。用法 scene_reset {keepViewIds:[...],confirm:true} 清除不符合的残留视图；全新搭建不传 keepViewIds（路径①可先 overview 核对再决定是否 reset）",
            "11 canvas_get —— 布局前的首个动作：读取全字段语义 / 四类背景配方 / 编辑区与预览发布的宽高口径；width 决定所有组件的坐标基准，不要在组件装配完成后再修改",
            "12 结构完成后 preview_open + preview_screenshot 逐视图像素对照 → 交付用户 → 按 design_guide.review.map 定位并进入修正循环；每阶段完成后用 memory_write 记录进度（自行撰写，平台不代写）。preview_open 响应的 activeFramework 是本次生成实际采用的模板（= 场景锁定模板，仅作核对）：模板（react/vue/angular/svelte 四选一，新建时锁定；static-html 是存量兼容项，不再对用户开放）产物按 {workDir}/{framework}/ 隔离共存，联动只修改本次生成对应的那一个目录，其余模板目录本轮未改动，不应一并修改",
        ],
    })
}

fn scene_summary(scene: &crate::core::types::PersistedScene) -> Value {
    let views = json_or_null(&scene.views, "views", &mut Vec::new());
    let views_slice = as_array(&views);
    let component_count: usize = views_slice
        .iter()
        .map(|v| count(v.get("components").unwrap_or(&Value::Null)))
        .sum();
    let metadata: Value = serde_json::from_str(&scene.metadata).unwrap_or(Value::Null);
    let workdir = metadata
        .get("localWorkDir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    json!({
        "id": scene.id,
        "name": scene.name,
        "status": scene.status,
        "updatedAt": scene.updated_at,
        "createdAt": scene.created_at,
        "activeViewId": scene.active_view_id,
        "viewCount": views_slice.len(),
        "componentCount": component_count,
        "workDir": workdir,
    })
}

/// Read the persisted source of truth without an editor window.
///
/// `detail=list` (default, no sceneId) → every scene's identity and rough size.
/// `detail=summary|full` with `sceneId` → views, layers, components, events,
/// canvas config, theme, API config and data sources. `full` includes each
/// component's config; `summary` only its identity, geometry and lock state.
pub fn scene_read(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let detail = args
        .get("detail")
        .and_then(|v| v.as_str())
        .unwrap_or(if scene_id.is_empty() { "list" } else { "summary" })
        .to_string();

    if scene_id.is_empty() {
        let all = SceneRepo::get_all(&db).map_err(|e| format!("WC_DB_READ: {e}"))?;
        let scenes: Vec<Value> = all.iter().map(scene_summary).collect();
        return Ok(json!({
            "source": "sqlite（每个 scene 的 workDir 字段给出其磁盘投影根；未绑定工作目录时为空串。完整绝对路径见工作目录 agent-api/project.json 或 GET /health 的 projectContext）",
            "detail": "list",
            "sceneCount": scenes.len(),
            "scenes": scenes,
            "hint": "带 sceneId 与 detail=summary|full 读取单场景全貌；执行修改前先调用 stage_editor 启动编辑器。",
        }));
    }

    let scene = SceneRepo::get_by_id(&db, &scene_id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: 不存在 id={scene_id} 的场景（先用 detail=list 查看列表）"))?;

    let mut unparsed: Vec<String> = Vec::new();
    let views = json_or_null(&scene.views, "views", &mut unparsed);
    let full = detail == "full";

    let view_out: Vec<Value> = as_array(&views)
        .iter()
        .map(|v| {
            let components = v.get("components").unwrap_or(&Value::Null);
            let comp_out: Vec<Value> = as_array(components)
                .iter()
                .map(|c| {
                    let base = json!({
                        "id": c.get("id").and_then(|x| x.as_str()).unwrap_or(""),
                        "type": c.get("type").and_then(|x| x.as_str()).unwrap_or(""),
                        "name": c.get("name").and_then(|x| x.as_str()).unwrap_or(""),
                        "transform": c.get("transform").cloned().unwrap_or(Value::Null),
                        "layerId": c.get("layerId").and_then(|x| x.as_str()).unwrap_or(""),
                        "zIndex": c.get("zIndex").cloned().unwrap_or(Value::Null),
                        "locked": c.get("locked").and_then(|x| x.as_bool()).unwrap_or(false),
                        "visible": c.get("visible").and_then(|x| x.as_bool()).unwrap_or(true),
                        "parentId": c.get("parentId").cloned().unwrap_or(Value::Null),
                        "children": c.get("children").cloned().unwrap_or(Value::Null),
                        "styleKeys": c.get("style").and_then(|x| x.as_object()).map(|m| m.len()).unwrap_or(0),
                        "eventCount": count(c.get("events").unwrap_or(&Value::Null)),
                        "bindingCount": count(c.get("bindings").unwrap_or(&Value::Null)),
                    });
                    if !full {
                        return base;
                    }
                    let mut obj = base.as_object().cloned().unwrap_or_default();
                    obj.insert("config".to_string(), c.get("config").cloned().unwrap_or(Value::Null));
                    obj.insert("style".to_string(), c.get("style").cloned().unwrap_or(Value::Null));
                    obj.insert("events".to_string(), c.get("events").cloned().unwrap_or(Value::Null));
                    obj.insert("bindings".to_string(), c.get("bindings").cloned().unwrap_or(Value::Null));
                    Value::Object(obj)
                })
                .collect();
            json!({
                "id": v.get("id").and_then(|x| x.as_str()).unwrap_or(""),
                "name": v.get("name").and_then(|x| x.as_str()).unwrap_or(""),
                "path": v.get("path").cloned().unwrap_or(Value::Null),
                "componentCount": comp_out.len(),
                "layerCount": count(v.get("layers").unwrap_or(&Value::Null)),
                "eventBindingCount": count(v.get("eventBindings").unwrap_or(&Value::Null)),
                "layers": v.get("layers").cloned().unwrap_or(Value::Null),
                "eventBindings": v.get("eventBindings").cloned().unwrap_or(Value::Null),
                "canvasConfig": v.get("canvasConfig").cloned().unwrap_or(Value::Null),
                "components": comp_out,
            })
        })
        .collect();

    // 此前此处是字面量 "{workDir}/..."，占位符从未替换 —— 外部 Agent 会误以为
    // 真有一个名为 {workDir} 的目录。已改为从场景元数据实时读取的绝对路径。
    let wd = scene_workdir(&scene);
    let source = if wd.is_empty() {
        "sqlite（该场景未绑定工作目录，无磁盘投影）".to_string()
    } else {
        format!("sqlite (workdir projection: {wd}/.webcraft/scene.json)")
    };

    // 站点性质三件套（与 project.json scenes[] 同一函数、同一口径）：Agent 冷启动
    // 读 scene_read 就知道这个站是静态还是动态，不必等编辑器在线再调 api_get。
    let (site_mode, effective_site_mode, site_mode_source) = super::project_context::summarize_site_mode(
        scene.api_config.as_deref(),
        scene.data_sources.as_deref(),
        scene.views.as_deref(),
        scene.global_components.as_deref(),
    );

    Ok(json!({
        "source": source,
        "detail": detail,
        "scene": scene_summary(&scene),
        "viewCount": view_out.len(),
        "views": view_out,
        "editorLayers": json_or_null(&scene.editor_layers, "editorLayers", &mut unparsed),
        "globalComponents": json_or_null(&scene.global_components, "globalComponents", &mut unparsed),
        "canvasConfig": json_or_null(&scene.canvas_config, "canvasConfig", &mut unparsed),
        "theme": json_or_null(&scene.theme, "theme", &mut unparsed),
        "apiConfig": json_or_null(&scene.api_config, "apiConfig", &mut unparsed),
        "dataSources": json_or_null(&scene.data_sources, "dataSources", &mut unparsed),
        "siteMode": site_mode,
        "effectiveSiteMode": effective_site_mode,
        "siteModeSource": site_mode_source,
        "unparsed": unparsed,
    }))
}

/// Ask the main window to open a scene, then wait for its staging ack.
///
/// Returns an error when the scene does not exist or no main window answered.
/// `ok=true` means "accepted"; host readiness is a separate fact (`overview`).
pub async fn stage_editor(app: &AppHandle, args: &Value, wait_secs: u64) -> Result<Value, String> {
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if scene_id.is_empty() {
        return Err("WC_STAGING_BAD_ARGS: stage_editor 需要 {sceneId}".to_string());
    }
    {
        let db = app
            .try_state::<Arc<Database>>()
            .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;
        let found = SceneRepo::get_by_id(&db, &scene_id)
            .map_err(|e| format!("WC_DB_READ: {e}"))?
            .is_some();
        if !found {
            return Err(format!(
                "WC_STAGING_SCENE_NOT_FOUND: 不存在 id={scene_id} 的场景（先用 scene_read detail=list 查看列表）"
            ));
        }
    }

    let request_id = native_request_id();
    let (tx, rx) = oneshot::channel::<Value>();
    let slot: Arc<Mutex<Option<oneshot::Sender<Value>>>> = Arc::new(Mutex::new(Some(tx)));
    let rid = request_id.clone();
    let slot_for_listener = slot.clone();
    let handler = app.listen(STAGE_ACK_EVENT, move |event| {
        let Ok(payload) = serde_json::from_str::<Value>(event.payload()) else {
            return;
        };
        if payload.get("requestId").and_then(|v| v.as_str()) != Some(rid.as_str()) {
            return;
        }
        if let Ok(mut guard) = slot_for_listener.lock() {
            if let Some(sender) = guard.take() {
                let _ = sender.send(payload);
            }
        }
    });

    let emit_result = app.emit(STAGE_EVENT, json!({ "requestId": request_id, "sceneId": scene_id }));
    if let Err(e) = emit_result {
        app.unlisten(handler);
        return Err(format!("WC_STAGING_EMIT: {e}"));
    }

    let wait = Duration::from_secs(wait_secs.max(1).min(120));
    let outcome = tokio::time::timeout(wait, rx).await;
    app.unlisten(handler);
    let ack = match outcome {
        Ok(Ok(v)) => v,
        _ => {
            return Err(format!(
                "WC_STAGING_NO_HOST: 主窗口未在 {}s 内应答 staging ack —— 主窗口可能未运行或未渲染 AppLayout。此动作不要求编辑器已打开，但要求应用主窗口在线。",
                wait.as_secs()
            ));
        }
    };

    let ok = ack.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    if !ok {
        return Err(format!(
            "WC_STAGING_REJECTED: {}",
            ack.get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("主窗口拒绝了 staging 请求")
        ));
    }
    Ok(json!({
        "staged": true,
        "sceneId": scene_id,
        "requestId": request_id,
        "note": "请求已受理（不代表 host 已就绪）。接下来调用 overview 确认 CanvasOpsHost 在线；也可再调 scene_read 校验持久化真源。",
    }))
}

/// Phase 6: generate the preview artefact and open the `preview-*` window that
/// `capture_preview_window()` requires. Codegen lives in TypeScript, so Rust
/// only schedules it over the main window's event line — exactly like
/// `stage_editor`. The ack carries the *real* window label returned by the
/// frontend, so an external agent can feed it straight to `preview_screenshot`.
pub async fn preview_open(app: &AppHandle, args: &Value, wait_secs: u64) -> Result<Value, String> {
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    // 场景存在性校验 + 顺带取 workDir，用于回包带上刚更新的活动模板标记。
    let mut scene_work_dir = String::new();
    let mut placeholder_views: Vec<Value> = Vec::new();
    if !scene_id.is_empty() {
        let db = app
            .try_state::<Arc<Database>>()
            .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;
        let scene = SceneRepo::get_by_id(&db, &scene_id)
            .map_err(|e| format!("WC_DB_READ: {e}"))?;
        match scene {
            Some(s) => {
                scene_work_dir = scene_workdir(&s);
                placeholder_views = placeholder_views_of(s.views.as_deref().unwrap_or("[]"));
            }
            None => {
                return Err(format!(
                    "WC_PREVIEW_SCENE_NOT_FOUND: 不存在 id={scene_id} 的场景（先用 scene_read detail=list 查看列表）"
                ));
            }
        }
    }

    let request_id = native_request_id();
    let (tx, rx) = oneshot::channel::<Value>();
    let slot: Arc<Mutex<Option<oneshot::Sender<Value>>>> = Arc::new(Mutex::new(Some(tx)));
    let rid = request_id.clone();
    let slot_for_listener = slot.clone();
    let handler = app.listen(PREVIEW_OPEN_ACK_EVENT, move |event| {
        let Ok(payload) = serde_json::from_str::<Value>(event.payload()) else {
            return;
        };
        if payload.get("requestId").and_then(|v| v.as_str()) != Some(rid.as_str()) {
            return;
        }
        if let Ok(mut guard) = slot_for_listener.lock() {
            if let Some(sender) = guard.take() {
                let _ = sender.send(payload);
            }
        }
    });

    // force：测试态强制清空 foreign 目录的显式授权（默认 false 保持写保护）。
    // 只在这里读一次、透传给前端 codegen；编辑器手点预览不经过本路径，永不带 force。
    let force = args.get("force").and_then(|v| v.as_bool()).unwrap_or(false);
    let payload = json!({
        "requestId": request_id,
        "sceneId": scene_id,
        "viewId": args.get("viewId").and_then(|v| v.as_str()).unwrap_or(""),
        "framework": args.get("framework").and_then(|v| v.as_str()).unwrap_or(""),
        "force": force,
    });
    if let Err(e) = app.emit(PREVIEW_OPEN_EVENT, payload) {
        app.unlisten(handler);
        return Err(format!("WC_PREVIEW_EMIT: {e}"));
    }

    let wait = Duration::from_secs(wait_secs.max(1).min(120));
    let outcome = tokio::time::timeout(wait, rx).await;
    app.unlisten(handler);
    let ack = match outcome {
        Ok(Ok(v)) => v,
        _ => {
            return Err(format!(
                "WC_PREVIEW_NO_HOST: 主窗口未在 {}s 内应答 preview ack —— 需要应用主窗口在线并渲染 AppLayout。",
                wait.as_secs()
            ));
        }
    };
    let ok = ack.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    if !ok {
        return Err(format!(
            "WC_PREVIEW_REJECTED: {}",
            ack.get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("主窗口生成预览产物失败")
        ));
    }
    // 活动模板标记在 previewScene 写盘成功后已原子更新，这里读回给第三方 Agent 做全局事实。
    let active_marker = if scene_work_dir.is_empty() {
        None
    } else {
        read_active_framework_from(&scene_work_dir)
    };
    let active_framework = active_marker
        .as_ref()
        .map(|m| json!(m.active_framework))
        .unwrap_or(Value::Null);
    let active_framework_detail = match &active_marker {
        Some(m) => json!({
            "framework": m.active_framework,
            "sceneId": m.scene_id,
            "chain": m.chain,
            "generation": m.generation,
            "updatedAt": m.updated_at,
        }),
        None => Value::Null,
    };
    Ok(json!({
        "opened": true,
        "sceneId": ack.get("sceneId").and_then(|v| v.as_str()).unwrap_or(&scene_id),
        "framework": ack.get("framework").and_then(|v| v.as_str()).unwrap_or(""),
        "activeFramework": active_framework,
        "activeFrameworkDetail": active_framework_detail,
        "forceApplied": force,
        "windowLabel": ack.get("windowLabel").and_then(|v| v.as_str()).unwrap_or(""),
        "previewUrl": ack.get("previewUrl").and_then(|v| v.as_str()).unwrap_or(""),
        "placeholderViews": placeholder_views,
        "placeholderHint": if placeholder_views.is_empty() { Value::Null } else {
            json!(format!(
                "本场景有 {} 个反推占位视图（对应源站页面未采集成功）：指向它们的链接可达但内容为空。请用 reverse_from_dir 以同一 jobId 续采补齐，或在编辑器中手工搭建这些页面。",
                placeholder_views.len()
            ))
        },
        "requestId": request_id,
        "note": "预览产物已生成并打开窗口；将 windowLabel 作为 preview_screenshot 的 target 传入即可截取发布产物的真实像素；framework 为本次实际采用的模板（= 场景锁定模板；仅存量未锁定场景才可能进入首次选择或兜底流程）。forceApplied=true 表示本次按请求强制清空了 foreign 模板目录（仅测试态），false 为常规写保护路径。",
        "reminder": "本次生成已更新 workdir 级活动模板标记 activeFramework（详见 activeFrameworkDetail，应等于场景锁定模板，仅作核对）。模板产物按 {workDir}/{framework}/ 隔离共存，联动只修改本次生成对应的那一个模板目录，其余模板目录本轮未改动，不应一并修改。",
    }))
}

/// 反推占位视图检测（闭环复查，2026-11-19）：
/// - 新草稿：materialize 为 skipped 页生成占位时写 `canvasConfig.metadata.placeholder=true` 显式标记；
/// - 旧草稿（标记落地前落库的场景）：回退按内容嗅探——恰好 1 个组件且序列化后含占位文案。
/// views 是 JSON 串存储且存在「数组 / JSON 串」双形态，消费前判型解析（既有口径）。
fn placeholder_views_of(views_json: &str) -> Vec<Value> {
    const PLACEHOLDER_TEXT: &str = "源站此页未能采集";
    let parsed: Value = match serde_json::from_str(views_json) {
        Ok(v) => v,
        Err(_) => return vec![],
    };
    let arr: Vec<Value> = match parsed {
        Value::Array(a) => a,
        Value::String(s) => match serde_json::from_str::<Value>(&s) {
            Ok(Value::Array(a)) => a,
            _ => return vec![],
        },
        _ => return vec![],
    };
    arr.into_iter()
        .filter_map(|v| {
            let explicit = v
                .get("canvasConfig")
                .and_then(|c| c.get("metadata"))
                .and_then(|m| m.get("placeholder"))
                .and_then(|b| b.as_bool())
                .unwrap_or(false);
            let legacy = {
                let comps = v.get("components").and_then(|c| c.as_array());
                comps
                    .map(|cs| {
                        cs.len() == 1
                            && serde_json::to_string(&cs[0])
                                .map(|s| s.contains(PLACEHOLDER_TEXT))
                                .unwrap_or(false)
                    })
                    .unwrap_or(false)
            };
            if !(explicit || legacy) {
                return None;
            }
            Some(json!({
                "viewId": v.get("id").and_then(|x| x.as_str()).unwrap_or(""),
                "name": v.get("name").and_then(|x| x.as_str()).unwrap_or(""),
            }))
        })
        .collect()
}

/// Phase 6 (P1-1): the frontend executor only sees the active view, while an
/// external agent usually picks ids from `scene_read detail=full` (all views).
/// When a component id is reported missing, look it up in the persisted source
/// of truth and append the view it actually lives in plus the exact remediation.
/// Pure read; the original error text is preserved verbatim as a prefix.
///
/// **P1-7**: 此前该解释只覆盖「组件」；视图 / 图层 / 数据源 / 事件 / 场景缺失时
/// 返回的仍是原始的 NOT_FOUND —— 而不同实体的补救路径**完全不同**（视图用
/// view_switch、图层需先切换视图、数据源需切换场景、场景用 scene_open）。给出
/// 错误路径比不给路径更糟：agent 会按错误提示执行一系列无关动作。
/// 因此按**动作**判定主语实体，再按该实体的真源位置查询。
pub fn explain_missing_entity(app: &AppHandle, action: &str, args: &Value, original: &str) -> String {
    let kind = match entity_kind_of(action) {
        Some(k) => k,
        None => return original.to_string(),
    };
    let id = match missing_id_of(kind, args) {
        Some(v) if !v.is_empty() => v,
        _ => return original.to_string(),
    };
    let db = match app.try_state::<Arc<Database>>() {
        Some(d) => d,
        None => return original.to_string(),
    };
    let scenes = match SceneRepo::get_all(&db) {
        Ok(v) => v,
        Err(_) => return original.to_string(),
    };

    for scene in &scenes {
        let mut unparsed: Vec<String> = Vec::new();
        let views = json_or_null(&scene.views, "views", &mut unparsed);

        // 场景级资产（场景本身、数据源）先判 —— 它们不属于任何视图，
        // 放进视图循环里会漏掉「这个场景一个视图都没有」的情况。
        match kind {
            EntityKind::Scene => {
                if scene.id == id {
                    return format!(
                        "{original}\n[scope] 场景 {id} 存在，但当前编辑器窗口打开的不是该场景。请调用 scene_open {{\"sceneId\":\"{id}\"}}；若编辑器尚未启动，先调用 stage_editor {{\"sceneId\":\"{id}\"}}。",
                        original = original, id = id,
                    );
                }
                continue;
            }
            EntityKind::DataSource => {
                let ds = json_or_null(&scene.data_sources, "dataSources", &mut unparsed);
                if as_array(&ds)
                    .iter()
                    .any(|d| d.get("id").and_then(|x| x.as_str()) == Some(id.as_str()))
                {
                    return format!(
                        "{original}\n[scope] 数据源 {id} 实际存在于场景「{sname}」({sid})，不在当前场景中。数据源是**场景级**资产：请先调用 scene_open {{\"sceneId\":\"{sid}\"}} 打开该场景；该场景的数据源清单通过 scene_read {{\"sceneId\":\"{sid}\",\"detail\":\"full\"}} 查看 dataSources。",
                        original = original, id = id, sname = scene.name.as_str(), sid = scene.id.as_str(),
                    );
                }
                continue;
            }
            _ => {}
        }

        let view_meta: Vec<(String, String)> = as_array(&views)
            .iter()
            .map(|v| {
                (
                    v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                    v.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                )
            })
            .collect();

        // 命中位置：(视图 id, 视图名) —— 视图本身没有视图维度，用空串占位。
        let mut hit: Option<(String, String)> = None;
        for (vi, v) in as_array(&views).iter().enumerate() {
            let (vid, vname) = view_meta
                .get(vi)
                .cloned()
                .unwrap_or((String::new(), String::new()));
            match kind {
                EntityKind::Component => {
                    if as_array(v.get("components").unwrap_or(&Value::Null))
                        .iter()
                        .any(|c| c.get("id").and_then(|x| x.as_str()) == Some(id.as_str()))
                    {
                        hit = Some((vid, vname));
                    }
                }
                EntityKind::View => {
                    if vid == id {
                        hit = Some((String::new(), String::new()));
                    }
                }
                EntityKind::Layer => {
                    if as_array(v.get("layers").unwrap_or(&Value::Null))
                        .iter()
                        .any(|l| l.get("id").and_then(|x| x.as_str()) == Some(id.as_str()))
                    {
                        hit = Some((vid, vname));
                    }
                }
                EntityKind::Event => {
                    if as_array(v.get("eventBindings").unwrap_or(&Value::Null))
                        .iter()
                        .any(|e| e.get("id").and_then(|x| x.as_str()) == Some(id.as_str()))
                    {
                        hit = Some((vid, vname));
                    }
                }
                EntityKind::DataSource | EntityKind::Scene => {}
            }
            if hit.is_some() {
                break;
            }
        }

        if let Some((vid, vname)) = hit {
            let sname = scene.name.as_str();
            let sid = scene.id.as_str();
            let active = scene.active_view_id.as_deref().unwrap_or("unknown");
            return match kind {
                EntityKind::Component => format!(
                    "{original}\n[scope] 组件 {id} 实际位于场景「{sname}」({sid}) 的视图「{vname}」({vid})，而当前活动视图是 {active}。请先调用 view_switch {{\"viewId\":\"{vid}\"}} 后重试；跨视图全貌通过 scene_read {{\"sceneId\":\"{sid}\",\"detail\":\"full\"}} 查看。",
                    original = original, id = id, sname = sname, sid = sid, vname = vname, vid = vid, active = active,
                ),
                EntityKind::View => format!(
                    "{original}\n[scope] 视图 {id} 实际存在于场景「{sname}」({sid})，不在当前活动视图里。请先调用 scene_open {{\"sceneId\":\"{sid}\"}} 打开该场景，再调用 view_switch {{\"viewId\":\"{id}\"}}；该场景的全貌通过 scene_read {{\"sceneId\":\"{sid}\",\"detail\":\"full\"}} 查看。",
                    original = original, id = id, sname = sname, sid = sid,
                ),
                EntityKind::Layer => format!(
                    "{original}\n[scope] 图层 {id} 实际位于场景「{sname}」({sid}) 的视图「{vname}」({vid})，而当前活动视图是 {active}。请先调用 view_switch {{\"viewId\":\"{vid}\"}} 后重试；该视图的图层清单通过 scene_read {{\"sceneId\":\"{sid}\",\"detail\":\"summary\"}} 查看 layers。",
                    original = original, id = id, sname = sname, sid = sid, vname = vname, vid = vid, active = active,
                ),
                EntityKind::Event => format!(
                    "{original}\n[scope] 事件绑定 {id} 实际位于场景「{sname}」({sid}) 的视图「{vname}」({vid})，而当前活动视图是 {active}。请先调用 view_switch {{\"viewId\":\"{vid}\"}} 后重试；该视图的绑定清单通过 scene_read {{\"sceneId\":\"{sid}\",\"detail\":\"summary\"}} 查看 eventBindings。",
                    original = original, id = id, sname = sname, sid = sid, vname = vname, vid = vid, active = active,
                ),
                EntityKind::DataSource | EntityKind::Scene => original.to_string(),
            };
        }
    }

    // 未命中：该 id 在持久化真源中也不存在 —— 按实体类型给出**该类型**的核对路径。
    format!(
        "{original}\n[scope] {hint}",
        original = original,
        hint = match kind {
            EntityKind::Component => "该组件 id 不存在于任何持久化视图（可能已被删除或尚未落库）；先用 scene_read {\"detail\":\"list\"} 获取 sceneId，再用 scene_read {sceneId,detail:\"full\"} 核对真源。",
            EntityKind::View => "该视图 id 不存在于任何持久化场景（可能已被删除或尚未落库）；先用 scene_read {\"detail\":\"list\"} 查看场景列表，再用 scene_read {sceneId,detail:\"full\"} 查看 views。",
            EntityKind::Layer => "该图层 id 不存在于任何持久化视图的 layers（可能已被删除或尚未落库）；先用 scene_read {\"detail\":\"list\"} 获取 sceneId，再用 scene_read {sceneId,detail:\"summary\"} 查看 views[].layers。",
            EntityKind::Event => "该事件绑定 id 不存在于任何持久化视图的 eventBindings（可能已被删除或尚未落库）；先用 scene_read {\"detail\":\"list\"} 获取 sceneId，再用 scene_read {sceneId,detail:\"summary\"} 查看 views[].eventBindings。",
            EntityKind::DataSource => "该数据源 id 不存在于任何持久化场景的 dataSources（可能已被删除或尚未落库）；先用 scene_read {\"detail\":\"list\"} 获取 sceneId，再用 scene_read {sceneId,detail:\"full\"} 查看 dataSources。",
            EntityKind::Scene => "该场景 id 不存在于库中（可能已被删除或从未落库）；先用 scene_read {\"detail\":\"list\"} 查看现有场景清单。",
        }
    )
}

/// 「找不到」的主语实体 —— **由动作决定，不由参数键决定**。
///
/// 注意：`id` 参数键被组件 / 数据源 / 事件三类共用（三类均读取 `id`），
/// 仅凭 args 无法区分缺失的是哪类实体。动作名是唯一可靠的判据。
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum EntityKind {
    Component,
    View,
    Layer,
    DataSource,
    Event,
    Scene,
}

pub(crate) fn entity_kind_of(action: &str) -> Option<EntityKind> {
    match action {
        "component_get" | "component_update" | "component_remove" | "component_duplicate"
        | "component_bind" | "component_unbind" | "component_style_set" | "component_align"
        | "component_config_set" | "component_field_set"
        | "layout_get" | "layout_set" => Some(EntityKind::Component),
        "view_switch" | "view_rename" | "view_set_path" | "view_remove" => Some(EntityKind::View),
        "layer_update" | "layer_move" | "layer_remove" => Some(EntityKind::Layer),
        "datasource_update" | "datasource_remove" => Some(EntityKind::DataSource),
        "event_update" | "event_unbind" => Some(EntityKind::Event),
        "scene_read" | "scene_open" | "preview_open" | "stage_editor" => Some(EntityKind::Scene),
        _ => None,
    }
}

/// 各实体的 id 参数键（视图/图层/场景各有专用键，其余一律 `id`）。
fn missing_id_of(kind: EntityKind, args: &Value) -> Option<String> {
    let keys: &[&str] = match kind {
        EntityKind::Component => &["id", "componentId", "sourceComponentId", "targetComponentId"],
        EntityKind::View => &["viewId"],
        EntityKind::Layer => &["layerId"],
        EntityKind::DataSource => &["id"],
        EntityKind::Event => &["id", "bindingId"],
        EntityKind::Scene => &["sceneId"],
    };
    keys.iter()
        .find_map(|k| args.get(*k).and_then(|v| v.as_str()))
        .map(|s| s.trim().to_string())
}


/// The bound `localWorkDir` of a scene (same metadata key as `scene_summary`).
fn scene_workdir(scene: &crate::core::types::PersistedScene) -> String {
    let metadata: Value = serde_json::from_str(&scene.metadata).unwrap_or(Value::Null);
    metadata
        .get("localWorkDir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string()
}

fn action_count_of(path: &Path) -> Option<usize> {
    let raw = std::fs::read_to_string(path).ok()?;
    let v: Value = serde_json::from_str(&raw).ok()?;
    v.get("actions")
        .and_then(|a| a.as_array())
        .map(|a| a.len())
        .or_else(|| v.as_array().map(|a| a.len()))
}

/// Phase 7: refresh the workdir contract from the binary's embedded copy.
///
/// The contract is only written when a directory is first bound, so a real
/// external agent entering an existing workdir otherwise reads an obsolete
/// action list (51 actions, wrong prerequisites, wrong `component_add` args).
/// This action makes the upgrade self-service and reports the before/after
/// action count so the caller can prove the refresh actually happened.
pub fn contract_sync(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let explicit = args
        .get("dir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let dir = if !explicit.is_empty() {
        explicit
    } else {
        let db = app
            .try_state::<Arc<Database>>()
            .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪，无法推断工作目录".to_string())?;
        let scenes = SceneRepo::get_all(&db).map_err(|e| format!("WC_DB_READ: {e}"))?;
        let picked = if !scene_id.is_empty() {
            scenes.iter().find(|s| s.id == scene_id)
        } else {
            scenes
                .iter()
                .filter(|s| !scene_workdir(s).is_empty())
                .max_by_key(|s| s.updated_at.clone())
        };
        let wd = picked.map(scene_workdir).unwrap_or_default();
        if wd.is_empty() {
            return Err(format!(
                "WC_CONTRACT_NO_DIR: 场景{}没有绑定 localWorkDir；请显式传 {{\"dir\":\"/abs/path\"}}",
                if scene_id.is_empty() {
                    "（未指定 sceneId）".to_string()
                } else {
                    format!(" {scene_id}")
                }
            ));
        }
        wd
    };

    let root = Path::new(&dir);
    if !root.is_dir() {
        return Err(format!(
            "WC_CONTRACT_BAD_DIR: 工作目录不存在或不可读：{dir}"
        ));
    }
    let manifest = root.join("agent-api").join("actions.json");
    let before = action_count_of(&manifest);
    super::write_agent_api_contract(root);
    // 目录上下文是运行时事实（不是内嵌静态副本），刷新契约时必须一起重刷：
    // 换绑工作目录 / 改参考网站目录之后，旧 project.json 会指向错路径。
    let db = app.try_state::<Arc<Database>>();
    let context_path = super::project_context::write_project_context(
        db.as_ref().map(|d| d.inner().as_ref()),
        root,
    );
    if let Err(e) = &context_path {
        tracing::warn!("[agent_api] 刷新项目目录上下文失败：{}", e);
    }
    let after = action_count_of(&manifest);
    let expected = CANVAS_OPS_ACTIONS.len();
    if after != Some(expected) {
        return Err(format!(
            "WC_CONTRACT_WRITE_FAILED: 刷新后 actions.json 动作数为 {after:?}，期望 {expected}；检查 {:?} 的写权限",
            manifest
        ));
    }
    Ok(json!({
        "dir": dir,
        "agentApiDir": manifest.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "files": ["actions.json", "openapi.json", "README.md", "project.json"],
        "projectContextFile": root.join("agent-api").join(super::project_context::PROJECT_CONTEXT_FILE).to_string_lossy().to_string(),
        "projectContextWritten": context_path.is_ok(),
        // 根目录入口（第三方 AI 客户端落到工作目录必然先读的引导文件），与契约同轮刷新
        "agentsEntryFile": root.join(super::AGENTS_ENTRY_FILE).to_string_lossy().to_string(),
        "agentsEntryWritten": root.join(super::AGENTS_ENTRY_FILE).is_file(),
        "beforeActionCount": before,
        "afterActionCount": after,
        "expectedActionCount": expected,
        "contractDigest": CANVAS_OPS_CONTRACT_DIGEST,
        "staleBefore": before != Some(expected),
        "synced": true,
        "note": "契约已从当前二进制内嵌副本刷新；工作目录中的旧动作数见 beforeActionCount。project.json 是本次从 SQLite 实时读取重刷的目录上下文（含 workDir / referenceDir / sceneFile / contractDir 完整绝对路径），外部 Agent 应读取它定位项目；projectContextWritten=false 表示目录信息未刷新成功，不得将旧文件视为当前事实。contractDigest 是当前二进制编译期认定的契约指纹，可与目录文件比对判断是否过期。frontend 动作仍需 stage_editor 启动编辑器 host。",
    }))
}

// ─── P0 场景生命周期（Rust-native，无需编辑器窗口） ────────────────────────

/// 生成类似前端 `createDefaultScene` 的空白持久化场景。
/// views 为空数组（前端 sceneStore init 时会自动建一个默认视图），
/// metadata 是空 JSON 对象（无 localWorkDir，无绑定站点），active_view_id 为 null。
fn build_default_scene(name: String, category_id: Option<String>) -> PersistedScene {
    let now = current_secs();
    let id = format!(
        "scene_{}_{}",
        now,
        rand_id_suffix()
    );
    PersistedScene {
        id,
        name,
        description: None,
        coordinate_system: "2d".to_string(),
        camera: "orthographic".to_string(),
        bounds: None,
        layers: "[]".to_string(),
        bindings: "[]".to_string(),
        variables: None,
        layout: "{}".to_string(),
        editor_components: None,
        editor_layers: None,
        canvas_config: None,
        global_components: None,
        views: Some("[]".to_string()),
        active_view_id: None,
        viewport_sync_rules: None,
        category_id,
        tags: "[]".to_string(),
        thumbnail: None,
        status: "draft".to_string(),
        published_at: None,
        metadata: "{}".to_string(),
        theme: None,
        api_config: None,
        data_sources: None,
        event_definitions: None,
        created_at: now,
        updated_at: now,
    }
}

fn current_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn rand_id_suffix() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let mut n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64;
    let mut s = String::with_capacity(6);
    for _ in 0..6 {
        let digit = (n % 36) as u8;
        let c = if digit < 10 {
            b'0' + digit
        } else {
            b'a' + digit - 10
        };
        s.push(c as char);
        n /= 36;
    }
    s
}

pub fn scene_create(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;

    let name = args
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "WC_SCENE_CREATE_BAD_ARGS: scene_create 必填 name（非空白字符串）".to_string())?;

    let category_id = args
        .get("categoryId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    // 站点性质在创建时声明（与编辑器「新建网站」对话框同口径）：
    // static=纯静态（数据内联，无需 baseUrl）；dynamic=依赖 API 取数（必须配 baseUrl）；
    // auto/不传 = 按组件内容自动判定（api_config 不落键，字节零变化）。
    let site_mode = args
        .get("siteMode")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let explicit_mode = match site_mode.as_deref() {
        None | Some("auto") => None,
        Some("static") | Some("dynamic") => site_mode.clone(),
        Some(other) => {
            return Err(format!(
                "WC_SCENE_CREATE_BAD_ARGS: siteMode 只接受 static/dynamic/auto，收到 {other:?}"
            ))
        }
    };

    let mut scene = build_default_scene(name.clone(), category_id.clone());
    if let Some(mode) = &explicit_mode {
        // 与前端 createDefaultApiConfig 同一缺省形状，仅 siteMode 显式落键
        scene.api_config = Some(
            json!({
                "baseUrl": "",
                "authEnabled": false,
                "defaultHeaders": {},
                "timeout": 10000,
                "siteMode": mode,
            })
            .to_string(),
        );
    }
    let id = scene.id.clone();

    SceneRepo::insert_new(&db, &scene)
        .map_err(|e| format!("WC_SCENE_CREATE_DB: {e}"))?;

    Ok(json!({
        "id": id,
        "name": name,
        "categoryId": category_id,
        "siteMode": explicit_mode.clone().unwrap_or_else(|| "auto".to_string()),
        "siteModeNote": match explicit_mode.as_deref() {
            Some("static") => "纯静态站：无需配置 baseUrl，事件中 callApi/数据触发对其无意义。",
            Some("dynamic") => "动态站：装配完成后请用 api_set {sceneId, api:{baseUrl:\"...\"}} 配置基地址（sceneId 即本场景 id；或在组件 apiUrl 中填写绝对地址）。配置无需编辑器窗口，写后编辑器若开着本场景会自动重载。",
            _ => "auto：按组件是否包含 API 数据源自动判定（api_get 会返回 effectiveSiteMode）。",
        },
        "createdAt": scene.created_at,
        "note": "空白场景已创建（views=[]，无默认视图）。下一步先调用 stage_editor 启动编辑器，再依次 view_add 创建首页视图、canvas_set 确定画布、装配组件。",
    }))
}

pub fn scene_rename(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;

    let id = args
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "WC_SCENE_RENAME_BAD_ARGS: scene_rename 必填 id".to_string())?;

    let name = args
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "WC_SCENE_RENAME_BAD_ARGS: scene_rename 必填 name（非空白字符串）".to_string())?;

    let desc = args
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string());

    let mut scene = SceneRepo::get_by_id(&db, &id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: id={id} 不存在"))?;

    let old_name = scene.name.clone();
    scene.name = name;
    scene.description = desc;
    scene.updated_at = current_secs();

    // 统一入口：改名落库必须连磁盘投影一起（scene.json 的 name 字段是外部
    // Agent 读到的站点名，只写 DB 会让磁盘拿到旧名）。
    crate::infra::storage::scene_workdir::update_row_and_project(&db, &scene)
        .map_err(|e| format!("WC_SCENE_RENAME_DB: {e}"))?;

    Ok(json!({
        "id": id,
        "oldName": old_name,
        "newName": scene.name,
        "updatedAt": scene.updated_at,
    }))
}

pub fn scene_delete(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;

    let confirm = args
        .get("confirm")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if !confirm {
        return Err("WC_CONFIRM_REQUIRED: scene_delete 是破坏性动作，必须带 args.confirm=true".to_string());
    }

    let id = args
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "WC_SCENE_DELETE_BAD_ARGS: scene_delete 必填 id".to_string())?;

    let scene = SceneRepo::get_by_id(&db, &id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: id={id} 不存在"))?;

    SceneRepo::delete(&db, &id)
        .map_err(|e| format!("WC_SCENE_DELETE_DB: {e}"))?;

    Ok(json!({
        "deleted": true,
        "id": id,
        "name": scene.name,
        "note": "场景已删除。project.json 的 scenes 列表可能残留条目——执行 contract_sync 会全量刷新。",
    }))
}

/// 复制一个现有场景为新记录（深拷贝所有字段，新 id）。
/// 非破坏性：不删原场景、也不覆盖目标。
pub fn scene_duplicate(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;

    let id = args
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "WC_SCENE_DUP_BAD_ARGS: scene_duplicate 必填 id".to_string())?;

    let original = SceneRepo::get_by_id(&db, &id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: id={id} 不存在"))?;

    let now = current_secs();
    let new_id = format!("scene_{}_{}", now, rand_id_suffix());

    // 在构造 duplicate 之前先 clone，避免后续计算 componentCount 时 borrow 冲突
    let original_views_json = original.views.clone();

    let new_name = args
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{} 副本", original.name));

    let new_category = args
        .get("categoryId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(original.category_id.clone());

    let duplicate = PersistedScene {
        id: new_id.clone(),
        name: new_name.clone(),
        description: original.description.clone(),
        coordinate_system: original.coordinate_system.clone(),
        camera: original.camera.clone(),
        bounds: original.bounds.clone(),
        layers: original.layers.clone(),
        bindings: original.bindings.clone(),
        variables: original.variables.clone(),
        layout: original.layout.clone(),
        editor_components: original.editor_components.clone(),
        editor_layers: original.editor_layers.clone(),
        canvas_config: original.canvas_config.clone(),
        global_components: original.global_components.clone(),
        views: original.views.clone(),
        active_view_id: original.active_view_id.clone(),
        viewport_sync_rules: original.viewport_sync_rules.clone(),
        category_id: new_category,
        tags: original.tags.clone(),
        thumbnail: original.thumbnail.clone(),
        status: "draft".to_string(), // 副本默认草稿态
        published_at: None,          // 副本未发布
        metadata: original.metadata.clone(),
        theme: original.theme.clone(),
        api_config: original.api_config.clone(),
        data_sources: original.data_sources.clone(),
        event_definitions: original.event_definitions.clone(),
        created_at: now,
        updated_at: now,
    };

    SceneRepo::insert_new(&db, &duplicate)
        .map_err(|e| format!("WC_SCENE_DUP_DB: {e}"))?;

    // 快速计算组件/视图数量（从 views JSON 字符串里解析）
    let parsed_views = original_views_json
        .as_ref()
        .and_then(|v| serde_json::from_str::<Value>(v).ok());
    let component_count = parsed_views
        .as_ref()
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.get("components").and_then(|c| c.as_array()))
                .map(|c| c.len())
                .sum::<usize>()
        })
        .unwrap_or(0);

    Ok(json!({
        "id": new_id,
        "name": new_name,
        "sourceId": id,
        "sourceName": original.name,
        "componentCount": component_count,
        "status": "draft",
        "note": "副本默认为 draft 态；原场景不受影响。需要编辑器打开该副本时：先 scene_open({id})，或先 stage_editor 再 scene_open。",
    }))
}

// ─── 全局配置读写（api_get / api_set）──────────────────────────────────────
//
// HTTP/MCP 外部入口冷启动可用（route_canvas_op 拦截，无需编辑器窗口）；应用内 AI
// 工具不走这里（canvas_ops_tool 不拦 → dispatch 到前端执行器，内存态+落库一体）。
//
// 校验语义**对拍** `executor.ts gateApi`（API_KEYS / SITE_MODES / CREDENTIAL_MODES /
// 逐键类型规则）与 `editorStore setApiConfig`（defaults → current → patch 浅覆盖，
// defaultHeaders 深合并）。两端同改由契约对拍测试锁死（vocabParity.test.ts）。
//
// 写后广播 `webcraft:api-config-updated`：编辑器在线且打开同一场景时重载 apiConfig，
// 否则编辑器随后的整场景落库会用旧内存态静默覆盖本次写入（并发回写防线）。

/// api_set 白名单键 —— 与 executor.ts API_KEYS 同序。
const API_KEYS: &[&str] = &[
    "baseUrl",
    "authEnabled",
    "defaultHeaders",
    "timeout",
    "siteMode",
    "loadingFeedback",
    "cacheTtl",
    "credentials",
    // 全局配置扩展（2026-12-22）：静态凭证 / 多环境 / 重试 —— 与 executor.ts API_KEYS 同序同义
    "auth",
    "environments",
    "activeEnvironmentId",
    "retry",
];
const SITE_MODES: &[&str] = &["static", "dynamic", "auto"];
const CREDENTIAL_MODES: &[&str] = &["omit", "same-origin", "include"];

/// gateApi 的 Rust 侧纯函数版：入参为 `args.api`（或整个 args 的回退）。
/// 返回 (accepted 对象, droppedKeys)。逐键类型规则与 executor.ts 同语义：
/// baseUrl 必须字符串、authEnabled 必须布尔、timeout 正数、cacheTtl 非负数、
/// siteMode/credentials 枚举、defaultHeaders 值全字符串、loadingFeedback 仅纯 JSON。
pub(crate) fn gate_api_value(input: &Value) -> (Value, Vec<Value>) {
    let mut accepted = serde_json::Map::new();
    let mut dropped: Vec<Value> = Vec::new();
    let obj = match input {
        Value::Object(m) => m,
        Value::Null => return (Value::Object(accepted), dropped),
        other => {
            dropped.push(json!({ "key": "api", "reason": format!("api_set 的参数必须是对象，收到 {other}") }));
            return (Value::Object(accepted), dropped);
        }
    };
    for (key, value) in obj {
        if !API_KEYS.contains(&key.as_str()) {
            dropped.push(json!({
                "key": key,
                "reason": format!("全局 API 只认 {}；组件级数据配置请改组件 config", API_KEYS.join("/")),
            }));
            continue;
        }
        match key.as_str() {
            "baseUrl" if !value.is_string() => {
                dropped.push(json!({ "key": key, "reason": "baseUrl 必须是字符串" }));
                continue;
            }
            "authEnabled" if !value.is_boolean() => {
                dropped.push(json!({ "key": key, "reason": "authEnabled 必须是布尔" }));
                continue;
            }
            "timeout" => {
                let n = finite_number(value);
                match n {
                    Some(n) if n > 0.0 => {
                        accepted.insert(key.clone(), json!(n));
                        continue;
                    }
                    _ => {
                        dropped.push(json!({ "key": key, "reason": "timeout 必须是正数（ms）" }));
                        continue;
                    }
                }
            }
            "cacheTtl" => {
                let n = finite_number(value);
                match n {
                    Some(n) if n >= 0.0 => {
                        accepted.insert(key.clone(), json!(n));
                        continue;
                    }
                    _ => {
                        dropped.push(json!({ "key": key, "reason": "cacheTtl 必须是非负数（秒，0=不缓存；仅 GET 生效）" }));
                        continue;
                    }
                }
            }
            "credentials" if !CREDENTIAL_MODES.contains(&value.as_str().unwrap_or("")) => {
                dropped.push(json!({
                    "key": key,
                    "reason": format!("credentials 只能是 {}", CREDENTIAL_MODES.join("/")),
                }));
                continue;
            }
            "siteMode" if !SITE_MODES.contains(&value.as_str().unwrap_or("")) => {
                dropped.push(json!({
                    "key": key,
                    "reason": format!("siteMode 只能是 {}", SITE_MODES.join("/")),
                }));
                continue;
            }
            "defaultHeaders" => {
                let bad: Vec<String> = value
                    .as_object()
                    .map(|m| {
                        m.iter()
                            .filter(|(_, v)| !v.is_string())
                            .map(|(k, _)| k.clone())
                            .collect()
                    })
                    .unwrap_or_default();
                if !bad.is_empty() {
                    dropped.push(json!({
                        "key": key,
                        "reason": format!("请求头的值必须是字符串（{}）", bad.join("/")),
                    }));
                    continue;
                }
            }
            // —— 全局配置扩展（2026-12-22）：与 executor.ts gateApi 逐条同语义 ——
            "auth" => {
                let ok = value.as_object().map(|m| {
                    let mode_ok = matches!(m.get("mode").and_then(|v| v.as_str()), Some("bearer") | Some("apiKey"));
                    let token_ok = m.get("token").map(|v| v.is_string()).unwrap_or(false);
                    let header_ok = m.get("headerName").map(|v| v.is_string()).unwrap_or(true);
                    mode_ok && token_ok && header_ok
                }).unwrap_or(false);
                if !ok {
                    dropped.push(json!({
                        "key": key,
                        "reason": "auth 必须是静态凭证对象：mode=bearer|apiKey 且 token 为字符串（headerName 可选、字符串）",
                    }));
                    continue;
                }
            }
            "environments" => {
                let ok = value.as_array().map(|arr| {
                    arr.iter().all(|e| {
                        e.as_object().map(|m| {
                            m.get("id").and_then(|v| v.as_str()).is_some()
                                && m.get("name").and_then(|v| v.as_str()).is_some()
                                && m.get("baseUrl").and_then(|v| v.as_str()).is_some()
                        }).unwrap_or(false)
                    })
                }).unwrap_or(false);
                if !ok {
                    dropped.push(json!({
                        "key": key,
                        "reason": "environments 必须是数组，每项含字符串 id/name/baseUrl",
                    }));
                    continue;
                }
            }
            "activeEnvironmentId" if !value.is_string() => {
                dropped.push(json!({ "key": key, "reason": "activeEnvironmentId 必须是字符串" }));
                continue;
            }
            "retry" => {
                let ok = value.as_object().map(|m| {
                    let n_ok = |v: Option<&Value>| v.and_then(|x| x.as_f64()).map(|n| n.is_finite() && n >= 0.0).unwrap_or(false);
                    n_ok(m.get("attempts")) && n_ok(m.get("backoffMs"))
                }).unwrap_or(false);
                if !ok {
                    dropped.push(json!({
                        "key": key,
                        "reason": "retry 必须是对象：attempts/backoffMs 均为非负数",
                    }));
                    continue;
                }
            }
            _ => {}
        }
        accepted.insert(key.clone(), value.clone());
    }
    (Value::Object(accepted), dropped)
}

/// serde_json::Number 的有限浮点判定（对拍 Number.isFinite；serde 不存在 NaN）。
fn finite_number(v: &Value) -> Option<f64> {
    v.as_f64().filter(|n| n.is_finite())
}

/// editorStore setApiConfig 的 Rust 侧同语义合并（纯函数）：
/// `{ ...defaults, ...current, ...patch }` 浅覆盖；defaultHeaders 深合并
/// `{ ...defaults.headers, ...current.headers, ...patch.headers }`。
/// current 不是对象时按空对象处理（老场景 api_config 列为空/null）。
pub(crate) fn merge_api_config(current: &Value, patch: &Value) -> Value {
    let defaults = json!({
        "baseUrl": "",
        "authEnabled": false,
        "defaultHeaders": {},
        "timeout": 10000,
        "siteMode": "auto",
        "cacheTtl": 0,
        "credentials": "same-origin",
        "loadingFeedback": { "enabled": true, "color": "#0D9488", "size": 36, "speed": 1, "strokeWidth": 4, "masked": true },
    });
    let empty = serde_json::Map::new();
    let cur = current.as_object().unwrap_or(&empty);
    let pat = patch.as_object().unwrap_or(&empty);
    let mut merged = defaults.as_object().unwrap().clone();
    for (k, v) in cur {
        merged.insert(k.clone(), v.clone());
    }
    for (k, v) in pat {
        merged.insert(k.clone(), v.clone());
    }
    // defaultHeaders 深合并（三层：defaults → current → patch，patch 后置胜出）
    let mut headers = serde_json::Map::new();
    for layer in [defaults.get("defaultHeaders"), current.get("defaultHeaders"), patch.get("defaultHeaders")] {
        if let Some(Value::Object(m)) = layer {
            for (k, v) in m {
                headers.insert(k.clone(), v.clone());
            }
        }
    }
    merged.insert("defaultHeaders".to_string(), Value::Object(headers));
    Value::Object(merged)
}

/// 冷启动读全局配置：apiConfig + 站点性质三件套 + 静态/动态指路提示。
/// 回包口径对拍 executor.ts case "api_get"（apiConfig / effectiveSiteMode /
/// siteModeSource / siteModeHint），判定用 summarize_site_mode（单一真源）。
pub fn api_get(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "WC_API_GET_BAD_ARGS: api_get 需要 {sceneId}（先用 scene_read {detail:'list'} 获取场景清单）".to_string()
        })?;
    let scene = SceneRepo::get_by_id(&db, &scene_id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: 不存在 id={scene_id} 的场景（先用 scene_read {{detail:'list'}} 查看列表）"))?;

    let mut unparsed: Vec<String> = Vec::new();
    let api_config = json_or_null(&scene.api_config, "apiConfig", &mut unparsed);
    let (site_mode, effective, source) = super::project_context::summarize_site_mode(
        scene.api_config.as_deref(),
        scene.data_sources.as_deref(),
        scene.views.as_deref(),
        scene.global_components.as_deref(),
    );
    let explicit = site_mode.as_str() == Some("static") || site_mode.as_str() == Some("dynamic");
    let effective_str = effective.as_str().unwrap_or("static");
    let hint = if explicit {
        "siteMode 由场景显式指定。".to_string()
    } else if effective_str == "static" {
        "场景没有任何 API 数据源/接口绑定 ⇒ 已自动判定为纯静态站点：baseUrl 可留空，不需要为静态产物配置后端地址。".to_string()
    } else {
        "场景存在 API 数据源或接口绑定 ⇒ 已自动判定为动态站点：请在全局配置填 baseUrl（或组件 apiUrl 填绝对地址）。".to_string()
    };

    Ok(json!({
        "ok": true,
        "sceneId": scene.id,
        "sceneName": scene.name,
        "apiConfig": api_config,
        "effectiveSiteMode": effective,
        "siteModeSource": source,
        "siteModeHint": hint,
        "note": "改配置用 api_set {sceneId, api:{...}}；本动作无需编辑器窗口（Rust 原生，直读 SQLite）。写后编辑器若开着同一场景会自动重载。",
        "unparsed": unparsed,
    }))
}

/// 冷启动写全局配置：gate 校验 → setApiConfig 同语义合并 → 落库 + 磁盘投影
/// → 广播 `webcraft:api-config-updated`。运行历史：非破坏性动作（与 scene_rename
/// 同级），不走 confirm 闸门；回包携带 accepted/droppedKeys/warnings 对拍前端。
pub fn api_set(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let db = app
        .try_state::<Arc<Database>>()
        .ok_or_else(|| "WC_DB_UNAVAILABLE: 数据库未就绪".to_string())?;
    let scene_id = args
        .get("sceneId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "WC_API_SET_BAD_ARGS: api_set 需要 {sceneId} 与 {api:{...}}（sceneId 先用 scene_read detail=list 获取）".to_string()
        })?;
    let patch = args.get("api").unwrap_or(&Value::Null);
    let (accepted, dropped_keys) = gate_api_value(patch);

    let mut scene = SceneRepo::get_by_id(&db, &scene_id)
        .map_err(|e| format!("WC_DB_READ: {e}"))?
        .ok_or_else(|| format!("WC_SCENE_NOT_FOUND: 不存在 id={scene_id} 的场景（先用 scene_read {{detail:'list'}} 查看列表）"))?;

    let wrote = accepted.as_object().map(|m| !m.is_empty()).unwrap_or(false);
    let mut warnings: Vec<Value> = Vec::new();
    if !wrote && !dropped_keys.is_empty() {
        warnings.push(json!({ "code": "no-op", "detail": "所有键都被拒绝，全局 API 配置未改动" }));
    }

    // editorStore setApiConfig 同语义：先按 accepted patch 合并出新的完整配置
    let current = serde_json::from_str::<Value>(scene.api_config.as_deref().unwrap_or("")).unwrap_or(Value::Null);
    let merged = merge_api_config(&current, &accepted);
    if accepted.get("baseUrl").is_some() {
        warnings.push(json!({
            "code": "affects-dynamic-mode",
            "detail": "改 baseUrl 只影响 api 模式数据源/组件，静态数据不受影响",
        }));
    }
    // 改判 static 的连带后果如实点名（不拒绝）：api 数据源/组件在发布端被停用
    if accepted.get("siteMode").and_then(Value::as_str) == Some("static") {
        let (api_ds, api_comp) = count_api_usages(
            scene.data_sources.as_deref().unwrap_or("[]"),
            scene.views.as_deref().unwrap_or("[]"),
        );
        if api_ds + api_comp > 0 {
            warnings.push(json!({
                "code": "static-blocks-api",
                "detail": format!(
                    "站点改判为纯静态：已有 {api_ds} 个 api 数据源、{api_comp} 个 api 模式组件的请求将被发布端停用（页面拿不到数据）。要么把数据源/组件改回 static 内联，要么改回 dynamic 并配 baseUrl",
                ),
            }));
        }
    }
    if accepted.get("defaultHeaders").is_some() {
        warnings.push(json!({
            "code": "headers-merge-only",
            "detail": "defaultHeaders 落库为逐键合并：未提交的键保留原值，已写入的键无法通过提交空对象删除；修改前先 api_get 获取真值，不得以上次发送的请求包推断现状",
        }));
    }

    if wrote {
        scene.api_config = Some(merged.to_string());
        scene.updated_at = current_secs();
        // 统一入口：写库与磁盘投影成对落（scene.json 是外部 Agent 的文件真源）
        crate::infra::storage::scene_workdir::update_row_and_project(&db, &scene)
            .map_err(|e| format!("WC_API_SET_DB: {e}"))?;
        // 并发回写防线：广播给编辑器，开着同一场景时重载 apiConfig
        let keys: Vec<&String> = accepted.as_object().map(|m| m.keys().collect()).unwrap_or_default();
        let emit = tauri::Emitter::emit(
            app,
            "webcraft:api-config-updated",
            json!({ "sceneId": scene.id, "keys": keys, "source": "agent-api" }),
        );
        if let Err(e) = emit {
            tracing::warn!("[agent_api] api_config 更新广播失败（不影响落库）: {}", e);
        }
    }

    Ok(json!({
        "ok": true,
        "sceneId": scene.id,
        "accepted": accepted,
        "droppedKeys": dropped_keys,
        "warnings": warnings,
        "apiConfig": if wrote { merged } else { current },
        "note": if wrote {
            "全局配置已落库。下次 preview_open / codegen_publish 时下发到产物 window.__WC_*；编辑器若开着该场景已收到广播并重载。"
        } else {
            "没有可写入的键，全局 API 配置未改动（被拒绝的键见 droppedKeys）。"
        },
    }))
}

/// 统计场景中 api 模式的数据源与组件数（static-blocks-api 警示口径，
/// 对拍 executor.ts case "api_set"：dataMode=="api"（缺省按 static 计）。
/// views 是「数组 / JSON 串」双形态，消费前判型解析（既有口径）。
fn count_api_usages(data_sources_json: &str, views_json: &str) -> (usize, usize) {
    fn parse_array(raw: &str) -> Vec<Value> {
        match serde_json::from_str::<Value>(raw) {
            Ok(Value::Array(a)) => a,
            Ok(Value::String(s)) => match serde_json::from_str::<Value>(&s) {
                Ok(Value::Array(a)) => a,
                _ => vec![],
            },
            _ => vec![],
        }
    }
    let ds_count = parse_array(data_sources_json)
        .iter()
        .filter(|d| d.get("dataMode").and_then(Value::as_str).unwrap_or("static") == "api")
        .count();
    let comp_count = parse_array(views_json)
        .iter()
        .flat_map(|v| v.get("components").and_then(Value::as_array).unwrap_or(&vec![]).clone())
        .filter(|c| {
            c.get("config")
                .and_then(|cfg| cfg.get("dataMode"))
                .and_then(Value::as_str)
                .unwrap_or("static")
                == "api"
        })
        .count();
    (ds_count, comp_count)
}

#[cfg(test)]
mod api_config_tests {
    use super::*;

    // 锁定：gate 白名单与逐键类型规则（对拍 executor.ts gateApi）。
    #[test]
    fn gate_accepts_valid_and_rejects_unknown_keys() {
        let (ok, dropped) = gate_api_value(&json!({
            "baseUrl": "https://api.x.com",
            "authEnabled": true,
            "timeout": 15000,
            "cacheTtl": 60,
            "siteMode": "dynamic",
            "credentials": "include",
            "defaultHeaders": { "X-Key": "v" },
            "loadingFeedback": { "enabled": false },
        }));
        assert_eq!(ok.as_object().unwrap().len(), 8);
        assert!(dropped.is_empty());

        let (_, dropped) = gate_api_value(&json!({ "authUrl": "https://x", "notAKey": 1 }));
        assert_eq!(dropped.len(), 2);
        assert!(dropped[0]["reason"].as_str().unwrap().contains("全局 API 只认"));
    }

    // 锁定：逐键类型规则（baseUrl 字符串 / authEnabled 布尔 / timeout 正数 /
    // cacheTtl 非负 / 枚举 / defaultHeaders 值全字符串）。
    #[test]
    fn gate_per_key_type_rules() {
        let bad = json!({
            "baseUrl": 123,
            "authEnabled": "yes",
            "timeout": 0,
            "cacheTtl": -1,
            "siteMode": "hybrid",
            "credentials": "always",
            "defaultHeaders": { "X-N": 42 },
        });
        let (accepted, dropped) = gate_api_value(&bad);
        assert!(accepted.as_object().unwrap().is_empty(), "全非法 ⇒ 全拒绝");
        assert_eq!(dropped.len(), 7);
        for d in &dropped {
            assert!(d["reason"].as_str().unwrap().contains("必须") || d["reason"].as_str().unwrap().contains("只能是"), "{d}");
        }

        // 边界合法值：timeout 正数、cacheTtl=0（不缓存）
        let (ok, dropped) = gate_api_value(&json!({ "timeout": 1, "cacheTtl": 0 }));
        assert!(dropped.is_empty());
        assert_eq!(ok["timeout"].as_f64(), Some(1.0));
        assert_eq!(ok["cacheTtl"].as_f64(), Some(0.0));
    }

    // 锁定：非对象入参（数组/字符串）整体拒绝，键为 api。
    #[test]
    fn gate_rejects_non_object_input() {
        for input in [json!([1, 2]), json!("baseUrl"), json!(42)] {
            let (accepted, dropped) = gate_api_value(&input);
            assert!(accepted.as_object().unwrap().is_empty());
            assert_eq!(dropped.len(), 1);
            assert_eq!(dropped[0]["key"], "api");
        }
        // null（未传 api）= 空接受、零拒绝
        let (accepted, dropped) = gate_api_value(&Value::Null);
        assert!(accepted.as_object().unwrap().is_empty());
        assert!(dropped.is_empty());
    }

    // 锁定：setApiConfig 同语义合并 —— 浅覆盖 + defaultHeaders 三层深合并，
    // patch 同名键胜出，patch 未提交的 current 键保留（无法删键语义）。
    #[test]
    fn merge_follows_editor_store_semantics() {
        let current = json!({
            "baseUrl": "https://old.example",
            "authEnabled": false,
            "defaultHeaders": { "X-Old": "keep", "X-Both": "old" },
            "timeout": 10000,
        });
        let patch = json!({
            "baseUrl": "https://new.example",
            "defaultHeaders": { "X-New": "added", "X-Both": "patch" },
        });
        let merged = merge_api_config(&current, &patch);
        assert_eq!(merged["baseUrl"], "https://new.example");
        // 未提交的键保留原值（headers-merge-only 警示的事实）
        assert_eq!(merged["defaultHeaders"]["X-Old"], "keep");
        // patch 同名键胜出（store 层 patch 后置）
        assert_eq!(merged["defaultHeaders"]["X-Both"], "patch");
        assert_eq!(merged["defaultHeaders"]["X-New"], "added");
        // 缺省键补齐（老场景 api_config 为空时也得到完整形状）
        assert_eq!(merged["timeout"], 10000);
        assert_eq!(merged["credentials"], "same-origin");

        // current 为 null（列空）⇒ 缺省形状 + patch
        let merged = merge_api_config(&Value::Null, &json!({ "baseUrl": "https://a.b" }));
        assert_eq!(merged["baseUrl"], "https://a.b");
        assert_eq!(merged["siteMode"], "auto");
        assert_eq!(merged["defaultHeaders"], json!({}));
    }

    // 锁定：static-blocks-api 计数口径 —— dataMode=="api"（缺省 static 不计），
    // views 数组/JSON 串双形态都解析。
    #[test]
    fn count_api_usages_covers_sources_and_components() {
        let ds = json!([
            { "id": "d1", "dataMode": "api" },
            { "id": "d2", "dataMode": "static" },
            { "id": "d3" }, // 缺 dataMode 按 static 计
        ])
        .to_string();
        let views = json!([{
            "components": [
                { "config": { "dataMode": "api" } },
                { "config": { "dataMode": "static" } },
                { "config": {} },
            ]
        }])
        .to_string();
        assert_eq!(count_api_usages(&ds, &views), (1, 1));

        // JSON 串双形态：views 本身是「数组的 JSON 字符串」
        let wrapped = Value::String(views.clone()).to_string();
        assert_eq!(count_api_usages(&ds, &wrapped), (1, 1));
        assert_eq!(count_api_usages("not-json", "[]"), (0, 0));
    }
}

#[cfg(test)]
mod p1_7_tests {
    use super::*;

    /// 占位视图检测（闭环复查）：新草稿显式标记 + 旧草稿内容嗅探 + JSON 串双形态。
    #[test]
    fn placeholder_views_detects_explicit_marker_and_legacy_sniff() {
        // 新草稿：metadata.placeholder=true
        let fresh = json!([{
            "id": "view_x", "name": "详情页",
            "canvasConfig": { "metadata": { "placeholder": true } },
            "components": [{ "type": "text" }]
        }]).to_string();
        let got = placeholder_views_of(&fresh);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0]["viewId"], "view_x");

        // 旧草稿：无标记，但单组件含占位文案（r2 场景既有落库形态）
        let legacy = json!([{
            "id": "view_y", "name": "占位",
            "components": [{ "config": { "content": "en-x 源站此页未能采集（skipped）。" } }]
        }]).to_string();
        let got = placeholder_views_of(&legacy);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0]["viewId"], "view_y");

        // JSON 串双形态：views 本身是「数组的 JSON 字符串」
        let wrapped = json!([{
            "id": "view_z", "name": "p",
            "canvasConfig": { "metadata": { "placeholder": true } },
            "components": []
        }]).to_string();
        let double_encoded = serde_json::Value::String(wrapped).to_string();
        assert_eq!(placeholder_views_of(&double_encoded).len(), 1);

        // 正常视图不误报；空串 / 非法 JSON 不抛错
        let normal = json!([{ "id": "v", "name": "n", "components": [{}, {}] }]).to_string();
        assert!(placeholder_views_of(&normal).is_empty());
        assert!(placeholder_views_of("[]").is_empty());
        assert!(placeholder_views_of("").is_empty());
        assert!(placeholder_views_of("not-json").is_empty());
    }

    /// P1-7 的核心问题：`id` 参数键被**组件 / 数据源 / 事件**三类共用，
    /// 仅凭 args 无法区分缺失的是哪类实体 —— 动作名是唯一可靠判据。
    /// 本测试锁定：同一份 args 在不同动作下必须映射到不同实体类型。
    #[test]
    fn shared_id_key_is_disambiguated_by_action() {
        let args = json!({ "id": "x" });
        assert_eq!(entity_kind_of("component_update"), Some(EntityKind::Component));
        assert_eq!(entity_kind_of("datasource_update"), Some(EntityKind::DataSource));
        assert_eq!(entity_kind_of("event_update"), Some(EntityKind::Event));
        // 三者取的 id 键相同，但实体类型不同 ⇒ 查的真源位置不同
        assert_eq!(missing_id_of(EntityKind::Component, &args), Some("x".to_string()));
        assert_eq!(missing_id_of(EntityKind::DataSource, &args), Some("x".to_string()));
        assert_eq!(missing_id_of(EntityKind::Event, &args), Some("x".to_string()));
    }

    #[test]
    fn dedicated_id_keys_are_used_per_entity() {
        assert_eq!(missing_id_of(EntityKind::View, &json!({ "viewId": "v1" })), Some("v1".to_string()));
        assert_eq!(missing_id_of(EntityKind::Layer, &json!({ "layerId": "L1" })), Some("L1".to_string()));
        assert_eq!(missing_id_of(EntityKind::Scene, &json!({ "sceneId": "s1" })), Some("s1".to_string()));
        // 事件也认 bindingId（unbind 的两种形态）
        assert_eq!(missing_id_of(EntityKind::Event, &json!({ "bindingId": "e1" })), Some("e1".to_string()));
        // 组件认 componentId / sourceComponentId / targetComponentId
        assert_eq!(
            missing_id_of(EntityKind::Component, &json!({ "sourceComponentId": "c9" })),
            Some("c9".to_string())
        );
    }

    #[test]
    fn missing_id_is_none_when_the_action_carries_no_id() {
        assert_eq!(missing_id_of(EntityKind::View, &json!({})), None);
        assert_eq!(missing_id_of(EntityKind::Component, &json!({ "id": "   " })), Some(String::new()));
    }

    /// 动作 → 实体类型的映射必须覆盖**所有会报 NOT_FOUND 的实体类动作**，
    /// 否则「找不到」时返回的仍是笼统一句，错误的路径比缺失路径更糟。
    #[test]
    fn every_entity_class_action_is_mapped() {
        for a in [
            "component_get", "component_update", "component_remove", "component_duplicate",
            "component_bind", "component_unbind", "component_style_set", "component_align",
            "layout_get", "layout_set",
        ] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::Component), "{a}");
        }
        for a in ["view_switch", "view_rename", "view_set_path", "view_remove"] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::View), "{a}");
        }
        for a in ["layer_update", "layer_move", "layer_remove"] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::Layer), "{a}");
        }
        for a in ["datasource_update", "datasource_remove"] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::DataSource), "{a}");
        }
        for a in ["event_update", "event_unbind"] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::Event), "{a}");
        }
        for a in ["scene_read", "scene_open", "preview_open", "stage_editor"] {
            assert_eq!(entity_kind_of(a), Some(EntityKind::Scene), "{a}");
        }
    }

    /// 不在这张表里的动作 ⇒ 原样透传（不得给出不相干的补救路径）。
    #[test]
    fn unrelated_actions_get_no_enrichment() {
        for a in ["overview", "component_list", "layer_tree", "plan_apply", "asset_import", "action_invoke"] {
            assert_eq!(entity_kind_of(a), None, "{a}");
        }
    }
}
