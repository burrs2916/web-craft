//! 反推**本地静态服务**（M9 · 第三来源：本地静态包 / 已绑定接管项目的产物）。
//!
//! ## 为什么是"起服务"而不是"直接吃 file://"
//! 采集内核有三处硬约束使 file:// 无法直接喂进去：
//! 1. 隐藏窗口用 `WebviewUrl::External(Url)`，只接受 http/https（`commands.rs`）；
//! 2. 采集 JS 依赖 `location.origin` 做同源判定 —— file:// 下 origin 为 `"null"`，
//!    样式/资源采样会全量失效（`collector_script.rs` 的 sameOrigin 判定）；
//! 3. 回传通道是 loopback sink，页面须处在 http 上下文才不触发混合内容拦截。
//!
//! 因此本模块把本地目录**临时投影成 `http://127.0.0.1:<随机端口>`**：采集内核
//! （窗口注入 / sink / 配对落盘 / SiteIR）零改动复用，反推只是多了一种 URL 来源。
//!
//! ## 与 `app/preview_service.rs` 的差异（刻意为之，勿"顺手统一"）
//! | 维度 | preview_service（站点预览） | 本模块（反推采集） |
//! |------|------------------------------|--------------------|
//! | 服务根 | 写死 `{local_workdir}/dist` | 任意经校验的静态根 |
//! | 生命周期 | 按 siteId 常驻，用户手停 | 按 jobId 注册，`capture_close` 即停 |
//! | 404 行为 | SPA fallback 到 index.html | **不 fallback**，缺页就是 404 |
//!
//! 不 fallback 的理由：反推是**取证**，把缺失页面静默渲染成首页会产出"看起来成功、
//! 内容其实是别的页"的假象（IR 与源页面不对应，比直接失败更糟）。
//!
//! ## 安全边界
//! - 只 bind `127.0.0.1`（不监听 0.0.0.0），端口内核分配、作业结束即释放；
//! - 根目录经 [`crate::app::project_binding::validate_project_root`]：绝对路径、无 `..`、
//!   层级 ≥3、非 $HOME、必须存在且是目录 —— 与"绑定已有项目"同一套规则，不双标；
//! - 每个请求路径 canonicalize 后必须仍在根内（符号链接逃逸同样被拒）；
//! - 还要求根内**确实有网页**（index.html 或浅层 .html），防止把 `~/Documents`
//!   这类个人目录整体投到网络上。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;

use crate::app::project_binding::{collect_html, validate_project_root};

/// 扫描网页入口时的文件数上限（够判定即可，不做全量爬取）
const ENTRY_SCAN_LIMIT: usize = 40;

/// 一次本地服务的对外信息（`entry_url` 可直接交给采集内核当 url）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServeInfo {
    /// `http://127.0.0.1:<port>`
    pub base_url: String,
    /// `http://127.0.0.1:<port>/<entry>`（entry 缺省时为 `/`）
    pub entry_url: String,
    /// 实际服务的绝对根（已规范化）
    pub root: String,
    pub port: u16,
    /// 入口文件相对根的路径（`""` = 根 index.html）
    pub entry_rel: String,
    /// true = 同 key 同根同入口，复用已在跑的服务（未重新 bind）
    pub reused: bool,
}

struct LocalRun {
    shutdown: tokio::sync::oneshot::Sender<()>,
    base_url: String,
    entry_url: String,
    root: PathBuf,
}

pub struct LocalStaticService {
    runs: Arc<Mutex<HashMap<String, LocalRun>>>,
}

impl Default for LocalStaticService {
    fn default() -> Self {
        Self::new()
    }
}

impl LocalStaticService {
    pub fn new() -> Self {
        LocalStaticService {
            runs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// 起（或复用）某作业（`key` = jobId）的本地静态服务。
    ///
    /// `entry`：相对根的入口文件（如 `about.html`、`pricing/index.html`）；
    /// 缺省依次尝试 `index.html` → 根内唯一的 .html。**不猜**依赖目录里的东西。
    pub async fn serve(
        &self,
        key: &str,
        raw_root: &str,
        entry: Option<&str>,
    ) -> Result<LocalServeInfo, String> {
        let root = validate_project_root(raw_root).map_err(|e| e.to_string())?;
        // 第二返回值（入口绝对路径）此处不需要：URL 由 entry_rel 拼，服务按根解析路径
        let (entry_rel, _entry_abs) = resolve_entry(&root, entry)?;
        let root_str = root.to_string_lossy().to_string();
        // 入口走"目录路由"：`zh/index.html` → `/zh`，SvelteKit 按 /zh 渲染正确 locale；
        // 否则若带 index.html 尾巴，pathname 命中不到路由会回落默认语言（见 detect_deploy_root）。
        let entry_route = entry_route_of(&entry_rel);

        // 同 key 且根/入口一致 → 复用（多视口、多页采集会多次调用本函数）
        {
            let runs = self.runs.lock().await;
            if let Some(run) = runs.get(key) {
                if run.root == root && run.entry_url == format!("{}{}", run.base_url, entry_route) {
                    return Ok(LocalServeInfo {
                        base_url: run.base_url.clone(),
                        entry_url: run.entry_url.clone(),
                        root: root_str,
                        port: port_of(&run.base_url),
                        entry_rel,
                        reused: true,
                    });
                }
            }
        }
        // 根/入口变了：先停旧的，避免同一作业两个服务并存
        self.stop(key).await;

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("WC_REVERSE_LOCAL_BIND: 本地静态服务端口绑定失败: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("WC_REVERSE_LOCAL_BIND: {}", e))?
            .port();
        let base_url = format!("http://127.0.0.1:{}", port);
        let entry_url = format!("{}{}", base_url, entry_route);

        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(Self::serve_loop(listener, Arc::new(root.clone()), rx));

        self.runs.lock().await.insert(
            key.to_string(),
            LocalRun {
                shutdown: tx,
                base_url: base_url.clone(),
                entry_url: entry_url.clone(),
                root,
            },
        );
        tracing::info!(
            "[reverse-local] job={} serving {} -> {}",
            key,
            root_str,
            entry_url
        );
        Ok(LocalServeInfo {
            base_url,
            entry_url,
            root: root_str,
            port,
            entry_rel,
            reused: false,
        })
    }

    /// 停某作业的服务（`capture_close` 调用）。返回是否真停了一个。
    pub async fn stop(&self, key: &str) -> bool {
        if let Some(run) = self.runs.lock().await.remove(key) {
            let _ = run.shutdown.send(());
            tracing::info!("[reverse-local] job={} service stopped", key);
            return true;
        }
        false
    }

    /// 当前在跑的服务（诊断 / 单测用）
    pub async fn list(&self) -> Vec<(String, String, String)> {
        self.runs
            .lock()
            .await
            .iter()
            .map(|(k, r)| {
                (
                    k.clone(),
                    r.base_url.clone(),
                    r.root.to_string_lossy().to_string(),
                )
            })
            .collect()
    }

    async fn serve_loop(
        listener: TcpListener,
        root: Arc<PathBuf>,
        mut shutdown: tokio::sync::oneshot::Receiver<()>,
    ) {
        use tokio::select;
        loop {
            select! {
                accept = listener.accept() => match accept {
                    Ok((stream, _)) => {
                        let dir = Arc::clone(&root);
                        tokio::spawn(Self::handle_conn(stream, dir));
                    }
                    Err(e) => {
                        tracing::warn!("[reverse-local] accept error: {}", e);
                        break;
                    }
                },
                _ = &mut shutdown => {
                    tracing::debug!("[reverse-local] listener shutting down");
                    break;
                }
            }
        }
    }

    async fn handle_conn(mut stream: tokio::net::TcpStream, root: Arc<PathBuf>) {
        let mut buf = vec![0u8; 8192];
        let n = match stream.read(&mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(n) => n,
        };
        let request = String::from_utf8_lossy(&buf[..n]);

        let first_line = request.lines().next().unwrap_or("GET / HTTP/1.1");
        let mut parts = first_line.split_whitespace();
        let method = parts.next().unwrap_or("GET").to_uppercase();
        if method != "GET" && method != "HEAD" {
            let _ = write_body(&mut stream, 405, "text/plain", b"405 Method Not Allowed").await;
            return;
        }
        let raw_path = parts.next().unwrap_or("/");
        let path = percent_decode(raw_path.split('?').next().unwrap_or(raw_path));

        // 探活（前端可在采集前确认服务已就绪）
        if path == "/__healthz" {
            let _ = write_body(&mut stream, 200, "text/plain", b"ok").await;
            return;
        }

        match resolve_file(&root, &path) {
            Some(file) if file.is_file() => match tokio::fs::read(&file).await {
                Ok(body) => {
                    let ct = content_type_for(&file);
                    if method == "HEAD" {
                        let _ = write_head(&mut stream, ct, body.len()).await;
                    } else {
                        let _ = write_body(&mut stream, 200, ct, &body).await;
                    }
                }
                Err(_) => {
                    let _ = write_body(&mut stream, 500, "text/plain", b"500 read failed").await;
                }
            },
            _ => {
                // 刻意不做 SPA fallback（见模块注释）：缺页必须显式 404
                let _ = write_body(
                    &mut stream,
                    404,
                    "text/plain; charset=utf-8",
                    b"404 Not Found (reverse local static server: no SPA fallback)",
                )
                .await;
            }
        }
    }
}

// ───────────────────────── 路径与入口解析 ─────────────────────────

/// URL 路径 → 磁盘文件。目录请求补 `index.html`；越界（含符号链接逃逸）返回 None。
/// clean URL fallback：`/en/about` 精确路径与目录都不存在时，按静态导出常见命名
/// 依次尝试 `en/about.html` → `en-about.html`（根级平铺产物，本仓库 static-html
/// codegen 的 viewHtmlFile 即此命名）。此前缺这层导致 clean URL 子页全部 404
/// → 反推续采全 skipped → 发布产物死链。仍找不到返回 None（诚实 404，不猜）。
fn resolve_file(root: &Path, url_path: &str) -> Option<PathBuf> {
    let root_canon = root.canonicalize().ok()?;
    let rel = url_path.trim_start_matches('/');
    if rel.is_empty() {
        return Some(root_canon.join("index.html"));
    }
    // 显式拒 `..` 段（canonicalize 之外再加一道语义闸，防规则漂移）
    if rel.split('/').any(|seg| seg == "..") {
        return None;
    }
    let within = |candidate: PathBuf| -> Option<PathBuf> {
        let canon = candidate.canonicalize().ok()?;
        if canon.starts_with(&root_canon) {
            Some(canon)
        } else {
            None
        }
    };
    let candidate = root_canon.join(&rel);
    if candidate.is_dir() {
        return Some(candidate.join("index.html"));
    }
    if let Some(found) = within(candidate) {
        return Some(found);
    }
    // clean URL fallback：仅对不带 .html/.htm 后缀的请求生效（带后缀的 404 不猜）
    if !rel.ends_with(".html") && !rel.ends_with(".htm") {
        if let Some(found) = within(root_canon.join(format!("{rel}.html"))) {
            return Some(found);
        }
        let flat = rel.replace('/', "-");
        if let Some(found) = within(root_canon.join(format!("{flat}.html"))) {
            return Some(found);
        }
    }
    None
}

/// 解析并校验入口：必须是根内真实存在的 .html/.htm。
/// 缺省依次取 `index.html` → 根内唯一的 .html；都找不到就给候选清单报错，
/// **绝不静默服务一个没有网页的目录**。
/// 返回 `(entry_rel, 绝对路径)`；`entry_rel` 为 `""` 表示由 `/` 命中 index.html。
pub fn resolve_entry(root: &Path, entry: Option<&str>) -> Result<(String, PathBuf), String> {
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("WC_REVERSE_LOCAL_ROOT: 根目录不可访问: {}", e))?;

    if let Some(e) = entry.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let cleaned = e.trim_start_matches('/');
        if cleaned.contains("../") || cleaned.starts_with('/') {
            return Err(format!("WC_REVERSE_LOCAL_ENTRY: 入口路径非法: {}", e));
        }
        let cand = root_canon.join(cleaned);
        if !cand.is_file() {
            return Err(format!(
                "WC_REVERSE_LOCAL_ENTRY: 入口不存在: {}（根 {}）",
                cleaned,
                root_canon.to_string_lossy()
            ));
        }
        let canon = cand
            .canonicalize()
            .map_err(|e| format!("WC_REVERSE_LOCAL_ENTRY: {}", e))?;
        if !canon.starts_with(&root_canon) {
            return Err(format!("WC_REVERSE_LOCAL_ENTRY: 入口越出项目根: {}", e));
        }
        if !is_html(&canon) {
            return Err(format!("WC_REVERSE_LOCAL_ENTRY: 入口不是 HTML: {}", cleaned));
        }
        let rel = canon
            .strip_prefix(&root_canon)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| cleaned.to_string());
        return Ok((rel, canon));
    }

    // 缺省入口：根 index.html；否则根内唯一的 .html
    if root_canon.join("index.html").is_file() {
        return Ok((String::new(), root_canon.join("index.html")));
    }
    let htmls = collect_html(&root_canon, ENTRY_SCAN_LIMIT);
    if htmls.len() == 1 {
        let rel = &htmls[0];
        return Ok((rel.clone(), root_canon.join(rel)));
    }
    Err(format!(
        "WC_REVERSE_LOCAL_ENTRY: 该目录没有 index.html，无法确定采集入口（共发现 {} 个网页）。请指定入口文件，候选：{}",
        htmls.len(),
        htmls.iter().take(8).map(|h| h.as_str()).collect::<Vec<&str>>().join(", ")
    ))
}

/// 构建产物部署根探测：从入口文件所在目录向参考根逐层上溯，返回第一个含构建标记
/// 子目录（`_app` / `_svelte-kit` / `.vite` / `dist` / `build` / `_next` / `.next` /
/// `.output` / `_nuxt` / `.astro`）的祖先目录；找不到则回退到参考根本身。
///
/// 为什么需要它：SvelteKit / Vite / Next 等构建产物的"站点根"往往不是用户给的
/// `referenceDir`，而是 `referenceDir/.svelte-kit/cloudflare` 这类内层目录。若直接以
/// `referenceDir` 起服务，入口 URL 会带上完整相对路径
///（`/.svelte-kit/cloudflare/zh/index.html`），SvelteKit 按 pathname 回落默认 locale，
/// 采集到的就是英文版。以部署根起服务后入口变成 `/zh/`，内容才正确。
pub fn detect_deploy_root(reference_dir: &Path, entry: Option<&str>) -> PathBuf {
    let entry_abs = match entry.map(|e| e.trim()).filter(|e| !e.is_empty()) {
        Some(e) => reference_dir.join(e.trim_start_matches('/')),
        None => reference_dir.to_path_buf(),
    };
    let mut cur = entry_abs.parent().unwrap_or(reference_dir);
    while cur.starts_with(reference_dir) {
        if has_build_marker(cur) {
            return cur.to_path_buf();
        }
        match cur.parent() {
            Some(p) => cur = p,
            None => break,
        }
    }
    reference_dir.to_path_buf()
}

/// 目录是否含已知构建产物标记子目录。
fn has_build_marker(dir: &Path) -> bool {
    const MARKERS: &[&str] = &[
        "_app", "_svelte-kit", ".vite", "dist", "build", "_next", ".next", ".output", "_nuxt",
        ".astro",
    ];
    if let Ok(entries) = std::fs::read_dir(dir) {
        for e in entries.flatten() {
            let name = e.file_name();
            let s = name.to_string_lossy();
            if MARKERS.contains(&s.as_ref()) {
                return true;
            }
        }
    }
    false
}

/// 入口相对根的路径 → 浏览器路由路径。
/// `zh/index.html` → `/zh`（目录路由，SvelteKit 按 /zh 渲染正确 locale）；
/// `about.html` → `/about.html`；根 `index.html` → ``（即 `/`，resolve_file 补 index.html）。
fn entry_route_of(entry_rel: &str) -> String {
    if entry_rel.is_empty() || entry_rel == "index.html" {
        return String::new();
    }
    if let Some(dir) = entry_rel.strip_suffix("/index.html") {
        return format!("/{}", dir);
    }
    format!("/{}", entry_rel)
}

fn is_html(p: &Path) -> bool {
    matches!(
        extension_of(p).as_str(),
        "html" | "htm"
    )
}

fn extension_of(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
}

/// `http://127.0.0.1:port` → port（复用分支回读用；解析失败给 0）
fn port_of(base_url: &str) -> u16 {
    base_url
        .rsplit(':')
        .next()
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0)
}

/// Percent-decode URL 路径（%20 / %2F 等；与预览服务同一套简化规则）
fn percent_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(n) = u8::from_str_radix(hex, 16) {
                out.push(n as char);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

fn content_type_for(path: &Path) -> &'static str {
    match extension_of(path).as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "txt" => "text/plain; charset=utf-8",
        "xml" => "application/xml; charset=utf-8",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

/// 响应头统一构造（HEAD 用：只有头没有体）
async fn write_head(
    stream: &mut tokio::net::TcpStream,
    content_type: &str,
    len: usize,
) -> std::io::Result<()> {
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
        content_type, len
    );
    stream.write_all(header.as_bytes()).await?;
    stream.shutdown().await
}

async fn write_body(
    stream: &mut tokio::net::TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    let header = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
        status,
        reason,
        content_type,
        body.len()
    );
    let mut response = Vec::with_capacity(header.len() + body.len());
    response.extend_from_slice(header.as_bytes());
    response.extend_from_slice(body);
    stream.write_all(&response).await?;
    stream.shutdown().await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wc-reverse-local-{}-{}-{}",
            tag,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn put(dir: &Path, rel: &str, content: &str) {
        let p = dir.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, content).unwrap();
    }

    #[test]
    fn entry_defaults_to_root_index() {
        let dir = tmp("entry-index");
        put(&dir, "index.html", "<html></html>");
        let (rel, abs) = resolve_entry(&dir, None).unwrap();
        assert_eq!(rel, "");
        assert!(abs.ends_with("index.html"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn entry_can_be_explicit_and_is_path_checked() {
        let dir = tmp("entry-explicit");
        put(&dir, "pricing/index.html", "<html></html>");
        put(&dir, "notes.txt", "x");
        let (rel, _) = resolve_entry(&dir, Some("pricing/index.html")).unwrap();
        assert_eq!(rel, "pricing/index.html");
        // 前缀斜杠容错
        assert_eq!(resolve_entry(&dir, Some("/pricing/index.html")).unwrap().0, rel);
        // 非 HTML / 不存在 / 越界 一律明确拒绝
        assert!(resolve_entry(&dir, Some("notes.txt")).is_err());
        assert!(resolve_entry(&dir, Some("ghost.html")).is_err());
        assert!(resolve_entry(&dir, Some("../etc/passwd.html")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn entry_error_lists_candidates() {
        let dir = tmp("entry-multi");
        put(&dir, "a.html", "<html></html>");
        put(&dir, "b.html", "<html></html>");
        let err = resolve_entry(&dir, None).unwrap_err();
        assert!(err.starts_with("WC_REVERSE_LOCAL_ENTRY"), "{}", err);
        assert!(err.contains("a.html") && err.contains("b.html"), "报错要给出可选入口: {}", err);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn single_html_without_index_is_accepted() {
        let dir = tmp("entry-single");
        put(&dir, "only.html", "<html></html>");
        let (rel, _) = resolve_entry(&dir, None).unwrap();
        assert_eq!(rel, "only.html");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_file_blocks_traversal_and_maps_dirs() {
        let dir = tmp("resolve");
        put(&dir, "index.html", "<html>root</html>");
        put(&dir, "about/index.html", "<html>about</html>");
        assert!(resolve_file(&dir, "/").unwrap().ends_with("index.html"));
        assert!(resolve_file(&dir, "/about/").unwrap().to_string_lossy().ends_with("about/index.html"));
        assert!(resolve_file(&dir, "/../../etc/passwd").is_none());
        assert!(resolve_file(&dir, "/%2e%2e/%2e%2e/etc/passwd").is_none());
        assert!(resolve_file(&dir, "/missing.html").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_file_clean_url_fallback() {
        // P0-2 根因修复：clean URL 子页此前一律 404 → 续采全 skipped → 发布死链。
        let dir = tmp("resolve-clean");
        put(&dir, "index.html", "<html>root</html>");
        put(&dir, "en/about.html", "<html>nested</html>");
        put(&dir, "en-projects.html", "<html>flat-dash</html>");
        put(&dir, "en-projects-terminal.html", "<html>flat-deep</html>");
        // 嵌套形态：/en/about → en/about.html
        assert!(resolve_file(&dir, "/en/about").unwrap().ends_with("en/about.html"));
        // 平铺形态：/en/projects → en-projects.html；三段也支持
        assert!(resolve_file(&dir, "/en/projects").unwrap().ends_with("en-projects.html"));
        assert!(resolve_file(&dir, "/en/projects/terminal").unwrap().ends_with("en-projects-terminal.html"));
        // 优先级：目录 index.html 命中优先于平铺 fallback
        put(&dir, "zh/index.html", "<html>dir</html>");
        assert!(resolve_file(&dir, "/zh").unwrap().ends_with("zh/index.html"));
        // 带后缀 404 不猜；真实不存在的 clean 路径也是诚实 404
        assert!(resolve_file(&dir, "/en/missing.html").is_none());
        assert!(resolve_file(&dir, "/en/ghost").is_none());
        // 越界防御不被 fallback 破坏：`..` 段与逃逸符号路径仍然拒绝
        assert!(resolve_file(&dir, "/../outside").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn helpers_decode_and_type_and_port() {
        assert_eq!(percent_decode("/a%20b/c.html"), "/a b/c.html");
        assert_eq!(content_type_for(Path::new("x/y.css")), "text/css; charset=utf-8");
        assert_eq!(content_type_for(Path::new("y.WOFF2")), "font/woff2");
        assert_eq!(content_type_for(Path::new("y.unknown")), "application/octet-stream");
        assert_eq!(port_of("http://127.0.0.1:54321"), 54321);
        assert_eq!(port_of("garbage"), 0);
    }

    #[tokio::test]
    async fn serve_binds_loopback_only_and_stops() {
        let dir = tmp("serve");
        put(&dir, "index.html", "<html>hi</html>");
        let svc = LocalStaticService::new();
        let info = svc.serve("jobA", dir.to_str().unwrap(), None).await.unwrap();
        assert!(info.entry_url.starts_with("http://127.0.0.1:"));
        assert!(!info.reused);
        assert_eq!(svc.list().await.len(), 1);

        // 同参二次调用 = 复用同端口
        let again = svc.serve("jobA", dir.to_str().unwrap(), None).await.unwrap();
        assert!(again.reused);
        assert_eq!(again.port, info.port);

        // 换入口 → 新端口，且旧的不再占位（list 仍只有一条）
        put(&dir, "other.html", "<html>o</html>");
        let switched = svc
            .serve("jobA", dir.to_str().unwrap(), Some("other.html"))
            .await
            .unwrap();
        assert!(!switched.reused);
        assert_eq!(svc.list().await.len(), 1);

        assert!(svc.stop("jobA").await);
        assert!(!svc.stop("jobA").await, "重复停止返回 false");
        assert_eq!(svc.list().await.len(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
