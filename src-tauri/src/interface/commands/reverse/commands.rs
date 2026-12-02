//! 反推采集命令层（M1 Stage 1 入口；M9 起支持三种来源）
//!
//! 前端（`src/reverse/capture/client.ts`）调用：
//! - `reverse_capture_start`  登记作业 + 起隐藏窗口采集（每个视口一个窗口）
//! - `reverse_capture_status` 对账视图（LEDGER 续跑：哪些页还缺、失败原因）
//! - `reverse_capture_close`  结束作业（关窗 + 停本地服务 + 出登记表，产物保留）
//!
//! 采集完成通过事件 `reverse-capture-page` / `reverse-capture-error` 推送。
//!
//! **来源三态（M9）**：`source.kind` = `url`（缺省）| `local-dir` | `adopted-project`。
//! 后两者经 [`local_serve`] 把本地静态根临时投影成 loopback http 地址，
//! 之后与 URL 采集走**完全相同**的窗口注入 / sink / 落盘路径 —— 采集内核无来源分支。

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder};

use super::collector_script::{build_collector_script, CollectorParams};
use super::local_serve::{detect_deploy_root, LocalStaticService};
use super::service::ReverseCaptureService;

const DEFAULT_VIEWPORT_HEIGHT: u32 = 900;
const MAX_VIEWPORTS: usize = 6;

/// 采集来源（M9）。字段词表与 `src/reverse/siteIr.ts` 的 `IrSourceKind` 严格一致。
#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ReverseCaptureSource {
    /// url | local-dir | adopted-project
    pub kind: String,
    /// local-dir / adopted-project 的静态根（绝对路径；规则同"绑定已有项目"）
    #[serde(default)]
    pub local_path: Option<String>,
    /// 入口文件（相对 local_path，如 `about.html`；缺省 index.html）
    #[serde(default)]
    pub entry: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReverseCaptureStartInput {
    /// 反推作业 id（= .webcraft/reverse/<job>/ 目录名，白名单字符）
    pub job_id: String,
    /// 采集产物根目录（绝对路径，通常 = {jobDir}/capture）
    pub capture_root: String,
    /// 目标页面（仅 http/https）；本地来源可留空，由 `source` 决定
    #[serde(default)]
    pub url: String,
    /// 采集来源（缺省 = url 采集，保持对老调用方向后兼容）
    #[serde(default)]
    pub source: Option<ReverseCaptureSource>,
    /// 页面 ASCII slug（白名单字符，作目录名）
    pub page_slug: String,
    /// 采集视口宽度列表（如 [1440, 768, 390]）
    pub viewports: Vec<u32>,
    /// 视口高度（默认 900）
    pub viewport_height: Option<u32>,
    /// 续采目标：显式覆盖入口推导（本地来源续采子页 / 远程来源续采深链）。
    /// 不传则保持原语义（url 来源用 `url`，本地来源用 `source.entry` 解析出的入口）。
    #[serde(default)]
    pub page_url: Option<String>,
    /// 续采模式：在已存在的作业上**追加**页面（复用同一 captureRoot / token / 本地服务），
    /// 让多页 dom.json 落到同一个 capture 目录，管线一次扫全；缺省（false）= 按 jobId 重建作业
    /// （覆盖原 expected）。外部 Agent 的 `reverse_from_dir` 用 append=true 做多页闭环续采。
    #[serde(default)]
    pub append: bool,
}

pub(crate) fn is_safe_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        && !s.starts_with('.')
}

pub(crate) fn is_http_url(u: &str) -> Option<Url> {
    let parsed = Url::parse(u).ok()?;
    match parsed.scheme() {
        "http" | "https" => Some(parsed),
        _ => None,
    }
}

/// 采集根目录校验：绝对路径、无 `..` 段、层级 ≥2（拒绝直接落在文件系统根或一级目录）。
/// 作业目录由前端从 site.localWorkDir 派生，这里防的是被污染的参数。
pub(crate) fn normalize_capture_root(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Err("WC_REVERSE_BAD_ROOT: capture_root 为空".into());
    }
    let path = PathBuf::from(&trimmed);
    if !path.is_absolute() {
        return Err(format!("WC_REVERSE_BAD_ROOT: 必须为绝对路径: {}", raw));
    }
    let mut depth = 0usize;
    for comp in path.components() {
        match comp {
            std::path::Component::ParentDir => {
                return Err(format!("WC_REVERSE_BAD_ROOT: 拒绝 .. 越界: {}", raw))
            }
            std::path::Component::Normal(_) => depth += 1,
            _ => {}
        }
    }
    if depth < 2 {
        return Err(format!("WC_REVERSE_BAD_ROOT: 目录层级过浅（疑似根/家目录）: {}", raw));
    }
    Ok(path)
}

/// 登记作业并起隐藏采集窗口（每个视口一个窗口，采齐自动关）。
/// 命令入口：只负责 State 抽取，真身在 [`start_capture`]（AI 工具 `site_reverse` 共用）。
#[tauri::command]
pub async fn reverse_capture_start(
    app: AppHandle,
    state: State<'_, Arc<ReverseCaptureService>>,
    local: State<'_, Arc<LocalStaticService>>,
    input: ReverseCaptureStartInput,
) -> Result<Value, String> {
    start_capture(app, state.inner(), local.inner(), input).await
}

/// 可复用采集入口（前端向导命令与 AI 工具共用同一实现，参数校验不双标）。
pub async fn start_capture(
    app: AppHandle,
    service: &Arc<ReverseCaptureService>,
    local: &Arc<LocalStaticService>,
    input: ReverseCaptureStartInput,
) -> Result<Value, String> {
    if !is_safe_ident(&input.job_id) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 jobId: {}", input.job_id));
    }
    if !is_safe_ident(&input.page_slug) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 pageSlug: {}", input.page_slug));
    }
    // 来源解析（M9）：local-dir / adopted-project 先起本地静态服务，得到 loopback 地址；
    // 之后的窗口注入 / sink / 落盘与 URL 采集完全同路。
    let (mut target, source_meta) = resolve_target(local, &input).await?;
    if input.viewports.is_empty() || input.viewports.len() > MAX_VIEWPORTS {
        return Err(format!(
            "WC_REVERSE_BAD_VIEWPORTS: 需要 1..={} 个视口",
            MAX_VIEWPORTS
        ));
    }
    for vp in &input.viewports {
        if !(320..=3840).contains(vp) {
            return Err(format!("WC_REVERSE_BAD_VIEWPORTS: 视口宽度非法: {}", vp));
        }
    }
    let height = input
        .viewport_height
        .unwrap_or(DEFAULT_VIEWPORT_HEIGHT)
        .clamp(480, 2160);

    let capture_root = normalize_capture_root(&input.capture_root)?;

    service.ensure_sink().await?;
    let ingest_url = service
        .register_job(
            app.clone(),
            input.job_id.clone(),
            capture_root.clone(),
            input
                .viewports
                .iter()
                .map(|vp| (input.page_slug.clone(), *vp))
                .collect(),
            input.append,
        )
        .await?;
    let token = ingest_token(&ingest_url)?;
    // 续采：显式 page_url 覆盖入口推导（本地来源续采子页 / 远程来源续采深链）。
    // 本地来源下 resolve_target 仍会起/复用 loopback 静态服务（page_url 的 host 与 serve 同端口），
    // 仅把隐藏窗口的加载目标从入口改成该子页 / 深链。
    if let Some(pu) = input.page_url.as_ref().filter(|s| !s.trim().is_empty()) {
        target = is_http_url(pu.trim())
            .ok_or_else(|| format!("WC_REVERSE_BAD_PAGE_URL: page_url 仅支持 http/https: {}", pu))?;
    }
    // 来源事实落盘（site.ir.json 的 source 由此读取，不再硬编码 "url"）。
    // 续采（append）不重写：首采已落入口事实，复用即可，避免把子页 URL 覆写成"入口"。
    if !input.append {
        let _ = write_source_artifact(&capture_root, &source_meta);
    }

    let mut labels = Vec::new();
    for vp in &input.viewports {
        // label 三维（与 service.rs::window_label 同口径）：append 续采页与首采窗口必须不同名，
        // 否则 Tauri label 冲突 → build 失败 → 子页没有采集窗口 → 续采必然超时。
        let label = format!("wc-rev-{}-{}-{}", input.job_id, input.page_slug, vp);
        let js = build_collector_script(&CollectorParams {
            sink_url: &ingest_url,
            token: &token,
            job_id: &input.job_id,
            page_slug: &input.page_slug,
            viewport: *vp,
        });
        let app2 = app.clone();
        let label2 = label.clone();
        let target2 = target.clone();
        let (w, h) = (*vp as f64, height as f64);
        // 窗口创建必须回主线程（macOS WKWebView 约束）；build 结果经 channel 传出，
        // 失败必须诚实报错（此前只 warn → 谎报成功 → 子页没有窗口 → 续采必然超时）。
        let (tx, rx) = std::sync::mpsc::channel::<Result<tauri::WebviewWindow, tauri::Error>>();
        app.run_on_main_thread(move || {
            let builder =
                WebviewWindowBuilder::new(&app2, &label2, WebviewUrl::External(target2))
                    .title("WebCraft Reverse Capture")
                    .visible(false)
                    .decorations(false)
                    .skip_taskbar(true)
                    .inner_size(w, h)
                    .initialization_script(js);
            let _ = tx.send(builder.build());
        })
        .map_err(|e| format!("WC_REVERSE_MAIN_THREAD: {}", e))?;
        let built = rx
            .recv()
            .map_err(|e| format!("WC_REVERSE_MAIN_THREAD: 窗口创建回执丢失: {}", e))?;
        built.map_err(|e| format!("WC_REVERSE_WINDOW_BUILD: 窗口 {} 创建失败: {}", label, e))?;
        tracing::info!("[reverse-capture] window {} created", label);
        labels.push(label.clone());

        // watchdog：隐藏 WKWebView 的 page 可能被系统挂起（timer 冻结）→ collector
        // 等待链永不 resolve（实测 idle 硬上限 15s 与 22s 兜底同时失联，实例级随机）。
        // 45s 后该 (slug,vp) 仍未配齐 → evaluate_script 调 __wcRevForce 强制采集：
        // evaluate 本身会唤醒挂起页面，脚本幂等（__wcRevForceFired）不会与正常链双发。
        let svc = service.clone();
        let app_w = app.clone();
        let job_w = input.job_id.clone();
        let slug_w = input.page_slug.clone();
        let vp_w = *vp;
        let label_w = label.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(45)).await;
            if svc.viewport_completed(&job_w, &slug_w, vp_w).await {
                return;
            }
            let app2 = app_w.clone();
            let label2 = label_w.clone();
            let (tx, rx) = std::sync::mpsc::channel::<bool>();
            let eval = move || {
                if let Some(win) = app2.get_webview_window(&label2) {
                    // panic-safe eval（lib.rs safe_eval 同因：WKWebView 空白态 URL() panic）
                    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        win.eval("window.__wcRevForce && window.__wcRevForce()")
                    }));
                    let _ = tx.send(matches!(r, Ok(Ok(()))));
                } else {
                    let _ = tx.send(false);
                }
            };
            let _ = app_w.run_on_main_thread(eval);
            let ok = rx.recv().unwrap_or(false);
            tracing::info!(
                "[reverse-capture] watchdog {} {} {}",
                slug_w,
                vp_w,
                if ok { "forced-collect dispatched" } else { "window gone" }
            );
        });
    }

    Ok(json!({
        "jobId": input.job_id,
        "ingestUrl": ingest_url,
        "windows": labels,
        "entryUrl": target.as_str(),
        "source": source_meta,
    }))
}

/// 来源 → 采集目标地址 + 来源事实（M9）。
///
/// `url`（含缺省）走原路 is_http_url 闸；`local-dir` / `adopted-project` 经本地静态
/// 服务投影。**没有第四种**：未知 kind 明确拒绝，绝不悄悄按 url 处理本地路径。
async fn resolve_target(
    local: &Arc<LocalStaticService>,
    input: &ReverseCaptureStartInput,
) -> Result<(Url, Value), String> {
    let kind = input
        .source
        .as_ref()
        .map(|s| s.kind.trim().to_lowercase())
        .unwrap_or_else(|| "url".to_string());
    match kind.as_str() {
        "url" | "" => {
            let target = is_http_url(input.url.trim()).ok_or(format!(
                "WC_REVERSE_BAD_URL: 仅支持 http/https: {}",
                input.url
            ))?;
            let entry_url = target.as_str().to_string();
            Ok((target, json!({ "kind": "url", "entryUrl": entry_url })))
        }
        k @ ("local-dir" | "adopted-project") => {
            let src = input
                .source
                .as_ref()
                .ok_or_else(|| format!("WC_REVERSE_BAD_SOURCE: 来源 {} 缺参数", k))?;
            let path = src.local_path.as_deref().unwrap_or("").trim();
            if path.is_empty() {
                return Err(format!(
                    "WC_REVERSE_LOCAL_PATH: 来源 {} 必须提供本地静态根（localPath）",
                    k
                ));
            }
            // 以"部署根"而非用户给的 referenceDir 起服务：SvelteKit/Vite/Next 等构建产物的
            // 站点根往往在内层（如 .svelte-kit/cloudflare），否则入口 URL 带完整相对路径、
            // SvelteKit 按 pathname 回落默认 locale，采集到英文版（见 detect_deploy_root）。
            let reference_path = Path::new(path);
            let serve_root = detect_deploy_root(reference_path, src.entry.as_deref());
            let entry_for_serve = src.entry.as_deref().map(|e| {
                let trimmed = e.trim_start_matches('/');
                let abs = reference_path.join(trimmed);
                abs.strip_prefix(&serve_root)
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .unwrap_or_else(|_| trimmed.to_string())
            });
            let info = local
                .serve(&input.job_id, &serve_root.to_string_lossy(), entry_for_serve.as_deref())
                .await?;
            let target = is_http_url(&info.entry_url).ok_or(format!(
                "WC_REVERSE_LOCAL_URL: 本地服务地址非法: {}",
                info.entry_url
            ))?;
            Ok((
                target,
                json!({
                    "kind": k,
                    "localPath": info.root,
                    "deployRoot": serve_root.to_string_lossy(),
                    "referenceDir": path,
                    "entryUrl": info.entry_url,
                    "entryRel": info.entry_rel,
                    "servedFrom": info.base_url,
                }),
            ))
        }
        other => {
            let _ = local.stop(&input.job_id).await;
            Err(format!(
                "WC_REVERSE_BAD_SOURCE: 未知采集来源: {}（支持 url / local-dir / adopted-project）",
                other
            ))
        }
    }
}

/// 来源事实写 `{jobDir}/source.json`（jobDir = captureRoot 的父目录）。
/// 失败不阻断采集（采集事实已落盘，source 只是元数据），但会打 warn。
fn write_source_artifact(capture_root: &std::path::Path, meta: &Value) -> Result<(), String> {
    let job_dir = capture_root
        .parent()
        .ok_or_else(|| "WC_REVERSE_SOURCE_ROOT: capture_root 无父目录（作业目录不可定位）".to_string())?;
    std::fs::create_dir_all(job_dir).map_err(|e| format!("WC_REVERSE_SOURCE_WRITE: {}", e))?;
    let text = serde_json::to_string_pretty(meta).map_err(|e| format!("WC_REVERSE_SOURCE_JSON: {}", e))?;
    std::fs::write(job_dir.join("source.json"), text).map_err(|e| format!("WC_REVERSE_SOURCE_WRITE: {}", e))
}

/// 查询作业对账状态；job 不存在返回 exists:false（供 LEDGER 恢复判断）
#[tauri::command]
pub async fn reverse_capture_status(
    state: State<'_, Arc<ReverseCaptureService>>,
    job_id: String,
) -> Result<Value, String> {
    if !is_safe_ident(&job_id) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 jobId: {}", job_id));
    }
    Ok(match state.job_status(&job_id).await {
        Some(v) => json!({ "exists": true, "job": v }),
        None => json!({ "exists": false }),
    })
}

/// 结束作业：关闭隐藏窗口 + **停该作业的本地静态服务**（M9）+ 出登记表（产物保留）
#[tauri::command]
pub async fn reverse_capture_close(
    state: State<'_, Arc<ReverseCaptureService>>,
    local: State<'_, Arc<LocalStaticService>>,
    job_id: String,
) -> Result<bool, String> {
    if !is_safe_ident(&job_id) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 jobId: {}", job_id));
    }
    local.stop(&job_id).await;
    Ok(state.finish_job(&job_id).await)
}

/// 单独停本地静态服务（M9）：向导取消/换来源时用，不影响已落盘产物。
#[tauri::command]
pub async fn reverse_local_stop(
    local: State<'_, Arc<LocalStaticService>>,
    job_id: String,
) -> Result<bool, String> {
    if !is_safe_ident(&job_id) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 jobId: {}", job_id));
    }
    Ok(local.stop(&job_id).await)
}

/// ─────────  M14 · 向导一键构建（第三十一轮刀2：纯源码项目零手工命令）  ─────────
///
/// 复用自动化 `local_build` 引擎（锁文件探测 pnpm>yarn>bun>npm、argv 装配、
/// 超时杀进程同一实现），目录校验与"绑定已有项目"同族（validate_project_root）。
/// 刻意**不暴露自定义命令面**：自由命令归自动化步骤（危险指令闸在彼处），
/// 向导只做确定性的 `<pm> run build`。
/// 语义分层：参数/路径非法 → Err；构建跑完但没通过 → Ok{ ok:false, stderr_tail }
/// （"构建失败"是业务结局，前端要拿日志尾巴展示，不该走异常通道）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReverseBuildInput {
    /// 项目根目录（绝对路径，规则同项目绑定）
    pub dir: String,
    /// 超时秒（缺省 600，与自动化 local_build 同额）
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

/// 取字符串尾部 n 个字符（按字符不按字节，UTF-8 安全）；构建日志的错误在尾巴上。
fn tail_chars(s: &str, n: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= n {
        return s.to_string();
    }
    chars[chars.len() - n..].iter().collect()
}

#[tauri::command]
pub async fn reverse_build_project(input: ReverseBuildInput) -> Result<Value, String> {
    use crate::app::automation_service::util::{pick_build_output_dir, plan_local_build, run_local_build};
    const DEFAULT_BUILD_TIMEOUT: u64 = 600;
    let dir = crate::app::project_binding::validate_project_root(&input.dir).map_err(|e| e.to_string())?;
    // 向导不给自定义命令（None）：package.json 缺失时 plan_local_build 明确报错，绝不猜目录瞎跑
    let (program, args, described) = plan_local_build(&dir, None)?;
    let timeout = input.timeout_secs.unwrap_or(DEFAULT_BUILD_TIMEOUT);
    let (exit_code, _stdout, stderr) = run_local_build(&dir, &program, &args, timeout).await;
    Ok(json!({
        "ok": exit_code == 0,
        "exitCode": exit_code,
        "command": described,
        "dir": dir.to_string_lossy(),
        "outputDir": pick_build_output_dir(&dir),
        "stderrTail": if exit_code == 0 { String::new() } else { tail_chars(&stderr, 4000) },
    }))
}


/// 从 ingestUrl（http://127.0.0.1:{port}/ingest/{token}）取回 token
fn ingest_token(ingest_url: &str) -> Result<String, String> {
    let tail = ingest_url.rsplit('/').next().unwrap_or("");
    if tail.is_empty() {
        return Err("WC_REVERSE_TOKEN: ingest url 缺 token".into());
    }
    Ok(tail.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idents_whitelisted() {
        assert!(is_safe_ident("job-2026_10.1"));
        assert!(is_safe_ident("home"));
        assert!(!is_safe_ident(""));
        assert!(!is_safe_ident(".hidden"));
        assert!(!is_safe_ident("a/b"));
        assert!(!is_safe_ident("中文"));
        assert!(!is_safe_ident(&"x".repeat(65)));
    }

    #[test]
    fn urls_limited_to_http_https() {
        assert!(is_http_url("https://example.com").is_some());
        assert!(is_http_url("http://localhost:8080").is_some());
        assert!(is_http_url("file:///etc/passwd").is_none());
        assert!(is_http_url("javascript:alert(1)").is_none());
        assert!(is_http_url("not a url").is_none());
    }

    #[test]
    fn capture_root_rejects_traversal_and_shallow() {
        assert!(normalize_capture_root("relative/path").is_err());
        assert!(normalize_capture_root("/a/../../etc").is_err());
        assert!(normalize_capture_root("/").is_err());
        assert!(normalize_capture_root("/Users").is_err());
        assert!(normalize_capture_root("/Users/dev/proj/.webcraft/reverse/j1/capture").is_ok());
        assert!(normalize_capture_root("").is_err());
    }

    #[test]
    fn ingest_token_extracted() {
        assert_eq!(ingest_token("http://127.0.0.1:80/ingest/abc123").unwrap(), "abc123");
        assert!(ingest_token("http://127.0.0.1:80/ingest/").is_err());
    }

    #[test]
    fn tail_chars_keeps_utf8_safe_and_bounds() {
        // 短于上限原样返回
        assert_eq!(tail_chars("build ok", 100), "build ok");
        // 超长取尾巴（构建错误在末尾）
        assert_eq!(tail_chars("abcdefg", 3), "efg");
        // 多字节按字符不按字节：截在汉字中间也不 panic、不出现半个字符
        assert_eq!(tail_chars("构建失败expected中文尾巴", 4), "中文尾巴");
        assert!(tail_chars(&"错误".repeat(5000), 4000).chars().count() <= 4000);
    }
}
