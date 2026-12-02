//! canvas_ops —— AI ↔ 编辑器画布的组件级操作桥（M12 · 反推闭环最后一块）
//!
//! 动机（第二十二轮路线图"最大的产品级空洞"）：反推落库后，AI 对画布的影响此前只有
//! 两条间接路——产物级（emit_scene 产草稿 → 用户向导落库）或整场景 JSON 覆盖
//! （AiEditorPage 老路，一次覆盖全量，风险高、无审计）。本工具补上第三条：
//! **组件级增量操作**，与 repair 回流衔接（"这块反推不对" → AI 直接在已落库
//! 场景上修这一块）。
//!
//! 架构（与 emit_scene 同一手法：算的住在 TS，Rust 只做薄桥）：
//! - 前端 `src/canvasops/host.tsx` 监听 `canvas-ops-request`，消费 editorStore
//!   （只有开着网站编辑器的那个窗口有场景内容）；
//! - 回包走 **Tauri 命令** `canvas_ops_reply`（invoke 点对点，比事件广播应答可靠；
//!   多窗口同挂 host 时先就绪者应答，其余静默跳过，重复应答被 resolve 幂等吞掉）；
//! - 超时未收到回包 = 编辑器/场景未就绪，明确指引"请让用户在编辑器打开目标站点"。
//!
//! 安全不变量（对齐 site_reverse 的 DB WRITE RULE）：
//! 1. 只改**编辑器内存态**：写操作全部经 editorStore 既有 action 落
//!    （自带 pushHistory → 用户可 Ctrl+Z 撤销；markDirty → 保存永远是用户动作）；
//!    本工具与前端 host 都不触碰数据库/磁盘；
//! 2. config 键闸门在执行器（注册表 defaultConfig∪configSchema，越界丢弃并如实
//!    报告 warnings——与反推闸门同一裁决思想，绝不静默接受越界字段）；
//! 3. 读操作 Informational、写操作 Moderate，权限卡如实描述"改的是哪个组件"；
//! 4. 只作用于编辑器**当前打开的场景与活动视图**；换页请让用户切换视图，工具不越权切。

use async_trait::async_trait;
use serde_json::{json, Value};
use tauri::AppHandle;

use super::engine::{AgentTool, ToolOutput};
use crate::interface::agent_api::native;
use crate::plugins::ai_agent::provider::ImageContent;

// 共享内核已搬到 `crate::canvas_ops`（在途注册表 / 派发 / 事件 / 词表 / 窗口与截图）。
// 本文件只保留「内置 AI 工具」这一薄层：AgentTool 实现、权限卡描述、终局失败包装。
// re-export 让本文件既有的契约测试继续断言**真实实现**，而不是一份复制品。
pub use crate::canvas_ops::{
    action_enum_help, capture_preview_window, dispatch_canvas_op, find_action,
    is_read_action, list_windows_data, normalize_action, CANVAS_OPS_ACTIONS,
    DEFAULT_WAIT_SECS, PendingCanvasOps,
};

/// 权限卡描述（纯函数）：把"改了哪个组件/什么类型"从参数里拎出来，不藏在 JSON 里。
pub fn describe_call(action: &str, args: &Value) -> String {
    let target = if action.starts_with("canvas_") {
        "画布配置（宽高/背景/内边距/字体/fitMode/SEO 元信息）".to_string()
    } else if action == "action_invoke" {
        // 刀 50b：权限卡要能看出"对哪个组件发射哪个运行期动作"——参数键是 componentId/action，
        // 不在通用的 id/type 提取路径上，单列一支。
        let comp = args
            .get("componentId")
            .and_then(|v| v.as_str())
            .unwrap_or("?");
        let runtime_action = args.get("action").and_then(|v| v.as_str()).unwrap_or_default();
        format!("组件 {comp} 的运行期动作「{runtime_action}」（发射一次，非持久交互）")
    } else if action.starts_with("theme_") {
        "站点主题令牌（brand/surface/text/shape/type）".to_string()
    } else if action.starts_with("checkpoint_") {
        "场景检查点（整份场景切片的存档/回滚）".to_string()
    } else if action.starts_with("view_") {
        "视图集合（页面增删切换与站内路径）".to_string()
    } else if action.starts_with("api_") || action.starts_with("datasource_") {
        "数据接入（全局 API 配置 / 全局数据源）".to_string()
    } else if action == "layer_tree" {
        "图层树回读（只读）".to_string()
    } else if action == "component_move_to_layer" {
        // 刀 47D：挪组件跨层 —— 参数键是 componentId/layerId，不在通用的 id/type 提取路径上。
        // 刀 62：批量形态必须在权限卡上把"量"说出来。"挪 1 件"与"挪 30 件"是两种授权规模，
        // 卡片只写一个问号（或只写第一件）等于让用户在不知道规模的情况下点头。
        let single: Vec<&str> = args
            .get("componentId")
            .and_then(|v| v.as_str())
            .map(|s| vec![s])
            .unwrap_or_default();
        let many: Vec<&str> = args
            .get("componentIds")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
            .unwrap_or_default();
        let ids: Vec<&str> = single.into_iter().chain(many.into_iter()).collect();
        let comp = if ids.is_empty() {
            "?".to_string()
        } else if ids.len() == 1 {
            ids[0].to_string()
        } else {
            let head: Vec<&str> = ids.iter().copied().take(3).collect();
            format!("{}… 共 {} 件", head.join("、"), ids.len())
        };
        let layer = args.get("layerId").and_then(|v| v.as_str()).unwrap_or("?");
        format!("组件 {comp} 挪到图层 {layer}（只改归属，不动几何与内容）")
    } else if action == "component_align" {
        // 刀 64（第五十五轮）：批量几何。权限卡必须点出**几件**与**改成什么关系** ——
        // "把 30 件摞成一排"和"给 2 件对齐一下"是完全不同的授权规模，只写问号等于让用户盲点头。
        let ids: Vec<&str> = args
            .get("componentIds")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
            .unwrap_or_default();
        let comp = if ids.is_empty() {
            "?".to_string()
        } else if ids.len() == 1 {
            ids[0].to_string()
        } else {
            let head: Vec<&str> = ids.iter().copied().take(3).collect();
            format!("{}… 共 {} 件", head.join("、"), ids.len())
        };
        let mut modes: Vec<String> = Vec::new();
        if let Some(a) = args.get("align").and_then(|v| v.as_str()) {
            modes.push(format!("对齐 {a}"));
        }
        if let Some(d) = args.get("distribute").and_then(|v| v.as_str()) {
            modes.push(format!("等间距 {d}"));
        }
        if let Some(s) = args.get("equalSize").and_then(|v| v.as_str()) {
            modes.push(format!("等尺寸 {s}"));
        }
        let mode = if modes.is_empty() { "未指定关系".to_string() } else { modes.join(" + ") };
        format!("组件 {comp} 批量几何：{mode}（只改坐标与尺寸，不动内容、图层归属与样式）")
    } else if action == "layer_add" {
        // 新建时还没有 layerId：权限卡改说"建什么、挂在哪"，否则只会显示一个问号
        let kind = args.get("kind").and_then(|v| v.as_str()).unwrap_or("layer");
        let nm = args.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let parent = args.get("parentId").and_then(|v| v.as_str()).unwrap_or("根层");
        let noun = if kind == "group" { "分组" } else { "图层" };
        format!("新建{noun}「{nm}」，挂在 {parent} 下")
    } else if action.starts_with("layer_") {
        let lid = args.get("layerId").and_then(|v| v.as_str()).unwrap_or("?");
        format!("图层 {lid} 的层级结构（建/改/挪/删 —— 删会连带删掉该层里的组件）")
    } else if action == "component_style_set" {
        // 刀 93：权限卡要能看出"改的是哪一件、写几条、删几条、在哪个断点"。
        // 件级样式会同时落在画布与交付物上，"删几条"尤其必须显形 —— 静默删除比静默写入更危险。
        let comp = args.get("id").and_then(|v| v.as_str()).unwrap_or("?");
        let bp = args
            .get("bp")
            .or_else(|| args.get("breakpoint"))
            .and_then(|v| v.as_str())
            .unwrap_or("desktop");
        let style = args.get("style").and_then(|v| v.as_object());
        let set_n = style.map(|m| m.values().filter(|v| !v.is_null()).count()).unwrap_or(0);
        let del_n = style.map(|m| m.values().filter(|v| v.is_null()).count()).unwrap_or(0);
        format!("组件 {comp} 的件级样式（{bp} 断点）：写 {set_n} 条、删 {del_n} 条（画布与产物同时生效）")
    } else if action == "component_bind" {
        let comp = args.get("id").and_then(|v| v.as_str()).unwrap_or("?");
        let src = args.get("sourceId").and_then(|v| v.as_str()).unwrap_or("?");
        let tp = args.get("targetProperty").and_then(|v| v.as_str()).unwrap_or("?");
        format!("组件 {comp} 绑定数据源 {src} → {tp}（取数发生在产物端运行时；不动布局、不请求接口）")
    } else if action == "component_unbind" {
        let comp = args.get("id").and_then(|v| v.as_str()).unwrap_or("?");
        let which = args
            .get("bindingId")
            .and_then(|v| v.as_str())
            .or_else(|| args.get("targetProperty").and_then(|v| v.as_str()))
            .unwrap_or("?");
        format!("删除组件 {comp} 的绑定 {which}（解绑后该属性回到静态值）")
    } else if action == "preview_snapshot" {
        // G2：结构化快照（非像素）。读动作、无副作用。
        "当前视图的结构化快照（组件树 + 几何 + 关键样式，只读、无副作用）".to_string()
    } else if action == "preview_screenshot" {
        // 视觉回读第二段：像素级截图。读动作、无副作用；视觉模型才真截图，非视觉模型退化为结构化快照。
        "当前预览窗口的像素截图（视觉模型亲眼看产物；非视觉模型自动退回结构化快照，只读、无副作用）".to_string()
    } else {
        args.get("id")
            .and_then(|v| v.as_str())
            .or_else(|| args.get("type").and_then(|v| v.as_str()))
            .map(|s| s.to_string())
            .unwrap_or_else(|| "当前活动视图".to_string())
    };
    format!(
        "canvas_ops：{}（目标：{}）——改的是编辑器里的真实场景，会置脏并触发自动保存；组件级改动可 Ctrl+Z，主题类不可",
        action, target
    )
}

// ───────────────────────── 工具本体 ─────────────────────────

pub struct CanvasOpsTool {
    app: AppHandle,
    pending: std::sync::Arc<PendingCanvasOps>,
    /// 视觉回读闸门：agent 有效模型集含视觉模型才 true。true ⇒ preview_screenshot 真的截图并把图
    /// 送上线路；false ⇒ 该动作退化为 preview_snapshot 的结构化文本（传统推理，照常可用）。
    vision_enabled: bool,
}

impl CanvasOpsTool {
    pub fn new(
        app: AppHandle,
        pending: std::sync::Arc<PendingCanvasOps>,
        vision_enabled: bool,
    ) -> Self {
        CanvasOpsTool {
            app,
            pending,
            vision_enabled,
        }
    }

}

/// 画布侧的失败 = **终局判决**，绝不允许被引擎自动重放（第五十六轮 · 刀 66）。
///
/// 为什么单独一个函数、为什么故意返回 `Ok(ToolOutput{success:false,
/// 为什么单独一个函数、为什么故意返回 `Ok(ToolOutput{success:false    images: None,})` 而不是 `Err`：
/// 引擎在 `engine/run/tool_phase.rs:208-248` 对 `Err` 有一层**自动重试**
/// （`engine.rs:93` 默认 `tool_max_retries = 3`），判"可重试"用的是错误文案里的
/// **英文关键词**（`engine/util.rs:58`：timeout / retry / connection / busy / 429 …）。
/// 而 canvas_ops 的失败文案与附带现场里出现这些词是**常态**，实测三例：
/// - `executor.ts:633` 闸门理由逐字写着 `timeout 必须是正数（ms）`（`api_set`/`plan_apply` 的 droppedKeys 会带出来）；
/// - `host.tsx:505` 场景切换失败码名就叫 `WC_CANVAS_SCENE_SWITCH_TIMEOUT`；
/// - 附带 JSON 里 `"timeout":5000` 这类 API 配置键本来就是合法字段。
///
/// 于是刀 62-C 把事故现场完整送到 AI 眼前之后，**另一处派发层又在背后替它重放**：
/// 一次 `plan_apply` 业务拒绝会被悄悄重跑最多 4 次；`asset_import` 重跑 = 重复拷素材；
/// `scene_open` 重跑 = 每次 4s 等待 ×4，用户只看到界面卡住。AI 对这些一无所知，
/// 而它读到的还是"最后一次"的失败文案 —— 与"回包不许骗模型"这条主线口径直接冲突。
///
/// 判据不在关键词，在**通道性质**：canvas_ops 是"发一次请求、改一次画布"的通道，
/// 任何失败重放都可能等于二次改动。是否再试一次，是**模型的决定**（它看得见错误码和现场），
/// 不是文案关键词的巧合。传输类故障（emit 失败、应答通道被回收）同样按终局处理：
/// 宁可让 AI 明确地再发一次，也不要有一条隐形的第二通道。
pub fn non_retryable_failure(action: &str, err: String) -> ToolOutput {
    ToolOutput {
        success: false,
        result: format!(
            "[canvas_ops:{}] {} | 这次失败不会被自动重放（画布写动作重放就是二次改动）—— 要再试请你自己重新发起",
            action, err
        ),
        metadata: json!({ "action": action, "retryable": false }),
        images: None,
    }
}

/// `preview_screenshot` 的诚实降级（与外部 HTTP/MCP 入口同口径）。
///
/// 三条铁律：① 结构化快照**不是**像素图，回包必须带 `fallback:true`；
/// ② 真截图失败必须带 `captureError` 原文与 `howToFix` 修复步骤，不许静默当成功；
/// ③ 降级本身也失败时，主诊断不许被次级失败吞掉。
async fn honest_screenshot_fallback(
    app: &AppHandle,
    pending: &std::sync::Arc<PendingCanvasOps>,
    args: &Value,
    target: Option<String>,
    wait_secs: u64,
    reason: &str,
    capture_error: Option<&str>,
) -> Result<Value, String> {
    let snapshot = match dispatch_canvas_op(
        app, pending, "preview_snapshot", args, target, wait_secs, "in-app",
    )
    .await
    {
        Ok(v) => v,
        Err(e) => json!({ "snapshotError": e }),
    };
    let mut data = match snapshot {
        Value::Object(m) => Value::Object(m),
        other => json!({ "snapshot": other }),
    };
    if let Some(obj) = data.as_object_mut() {
        obj.insert("fallback".to_string(), json!(true));
        obj.insert("source".to_string(), json!("preview_screenshot"));
        obj.insert(
            "note".to_string(),
            json!("本次返回的是 preview_snapshot 结构化快照（组件树 + 几何），不是像素截图。"),
        );
        obj.insert("reason".to_string(), json!(reason));
        if let Some(e) = capture_error {
            obj.insert("captureError".to_string(), json!(e));
            obj.insert(
                "howToFix".to_string(),
                json!(crate::interface::agent_api::preview_fix_hint(e)),
            );
        }
    }
    Ok(data)
}

#[async_trait]
impl AgentTool for CanvasOpsTool {
    fn name(&self) -> &str {
        "canvas_ops"
    }

    fn description(&self) -> &str {
        "Directly operate the website scene CURRENTLY OPEN in the WebCraft site editor. \
This is the AI-as-developer channel: you are the decision maker and may set any element the editor \
exposes - components (type/config/geometry/visibility), canvas (width/height/background/padding/\
fontFamily/fitMode/SEO), theme tokens (brand/surface/text/shape/type). \
COLD START (no editor window yet): capabilities (full self-description of every action, no host needed) -> scene_read {detail:'list'} (persisted source of truth) -> stage_editor {sceneId} (opens the editor in the main window) -> overview (confirms the host is live). Every other action times out with WC_CANVAS_NO_EDITOR until stage_editor succeeds. \
DESTRUCTIVE actions (see capabilities.destructive) MUST carry args.confirm=true on BOTH channels: it is the guardrail flag AND the editor's own gate for deleting a non-empty layer (layer_remove refuses without it). On the external HTTP/MCP entry a checkpoint is saved first, the reply carries _guard.checkpointId and audit_read shows the trail; on this in-app channel the user's permission card is the confirmation. \
LAYOUT: layout_get {id} reads a container's spec and child geometry; layout_set {id, layout:{mode:'grid'|'row'|'column'|'stack', columns?, gap?, rowGap?, padding?, itemWidth?, itemHeight?, align?}} recomputes and writes child transforms. It is deterministic placement, NOT CSS flex/grid, so editor and published page stay identical. \
ACTIONS: overview (READ FIRST: scene + counts + action list + an `assembly` digest - the SAME digest plan_apply returns (layer shape, placement buckets, notRenderedRoots, needsAttention[]) - so you can never mistake a component that is placed but invisible for a healthy one), window_list \
(list editor-capable windows; use when several windows are open), component_schema (type -> registry \
truth: allowedKeys + fields; ALWAYS call before writing config), component_list {type?,layerId?,\
limit?,offset?}, component_get {id}, layer_tree {layerId?, includeComponents?} (the active view's \
layer/group tree with per-layer component placement - the structure readback for self-review), \
component_add {type, config?, transform?{x,y,width,height}, \
parentId?, layerId?, name?}, component_update {id, config?, transform?, name?, visible?, locked?} \
(merge semantics), component_config_set {id, patch:{key:value}} (config keys in one batch; a null \
value DELETES that key - merge semantics cannot delete), component_field_set {id, field, path, value} \
(writes INSIDE one structured field - e.g. {field:'menuItems', path:'1.href', value:'view_about'} to \
point the 2nd nav item at a page; the read-modify-write uses the same codec as the property panel, so \
the stored shape matches what a human edit produces), component_remove {id} (cascades children), canvas_get, canvas_set {canvas:{...}} \
(deep-merges background/padding/metadata - partial sub-objects are fine), theme_get, \
theme_set {theme:{...}} (opens the theme if off; pass full:true to replace wholesale incl. scheme)., \
checkpoint_save {label?} / checkpoint_list / checkpoint_restore {id} (scene checkpoints - rule 10), \
plan_apply {ops:[{action,args?},...], atomic?} (one batched assembly pass - rules 8/9; the reply already carries an `assembly` digest - layer shape + placement accounting over ROOT components only: renderable / inGroup / inHiddenLayer / inOrphanLayer / unassigned / selfHidden, plus notRenderedRoots and needsAttention[] - so reviewing a batch does NOT cost an extra layer_tree round-trip, use layer_tree only for per-component detail. Note the canvas and the published output do not filter layers identically (codegen ignores layer type and layer-tree depth), so inGroup/inOrphanLayer/unassigned mean 'invisible in the editor, possibly still published' - move them back onto a visible layer), \
component_catalog {query?,category?,limit?,offset?,categories?} + field_types {kind?} (the component manual - rule 2)., \
event_actions_doc {componentType?} / event_list (the interaction manual) + event_bind {binding:{sourceComponentId,sourceEvent,targetComponentId,targetAction,params?,condition?,throttle?,debounce?,enabled?}} / event_update {id, ...改动} / event_unbind {id}. \
action_invoke {componentId, action, params?} (刀50b: fire ONE runtime action through the editor's real event engine - only canvas-safe actions run; navigation/view-switch/api/sound/script are refused with WC_ACTION_DENIED, and it creates NO persistent binding). \
LAYER ASSEMBLY (刀47D - the scaffold itself is writable, so stop deleting-and-rebuilding to move things): layer_add {kind?(layer|group, default layer), name?, parentId?, color?(#hex), order?(>=0)}, layer_update {layerId, name?, visible?, locked?, opacity?(0-1), color?(#hex)}, layer_move {layerId, parentId? (null=move to root, omit=keep parent), order?}, layer_remove {layerId, confirm?}, component_move_to_layer {componentId, layerId} or the batch form {componentIds:[...], layerId} (max 100 per call; the whole list is pre-checked and NOTHING moves if one id is missing/locked; reply moved[] is per-item from->to truth, and a whole subtree moves by listing the child ids too). \
GEOMETRY (刀64 - stop aligning by hand): component_align {componentIds:[...], align?(left|hcenter|right|top|vcenter|bottom), distribute?(x|y), gap?(>=0), equalSize?(width|height|both), sizeRef?(max|min|first, default max)} sets a RELATION over N components (>=2, max 100) in one call - do NOT compute coordinates yourself and fire N component_update calls: models miscount and leave 3px-off rows. Fixed order = equalSize -> align -> distribute, so the second call converges instead of oscillating. align and distribute on the SAME axis contradict each other and are refused (call twice). The whole list is pre-checked (missing/locked = zero movement), only the keys that actually change are written, and moved[] is per-item from->to truth read back from the store. One undo boundary is pushed for the batch, but the editor's own debounced transform push adds an empty slot, so it takes TWO Ctrl+Z presses to return to before-align (reported as warning undo-boundary). Rotation is not accounted for: a rotated component's visual bounding box is larger than its stored rect, reported as warning rotation-unaccounted. Non-desktop breakpoints write responsiveOverrides, leaving desktop untouched (warning breakpoint-overrides). \
Layer fields with NO consumer in canvas rendering or published output (blendMode/isBackground/background/metadata - gate-verified 刀61: the layer panel stores them, nothing renders them) are REFUSED with a specific droppedKeys reason - not a naming error, writing them would change nothing on screen; for the real page background use canvas_set {canvas:{background}}. \
A group is ORGANIZATION-ONLY: the canvas renders type=layer, so a component placed in a group DISAPPEARS - component_move_to_layer refuses group targets (WC_CANVAS_NOT_RENDER_LAYER). layer_remove cascades: child layers AND every component inside them go with it - it refuses unless the subtree is empty or you pass confirm:true (BOTH channels need this same key; on the external HTTP/MCP entry the guardrail snapshots and audits before it runs), and confirm:true is only for what the USER explicitly asked to delete. layer_remove is refused inside plan_apply (a batch card cannot name what it destroys). Locked layers refuse every write except an explicit locked:false. \
HONEST-BY-DESIGN: every write returns the REAL post-write value plus droppedKeys[] (keys rejected by \
the registry/canvas gates) and warnings[] - read them, never assume the write landed as you sent it. \
HARD RULES: 1) writes mark the scene dirty and the editor AUTO-SAVES within ~1s, so never say 'nothing \
is saved'; component/canvas edits are Ctrl+Z-able, THEME edits are NOT (theme_get first to keep a copy). \
2) Only the active view of the open scene - if overview shows a different site/page than the user \
means, STOP and ask them to open/switch it (or pass windowLabel). 3) Never guess config keys: unknown \
keys are dropped and reported. 4) NEVER delete or lock anything the user did not explicitly ask for."
    }

    fn parameters(&self) -> Value {
        json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": CANVAS_OPS_ACTIONS,
                    "description": action_enum_help(),
                },
                "args": {
                    "type": "object",
                    "description": "Action arguments. schema: {type}; get/remove: {id}; list: {type?, layerId?, limit?, offset?}; layer_tree: {layerId?, includeComponents?(default true)}; add: {type, config?, transform?{x,y,width,height}, parentId?, layerId?, name?}; update: {id, config?, transform?, name?, visible?, locked?}; component_config_set: {id, patch:{key:value}} (null value deletes the key); component_field_set: {id, field, path, value} (path inside one structured field, e.g. path:'1.href' inside field:'menuItems'); canvas_set: {canvas:{width?,height?,minHeight?(200-8640),background?,padding?,fontFamily?,maxWidth?|null,metadata?,fitMode?(contain|width-fill)}}; theme_set: {theme:{scheme?,brand?,surface?,text?,shape?,type?,full?}}; view_add: {name}; \
view_remove/view_switch/view_rename: {viewId} (rename also needs {name}); view_set_path: {viewId, path} \
(empty string clears); api_set: {api:{baseUrl?,authEnabled?,defaultHeaders?,timeout?,siteMode?,loadingFeedback?}}; \
datasource_add: {name, dataMode:'static'|'api', staticData?|apiUrl?|apiPath?, apiMethod?, apiHeaders?, apiParams?, enabled?, description?}; \
datasource_update/datasource_remove: {id}. action_invoke: {componentId, action, params?} - action must be a canvas-safe builtin (see event_actions_doc; refused set: navigate/navigateToScene/openDialog/switchView/callApi/playSound/executeScript). \
layer_add: {kind?(layer|group), name?, parentId?, color?(#hex), order?(>=0 integer)}; layer_update: {layerId, name?, visible?, locked?, opacity?(0-1), color?(#hex)} (blendMode/isBackground/background/metadata are dead fields with no renderer - gate refuses with reason); layer_move: {layerId, parentId?(null=root, omit=keep), order?(>=0)}; layer_remove: {layerId, confirm?(required true when the layer still holds components)}; component_move_to_layer: {componentId, layerId} or {componentIds:[...], layerId} (layer only, never a group; <=100 ids; batch is pre-checked so a bad id moves nothing); component_align: {componentIds:[...](>=2,<=100), align?(left|hcenter|right|top|vcenter|bottom), distribute?(x|y), gap?(number>=0), equalSize?(width|height|both), sizeRef?(max|min|first)} (one relation over N components; align+distribute on the same axis is refused; nothing moves if one id is missing/locked). \
config keys must exist in the component's registry schema (call component_schema first)."
                },
                "windowLabel": {
                    "type": "string",
                    "description": "Optional target window label (see window_list). Use it whenever more than one editor window may be open: the request then goes to that window only and replies from anywhere else are rejected, so you cannot edit the wrong site by accident."
                },
                "waitSecs": {
                    "type": "integer",
                    "description": "Optional reply timeout 5-120s (default 25). A timeout means the site editor is not open with a loaded scene - ask the user to open it, do not retry blindly."
                }
            },
            "required": ["action"]
        })
    }

    fn category(&self) -> &str {
        "other"
    }

    fn risk_level(&self, params: &Value) -> crate::plugins::ai_agent::permission::ToolRiskLevel {
        use crate::plugins::ai_agent::permission::ToolRiskLevel;
        let action = params["action"].as_str().unwrap_or_default();
        if is_read_action(action) {
            return ToolRiskLevel::Informational;
        }
        // 破坏性动作在外部入口要 `args.confirm=true` + 自动存版 + audit.jsonl；
        // 内置入口没有参数式护栏，靠**权限卡**兜住同一类风险。默认 Confirm 模式的
        // 阈值是 High（permission.rs:44），所以升到 High 才会真的弹卡 —— 两条入口
        // 因此都要求「人点一次头」，不再出现「外部要确认、内置自动删」的双标。
        if find_action(action).is_some_and(|e| e.destructive) {
            return ToolRiskLevel::High;
        }
        // 批量里夹带破坏性动作同样不许蒙混过关（外部 needs_guard 也是这个判据）。
        if action == "plan_apply"
            && params["args"]["ops"].as_array().is_some_and(|ops| {
                ops.iter().any(|op| {
                    op.get("action")
                        .and_then(|v| v.as_str())
                        .and_then(find_action)
                        .is_some_and(|e| e.destructive)
                })
            })
        {
            return ToolRiskLevel::High;
        }
        // 普通写：内存态、可撤销、不落库 → Moderate（会改用户正在编辑的东西，但不 Critical）
        ToolRiskLevel::Moderate
    }

    fn permission_description(&self, params: &Value) -> String {
        let action = params["action"].as_str().unwrap_or_default();
        describe_call(action, &params["args"])
    }

    async fn execute(&self, params: Value) -> Result<ToolOutput, String> {
        let action = match normalize_action(params["action"].as_str()) {
            Ok(a) => a,
            // 词表都没进就不存在副作用，但它同样是**确定性**失败（重试一百次也是同一个答案），
            // 交给引擎的关键词裁决只会让它白跑三轮 —— 一并走终局。
            Err(e) => return Ok(non_retryable_failure("(unknown)", e)),
        };
        let empty = json!({});
        let args = params.get("args").cloned().unwrap_or(empty);
        let wait_secs = params["waitSecs"].as_u64().unwrap_or(DEFAULT_WAIT_SECS);
        let wait_secs = wait_secs.clamp(5, 120);

        // window_list 纯 Rust 应答：列窗口不需要惊动前端（见关联函数 list_windows_data）
        if action == "window_list" {
            let data = list_windows_data(&self.app);
            return Ok(ToolOutput {
                success: true,
                result: format!("```json\n{}\n```", data),
                metadata: data,
            
                images: None,});
        }

        // Architecture Phase 3: Rust-native control plane. These actions must
        // work BEFORE any editor window exists — routing them to the frontend
        // would reproduce the scene_open deadlock the staging line exists for.
        if matches!(action, "capabilities" | "scene_read" | "stage_editor" | "audit_read" | "preview_open" | "contract_sync") {
            let data = match action {
                "capabilities" => Ok(native::capabilities_snapshot()),
                "scene_read" => native::scene_read(&self.app, &args),
                "stage_editor" => native::stage_editor(&self.app, &args, wait_secs).await,
                "audit_read" => crate::canvas_ops::audit::audit_read(&self.app, &args),
                "preview_open" => native::preview_open(&self.app, &args, wait_secs).await,
                "contract_sync" => native::contract_sync(&self.app, &args),
                _ => unreachable!(),
            };
            let data = match data {
                Ok(v) => v,
                Err(e) => return Ok(non_retryable_failure(action, e)),
            };
            return Ok(ToolOutput {
                success: true,
                result: format!("```json\n{}\n```", data),
                metadata: data,
                images: None,
            });
        }

        // 刀 45：指定窗口 = 单点投递（拿不到该窗口就直接报错，绝不退回广播）
        let target = params
            .get("windowLabel")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        // 视觉回读第二段：preview_screenshot。
        // - 视觉模型（vision_enabled）→ 原生截预览窗口像素图，把图作为 images 挂回包，模型亲眼看产物；
        // - 非视觉模型 → 动作内部退化为 preview_snapshot 结构化文本（传统推理，与直接调 preview_snapshot 等价）。
        // 这一支必须在 dispatch 之前分流：它不惊动前端执行端，是 Rust 侧就地完成的纯读操作。
        if action == "preview_screenshot" {
            // 与外部入口同一套语义：先争取真像素图；拿不到就诚实降级成结构化快照，
            // 并把失败原因与修复步骤一并交回，绝不把组件树冒充成截图。
            let (reason, capture_error) = if !self.vision_enabled {
                ("当前模型不支持视觉输入，未尝试像素截图", None)
            } else {
                match capture_preview_window(&self.app, target.clone()).await {
                    Ok(image_url) => {
                        return Ok(ToolOutput {
                            success: true,
                            result: "已截取当前预览窗口的像素图（见下方图片）。请用你的视觉能力核对：布局是否对齐、\
有无元素溢出/遮挡、图片是否裂图、字体与配色是否如预期、与你的搭建意图是否一致；发现问题直接用 canvas_ops 修正。"
                                .to_string(),
                            metadata: json!({
                                "source": "preview_screenshot",
                                "note": "pixel screenshot of the live preview window (vision feedback)",
                                "fallback": false,
                                "target": target.clone().unwrap_or_default(),
                            }),
                            images: Some(vec![ImageContent {
                                url: image_url,
                                media_type: Some("image/png".to_string()),
                            }]),
                        });
                    }
                    Err(e) => ("像素截图失败，已降级为结构化快照", Some(e)),
                }
            };
            let data = honest_screenshot_fallback(
                &self.app,
                &self.pending,
                &args,
                target.clone(),
                wait_secs,
                reason,
                capture_error.as_deref(),
            )
            .await
            .unwrap_or_else(|e| json!({ "fallback": true, "snapshotError": e }));
            return Ok(ToolOutput {
                success: true,
                result: format!("```json\n{}\n```", data),
                metadata: data,
                images: None,
            });
        }

        // 破坏性动作记账：外部入口由 guardrails 写带 checkpointId 的完整条目，
        // 内置入口在这里补上同一份账 —— 否则 audit_read 只能看到外部 Agent 动过
        // 什么，内置 AI 删掉的组件在账上完全隐形（护栏双标的最后一处）。
        let destructive = find_action(action).is_some_and(|e| e.destructive);
        let audit = |ok: bool, err: Option<&str>| {
            if destructive
                && !crate::canvas_ops::audit::record_action(
                    &self.app, "in-app", action, &args, ok, err, "permission-card",
                )
            {
                tracing::warn!(
                    "[canvas_ops] 内置通道审计写入失败：action={} ok={}",
                    action, ok
                );
            }
        };
        let data = match dispatch_canvas_op(
            &self.app,
            &self.pending,
            action,
            &args,
            target,
            wait_secs,
            "in-app",
        )
        .await
        {
            Ok(v) => {
                audit(true, None);
                v
            }
            Err(e) => {
                audit(false, Some(e.as_str()));
                // 外部 HTTP/MCP 入口会把「组件其实在另一个视图」的纠正附到错误上；
                // 内置工具走的是同一个执行器，不该比外部少这一条自救信息。
                let err = crate::interface::agent_api::enrich_not_found(&self.app, action, &args, Err(e))
                    .expect_err("输入是 Err，enrich_not_found 不会把它变成 Ok");
                return Ok(non_retryable_failure(action, err));
            }
        };
        Ok(ToolOutput {
            success: true,
            result: format!("```json\n{}\n```", data),
            metadata: data,
        
            images: None,})
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    // 仅测试用到的共享内核符号单独引，避免主文件为了迁就测试留一堆 unused re-export。
    use crate::canvas_ops::{
        build_request_payload, is_probe_allowed, reply_to_result, ResolveOutcome,
        REJECTED_DATA_MAX_CHARS,
    };

    #[test]
    fn normalize_action_accepts_vocab_and_rejects_unknown() {
        assert_eq!(
            normalize_action(Some("component_add")).unwrap(),
            "component_add"
        );
        let e = normalize_action(Some("delete_site")).unwrap_err();
        assert!(e.starts_with("WC_CANVAS_BAD_ACTION"), "{}", e);
    }

    #[test]
    fn payload_is_passthrough_and_shape_stable() {
        let a = build_request_payload("r1", "component_list", &json!({"limit": 5}), "in-app", None);
        let b = build_request_payload("r1", "component_list", &json!({"limit": 5}), "in-app", None);
        assert_eq!(a.to_string(), b.to_string());
        assert_eq!(a["requestId"], "r1");
        assert_eq!(a["args"]["limit"], 5);
        assert_eq!(a["source"], "in-app");
        let c = build_request_payload("r2", "overview", &Value::Null, "http", None);
        assert_eq!(c["args"], json!({}));
        assert_eq!(c["source"], "http");
        // 同一 requestId / 同一动作，仅来源不同时必须可区分 —— 否则前端检查点
        // 与审计又会退回「谁改的都叫 agent」。
        let ext = build_request_payload("r1", "component_list", &json!({"limit": 5}), "mcp", None);
        assert_ne!(a["source"], ext["source"]);
    }

    #[test]
    fn describe_call_surfaces_target() {
        let d = describe_call("component_remove", &json!({"id": "comp_9"}));
        assert!(d.contains("comp_9"), "{}", d);
        let r = describe_call("overview", &json!({}));
        assert!(r.contains("当前活动视图"), "{}", r);
    }

    // ────── 刀 47A：词表扩到画布/主题/窗口自省 ──────

    #[test]
    fn vocab_covers_canvas_theme_and_window_list() {
        for a in ["window_list", "canvas_get", "canvas_set", "theme_get", "theme_set"] {
            assert_eq!(normalize_action(Some(a)).unwrap(), a, "缺少动作 {}", a);
        }
        // 词表长度是刻意钉住的哨兵：增删动作必须连同双端词表、host 承接、说明书一起改，此处才允许改数
        // 第五十一轮 · 刀 47D：40 → 45（图层写侧五件，全部是写动作）
        // 第五十五轮 · 刀 64：45 → 46（component_align 批量几何，写动作）
        // 第六十七轮 · 刀 93：46 → 49（件级样式一件 + 件级绑定写/解两件，全是写动作）
        // 第七十二轮 · G2：49 → 50（preview_snapshot 结构化快照，读动作）
        // 视觉回读第二段：50 → 51（preview_screenshot 像素截图，读动作；视觉模型真截、非视觉退化为结构化快照）
        assert_eq!(CANVAS_OPS_ACTIONS.len(), crate::interface::agent_api::capabilities::CANVAS_OPS_ACTIONS.len());
        for a in ["checkpoint_save", "checkpoint_list", "checkpoint_restore"] {
            assert_eq!(normalize_action(Some(a)).unwrap(), a, "缺少检查点动作 {}", a);
        }
        for a in [
            "view_list",
            "view_add",
            "view_remove",
            "view_switch",
            "view_rename",
            "view_set_path",
            "api_get",
            "api_set",
            "datasource_list",
            "datasource_add",
            "datasource_update",
            "datasource_remove",
        ] {
            assert_eq!(normalize_action(Some(a)).unwrap(), a, "缺少刀 47B 动作 {}", a);
        }
    }

    #[test]
    fn read_actions_do_not_include_writes() {
        // 风险分档的依据：读侧 Informational 自动放行，写侧必须 Moderate 过权限卡
        for a in [
            "overview",
            "window_list",
            "component_catalog",
            "field_types",
            "event_actions_doc",
            "event_list",
            "canvas_get",
            "theme_get",
            "component_list",
            "layer_tree",
            "checkpoint_list",
            "view_list",
            "api_get",
            "datasource_list",
        ] {
            assert!(is_read_action(a), "{} 应判为读动作", a);
        }
        for a in [
            "canvas_set",
            "theme_set",
            "component_add",
            "component_update",
            "component_remove",
            "checkpoint_restore",
            "checkpoint_save",
            "view_add",
            "view_remove",
            "view_switch",
            "view_set_path",
            "api_set",
            "datasource_add",
            "datasource_remove",
            "plan_apply",
            "event_bind",
            "event_update",
            "event_unbind",
            "scene_open",
            "asset_import",
            "action_invoke",
            "layer_add",
            "layer_update",
            "layer_move",
            "layer_remove",
            "component_move_to_layer",
            "component_align",
            "component_style_set",
            "component_bind",
            "component_unbind",
        ] {
            assert!(!is_read_action(a), "{} 是写动作，不能免确认", a);
        }
    }

    #[test]
    fn component_style_and_binding_writes_are_named_on_their_cards() {
        // 刀 93：件级样式/绑定的权限卡必须点名"哪一件、几条、写还是删"。
        // 卡的措辞是用户唯一能在放行前看到的规模信息 —— 只写动作名等于让用户盲点头（刀 62 同一条教训）。
        let s = describe_call(
            "component_style_set",
            &json!({"id": "comp_7", "bp": "mobile", "style": {"opacity": 0.6, "color": "#333", "margin": null}}),
        );
        assert!(s.contains("comp_7") && s.contains("mobile"), "{}", s);
        assert!(s.contains("写 2 条") && s.contains("删 1 条"), "写/删条数必须显形：{}", s);
        let b = describe_call(
            "component_bind",
            &json!({"id": "comp_7", "sourceId": "ds_1", "targetProperty": "textContent"}),
        );
        assert!(b.contains("ds_1") && b.contains("textContent"), "{}", b);
        let u = describe_call("component_unbind", &json!({"id": "comp_7", "bindingId": "comp_7-bind-1"}));
        assert!(u.contains("comp_7-bind-1"), "{}", u);
        for a in ["component_style_set", "component_bind", "component_unbind"] {
            assert_eq!(normalize_action(Some(a)).unwrap(), a, "词表缺动作 {}", a);
            assert!(!is_probe_allowed(a), "{} 是写动作，自检必须拒", a);
        }
    }

    #[test]
    fn layer_writes_are_in_the_vocab_and_layer_tree_stays_a_read() {
        // 刀 47D：读侧 layer_tree（刀 47C）与写侧 layer_* 的分工不许因为前缀相同而糊掉
        for a in ["layer_add", "layer_update", "layer_move", "layer_remove", "component_move_to_layer"] {
            assert_eq!(normalize_action(Some(a)).unwrap(), a, "缺少刀 47D 动作 {}", a);
            assert!(!is_probe_allowed(a), "{} 是写动作，自检必须拒", a);
        }
        assert!(is_read_action("layer_tree"), "layer_tree 仍是读动作（自检可跑）");
    }

    #[test]
    fn action_enum_help_names_every_action_in_the_vocab() {
        // 刀 63：parameters() 里那句"都有哪些动作"必须由词表生成。第五十四轮实测发现它是手抄的 12 项
        // （词表已 45 项）—— 手册少列一个动作，等于 AI 不知道自己有那只手。这条测试把"手抄"这条路堵死：
        // 以后新增动作若忘了同步任何一处面向模型的说明，先在别处红，不等真机发现。
        let help = action_enum_help();
        let named: Vec<&str> = help.split(" | ").collect();
        assert_eq!(named.len(), CANVAS_OPS_ACTIONS.len(), "帮助语项数必须与词表一一对应");
        for a in CANVAS_OPS_ACTIONS {
            assert!(named.contains(a), "帮助语漏了动作 {}", a);
        }
    }

    // ─────── 刀 60：执行端自检（canvas_ops_probe）的边界 ───────

    #[test]
    fn probe_allows_reads_that_actually_reach_the_frontend() {
        // 自检的目的 = 证明"前端执行端接得住"，所以凡是要经过 host 的读动作都该放行
        assert!(is_probe_allowed("overview"), "overview 是推荐自检动作");
        for a in [
            "component_list",
            "component_get",
            "component_schema",
            "layer_tree",
            "canvas_get",
            "theme_get",
            "checkpoint_list",
            "view_list",
            "api_get",
            "datasource_list",
            "component_catalog",
            "field_types",
            "event_actions_doc",
            "event_list",
            "scene_list",
        ] {
            assert!(is_probe_allowed(a), "{} 是读动作，探针应放行", a);
        }
    }

    #[test]
    fn probe_refuses_window_list_because_it_never_leaves_rust() {
        // 这一条是探针存在意义的一半：window_list 由 Rust 就地应答，
        // 自检它 = 拿 Rust 的应答冒充前端的应答 = 假阳性（比红灯更坏）
        assert!(is_read_action("window_list"), "前提：window_list 仍是读动作");
        assert!(
            !is_probe_allowed("window_list"),
            "探针不许把纯 Rust 应答算成前端就位"
        );
    }

    #[test]
    fn probe_refuses_every_write_action() {
        // 界面后门不开：写必须留在 AI 工具面上过权限卡 + 首次写自动检查点
        for a in [
            "component_add",
            "component_update",
            "component_remove",
            "canvas_set",
            "theme_set",
            "view_add",
            "view_remove",
            "view_switch",
            "view_rename",
            "view_set_path",
            "api_set",
            "datasource_add",
            "datasource_update",
            "datasource_remove",
            "event_bind",
            "event_update",
            "event_unbind",
            "plan_apply",
            "checkpoint_save",
            "checkpoint_restore",
            "scene_open",
            "asset_import",
            "action_invoke",
            "layer_add",
            "layer_update",
            "layer_move",
            "layer_remove",
            "component_move_to_layer",
            "component_align",
        ] {
            assert!(!is_probe_allowed(a), "{} 是写动作，探针必须拒", a);
        }
        // 词表外的名字同样不放行（探针不扩词表）
        assert!(!is_probe_allowed("delete_site"));
    }

    #[test]
    fn probe_allowance_is_derived_from_read_only_rule_never_hand_listed() {
        // 派生关系锁死：探针可用 ≡ 读动作 − window_list。
        // 以后往词表加动作，必须先回答"它是读还是写"，这条测试才会放行 —— 防止新动作被默认算进自检
        for a in CANVAS_OPS_ACTIONS {
            assert_eq_probe(*a);
        }
    }

    /// 派生关系的断言体（单独抽出来，失败时报错信息能点名动作）
    fn assert_eq_probe(action: &str) {
        assert_eq!(
            is_probe_allowed(action),
            is_read_action(action) && action != "window_list",
            "{} 的探针判定与「读动作 − window_list」不一致",
            action
        );
    }

    #[test]
    fn describe_call_action_invoke_shows_component_and_runtime_action() {
        // 刀 50b：权限卡必须点名"对哪个组件发射哪个动作"，且如实说明是发射一次而非持久交互
        let d = describe_call("action_invoke", &json!({"componentId": "comp_7", "action": "hide"}));
        assert!(d.contains("comp_7"), "{}", d);
        assert!(d.contains("hide"), "{}", d);
        assert!(d.contains("非持久交互"), "{}", d);
    }

    #[test]
    fn describe_call_layer_writes_name_the_real_target() {
        // 刀 47D：权限卡必须点名"哪一层"，尤其 layer_remove —— 它是连带删组件的破坏性动作，
        // 用户在卡片上要看得见对象，不能只看到 "canvas_ops：layer_remove（目标：当前活动视图）"
        let rm = describe_call("layer_remove", &json!({ "layerId": "L7", "confirm": true }));
        assert!(rm.contains("L7"), "{}", rm);
        assert!(rm.contains("连带"), "{}", rm);
        let mv = describe_call("component_move_to_layer", &json!({ "componentId": "c3", "layerId": "L9" }));
        assert!(mv.contains("c3") && mv.contains("L9"), "{}", mv);
        let add = describe_call("layer_add", &json!({ "kind": "group", "name": "首屏", "parentId": "L1" }));
        assert!(add.contains("分组") && add.contains("首屏") && add.contains("L1"), "{}", add);
        // 只读的 layer_tree 不许被写成"删"的字样（前缀同为 layer_，靠显式分支分开）
        let tree = describe_call("layer_tree", &json!({}));
        assert!(tree.contains("只读"), "{}", tree);
        assert!(!tree.contains("删"), "{}", tree);
    }

    #[test]
    fn describe_call_names_canvas_and_theme_targets() {
        assert!(describe_call("canvas_set", &json!({"canvas": { "width": 1920 }})).contains("画布"));
        assert!(describe_call("theme_set", &json!({"theme": { "brand": {} }})).contains("主题"));
        // 权限卡必须说实话：自动保存已存在，不能再写"保存由用户执行"
        assert!(describe_call("canvas_set", &json!({})).contains("自动保存"));
    }

    // ────── 刀 45：窗口定向（防多编辑器窗口抢答改错站） ──────

    #[tokio::test]
    async fn wrong_window_reply_is_dropped_and_pending_survives() {
        let p = PendingCanvasOps::new();
        let mut rx = p.register("r1", Some("main".into())).await;
        // 别的窗口抢答 → Mismatch，且登记项必须留着
        assert_eq!(p.resolve("r1", "ai-editor-1", json!({"ok": true})).await, ResolveOutcome::Mismatch);
        // 正确窗口再答 → 命中
        assert_eq!(p.resolve("r1", "main", json!({"ok": true, "data": {"a": 1}})).await, ResolveOutcome::Delivered);
        assert!(rx.try_recv().is_ok());
        // 消费后重复应答幂等
        assert_eq!(p.resolve("r1", "main", json!({"ok": true})).await, ResolveOutcome::Unknown);
    }

    #[tokio::test]
    async fn untargetted_request_accepts_any_window() {
        let p = PendingCanvasOps::new();
        let mut rx = p.register("r2", None).await;
        assert_eq!(p.resolve("r2", "whatever", json!({"ok": false, "error": "x"})).await, ResolveOutcome::Delivered);
        assert!(rx.try_recv().is_ok());
    }

    // ────── 刀 62-C：失败回包的 data 不许被派发层吃掉（装配事故现场必须到 AI 眼前） ──────

    #[test]
    fn ok_reply_passes_data_through_untouched() {
        let ok = reply_to_result(&json!({"ok": true, "data": {"appliedCount": 12, "assembly": {"layerTotal": 3}}})).unwrap();
        assert_eq!(ok["appliedCount"], 12);
        assert_eq!(ok["assembly"]["layerTotal"], 3);
        // 缺 data 也不许报错：回包形状的解释权在执行器，派发层只搬运
        assert_eq!(reply_to_result(&json!({"ok": true})).unwrap(), json!({}));
    }

    #[test]
    fn rejected_reply_keeps_the_scene_evidence() {
        // 这一条锁的是本轮真正修掉的病：执行器写着"逐条见 failed[]"，而旧代码只搬 error 文案，
        // failed[] / rolledBack / soft[] 全部死在派发层 —— AI 只能凭猜重试整批装配。
        let err = reply_to_result(&json!({
            "ok": false,
            "error": "WC_CANVAS_PLAN_PARTIAL: 2/5 条失败（atomic=false，已尽力应用）；逐条见 failed[]",
            "data": {"appliedCount": 3, "failed": [{"index": 1, "action": "component_update", "error": "WC_CANVAS_NOT_FOUND: 组件 ghost 不在"}], "rolledBack": false}
        }))
        .unwrap_err();
        assert!(err.starts_with("WC_CANVAS_FRONTEND_REJECTED:"), "{}", err);
        assert!(err.contains("WC_CANVAS_PLAN_PARTIAL"), "原文案一个字不许丢：{}", err);
        assert!(err.contains("component_update"), "失败的 action 必须点名：{}", err);
        assert!(err.contains("\"index\":1"), "第几条失败必须看得见：{}", err);
        assert!(err.contains("别忽略它"), "要明说这段 JSON 是证据不是噪音：{}", err);
    }

    #[test]
    fn rejected_reply_without_data_does_not_grow_noise() {
        // 没有附带的失败就保持一行短文案 —— 每条错误都拖一串 `{}` 只会稀释上下文
        let plain = reply_to_result(&json!({"ok": false, "error": "WC_CANVAS_LOCKED: 组件被锁定"})).unwrap_err();
        assert_eq!(plain, "WC_CANVAS_FRONTEND_REJECTED: WC_CANVAS_LOCKED: 组件被锁定");
        let empty_obj = reply_to_result(&json!({"ok": false, "error": "x", "data": {}})).unwrap_err();
        assert!(!empty_obj.contains("附带"), "{}", empty_obj);
        // 连 error 都没有（前端 bug）也不许 panic，更不能报成成功
        let no_err = reply_to_result(&json!({"ok": false})).unwrap_err();
        assert!(no_err.contains("没有 error 文案"), "{}", no_err);
    }

    #[test]
    fn rejected_reply_truncates_huge_evidence_instead_of_dropping_it() {
        // 整批 500 条全挂时 data 能到十几万字符：必须截，但截的是尾部、留的是头部 + 明示被截
        let big = json!({"ok": false, "error": "WC_CANVAS_PLAN_PARTIAL", "data": {"failed": (0..500).map(|i| json!({"index": i, "action": "component_update", "error": "WC_CANVAS_NOT_FOUND"})).collect::<Vec<_>>()}});
        let err = reply_to_result(&big).unwrap_err();
        assert!(err.chars().count() < REJECTED_DATA_MAX_CHARS + 2_000, "回包体积失控：{} 字符", err.chars().count());
        assert!(err.contains("\"index\":0"), "头部证据必须在：{}", &err[..200.min(err.len())]);
        assert!(err.contains("截断"), "必须说清被截过，不能让 AI 以为看到了全部：{}", err);
    }

    #[test]
    fn permission_card_names_the_batch_size() {
        // 刀 62：批量挪层的授权规模必须写在权限卡上 —— 单件形态只会报第一个 id，
        // 用户在不知道"这是 30 件"的情况下点了同意，那是设计上的欺骗。
        let one = describe_call("component_move_to_layer", &json!({"componentId": "c1", "layerId": "L2"}));
        assert!(one.contains("c1") && !one.contains("共"), "单件不许被写成批量：{}", one);
        let many = describe_call(
            "component_move_to_layer",
            &json!({"componentIds": ["a", "b", "c", "d"], "layerId": "L2"}),
        );
        assert!(many.contains("共 4 件"), "批量要点名件数：{}", many);
        assert!(many.contains("a") && many.contains("L2"), "样本 id 与目标层都要看得见：{}", many);
        // 两种形态同时给也不能漏计（执行器取并集，卡片就得说同样的话）
        let both = describe_call(
            "component_move_to_layer",
            &json!({"componentId": "x", "componentIds": ["y"], "layerId": "L1"}),
        );
        assert!(both.contains("共 2 件"), "并集口径要与执行器一致：{}", both);
    }

    #[test]
    fn permission_card_names_the_alignment_relation_and_size() {
        // 刀 64（第五十五轮）：批量几何改的是**一排**东西的位置。卡片上必须看得见件数与关系，
        // 否则用户批准"把 30 件摞到一起"时看到的字和"挪一件"一模一样。
        let many = describe_call(
            "component_align",
            &json!({"componentIds": ["a", "b", "c", "d", "e"], "align": "left", "distribute": "x"}),
        );
        assert!(many.contains("共 5 件"), "批量要点名件数：{}", many);
        assert!(many.contains("对齐 left") && many.contains("等间距 x"), "关系要写出来，不能只说改了坐标：{}", many);
        let one = describe_call("component_align", &json!({"componentIds": ["z"], "equalSize": "width"}));
        assert!(one.contains("z") && one.contains("等尺寸 width"), "单件也要看得见关系：{}", one);
        let bare = describe_call("component_align", &json!({"componentIds": ["a", "b"]}));
        assert!(bare.contains("未指定关系"), "关系没给也要如实说，不许显示成什么都没改：{}", bare);
    }

    // ────── 刀 66（第五十六轮）：画布侧失败是终局，引擎不许在背后重放 ──────

    #[test]
    fn canvas_side_failure_becomes_terminal_output_not_a_retryable_err() {
        // 这段文案不是编的：executor.ts:633 的闸门理由逐字就是「timeout 必须是正数（ms）」，
        // 它会随 api_set / plan_apply 的 droppedKeys 进附带数据 —— 而引擎判"可重试"看的是英文关键词。
        let hostile = "WC_CANVAS_FRONTEND_REJECTED: api_set 被闸门拦住 | 前端同时附回了现场数据（JSON，别忽略它）：\
                       {\"droppedKeys\":[{\"key\":\"timeout\",\"reason\":\"timeout 必须是正数（ms）\"}]}"
            .to_string();
        let out = non_retryable_failure("api_set", hostile);
        assert!(!out.success, "画布侧失败必须是 success:false，不能是 Err（Err 会进自动重试环）");
        assert!(out.result.contains("api_set"), "要点名是哪个动作失败的：{}", out.result);
        assert!(
            out.result.contains("WC_CANVAS_FRONTEND_REJECTED"),
            "错误码要原样在，界面与模型读的是同一颗码：{}",
            out.result
        );
        assert!(
            out.result.contains("timeout 必须是正数"),
            "现场数据一个字都不许删（这是刀 62-C 买回来的东西）：{}",
            out.result
        );
        assert!(
            out.result.contains("不会被自动重放"),
            "必须把\"没有隐形重试\"这件事说给模型听，它才知道自己在决定要不要再试：{}",
            out.result
        );
        assert_eq!(out.metadata["retryable"], json!(false));
    }

    #[test]
    fn execute_never_propagates_canvas_failures_as_err() {
        // 行为锁不住 async execute（要 AppHandle），于是锁源码：这条链路上不许再出现 `?`。
        // 任何一处 `.await?` 都是把"要不要重放"的决定权交还给关键词裁决 —— 刀 66 前就是这么坏的。
        let src = include_str_self();
        let start = src
            .find("async fn execute")
            .expect("execute 必须还在，别把工具本体删了");
        let end = src
            .find("#[cfg(test)]")
            .or_else(|| src.rfind("mod tests"))
            .expect("测试模块分隔标记");
        let body = &src[start..end];
        assert!(
            body.matches("non_retryable_failure(").count() >= 2,
            "词表校验与派发失败两处都要走终局：{}",
            body
        );
        assert!(!body.contains(".await?"), "派发失败不许再用 ? 冒泡：{}", body);
        assert!(
            !body.contains("normalize_action(params[\"action\"].as_str())?"),
            "未知动作同样不许冒泡：{}",
            body
        );
    }

    /// 读本文件源码用（编译期嵌入，路径不随工作目录变）。
    fn include_str_self() -> &'static str {
        include_str!("canvas_ops_tool.rs")
    }
}
