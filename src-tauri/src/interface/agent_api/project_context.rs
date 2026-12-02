//! 外部 Agent 的「项目目录上下文」—— `agent-api/project.json`（运行时动态生成）。
//!
//! 为什么必须单独一份文件：`agent-api/` 里的 `actions.json` / `openapi.json` /
//! `README.md` 是 **build.rs 从二进制内嵌的静态副本**，同一份内容会被写进每一个
//! 工作目录，天生不可能携带「这个目录到底是哪」的运行时事实。外部 AI 助手一进目录
//! 只读到「能调什么」，读不到「我在哪个项目、参考网站目录在哪」，无法定位到
//! 准确路径 —— 只能猜测，或返回询问用户。
//!
//! 本模块在**绑定目录 / 刷新契约**那一刻动态取数：
//!   - `sites.output_dir` / `sites.local_workdir` → `workDir`（可写工作目录）
//!   - 显式绑定 `.webcraft/reverse/source.json`   → `referenceDir`（最高优先级，用户在轻量窗口亲手选）
//!   - 反推作业 `<jobId>/source.json#referenceDir`→ `referenceDir`（旧作业的兜底）
//!   - `site.ir.json#source.localPath`            → 实际采集根（可能与参考目录不同）
//!   - `sites.source_dir`                        → `sourceDir`（被接管的目标项目根，仅兜底）
//!   - `scenes.metadata.localWorkDir`            → 该目录下的场景 id / 名称
//!   - `scenes.event_definitions` + `scenes.views[].eventBindings`
//!                                               → 站点级事件定义与引用计数（先定义、再绑定）
//! 并拼好全部绝对路径，写成 `{workDir}/agent-api/project.json`。
//!
//! ⚠️ 只把 **路径告诉** 外部 Agent，绝不把契约文件写进 `referenceDir`：
//! 参考网站目录是只读源，只读语义不变（`referenceDirReadOnly: true`）。
//! 所有路径都是运行时算出来的，绝不写死、绝不烘进编译期常量。

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU16, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::infra::storage::database::Database;
use crate::infra::storage::scene_repo::SceneRepo;
use crate::interface::commands::active_framework::read_active_framework_from;

pub const PROJECT_CONTEXT_FILE: &str = "project.json";

/// 本进程 Agent API **实际**监听端口。0 = 还没绑定成功（服务没起来 / 绑定失败）。
/// `bind_and_serve` 在默认端口被其他应用占用时会顺延 +1…+10，外部 Agent 不能
/// 凭 README 中的 18755 猜测，必须读取这里上报的真实值。
static AGENT_API_PORT: AtomicU16 = AtomicU16::new(0);

pub fn publish_agent_port(port: u16) {
    AGENT_API_PORT.store(port, Ordering::SeqCst);
}

fn agent_port() -> Option<u16> {
    let p = AGENT_API_PORT.load(Ordering::SeqCst);
    (p > 0).then_some(p)
}

/// 端点信息：进工作目录的外部 Agent 靠它找到「该打哪个端口、怎么确认没连错服务」。
fn endpoint_of() -> Value {
    let port = agent_port();
    let base = port.map(|p| format!("http://127.0.0.1:{p}"));
    json!({
        "serviceName": "web-craft",
        "productName": "WebCraft",
        "contractDigest": super::capabilities::CANVAS_OPS_CONTRACT_DIGEST,
        "defaultPort": super::DEFAULT_PORT,
        "port": port,
        "baseUrl": base,
        "healthUrl": base.as_ref().map(|b| format!("{b}/health")),
        "canvasOpsUrl": base.as_ref().map(|b| format!("{b}/canvas-ops")),
        "mcpUrl": base.as_ref().map(|b| format!("{b}/mcp")),
        "openapiUrl": base.as_ref().map(|b| format!("{b}/openapi.json")),
        // 端口被占时会自动顺延；desk-craft 等其他应用也可能占用 18755 并自称 agent-api。
        // 所以连接后必须校验 /health 的 serviceName + contractDigest，不能只看端口通不通。
        "identityCheck": "GET /health 后核对 serviceName='web-craft' 且 contractDigest 与本对象一致；不一致说明连到了其他应用，立即停用该端点",
        "portMayDiffer": "默认 18755 被占用时自动顺延 +1…+10；可用 WEBCRAFT_AGENT_PORT 显式指定。port=null 表示本进程尚未绑定成功，不要猜端口",
    })
}

/// 目录真实存在就 canonicalize（顺带消掉 `..` / 符号链接），不存在则原样回。
/// 绝不凭空编造一个看起来像绝对路径的值。
fn abs(p: &Path) -> String {
    fs::canonicalize(p)
        .map(|c| c.to_string_lossy().to_string())
        .unwrap_or_else(|_| p.to_string_lossy().to_string())
}

fn under(base: &str, rel: &str) -> String {
    Path::new(base).join(rel).to_string_lossy().to_string()
}

/// 按输出目录反查站点绑定。优先精确匹配 `output_dir`，再退 `local_workdir`。
fn site_of(db: &Database, work_dir: &str) -> Option<Value> {
    let conn = db.conn();
    let sql = "SELECT id, name, domain, binding_mode, source_dir, output_dir, write_policy, detected_framework \
               FROM sites WHERE output_dir = ?1 OR local_workdir = ?1 \
               ORDER BY (output_dir = ?1) DESC LIMIT 1";
    let mut stmt = conn.prepare(sql).ok()?;
    stmt.query_row([work_dir], |r| {
        let id: String = r.get(0)?;
        let name: String = r.get(1)?;
        let domain: Option<String> = r.get(2).ok();
        let binding_mode: Option<String> = r.get(3).ok();
        let source_dir: Option<String> = r.get(4).ok();
        let output_dir: Option<String> = r.get(5).ok();
        let write_policy: Option<String> = r.get(6).ok();
        let detected_framework: Option<String> = r.get(7).ok();
        Ok(json!({
            "id": id,
            "name": name,
            "domain": domain,
            "bindingMode": binding_mode,
            "sourceDir": source_dir,
            "outputDir": output_dir,
            "writePolicy": write_policy,
            "detectedFramework": detected_framework,
        }))
    })
    .ok()
}

/// 反查绑在该工作目录上的场景（按 `metadata.localWorkDir`，与 contract_sync 同一把尺）。
fn scenes_of(db: &Database, work_dir: &str) -> Vec<Value> {
    let Ok(all) = SceneRepo::get_all(db) else {
        return Vec::new();
    };
    let mut out: Vec<Value> = Vec::new();
    for sc in all {
        let meta: Value = serde_json::from_str(&sc.metadata).unwrap_or(Value::Null);
        let wd = meta
            .get("localWorkDir")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if wd.is_empty() || abs(Path::new(&wd)) != work_dir {
            continue;
        }
        let (view_count, event_definitions) =
            summarize_event_links(sc.event_definitions.as_deref(), sc.views.as_deref());
        let event_definition_count = event_definitions.len();
        let (site_mode, effective_site_mode, site_mode_source) = summarize_site_mode(
            sc.api_config.as_deref(),
            sc.data_sources.as_deref(),
            sc.views.as_deref(),
            sc.global_components.as_deref(),
        );
        out.push(json!({
            "id": sc.id,
            "name": sc.name,
            "updatedAt": sc.updated_at,
            "viewCount": view_count,
            "eventDefinitionCount": event_definition_count,
            "eventDefinitions": event_definitions,
            // 站点性质三件套（冷启动可读，不必等编辑器在线）：
            // siteMode = 用户声明（static/dynamic/auto）；effectiveSiteMode = 实际生效；
            // siteModeSource = explicit（用户显式指定）/ inferred（auto 按内容推断）。
            // 静态站不要配 baseUrl，事件里 callApi / 数据·阈值触发对它无意义；
            // 动态站装配后必须 api_set 配 baseUrl 或组件填绝对 apiUrl。
            "siteMode": site_mode,
            "effectiveSiteMode": effective_site_mode,
            "siteModeSource": site_mode_source,
            // 用户自定义的产物目录名（新建/编辑网站信息时写入 metadata.projectSlug）。
            // codegen 真正写盘用的是它，而不是 {workDir}/{framework}；null = 未自定义。
            "projectSlug": meta
                .get("projectSlug")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
        }));
    }
    // 最近更新的排前面：外部 Agent 默认就该操作用户最近在改的那个场景
    out.sort_by(|a, b| {
        b["updatedAt"]
            .as_i64()
            .unwrap_or(0)
            .cmp(&a["updatedAt"].as_i64().unwrap_or(0))
    });
    out
}

/// 站点性质三件套：(siteMode 原始声明, effectiveSiteMode 实际生效, siteModeSource)。
///
/// 推断口径与 TS `codegen/shared/apiClient.ts::inferSiteMode` 同律（只读投影，不改库）：
/// 任一全局数据源 `dataMode==="api"`（或旧字段 `type==="api"`）、任一视图组件或全局组件
/// `config.dataMode==="api"` 或 `config.dataSourceId` 指向 api 数据源 ⇒ dynamic；
/// 否则 static。用户显式指定 static/dynamic 时直接采纳（explicit）。
/// 各字段为 NULL / 解析失败时按空表处理，不报错。
///
/// `pub(crate)`：`native::scene_read` 的回包也带同一套三件套（与 project.json 同源，零第二实现）。
pub(crate) fn summarize_site_mode(
    api_config: Option<&str>,
    data_sources: Option<&str>,
    views: Option<&str>,
    global_components: Option<&str>,
) -> (Value, Value, Value) {
    let cfg: Value = api_config
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .unwrap_or(Value::Null);
    let declared = cfg
        .get("siteMode")
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .to_string();
    if declared == "static" || declared == "dynamic" {
        return (json!(declared), json!(declared), json!("explicit"));
    }

    let sources: Vec<Value> = data_sources
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        .unwrap_or_default();
    let is_api_source = |ds: &Value| {
        ds.get("dataMode").and_then(|v| v.as_str()) == Some("api")
            || ds.get("type").and_then(|v| v.as_str()) == Some("api")
    };
    let mut api_source_ids: Vec<String> = Vec::new();
    let mut has_api = sources.iter().any(|ds| {
        if is_api_source(ds) {
            if let Some(id) = ds.get("id").and_then(|v| v.as_str()) {
                api_source_ids.push(id.to_string());
            }
            true
        } else {
            false
        }
    });

    if !has_api {
        let views_json: Vec<Value> = views
            .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
            .unwrap_or_default();
        let globals_json: Vec<Value> = global_components
            .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
            .unwrap_or_default();
        let mut comp_groups: Vec<&Value> = globals_json.iter().collect();
        for v in &views_json {
            if let Some(comps) = v.get("components").and_then(|c| c.as_array()) {
                comp_groups.extend(comps.iter());
            }
        }
        'outer: for c in &comp_groups {
            let cfg_obj = match c.get("config").and_then(|x| x.as_object()) {
                Some(o) => o,
                None => continue,
            };
            let data_mode = cfg_obj.get("dataMode").and_then(|x| x.as_str());
            if data_mode == Some("api") {
                has_api = true;
                break 'outer;
            }
            if let Some(ds_id) = cfg_obj.get("dataSourceId").and_then(|x| x.as_str()) {
                if api_source_ids.iter().any(|id| id == ds_id) {
                    has_api = true;
                    break 'outer;
                }
            }
        }
    }

    let effective = if has_api { "dynamic" } else { "static" };
    (
        json!("auto"),
        json!(effective),
        json!("inferred"),
    )
}

/// 从落库的 `event_definitions`（网站级定义）与 `views`（各视图绑定）算出场景摘要：
/// 返回 (视图数, 定义列表[含 refCount])。
///
/// 关联口径与 Agent API `event_definition_refs` 一致：只认 `EventBinding.definitionId`。
/// 老场景 `event_definitions = NULL` / `views` 缺 `eventBindings` 时回落空表，不报错。
fn summarize_event_links(
    event_definitions: Option<&str>,
    views: Option<&str>,
) -> (usize, Vec<Value>) {
    let defs: Vec<Value> = event_definitions
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        .unwrap_or_default();
    let views: Vec<Value> = views
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        .unwrap_or_default();

    let mut refs: HashMap<String, usize> = HashMap::new();
    for v in &views {
        if let Some(list) = v.get("eventBindings").and_then(Value::as_array) {
            for b in list {
                if let Some(id) = b.get("definitionId").and_then(Value::as_str) {
                    if !id.is_empty() {
                        *refs.entry(id.to_string()).or_insert(0) += 1;
                    }
                }
            }
        }
    }

    let summarized: Vec<Value> = defs
        .iter()
        .filter_map(|d| {
            let id = d.get("id").and_then(Value::as_str)?;
            Some(json!({
                "id": id,
                "name": d.get("name").cloned().unwrap_or(Value::Null),
                "triggerSource": d.get("triggerSource").cloned().unwrap_or(Value::Null),
                "sourceEvent": d.get("sourceEvent").cloned().unwrap_or(Value::Null),
                "targetComponentId": d.get("targetComponentId").cloned().unwrap_or(Value::Null),
                "targetAction": d.get("targetAction").cloned().unwrap_or(Value::Null),
                "refCount": refs.get(id).copied().unwrap_or(0),
            }))
        })
        .collect();

    (views.len(), summarized)
}

/// 组装完整目录上下文。`db = None` 时如实标 degraded，不伪造站点/场景信息。
pub fn build_project_context(db: Option<&Database>, output_dir: &Path) -> Value {
    let work_dir = abs(output_dir);
    let generated_at_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (site, scenes, degraded) = match db {
        Some(d) => (site_of(d, &work_dir), scenes_of(d, &work_dir), false),
        None => (None, Vec::new(), true),
    };

    // 显式绑定优先：用户在轻量窗口里亲手选的参考项目，比任何历史反推作业都权威。
    let reverse = bound_reference_of(&work_dir).or_else(|| reverse_reference_of(&work_dir));
    // adopted 绑定下 source_dir == output_dir，是「被接管的目标项目根」，不是参考网站。
    let source_dir = site
        .as_ref()
        .and_then(|s| s["sourceDir"].as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| abs(Path::new(&s)));
    // 优先反推作业里用户显式选的参考网站目录（source.json#referenceDir）；
    // 没有作业才退回 adopted 接管的目标项目根。referenceDirSource 说明取自哪个字段，
    // 避免外部 Agent 将「采集时起服务的部署根」误认为用户选择的源站目录。
    let reference_dir = reverse
        .as_ref()
        .and_then(|r| r["referenceDirPath"].as_str())
        .map(String::from)
        .or_else(|| source_dir.clone());
    let reference_dir_source = reverse
        .as_ref()
        .and_then(|r| r["referenceDirField"].as_str())
        .map(String::from)
        .unwrap_or_else(|| {
            if source_dir.is_some() {
                "site-binding:source_dir".to_string()
            } else {
                "none".to_string()
            }
        });

    // explicit = 用户/管线明确写下的参考目录；capture-root = 旧作业只剩采集部署根，
    // 可能指向内层 dist/.svelte-kit/cloudflare；site-binding = 只能拿 adopted 目标项目根兜底。
    let reference_dir_confidence = reverse
        .as_ref()
        .and_then(|r| r["referenceDirConfidence"].as_str())
        .map(String::from)
        .unwrap_or_else(|| {
            if source_dir.is_some() {
                "site-binding".to_string()
            } else {
                "none".to_string()
            }
        });

    let framework = site
        .as_ref()
        .and_then(|s| s["detectedFramework"].as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let mut paths = json!({
        "contractDir": under(&work_dir, "agent-api"),
        // component-brief.json 是工作目录冷启动必读的轻量组件事实；不放进来，
        // 外部 Agent 只会在服务未启动时以为「组件能力拿不到」。
        "contractFiles": [
            "actions.json",
            "openapi.json",
            "README.md",
            "component-brief.json",
            PROJECT_CONTEXT_FILE,
        ],
        "webcraftDir": under(&work_dir, ".webcraft"),
        "sceneFile": under(&work_dir, ".webcraft/scene.json"),
        "reverseJobsDir": under(&work_dir, ".webcraft/reverse"),
        "referenceBindingFile": under(&work_dir, ".webcraft/reverse/source.json"),
        // 推进记忆目录（第十九轮）：多轮渐进开工的记忆落点，memory_write/memory_read 的读写范围
        "memoryDir": under(&work_dir, "agent-memory"),
    });
    if !framework.is_empty() {
        if let Some(obj) = paths.as_object_mut() {
            obj.insert(
                "frameworkOutputDir".to_string(),
                json!(under(&work_dir, &framework)),
            );
        }
    }

    // 活动模板标记（第二十三轮）：codegen 写盘成功后原子维护的 workdir 级全局事实。
    // 与 site.detectedFramework（绑定时探测到的原站框架）语义不同——这个才是
    // "当前/最近一次生成用的是哪个模板"，第三方 Agent 联动必须认它。
    let active_marker = read_active_framework_from(&work_dir);
    let active_framework = active_marker
        .as_ref()
        .map(|m| json!(m.active_framework))
        .unwrap_or(Value::Null);
    // 产物目录单源：codegen 优先用 scene.metadata.projectSlug（用户自定义英文标识），
    // 没有自定义时才退回 {workDir}/{framework}。只按 framework 拼会让绑定了自定义目录的
    // 站点（如 metadata.projectSlug="burrs-web"）把 activeFrameworkDir 指到一个不存在的
    // react/ 目录，外部 Agent 按契约改代码必然失败。
    let project_slug = scenes
        .iter()
        .find_map(|s| s["projectSlug"].as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(m) = &active_marker {
        if let Some(obj) = paths.as_object_mut() {
            let dir = match project_slug.as_deref() {
                Some(slug) => under(&work_dir, slug),
                None => under(&work_dir, &m.active_framework),
            };
            obj.insert("activeFrameworkDir".to_string(), json!(dir));
            obj.insert(
                "projectSlug".to_string(),
                project_slug.clone().map(Value::from).unwrap_or(Value::Null),
            );
            obj.insert(
                "activeFrameworkMarker".to_string(),
                json!(under(&work_dir, ".webcraft/active-framework.json")),
            );
        }
    }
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

    json!({
        "schema": "web-craft/project-context@1",
        "generatedAtUnix": generated_at_unix,
        "contractDigest": super::capabilities::CANVAS_OPS_CONTRACT_DIGEST,
        // 两个名字都给：workDir 是场景元数据里的叫法，outputDir 是绑定记录里的叫法
        "workDir": work_dir,
        "outputDir": work_dir,
        "referenceDir": reference_dir,
        "referenceDirReadOnly": true,
        "referenceDirSource": reference_dir_source,
        "referenceDirConfidence": reference_dir_confidence,
        // 站点绑定里的 source_dir（adopted 下常与 workDir 同值），与参考网站目录分开给
        "sourceDir": source_dir,
        "latestReverseJob": reverse,
        "site": site,
        // 当前/最近一次生成用的模板（四模板产物共存的全局事实）。
        // null = 该工作目录还没生成过任何模板。第三方 Agent 只联动 activeFramework 对应目录。
        "activeFramework": active_framework,
        "activeFrameworkDetail": active_framework_detail,
        "scenes": scenes,
        "sceneCount": scenes.len(),
        "paths": paths,
        "endpoint": endpoint_of(),
        "degraded": degraded,
        "howToUse": [
            // ── 建站工作流（有序）—— 新场景从零装配的标准步骤，每步都有对应动作 ──
            "建站工作流（从零到发布，按序执行）：① 分析参考站（可选）reverse_inspect / reverse_from_dir 反推到画布；② 划视图 view_add 建各页面（首页先行）+ view_set_path 定 URL；③ 定画布 canvas_set（1920 宽、背景、字体）；④ 建图层 layer_add（背景层/内容层/装饰层）；⑤ 装配组件 component_add（先 component_catalog 查询组件目录、component_schema 查询配置键再写入）；⑥ 数据接入 datasource_add + api_set（先看 scenes[].effectiveSiteMode：静态站跳过这步）；⑦ 事件 event_definition_add 先定义、event_bind 再绑定（数据触发仅限动态站）；⑧ 验证 preview_open + preview_dom / preview_screenshot 回看；⑨ 发布 site_deploy_check → site_deploy",
            "workDir 就是本 agent-api/ 目录的父目录：所有相对路径都从这里起算，无需另行猜测项目根",
            "工作目录根的 AGENTS.md 是第三方 AI 客户端的入口引导（指路 + 硬性规则浓缩），契约刷新时同步重写；本文件与 agent-api/README.md 是它的两个指路目标",
            "referenceDir 是参考网站 / 只读源目录的绝对路径，只读，绝不往里写任何文件；referenceDirSource 说明它取自显式绑定 binding:.webcraft/reverse/source.json#referenceDir / 反推作业 source.json#referenceDir / source.json#localPath / site.ir.json#source.localPath 还是站点绑定 source_dir",
            "sourceDir 是站点绑定里被接管的已有项目根（adopted 下常与 workDir 同值），不可与 referenceDir 混为一谈",
            "latestReverseJob.capturedLocalPath 是采集时真正起服务的根（SvelteKit/Vite 构建产物可能是内层目录），可能与 referenceDir 不同；不可将其当作用户选的参考网站目录",
            "latestReverseJob 给出最近一次反推作业的 jobId / jobDir / sourceFile / irFile / referenceDirPath / referenceDirField 绝对路径与来源；没有作业时为 null",
            "latestReverseJob.bound=true 表示 referenceDir 来自用户在「参考项目与工作目录」窗口的显式绑定（优先级最高），不是历史反推作业；此时 jobId/jobDir 为 null，绑定文件见 paths.referenceBindingFile",
            "referenceDirConfidence=explicit 才是用户选的参考网站目录；capture-root 表示旧作业只剩采集部署根（可能是内层构建产物），务必按 latestReverseJob.howToRefresh 重跑 reverse_from_dir 后调 contract_sync 刷新；site-binding/none 表示只能拿目标项目根兜底或暂无来源",
            "latestReverseJob.irLooksEmpty=true 表示这份 IR 是旧版管线留下的 0 组件空树（display:contents 布局壳缺陷已修），不是当前反推效果；重跑作业即可恢复正常区块",
            "站点性质需先行确认：scenes[].effectiveSiteMode（static/dynamic）与 siteModeSource（explicit/inferred）是冷启动判据。静态站无需配置 baseUrl，事件里 callApi / 数据·阈值触发对它无意义；动态站装配后必须 api_set 配置 baseUrl 或组件填绝对 apiUrl。编辑器在线时 api_get 也会回同一套 effectiveSiteMode / siteModeSource",
            "sceneFile 是场景的磁盘投影；要读持久化真源用 scene_read {detail:'full'}，要读编辑器内存态用 scene_inspect",
            "绑定目录换绑 / 站点改名后，重新绑定或调 contract_sync 会重刷本文件",
            "站点/场景信息缺失（degraded:true 或 site:null）时，不应假设路径，先用 scene_read {detail:'list'} 的 workDir 核对",
            "endpoint.baseUrl 是本进程实际监听地址（默认端口被占会自动顺延）；连接后必须按 endpoint.identityCheck 校验 /health 的 serviceName 与 contractDigest，其它应用也可能占用 18755 并自称 agent-api",
            "site:null 但 degraded:false 是正常组合：数据库可用、只是这个场景没有绑定站点记录，不代表路径不可信",
            "activeFramework 是最近一次生成实际采用的模板（应等于场景在新建时锁定的 codegenFramework，仅作核对），由生成写盘成功后自动维护；site.detectedFramework 是绑定时探测到的原站框架，两者语义不同，联动代码目录只认 activeFramework，不可用 site.detectedFramework 代替",
            "模板产物目录：默认 {workDir}/{framework}/，场景自定义 metadata.projectSlug 时为 {workDir}/{projectSlug}/；activeFramework 为 null 表示还没生成过产物。activeFrameworkDetail.generation 越大越新，chain 标明是 editor/studio/agent 哪条链写的",
            "要联动/修改生成的代码，只改 paths.activeFrameworkDir 指出的那一个目录：场景自定义了 metadata.projectSlug 时它等于 {workDir}/{projectSlug}（paths.projectSlug 同值），否则才是 {workDir}/{activeFramework}。其余模板目录是其它副本，本轮未改动，不应一并修改",
            "每次生成项目（preview_open 或编辑器预览/发布）后 activeFramework 标记都会更新。模板由场景在新建时锁定（scene.metadata.codegenFramework 单源），preview_open 省略 framework 参数即按锁定模板生成，无需读标记做选择；仅存量未锁定场景才可把 framework 参数作为首次选择"
        ],
        "source": "运行时从 SQLite sites / scenes 与工作目录反推作业产物现读；非编译期内嵌，路径随绑定动态变化",
    })
}

/// 把上下文写进 `{output_dir}/agent-api/project.json`，返回真实落盘路径。
pub fn write_project_context(db: Option<&Database>, output_dir: &Path) -> Result<PathBuf, String> {
    let dir = output_dir.join("agent-api");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("创建 {:?} 失败：{}", dir, e))?;
    let ctx = build_project_context(db, output_dir);
    let text = serde_json::to_string_pretty(&ctx).map_err(|e| e.to_string())?;
    let target = dir.join(PROJECT_CONTEXT_FILE);
    fs::write(&target, text).map_err(|e| format!("写 {:?} 失败：{}", target, e))?;
    Ok(target)
}

fn read_json(path: &Path) -> Value {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or(Value::Null)
}

fn json_str(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// 产物新鲜度用毫秒：同一次反推里 source.json / site.ir.json 常落在同一秒，
/// 秒级精度会让「哪个作业更新」随机化（read_dir 顺序不保证）。
fn mtime_key(path: &Path) -> u64 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn nonempty_abs(s: &str) -> Value {
    if s.trim().is_empty() {
        Value::Null
    } else {
        json!(abs(Path::new(s.trim())))
    }
}

/// 从反推作业产物里挖出**参考网站目录**。
///
/// 可信度排序，绝不把「采集时起服务的部署根」冒认成「用户选的参考网站目录」：
///   1. `{jobDir}/source.json#referenceDir`         —— 用户在向导 / `reverse_from_dir` 里给的目录（最准）
///   2. `{jobDir}/site.ir.json#source.referenceDir`  —— 管线从同一份事实投影进 IR 的权威值
///   3. `{jobDir}/source.json#localPath`             —— 旧作业只剩采集根
///   4. `{jobDir}/site.ir.json#source.localPath`     —— 更老作业的兜底
///
/// `sites.source_dir` 是 adopted 接管的目标项目根（常与 workDir 同值），不是参考网站，
/// 只在 `build_project_context` 里作最后兜底。作业目录是 `{workDir}/.webcraft/reverse/<jobId>/`。
///
/// 选作业 **显式字段优先于时间**：新旧作业混存时，一个带 `referenceDir` 的旧作业
/// 比一个只有 `localPath`（可能是内层 dist）的新作业可信；同等级才按 mtime 取最新。
/// `referenceDirConfidence=capture-root` 就是明确的「这个值可能不是源站根」告警。
///
/// 另外回 `irLooksEmpty`：旧版管线在修 `display:contents` 布局壳之前会产出 0 组件空树，
/// 外部 Agent 必须知道「这份旧产物该重跑」，而不是把它当成反推效果。
fn reverse_reference_of(work_dir: &str) -> Option<Value> {
    let root = Path::new(work_dir).join(".webcraft").join("reverse");
    let entries = fs::read_dir(&root).ok()?;
    // (显式字段优先级, 产物新鲜度, 作业事实)
    let mut best: Option<(u8, u64, Value)> = None;
    for entry in entries.flatten() {
        let job_dir = entry.path();
        if !job_dir.is_dir() {
            continue;
        }
        let source_file = job_dir.join("source.json");
        let ir_file = job_dir.join("site.ir.json");
        let source_meta = read_json(&source_file);
        let ir = read_json(&ir_file);
        let ir_source = ir.get("source").cloned().unwrap_or(Value::Null);

        let explicit = json_str(&source_meta, "referenceDir")
            .map(|p| (p, "reverse-job:source.json#referenceDir"))
            .or_else(|| {
                json_str(&ir_source, "referenceDir")
                    .map(|p| (p, "reverse-job:site.ir.json#source.referenceDir"))
            });
        let src_local = json_str(&source_meta, "localPath");
        let ir_local = json_str(&ir_source, "localPath").unwrap_or_default();
        let deploy_root = json_str(&source_meta, "deployRoot")
            .or_else(|| json_str(&ir_source, "deployRoot"))
            .unwrap_or_default();
        let captured_raw = src_local
            .clone()
            .or_else(|| (!ir_local.is_empty()).then(|| ir_local.clone()))
            .unwrap_or_default();

        let (picked, field, confidence) = match explicit {
            Some((p, f)) => (p, f, "explicit"),
            None => match (src_local, ir_local.as_str()) {
                (Some(p), _) => (p, "reverse-job:source.json#localPath", "capture-root"),
                (None, p) if !p.is_empty() => (
                    p.to_string(),
                    "reverse-job:site.ir.json#source.localPath",
                    "capture-root",
                ),
                _ => continue,
            },
        };
        let source_file_abs = if source_meta.is_null() {
            Value::Null
        } else {
            json!(abs(&source_file))
        };
        let ir_file_abs = if ir.is_null() {
            Value::Null
        } else {
            json!(abs(&ir_file))
        };
        // IR 是否空树：stats.blockCount<=1 即 0 组件；没有 stats 就看 root.children 是否全空。
        // 两者都读不到 = 无法判断，如实回 null（绝不猜）。
        let ir_block_count = ir
            .get("stats")
            .and_then(|s| s.get("blockCount"))
            .and_then(Value::as_u64);
        let ir_looks_empty = match ir_block_count {
            Some(n) => json!(n <= 1),
            None => ir
                .get("pages")
                .and_then(Value::as_array)
                .map(|pages| {
                    json!(pages.iter().all(|p| p
                        .get("root")
                        .and_then(|r| r.get("children"))
                        .and_then(Value::as_array)
                        .map(|c| c.is_empty())
                        .unwrap_or(true)))
                })
                .unwrap_or(Value::Null),
        };
        // 管线失败时可能只有 source.json，所以取两份产物里较新的时间。
        let modified = mtime_key(&source_file).max(mtime_key(&ir_file));
        let rank = if confidence == "explicit" { 1u8 } else { 0u8 };
        let better = best
            .as_ref()
            .map(|(r, t, _)| (rank, modified) > (*r, *t))
            .unwrap_or(true);
        if better {
            best = Some((
                rank,
                modified,
                json!({
                    "jobId": job_dir.file_name().unwrap_or_default().to_string_lossy().to_string(),
                    "jobDir": abs(&job_dir),
                    "sourceFile": source_file_abs,
                    "irFile": ir_file_abs,
                    "referenceDirPath": abs(Path::new(&picked)),
                    "referenceDirField": field,
                    "referenceDirConfidence": confidence,
                    // 采集事实与用户选择分开给，避免外部 Agent 把内层构建产物当源站根
                    "capturedLocalPath": nonempty_abs(&captured_raw),
                    "deployRoot": nonempty_abs(&deploy_root),
                    "irBlockCount": ir_block_count.map(|n| json!(n)).unwrap_or(Value::Null),
                    "irLooksEmpty": ir_looks_empty,
                    "howToRefresh": "旧作业缺 source.json#referenceDir 或 irLooksEmpty=true 时，用 reverse_from_dir {referenceDir, waitSecs} 重跑反推，再调 contract_sync 刷新 project.json；不要拿旧 IR 当当前反推效果",
                }),
            ));
        }
    }
    best.map(|(_, _, v)| v)
}

/// 用户在「参考项目与工作目录」窗口里**显式绑定**的参考项目（根级 source.json）。
///
/// 为什么必须单独一支：历史反推作业的 `source.json` 在
/// `{workDir}/.webcraft/reverse/<jobId>/` 子目录里，`reverse_reference_of()` 用
/// `is_dir()` 过滤，根级绑定文件永远扫不到。没有这一支，新绑定的目录就进不了
/// project.json，外部 Agent 只能读到旧作业或 adopted 目标项目根兜底。
///
/// 优先级：显式绑定 > 历史反推作业 > 站点绑定 source_dir。
fn bound_reference_of(work_dir: &str) -> Option<Value> {
    let file = Path::new(work_dir)
        .join(".webcraft")
        .join("reverse")
        .join("source.json");
    let v = read_json(&file);
    // 只认本产品的绑定文件：历史产物里也可能有同名字段，不能凭文件名就当绑定。
    if json_str(&v, "schema")? != "web-craft/reference-binding@1" {
        return None;
    }
    let picked = json_str(&v, "referenceDir")?;
    Some(json!({
        // 沿用 latestReverseJob 的字段形状，外部 Agent 的读取契约不破；
        // bound=true 如实告诉它这不是一次反推作业，jobId/jobDir 自然为 null。
        "bound": true,
        "jobId": Value::Null,
        "jobDir": Value::Null,
        "sourceFile": abs(&file),
        "irFile": Value::Null,
        "referenceDirPath": abs(Path::new(&picked)),
        "referenceDirField": "binding:.webcraft/reverse/source.json#referenceDir",
        "referenceDirConfidence": "explicit",
        "readOnly": true,
        "howToRefresh": "在「参考项目与工作目录」窗口重选参考项目即可刷新绑定；也可调 write_reference_binding_command {outputDir, referenceDir}",
    }))
}

/// `/health` 用：取最近更新、且确实绑了工作目录的场景目录（与 contract_sync 的挑选口径一致）。
pub fn default_workdir(app: &AppHandle) -> Option<String> {
    let db = app.try_state::<Arc<Database>>()?;
    let scenes = SceneRepo::get_all(&db).ok()?;
    let mut best: Option<(i64, String)> = None;
    for sc in scenes {
        let meta: Value = serde_json::from_str(&sc.metadata).unwrap_or(Value::Null);
        let wd = meta
            .get("localWorkDir")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if wd.is_empty() {
            continue;
        }
        let newer = best.as_ref().map(|(t, _)| sc.updated_at > *t).unwrap_or(true);
        if newer {
            best = Some((sc.updated_at, wd));
        }
    }
    best.map(|(_, w)| w)
}

/// `/health` 用：动态给一份精简目录上下文；DB 不可用时如实回 null，不装作知道。
pub fn health_project_context(app: &AppHandle) -> Option<Value> {
    let wd = default_workdir(app)?;
    let db = app.try_state::<Arc<Database>>();
    let ctx = build_project_context(
        db.as_ref().map(|d| d.inner().as_ref()),
        Path::new(&wd),
    );
    Some(json!({
        "workDir": ctx["workDir"],
        "outputDir": ctx["outputDir"],
        "referenceDir": ctx["referenceDir"],
        "referenceDirReadOnly": true,
        "referenceDirSource": ctx["referenceDirSource"],
        "referenceDirConfidence": ctx["referenceDirConfidence"],
        "sourceDir": ctx["sourceDir"],
        "latestReverseJobId": ctx["latestReverseJob"].get("jobId").cloned().unwrap_or(Value::Null),
        "latestReverseJobDir": ctx["latestReverseJob"].get("jobDir").cloned().unwrap_or(Value::Null),
        "latestReverseJobIrBlockCount": ctx["latestReverseJob"].get("irBlockCount").cloned().unwrap_or(Value::Null),
        "latestReverseJobIrLooksEmpty": ctx["latestReverseJob"].get("irLooksEmpty").cloned().unwrap_or(Value::Null),
        "siteId": ctx["site"].get("id").cloned().unwrap_or(Value::Null),
        "siteName": ctx["site"].get("name").cloned().unwrap_or(Value::Null),
        "bindingMode": ctx["site"].get("bindingMode").cloned().unwrap_or(Value::Null),
        "sceneId": ctx["scenes"].get(0).and_then(|s| s.get("id")).cloned().unwrap_or(Value::Null),
        "contractDir": ctx["paths"]["contractDir"].clone(),
        "sceneFile": ctx["paths"]["sceneFile"].clone(),
        "projectContextFile": under(&ctx["workDir"].as_str().unwrap_or(""), "agent-api/project.json"),
        "endpointPort": ctx["endpoint"]["port"].clone(),
        "endpointBaseUrl": ctx["endpoint"]["baseUrl"].clone(),
        "serviceName": "web-craft",
        "contractDigest": super::capabilities::CANVAS_OPS_CONTRACT_DIGEST,
        "degraded": ctx["degraded"],
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn degraded_context_still_reports_the_absolute_workdir() {
        let dir = std::env::temp_dir().join("web-craft-project-context-probe");
        let ctx = build_project_context(None, &dir);
        assert_eq!(ctx["degraded"], json!(true));
        assert_eq!(ctx["site"], Value::Null);
        assert_eq!(ctx["referenceDir"], Value::Null);
        assert_eq!(ctx["referenceDirReadOnly"], json!(true));
        let contract_files = ctx["paths"]["contractFiles"]
            .as_array()
            .expect("contractFiles 是数组");
        assert!(contract_files
            .iter()
            .any(|f| f.as_str() == Some("component-brief.json")));
        assert_eq!(
            contract_files.last().and_then(Value::as_str),
            Some(PROJECT_CONTEXT_FILE)
        );
        assert_eq!(ctx["workDir"], ctx["outputDir"]);
        assert!(ctx["workDir"].as_str().unwrap().starts_with('/'));
        assert!(ctx["paths"]["sceneFile"]
            .as_str()
            .unwrap()
            .ends_with(".webcraft/scene.json"));
    }

    #[test]
    fn scene_summary_carries_event_definitions_and_ref_counts() {
        let defs = r#"[
            {"id":"evt_def_1","name":"打开详情","triggerSource":"interaction","sourceEvent":"onClick","targetComponentId":"c2","targetAction":"openModal"},
            {"id":"evt_def_2","name":"无人引用","sourceEvent":"input"}
        ]"#;
        let views = r#"[
            {"id":"v1","name":"首页","eventBindings":[
                {"id":"b1","definitionId":"evt_def_1","sourceComponentId":"c1"},
                {"id":"b2","sourceComponentId":"c1","sourceEvent":"onClick","targetAction":"hide"}
            ]},
            {"id":"v2","name":"详情","eventBindings":[
                {"id":"b3","definitionId":"evt_def_1","sourceComponentId":"c9"}
            ]}
        ]"#;
        let (view_count, defs_out) = summarize_event_links(Some(defs), Some(views));
        assert_eq!(view_count, 2);
        assert_eq!(defs_out.len(), 2);
        assert_eq!(defs_out[0]["id"], json!("evt_def_1"));
        assert_eq!(defs_out[0]["refCount"], json!(2), "跨视图引用必须聚合，不能只看一个视图");
        assert_eq!(defs_out[1]["refCount"], json!(0));
    }

    #[test]
    fn scene_summary_tolerates_old_scenes_and_bad_json() {
        // 老场景：没有定义列，视图也没有 eventBindings
        let (vc, defs) = summarize_event_links(None, Some(r#"[{"id":"v1","name":"首页"}]"#));
        assert_eq!(vc, 1);
        assert!(defs.is_empty());
        // 坏 JSON / NULL 一律回落空，不 panic
        let (vc2, defs2) = summarize_event_links(Some("[oops"), Some("not-json"));
        assert_eq!(vc2, 0);
        assert!(defs2.is_empty());
        let (vc3, defs3) = summarize_event_links(None, None);
        assert_eq!(vc3, 0);
        assert!(defs3.is_empty());
    }

    #[test]
    fn paths_join_does_not_double_separators() {
        assert_eq!(under("/tmp/site/", "agent-api"), "/tmp/site/agent-api");
        assert_eq!(
            under("/tmp/site", ".webcraft/scene.json"),
            "/tmp/site/.webcraft/scene.json"
        );
    }

    #[test]
    fn written_project_json_is_valid_and_carries_absolute_paths() {
        let base = std::env::temp_dir().join(format!("wc-pc-write-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let path = write_project_context(None, &base).expect("写 project.json");
        let raw = fs::read_to_string(&path).expect("读回 project.json");
        let v: Value = serde_json::from_str(&raw).expect("合法 JSON");
        assert_eq!(v["schema"], json!("web-craft/project-context@1"));
        assert_eq!(v["referenceDir"], Value::Null);
        assert_eq!(v["referenceDirReadOnly"], json!(true));
        assert!(v["workDir"].as_str().unwrap().starts_with('/'));
        assert_eq!(
            v["paths"]["contractDir"],
            json!(under(v["workDir"].as_str().unwrap(), "agent-api"))
        );
        assert!(v["howToUse"].as_array().unwrap().len() >= 4);
        let _ = fs::remove_dir_all(&base);
    }

    /// 真内存库：锁住「绑定目录 → 站点 → 参考网站目录」这条动态取数链，
    /// 而不是只测一个拼字符串。source_dir 必须变成绝对路径 referenceDir 出门。
    #[test]
    fn bound_site_exposes_reference_dir_as_absolute_path() {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::infra::storage::migrations::run_migrations(&mut conn).unwrap();
        let db = Database::from_connection(conn);

        let work = std::env::temp_dir().join(format!("wc-pc-work-{}", std::process::id()));
        let reference = std::env::temp_dir().join(format!("wc-pc-ref-{}", std::process::id()));
        let _ = fs::create_dir_all(&work);
        let _ = fs::create_dir_all(&reference);
        // macOS 的 /var 是 /private/var 的符号链接，入库值必须和 canonicalize 后同源
        let w = abs(&work);
        let r = abs(&reference);
        {
            let conn = db.conn();
            conn.execute(
                "INSERT INTO sites (id,name,domain,local_workdir,status,created_at,updated_at) \
                 VALUES ('s1','Demo','','','active',1,1)",
                [],
            )
            .unwrap();
            conn.execute(
                "UPDATE sites SET binding_mode='adopted', source_dir=?1, output_dir=?2, \
                 detected_framework='vue' WHERE id='s1'",
                rusqlite::params![r, w],
            )
            .unwrap();
        }

        let ctx = build_project_context(Some(&db), &work);
        assert_eq!(ctx["degraded"], json!(false));
        assert_eq!(ctx["workDir"], json!(w));
        assert_eq!(ctx["outputDir"], json!(w));
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(ctx["referenceDirReadOnly"], json!(true));
        assert_eq!(ctx["site"]["id"], json!("s1"));
        assert_eq!(ctx["site"]["bindingMode"], json!("adopted"));
        assert_eq!(
            ctx["paths"]["frameworkOutputDir"],
            json!(under(&w, "vue"))
        );
        let _ = fs::remove_dir_all(&work);
        let _ = fs::remove_dir_all(&reference);
    }

    /// 反推作业里的参考网站目录优先于站点绑定 source_dir —— 两者不是同一个东西。
    #[test]
    fn reverse_job_source_beats_site_binding_source_dir() {
        let base = std::env::temp_dir().join(format!("wc-pc-reverse-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-refsite-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let _ = fs::create_dir_all(&refsite);
        let job = base.join(".webcraft").join("reverse").join("job-1");
        fs::create_dir_all(&job).unwrap();
        let r = abs(&refsite);
        fs::write(
            job.join("site.ir.json"),
            json!({ "source": { "kind": "local-dir", "localPath": r } }).to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(
            ctx["referenceDirSource"],
            json!("reverse-job:site.ir.json#source.localPath")
        );
        assert_eq!(ctx["latestReverseJob"]["jobId"], json!("job-1"));
        assert_eq!(ctx["latestReverseJob"]["sourceFile"], Value::Null);
        assert_eq!(ctx["latestReverseJob"]["referenceDirField"], json!("reverse-job:site.ir.json#source.localPath"));
        assert_eq!(ctx["sourceDir"], Value::Null);
        assert_eq!(ctx["referenceDirReadOnly"], json!(true));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }

    /// 用户显式选的参考网站目录（source.json#referenceDir）优先于采集部署根：
    /// SvelteKit/Vite 的构建产物常在内层目录，拿 localPath 当源站根就是给错路径。
    #[test]
    fn explicit_source_json_reference_dir_beats_captured_deploy_root() {
        let base = std::env::temp_dir().join(format!("wc-pc-explicit-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-explicit-ref-{}", std::process::id()));
        let deploy = refsite.join(".svelte-kit").join("cloudflare");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&deploy).unwrap();
        let job = base.join(".webcraft").join("reverse").join("job-2");
        fs::create_dir_all(&job).unwrap();
        let r = abs(&refsite);
        let d = abs(&deploy);
        fs::write(
            job.join("source.json"),
            json!({
                "kind": "local-dir",
                "referenceDir": r,
                "localPath": d,
                "deployRoot": d,
            })
            .to_string(),
        )
        .unwrap();
        fs::write(
            job.join("site.ir.json"),
            json!({ "source": { "kind": "local-dir", "localPath": d } }).to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(
            ctx["referenceDirSource"],
            json!("reverse-job:source.json#referenceDir")
        );
        let job = ctx["latestReverseJob"].clone();
        assert_eq!(job["jobId"], json!("job-2"));
        assert_eq!(job["referenceDirPath"], json!(r));
        assert_eq!(job["referenceDirField"], json!("reverse-job:source.json#referenceDir"));
        assert_eq!(job["capturedLocalPath"], json!(d));
        assert_eq!(job["deployRoot"], json!(d));
        assert_eq!(ctx["referenceDirConfidence"], json!("explicit"));
        assert_eq!(job["referenceDirConfidence"], json!("explicit"));
        assert!(job["sourceFile"].as_str().unwrap().ends_with("source.json"));
        assert!(job["irFile"].as_str().unwrap().ends_with("site.ir.json"));
        assert_eq!(ctx["sourceDir"], Value::Null);
        assert_eq!(ctx["referenceDirReadOnly"], json!(true));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }

    /// 端口被占顺延后，project.json 必须带上真实端点 + 身份校验，不能让外部 Agent 凭空猜测 18755。
    #[test]
    fn published_agent_port_is_written_into_project_context() {
        publish_agent_port(18757);
        let dir = std::env::temp_dir().join("web-craft-endpoint-probe");
        let ctx = build_project_context(None, &dir);
        let ep = &ctx["endpoint"];
        assert_eq!(ep["port"], json!(18757));
        assert_eq!(ep["baseUrl"], json!("http://127.0.0.1:18757"));
        assert_eq!(ep["healthUrl"], json!("http://127.0.0.1:18757/health"));
        assert_eq!(ep["serviceName"], json!("web-craft"));
        assert_eq!(ep["defaultPort"], json!(super::super::DEFAULT_PORT));
        assert!(ep["contractDigest"].as_str().unwrap().starts_with("fnv1a-"));
        assert!(ep["identityCheck"].as_str().unwrap().contains("contractDigest"));
    }

    /// 只有 source.json（管线失败、IR 还没产）也要能给出目录；口径标成 localPath。
    #[test]
    fn source_json_without_ir_still_reports_reference_dir() {
        let base = std::env::temp_dir().join(format!("wc-pc-srconly-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-srconly-ref-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&refsite).unwrap();
        let job = base.join(".webcraft").join("reverse").join("job-3");
        fs::create_dir_all(&job).unwrap();
        let r = abs(&refsite);
        fs::write(
            job.join("source.json"),
            json!({ "kind": "local-dir", "localPath": r }).to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(
            ctx["referenceDirSource"],
            json!("reverse-job:source.json#localPath")
        );
        assert_eq!(ctx["latestReverseJob"]["irFile"], Value::Null);
        assert_eq!(ctx["latestReverseJob"]["capturedLocalPath"], json!(r));
        assert_eq!(ctx["referenceDirConfidence"], json!("capture-root"));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }

    /// 管线把 referenceDir / deployRoot 投影进 site.ir.json 后，即使 source.json 丢了
    /// 也能拿到权威的参考网站目录，而不是退化成采集部署根。
    #[test]
    fn ir_source_reference_dir_is_authoritative_when_source_json_missing() {
        let base = std::env::temp_dir().join(format!("wc-pc-irsrc-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-irsrc-ref-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&refsite).unwrap();
        let job = base.join(".webcraft").join("reverse").join("job-irsrc");
        fs::create_dir_all(&job).unwrap();
        let r = abs(&refsite);
        let d = abs(&refsite.join("dist"));
        fs::write(
            job.join("site.ir.json"),
            json!({
                "source": {
                    "kind": "local-dir",
                    "referenceDir": r,
                    "localPath": d,
                    "deployRoot": d,
                },
                "stats": { "blockCount": 43 },
            })
            .to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(ctx["referenceDirConfidence"], json!("explicit"));
        assert_eq!(
            ctx["referenceDirSource"],
            json!("reverse-job:site.ir.json#source.referenceDir")
        );
        assert_eq!(ctx["latestReverseJob"]["sourceFile"], Value::Null);
        assert_eq!(ctx["latestReverseJob"]["capturedLocalPath"], json!(d));
        assert_eq!(ctx["latestReverseJob"]["deployRoot"], json!(d));
        assert_eq!(ctx["latestReverseJob"]["irBlockCount"], json!(43));
        assert_eq!(ctx["latestReverseJob"]["irLooksEmpty"], json!(false));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }

    /// 新旧作业混存：新作业只有 localPath（内层部署根），旧作业带权威 referenceDir。
    /// 不能因为「新」就把外部 Agent 指到错目录。
    #[test]
    fn explicit_reference_dir_beats_newer_legacy_capture_root() {
        let base = std::env::temp_dir().join(format!("wc-pc-rank-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-rank-ref-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&refsite).unwrap();
        let jobs = base.join(".webcraft").join("reverse");
        let old = jobs.join("job-explicit");
        let new = jobs.join("job-legacy");
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        let r = abs(&refsite);
        let d = abs(&refsite.join(".svelte-kit").join("cloudflare"));
        fs::write(
            old.join("source.json"),
            json!({ "kind": "local-dir", "referenceDir": r, "localPath": d }).to_string(),
        )
        .unwrap();
        // mtime 用毫秒，30ms 足以保证 legacy 作业确实是「更新」的那个
        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::write(
            new.join("source.json"),
            json!({ "kind": "local-dir", "localPath": d }).to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        assert_eq!(ctx["referenceDir"], json!(r));
        assert_eq!(ctx["referenceDirConfidence"], json!("explicit"));
        assert_eq!(
            ctx["referenceDirSource"],
            json!("reverse-job:source.json#referenceDir")
        );
        assert_eq!(ctx["latestReverseJob"]["jobId"], json!("job-explicit"));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }

    /// 旧版管线留下的 0 组件空树必须被如实标记，并给外部 Agent 明确的重跑动作。
    #[test]
    fn empty_legacy_ir_is_flagged_with_refresh_instruction() {
        let base = std::env::temp_dir().join(format!("wc-pc-emptyir-{}", std::process::id()));
        let refsite = std::env::temp_dir().join(format!("wc-pc-emptyir-ref-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&refsite).unwrap();
        let job = base.join(".webcraft").join("reverse").join("job-empty");
        fs::create_dir_all(&job).unwrap();
        let r = abs(&refsite);
        fs::write(
            job.join("source.json"),
            json!({ "kind": "local-dir", "referenceDir": r, "localPath": r }).to_string(),
        )
        .unwrap();
        fs::write(
            job.join("site.ir.json"),
            json!({ "source": { "kind": "local-dir", "localPath": r }, "stats": { "blockCount": 1 } })
                .to_string(),
        )
        .unwrap();

        let ctx = build_project_context(None, &base);
        let job = ctx["latestReverseJob"].clone();
        assert_eq!(job["irBlockCount"], json!(1));
        assert_eq!(job["irLooksEmpty"], json!(true));
        assert!(job["howToRefresh"].as_str().unwrap().contains("reverse_from_dir"));
        assert!(job["howToRefresh"].as_str().unwrap().contains("contract_sync"));
        let uses = ctx["howToUse"].as_array().unwrap();
        assert!(uses.iter().any(|s| s.as_str().unwrap().contains("irLooksEmpty=true")));

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&refsite);
    }
}
