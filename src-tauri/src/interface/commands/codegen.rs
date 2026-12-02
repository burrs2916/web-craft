//! Codegen 命令：预览与发布文件写入 + 预览 HTTP 服务器 + 构建管线
//!
//! 前端 codegenService.ts 通过 invoke 调用以下命令：
//!   - write_preview_file: 写入预览 HTML 到临时目录
//!   - get_preview_url:    启动 HTTP 服务器并返回预览 URL
//!   - write_publish_file: 写入发布 HTML 到指定输出目录
//!   - check_node_available: 检查 Node.js/npm 是否可用
//!   - build_project:      构建工程（npm install + build 或 static-html 直接复制）
//!   - prepare_dist:       将构建产物准备到部署目录

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::app::adopted_writeback::{
    build_owner_conflict, decide_owner_write, owner_hash, OwnerDecision, OwnerFacts, OutputOwner,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;

// ── 预览服务器 ────────────────────────────────────────────────

struct CodegenPreviewRun {
    shutdown: tokio::sync::oneshot::Sender<()>,
    base_url: String,
}

/// 管理多个 codegen 预览目录的 HTTP 服务器实例
pub struct CodegenPreviewService {
    runs: Arc<Mutex<HashMap<String, CodegenPreviewRun>>>,
}

impl CodegenPreviewService {
    pub fn new() -> Self {
        CodegenPreviewService {
            runs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// 启动（或重启）某目录的预览服务器
    pub async fn start(&self, dir: &Path) -> Result<String, String> {
        let dir_str = dir.to_string_lossy().to_string();

        // 如果已有运行中的服务器，先停止
        self.stop(&dir_str).await;

        if !dir.is_dir() {
            return Err(format!("preview dir not found: {}", dir.display()));
        }

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("bind preview port failed: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .port();

        let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
        let dir = Arc::new(dir.to_path_buf());
        let base_url = format!("http://127.0.0.1:{}", port);

        tokio::spawn(Self::serve_loop(listener, dir, shutdown_rx));

        self.runs.lock().await.insert(
            dir_str.clone(),
            CodegenPreviewRun {
                shutdown: shutdown_tx,
                base_url: base_url.clone(),
            },
        );

        Ok(base_url)
    }

    /// 停止某目录的预览服务器
    pub async fn stop(&self, dir: &str) {
        let mut runs = self.runs.lock().await;
        if let Some(run) = runs.remove(dir) {
            let _ = run.shutdown.send(());
        }
    }

    async fn serve_loop(
        listener: TcpListener,
        dir: Arc<PathBuf>,
        mut shutdown: tokio::sync::oneshot::Receiver<()>,
    ) {
        use tokio::select;
        loop {
            select! {
                accept_result = listener.accept() => {
                    match accept_result {
                        Ok((stream, _addr)) => {
                            let d = Arc::clone(&dir);
                            tokio::spawn(Self::handle_conn(stream, d));
                        }
                        Err(e) => {
                            tracing::warn!("codegen preview listener error: {}", e);
                            break;
                        }
                    }
                }
                _ = &mut shutdown => {
                    tracing::info!("codegen preview server shutting down");
                    break;
                }
            }
        }
    }

    async fn handle_conn(mut stream: tokio::net::TcpStream, dir: Arc<PathBuf>) {
        let mut buf = vec![0u8; 4096];
        let n = match stream.read(&mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(n) => n,
        };
        let request = String::from_utf8_lossy(&buf[..n]);

        let first_line = request.lines().next().unwrap_or("GET / HTTP/1.1");
        let mut parts = first_line.split_whitespace();
        let _method = parts.next().unwrap_or("GET");
        let raw_path = parts.next().unwrap_or("/");

        let path = raw_path.split('?').next().unwrap_or(raw_path);
        let path = percent_decode(path);

        // /healthz
        if path == "/healthz" {
            let resp = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nok";
            let _ = stream.write_all(resp.as_bytes()).await;
            let _ = stream.shutdown().await;
            return;
        }

        let file_path = resolve_safe(dir.as_ref(), &path);

        let (status, content_type, body): (u16, &str, Vec<u8>) = match file_path {
            Some(fp) if fp.is_file() => {
                match tokio::fs::read(&fp).await {
                    Ok(data) => {
                        let ct = content_type_for(&fp);
                        (200, ct, data)
                    }
                    Err(_) => (500, "text/plain", b"500 Internal Server Error".to_vec()),
                }
            }
            _ => {
                // 404 — try preview.html first (预览模式入口), then index.html
                let preview = dir.join("preview.html");
                let index = dir.join("index.html");
                let fallback = if preview.is_file() {
                    Some(preview)
                } else if index.is_file() {
                    Some(index)
                } else {
                    None
                };
                match fallback {
                    Some(fp) => match tokio::fs::read(&fp).await {
                        Ok(d) => (200, "text/html; charset=utf-8", d),
                        Err(_) => (404, "text/plain", b"404 Not Found".to_vec()),
                    },
                    None => (404, "text/plain", b"404 Not Found".to_vec()),
                }
            }
        };

        // 缓存策略：HTML 每次 codegen 会变（no-cache 强制重新校验）；
        // 其余静态资源（assets/echarts.min.js 等不变大文件）投 immutable 长缓存，
        // 二次预览/发布访问命中缓存，跳过重新下载（本地省读盘、远程省 1.12MB 传输）。
        let cache_control = if content_type.starts_with("text/html") {
            "no-cache"
        } else {
            "public, max-age=31536000, immutable"
        };

        let header = format!(
            "HTTP/1.1 {} OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: {}\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
            status,
            content_type,
            body.len(),
            cache_control
        );
        let mut response = Vec::with_capacity(header.len() + body.len());
        response.extend_from_slice(header.as_bytes());
        response.extend_from_slice(&body);

        let _ = stream.write_all(&response).await;
        let _ = stream.shutdown().await;
    }
}

// ── Tauri 命令 ───────────────────────────────────────────────

/// 解析预览目录路径：
/// - 绝对路径 → 直接使用（用户通过 localWorkDir 绑定的目录）
/// - 相对路径 → 拼接到 app_data_dir 下（兼容旧的 web-craft-preview/{sceneId} 方式）
fn resolve_preview_dir(dir: &str, app: &AppHandle) -> Result<PathBuf, String> {
    let p = PathBuf::from(dir);
    if p.is_absolute() {
        Ok(p)
    } else {
        let base = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("app_data_dir: {}", e))?;
        Ok(base.join(&dir))
    }
}

// ── 输出目录归属清单（manifest）──────────────────────────────
//
// 为什么要有这一层：本地工作目录可以指向用户**已有项目的目录**（反向绑定），
// 而清理动作原先是 `remove_dir_all` 整目录删除 —— 一次预览就能把用户的源码连锅端掉。
//
// 规则（安全优先）：
// - 每次产物写入都把「本工具写过的相对路径」登记进 {dir}/.webcraft-manifest.json；
// - 有清单 → 只删清单里登记的条目，其余文件一律保留；
// - 无清单且目录为空 → 建目录 + 落清单；
// - 无清单且目录非空 → 判定为他人目录，拒绝清空并报 WC_FOREIGN_DIR（0 删除），
//   除非该目录在 app_data_dir 内（本工具独占沙箱），或调用方显式传 allow_full_clean。

/// 清单文件名（点开头，不参与页面产物）
pub const OUTPUT_MANIFEST_NAME: &str = ".webcraft-manifest.json";
/// 清单归属标记
const OUTPUT_MANIFEST_TOOL: &str = "web-craft";
/// 清单格式版本（v2 起记录输出目录归属：谁、第几代、指纹）
const OUTPUT_MANIFEST_VERSION: u32 = 2;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputManifest {
    /// 固定 "web-craft"，其他值/缺失都视为"不是本工具写的"
    #[serde(default)]
    pub tool: String,
    #[serde(default)]
    pub version: u32,
    /// 最近一次登记时的框架（诊断用，可空）
    #[serde(default)]
    pub framework: String,
    /// 本工具写过的相对路径：统一正斜杠、去重、字典序
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub updated_at: i64,
    /// 输出目录归属（v2）：上次是哪个场景 / 哪条链路 / 第几代写入的。
    /// v1 清单缺这些字段 → serde default 为空，按「旧版清单」放行，升级零破坏。
    #[serde(default)]
    pub scene_id: String,
    #[serde(default)]
    pub chain: String,
    #[serde(default)]
    pub generation: u64,
    /// owner_hash(sceneId, framework, chain, generation)，防手工改动归属。
    #[serde(default)]
    pub base_hash: String,
}

/// 输出目录的归属快照 —— 供前端决定是否要展示「确认清空」而非直接报错
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputDirStatus {
    pub path: String,
    pub exists: bool,
    /// 目录内有本工具清单 → 可安全增量清理
    pub owned_by_manifest: bool,
    /// 位于 app_data_dir 内 → 本工具独占
    pub inside_app_data: bool,
    pub entry_count: usize,
    /// 清理需要用户显式确认（非空 + 无清单 + 不在 app_data）
    pub needs_explicit_confirm: bool,
    pub sample_entries: Vec<String>,
}

/// 清理决策（纯函数，便于单测）
#[derive(Debug, PartialEq, Eq)]
enum CleanAction {
    /// 目录不存在或为空：建目录 + 落清单
    Init,
    /// 有清单：只删清单登记的条目
    ManifestClean,
    /// 本工具独占或用户已显式确认：整体清空内容
    FullClean,
    /// 他人目录：拒绝，保留全部内容
    RejectForeign,
}

fn decide_clean_action(
    has_manifest: bool,
    inside_app_data: bool,
    entry_count: usize,
    allow_full_clean: bool,
) -> CleanAction {
    if entry_count == 0 {
        CleanAction::Init
    } else if allow_full_clean || inside_app_data {
        CleanAction::FullClean
    } else if has_manifest {
        CleanAction::ManifestClean
    } else {
        CleanAction::RejectForeign
    }
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn manifest_path_for(dir: &Path) -> PathBuf {
    dir.join(OUTPUT_MANIFEST_NAME)
}

fn init_manifest(framework: &str) -> OutputManifest {
    OutputManifest {
        tool: OUTPUT_MANIFEST_TOOL.to_string(),
        version: OUTPUT_MANIFEST_VERSION,
        framework: framework.to_string(),
        files: Vec::new(),
        updated_at: now_secs(),
        // No owner supplied (dist/ scaffold, other-framework pruning, tests).
        // An owner-less manifest is treated as legacy and never blocks a write.
        scene_id: String::new(),
        chain: String::new(),
        generation: 0,
        base_hash: String::new(),
    }
}

/// Build the manifest for a real preview/publish write, stamping ownership.
/// `generation` is monotonic for the same scene and resets to 1 on a new owner.
fn owned_manifest(framework: &str, owner: &OutputOwner, generation: u64) -> OutputManifest {
    let mut m = init_manifest(framework);
    m.scene_id = owner.scene_id.clone();
    m.chain = owner.chain.clone();
    m.generation = generation;
    m.base_hash = owner_hash(
        &owner.scene_id,
        framework,
        &owner.chain,
        generation,
    );
    m
}

/// Assemble the pure ownership facts from a manifest on disk.
fn owner_facts_of(manifest: &OutputManifest) -> OwnerFacts {
    OwnerFacts {
        has_manifest: manifest.tool == OUTPUT_MANIFEST_TOOL,
        scene_id: manifest.scene_id.clone(),
        framework: manifest.framework.clone(),
        chain: manifest.chain.clone(),
        generation: manifest.generation,
        base_hash: manifest.base_hash.clone(),
    }
}

/// 规范化产物相对路径：拒绝绝对路径、空串与 `..` 越界；反斜杠归一为正斜杠。
/// 返回 None 表示该 filename 不可信，必须拒绝写入。
fn normalize_output_rel(filename: &str) -> Option<String> {
    let trimmed = filename.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed.starts_with('/') {
        return None;
    }
    let mut segs: Vec<&str> = Vec::new();
    for seg in trimmed.split('/') {
        match seg {
            "" | "." => continue,
            ".." => return None,
            s => segs.push(s),
        }
    }
    if segs.is_empty() {
        return None;
    }
    Some(segs.join("/"))
}

/// 读取产物目录清单；缺失/损坏回 Default（generation=0，视为无归属）。
/// pub(crate)：active_framework 的标记写入要沿用这里的权威 generation 计数。
pub(crate) fn load_manifest(dir: &Path) -> OutputManifest {
    std::fs::read_to_string(manifest_path_for(dir))
        .ok()
        .and_then(|s| serde_json::from_str::<OutputManifest>(&s).ok())
        .unwrap_or_default()
}

fn save_manifest(dir: &Path, manifest: &OutputManifest) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("create manifest dir failed: {}", e))?;
    let json = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("serialize manifest failed: {}", e))?;
    std::fs::write(manifest_path_for(dir), json).map_err(|e| format!("write manifest failed: {}", e))?;
    Ok(())
}

/// 登记一次写入。best-effort：登记失败不阻断产物写入（产物本身更重要），但要留下告警。
fn register_output_file(dir: &Path, rel: &str) {
    let mut m = load_manifest(dir);
    if m.tool != OUTPUT_MANIFEST_TOOL {
        m.tool = OUTPUT_MANIFEST_TOOL.to_string();
        m.version = OUTPUT_MANIFEST_VERSION;
    }
    if !m.files.iter().any(|f| f == rel) {
        m.files.push(rel.to_string());
    }
    m.files.sort();
    m.updated_at = now_secs();
    if let Err(e) = save_manifest(dir, &m) {
        tracing::warn!("register_output_file failed: {} ({})", e, dir.display());
    }
}

fn dir_entry_names(dir: &Path) -> Vec<String> {
    match std::fs::read_dir(dir) {
        Ok(rd) => rd
            .flatten()
            .filter_map(|e| e.file_name().to_str().map(|s| s.to_string()))
            .collect(),
        Err(_) => Vec::new(),
    }
}

/// 目标目录是否位于 base 之内（用于判定 app_data 独占）。
/// canonicalize 失败时退回词法比较；比较不了就当"不在内"（保守 → 拒绝清空）。
fn is_inside(base: &Path, target: &Path) -> bool {
    let b = base.canonicalize().unwrap_or_else(|_| base.to_path_buf());
    let t = target.canonicalize().unwrap_or_else(|_| target.to_path_buf());
    t.starts_with(&b)
}

/// 只删清单登记的文件，其余保留
fn clean_by_manifest(dir: &Path, manifest: &OutputManifest) -> (usize, usize) {
    let mut removed = 0usize;
    let mut failed = 0usize;
    for raw in &manifest.files {
        let Some(rel) = normalize_output_rel(raw) else { continue };
        let p = dir.join(&rel);
        if p.is_file() {
            match std::fs::remove_file(&p) {
                Ok(_) => removed += 1,
                Err(e) => {
                    failed += 1;
                    tracing::warn!("manifest clean skip {}: {}", p.display(), e);
                }
            }
        } else if p.is_dir() {
            // 历史清单里若出现过目录条目，仍在"本工具写过"的范围内
            match std::fs::remove_dir_all(&p) {
                Ok(_) => removed += 1,
                Err(e) => {
                    failed += 1;
                    tracing::warn!("manifest clean skip dir {}: {}", p.display(), e);
                }
            }
        }
    }
    (removed, failed)
}

/// 回收因删空而残留的子目录。
/// 只沿着"清单登记过的文件"的祖先目录逐级尝试，且 `remove_dir` 仅在该目录已空时成功 ——
/// 绝不递归删除未知目录，避免误删用户自己建的空目录。
fn prune_dirs_of_registered(dir: &Path, manifest: &OutputManifest) {
    let mut dirs: Vec<PathBuf> = Vec::new();
    for raw in &manifest.files {
        let Some(rel) = normalize_output_rel(raw) else { continue };
        let file = dir.join(&rel);
        let mut cur = file.parent().map(|p| p.to_path_buf());
        while let Some(c) = cur {
            if c == dir {
                break;
            }
            if !dirs.contains(&c) {
                dirs.push(c.clone());
            }
            cur = c.parent().map(|p| p.to_path_buf());
        }
    }
    //  deepest first：先删最内层，父层才有机会变空
    dirs.sort_by(|a, b| b.components().count().cmp(&a.components().count()));
    for d in dirs {
        let _ = std::fs::remove_dir(&d);
    }
}

/// 清空目录内容（保留目录本身），清单文件一并重写
fn wipe_dir_contents(dir: &Path) -> Result<(), String> {
    for name in dir_entry_names(dir) {
        let p = dir.join(&name);
        let r = if p.is_dir() && !p.is_symlink() {
            std::fs::remove_dir_all(&p)
        } else {
            std::fs::remove_file(&p)
        };
        if let Err(e) = r {
            return Err(format!("clean {} failed: {}", p.display(), e));
        }
    }
    Ok(())
}

/// 核心清理逻辑（不依赖 AppHandle，便于单测）。
/// 无归属信息的调用（dist 准备、其他框架目录清理、既有单测）保持原语义。
fn clean_output_dir_at(
    dir: &Path,
    inside_app_data: bool,
    allow_full_clean: bool,
    framework: &str,
) -> Result<(), String> {
    clean_output_dir_with_owner(dir, inside_app_data, allow_full_clean, framework, None, false)
}

/// 带归属锁的清理：三条链路共用的唯一闸口。
/// 冲突时返回 WC_WRITE_CONFLICT 结构化错误，且 **0 删除 0 写入**；
/// 前端既有 diff 确认弹窗确认后带 allow_owner_change=true 重试。
fn clean_output_dir_with_owner(
    dir: &Path,
    inside_app_data: bool,
    allow_full_clean: bool,
    framework: &str,
    owner: Option<&OutputOwner>,
    allow_owner_change: bool,
) -> Result<(), String> {
    if dir.exists() && !dir.is_dir() {
        return Err(format!("WC_NOT_A_DIR: {} 不是目录", dir.display()));
    }

    let manifest = load_manifest(dir);
    let has_manifest = manifest.tool == OUTPUT_MANIFEST_TOOL;
    let entries = if dir.is_dir() { dir_entry_names(dir) } else { Vec::new() };

    if let Some(next) = owner {
        let facts = owner_facts_of(&manifest);
        if decide_owner_write(&facts, next, allow_owner_change) == OwnerDecision::NeedsConfirm {
            let conflict = build_owner_conflict(&facts, next);
            let json = serde_json::to_string(&conflict)
                .map_err(|e| format!("serialize owner conflict failed: {}", e))?;
            return Err(format!(
                "{}{}",
                crate::app::adopted_writeback::WRITE_CONFLICT_PREFIX, json
            ));
        }
    }

    // Same scene keeps a monotonic generation (framework is provenance, not
    // part of the owner key — 2026-11-23 one product dir per scene); a new
    // owner (different scene) restarts at 1. Owner-less calls keep 0 (legacy).
    // THIS is the authoritative generation counter: active_framework.rs's
    // marker reads and adopts it on every write round (no second counter).
    let generation = match owner {
        Some(next)
            if has_manifest && manifest.scene_id == next.scene_id =>
        {
            manifest.generation.saturating_add(1).max(1)
        }
        Some(_) => 1,
        None => 0,
    };
    let fresh_manifest = || match owner {
        Some(o) => owned_manifest(framework, o, generation),
        None => init_manifest(framework),
    };

    match decide_clean_action(has_manifest, inside_app_data, entries.len(), allow_full_clean) {
        CleanAction::Init => {
            std::fs::create_dir_all(dir).map_err(|e| format!("create dir failed: {}", e))?;
            save_manifest(dir, &fresh_manifest())
        }
        CleanAction::ManifestClean => {
            let (removed, _failed) = clean_by_manifest(dir, &manifest);
            if removed > 0 {
                tracing::info!("manifest clean: removed {} generated file(s) in {}", removed, dir.display());
            }
            prune_dirs_of_registered(dir, &manifest);
            let mut m = fresh_manifest();
            // 保留历史登记之外的信息：files 归零，等下一次写入重新累积
            m.files = Vec::new();
            save_manifest(dir, &m)
        }
        CleanAction::FullClean => {
            if dir.exists() {
                wipe_dir_contents(dir)?;
            }
            std::fs::create_dir_all(dir).map_err(|e| format!("recreate dir failed: {}", e))?;
            save_manifest(dir, &fresh_manifest())
        }
        CleanAction::RejectForeign => {
            let total = entries.len();
            let sample: Vec<String> = entries.into_iter().take(6).collect();
            Err(format!(
                "WC_FOREIGN_DIR: 输出目录 {} 内有 {} 项非本工具生成的内容（例如 {}）。为防止删掉你已有项目的源码，已拒绝清空。请把本地工作目录指向空目录或专用子目录；若确认该目录现有内容可以整体清空，请在弹窗中勾选「确认清空目录现有内容」后重试。",
                dir.display(),
                total,
                sample.join(", ")
            ))
        }
    }
}

/// 判定目录是否位于 app_data_dir 内（本工具独占沙箱）
fn dir_inside_app_data(dir: &Path, app: &AppHandle) -> bool {
    match app.path().app_data_dir() {
        Ok(base) => is_inside(&base, dir),
        Err(_) => false,
    }
}

/// 覆盖写门禁（adopted 写回保护内核，账本 §6.1 / M5-B 残片引擎半）：
/// - 新文件 / 清单登记过 / app_data 独占 → 直接写；
/// - 同名他人文件未确认 → Err(`WC_WRITE_CONFLICT:{json}`)，含行级 diff；
/// - 已确认（allow_overwrite）→ 先保留原件为 `.orig`（首次备份优先），再写。
/// 成功返回 (文件绝对路径, 本次是否新做了 .orig 备份)。
fn guarded_write_at(
    dir: &Path,
    rel: &str,
    content: &str,
    inside_app_data: bool,
    allow_overwrite: bool,
) -> Result<(PathBuf, bool), String> {
    use crate::app::adopted_writeback::{
        backup_file_to_orig, build_conflict, decide_write, WriteDecision, WRITE_CONFLICT_PREFIX,
    };

    let file_path = dir.join(rel);
    let exists = file_path.is_file();
    let in_manifest = exists && load_manifest(dir).files.iter().any(|f: &String| f == rel);

    let mut backup_made = false;
    match decide_write(exists, in_manifest, inside_app_data, allow_overwrite) {
        WriteDecision::Write => {
            std::fs::write(&file_path, content)
                .map_err(|e| format!("write file failed: {} ({})", e, file_path.display()))?;
        }
        WriteDecision::BackupAndWrite => {
            let old = read_lossy(&file_path);
            let (backup_rel, created) = backup_file_to_orig(dir, rel)?;
            backup_made = created;
            let conflict = build_conflict(rel, &old, content);
            tracing::warn!(
                "adopted writeback: {} 非本工具文件已保留为 {}（+{}/-{}）",
                rel,
                backup_rel,
                conflict.added,
                conflict.removed
            );
            std::fs::write(&file_path, content)
                .map_err(|e| format!("write file failed: {} ({})", e, file_path.display()))?;
        }
        WriteDecision::RejectConflict => {
            let old = read_lossy(&file_path);
            let conflict = build_conflict(rel, &old, content);
            let json = serde_json::to_string(&conflict)
                .map_err(|e| format!("serialize conflict failed: {}", e))?;
            return Err(format!("{}{}", WRITE_CONFLICT_PREFIX, json));
        }
    }
    Ok((file_path, backup_made))
}

/// 读旧内容做 diff 用：非 UTF-8 走 lossy，绝不因编码问题阻断门禁
fn read_lossy(path: &Path) -> String {
    match std::fs::read(path) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(_) => String::new(),
    }
}

/// 写入预览文件到预览目录（绝对路径直接使用，相对路径拼接到 app_data_dir）
///
/// filename 支持嵌套路径（如 "src/pages/Home.tsx"），会自动创建所需的父目录。
/// 这样预览目录也能包含完整的多文件工程结构。
///
/// 安全：filename 必须是相对路径且不含 `..`（越界写入直接拒绝），
/// 写入成功后登记进目录清单，供 clean_output_dir 增量清理使用。
/// 覆盖门禁：目标已存在且非本工具登记文件时，默认拒绝并报 WC_WRITE_CONFLICT；
/// 用户确认后传 allow_overwrite=true 重试（原件自动保留为 `.orig`）。
#[tauri::command]
pub fn write_preview_file(
    dir: String,
    filename: String,
    content: String,
    app: AppHandle,
    allow_overwrite: Option<bool>,
) -> Result<String, String> {
    let preview_dir = resolve_preview_dir(&dir, &app)?;
    let rel = normalize_output_rel(&filename)
        .ok_or_else(|| format!("WC_UNSAFE_FILENAME: 拒绝写入越界路径 {}", filename))?;

    std::fs::create_dir_all(&preview_dir)
        .map_err(|e| format!("create preview dir failed: {}", e))?;

    // filename 可能含子路径（如 "src/pages/Home.tsx"），需创建完整父目录链
    let file_path = preview_dir.join(&rel);
    if let Some(parent) = file_path.parent() {
        if parent != preview_dir {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("create preview subpath dir failed: {}", e))?;
        }
    }

    let inside_app_data = dir_inside_app_data(&preview_dir, &app);
    let (file_path, _backup) =
        guarded_write_at(&preview_dir, &rel, &content, inside_app_data, allow_overwrite.unwrap_or(false))?;

    register_output_file(&preview_dir, &rel);

    Ok(file_path.to_string_lossy().to_string())
}

/// 启动预览服务器并返回 URL
#[tauri::command(async)]
pub async fn get_preview_url(
    dir: String,
    filename: String,
    app: AppHandle,
    state: State<'_, Arc<CodegenPreviewService>>,
) -> Result<String, String> {
    let preview_dir = resolve_preview_dir(&dir, &app)?;

    let base_url = state.start(&preview_dir).await?;
    let url = format!("{}/{}", base_url, filename);

    Ok(url)
}

/// 写入发布文件到输出目录（支持嵌套路径，如 src/pages/Home.tsx）
///
/// 路径解析逻辑与 write_preview_file 一致：
/// - 绝对路径 → 直接使用（用户通过 localWorkDir 绑定的目录）
/// - 相对路径 → 拼接到 app_data_dir 下（与预览行为一致）
///
/// 同样拒绝越界 filename，并把写入登记进目录清单。
/// 覆盖门禁与 write_preview_file 同一内核（adopted 写回保护）。
#[tauri::command]
pub fn write_publish_file(
    dir: String,
    filename: String,
    content: String,
    app: AppHandle,
    allow_overwrite: Option<bool>,
) -> Result<String, String> {
    let output_dir = resolve_preview_dir(&dir, &app)?;
    let rel = normalize_output_rel(&filename)
        .ok_or_else(|| format!("WC_UNSAFE_FILENAME: 拒绝写入越界路径 {}", filename))?;

    // filename 可能含子路径（如 "src/pages/Home.tsx"），需创建完整父目录链
    let file_path = output_dir.join(&rel);
    if let Some(parent) = file_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("create publish dir failed: {}", e))?;
    }

    let inside_app_data = dir_inside_app_data(&output_dir, &app);
    let (file_path, _backup) = guarded_write_at(
        &output_dir,
        &rel,
        &content,
        inside_app_data,
        allow_overwrite.unwrap_or(false),
    )?;

    register_output_file(&output_dir, &rel);

    Ok(file_path.to_string_lossy().to_string())
}

/// 清空输出目录 —— manifest 化清理
///
/// 每次预览/发布前调用，确保不残留上次生成的旧文件（已删除的页面、重命名的组件等）。
///
/// 关键安全语义（为「反向绑定已有项目」兜底）：
/// - 目录有 `.webcraft-manifest.json` → 只删清单登记过的文件，他人文件全部保留；
/// - 目录为空 / 不存在 → 建目录并落清单；
/// - 目录在 app_data_dir 内（本工具独占） → 保持整体清空；
/// - 目录非空、无清单、又不在 app_data 内 → 判定为他人目录，返回 WC_FOREIGN_DIR，
///   **一个文件都不删**。用户显式确认后才可传 allow_full_clean=true。
#[tauri::command]
pub fn clean_output_dir(
    dir: String,
    app: AppHandle,
    allow_full_clean: Option<bool>,
    framework: Option<String>,
    scene_id: Option<String>,
    chain: Option<String>,
    allow_owner_change: Option<bool>,
) -> Result<(), String> {
    let target_dir = resolve_preview_dir(&dir, &app)?;
    let inside_app_data = dir_inside_app_data(&target_dir, &app);
    let fw = framework.as_deref().unwrap_or("");
    // Only a real preview/publish write (which carries a sceneId) participates
    // in the ownership lock. Other callers keep the legacy behaviour.
    let owner = scene_id
        .filter(|s| !s.trim().is_empty())
        .map(|s| OutputOwner {
            scene_id: s,
            framework: fw.to_string(),
            chain: chain.unwrap_or_default(),
        });
    clean_output_dir_with_owner(
        &target_dir,
        inside_app_data,
        allow_full_clean.unwrap_or(false),
        fw,
        owner.as_ref(),
        allow_owner_change.unwrap_or(false),
    )
}

/// 查询输出目录归属状态（供前端判断"要不要弹确认"，以及后续 adopted 模式展示可写区）
#[tauri::command]
pub fn output_dir_status(dir: String, app: AppHandle) -> Result<OutputDirStatus, String> {
    let target = resolve_preview_dir(&dir, &app)?;
    let manifest = load_manifest(&target);
    let exists = target.is_dir();
    let entries = if exists { dir_entry_names(&target) } else { Vec::new() };
    let owned_by_manifest = manifest.tool == OUTPUT_MANIFEST_TOOL;
    let inside_app_data = dir_inside_app_data(&target, &app);
    let sample_entries: Vec<String> = entries.iter().cloned().take(8).collect();

    Ok(OutputDirStatus {
        path: target.to_string_lossy().to_string(),
        exists,
        owned_by_manifest,
        inside_app_data,
        entry_count: entries.len(),
        needs_explicit_confirm: exists && !owned_by_manifest && !inside_app_data && !entries.is_empty(),
        sample_entries,
    })
}

/// 写入预检（M5-B 残片命令面，供 M4-B 向导/diff 确认弹窗在**执行写入前**列出冲突清单）：
/// 传入即将写入的文件集合，逐个与目录现状对账，只返回会触发覆盖门禁的条目。
/// 不写任何文件 —— 纯读。app_data 独占目录与清单登记过的文件天然无冲突。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodegenFileInput {
    pub filename: String,
    pub content: String,
}

#[tauri::command]
pub fn check_write_conflicts(
    dir: String,
    files: Vec<CodegenFileInput>,
    app: AppHandle,
    scene_id: Option<String>,
    framework: Option<String>,
    chain: Option<String>,
) -> Result<Vec<serde_json::Value>, String> {
    use crate::app::adopted_writeback::{build_conflict, decide_write, WriteDecision};

    let target = resolve_preview_dir(&dir, &app)?;
    let inside_app_data = dir_inside_app_data(&target, &app);
    let manifest = load_manifest(&target);

    let mut conflicts = Vec::new();

    // Directory-level ownership check happens here (pure read) so publishScene
    // can present it in the existing diff-confirm dialog *before* any cleanup.
    if let Some(sid) = scene_id.filter(|s| !s.trim().is_empty()) {
        let next = OutputOwner {
            scene_id: sid,
            framework: framework.unwrap_or_default(),
            chain: chain.unwrap_or_default(),
        };
        let facts = owner_facts_of(&manifest);
        if decide_owner_write(&facts, &next, false) == OwnerDecision::NeedsConfirm {
            conflicts.push(
                serde_json::to_value(build_owner_conflict(&facts, &next))
                    .unwrap_or(serde_json::Value::Null),
            );
        }
    }

    for f in files {
        let Some(rel) = normalize_output_rel(&f.filename) else { continue };
        let exists = target.join(&rel).is_file();
        let in_manifest = manifest.files.iter().any(|x| x == &rel);
        if decide_write(exists, in_manifest, inside_app_data, false) == WriteDecision::Write {
            continue;
        }
        let old = read_lossy(&target.join(&rel));
        let conflict = build_conflict(&rel, &old, &f.content);
        conflicts.push(serde_json::to_value(&conflict).unwrap_or(serde_json::Value::Null));
    }
    Ok(conflicts)
}

/// 在系统文件管理器中打开指定目录（macOS Finder / Windows Explorer）
#[tauri::command]
pub fn open_in_finder(dir: String, app: AppHandle) -> Result<(), String> {
    let target_dir = resolve_preview_dir(&dir, &app)?;

    if !target_dir.is_dir() {
        return Err(format!("directory not found: {}", target_dir.display()));
    }

    // macOS: open <dir>, Windows: explorer <dir>, Linux: xdg-open <dir>
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&target_dir)
            .spawn()
            .map_err(|e| format!("failed to open Finder: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&target_dir)
            .spawn()
            .map_err(|e| format!("failed to open Explorer: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&target_dir)
            .spawn()
            .map_err(|e| format!("failed to open file manager: {}", e))?;
    }

    Ok(())
}

/// 停止指定目录的预览服务器
#[tauri::command(async)]
pub async fn stop_preview_server(
    dir: String,
    app: AppHandle,
    state: State<'_, Arc<CodegenPreviewService>>,
) -> Result<(), String> {
    let preview_dir = resolve_preview_dir(&dir, &app)?;
    let dir_str = preview_dir.to_string_lossy().to_string();
    state.stop(&dir_str).await;
    Ok(())
}

// ── helpers ──────────────────────────────────────────────────

fn percent_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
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

fn resolve_safe(base_dir: &Path, url_path: &str) -> Option<PathBuf> {
    let rel = url_path.trim_start_matches('/');
    if rel.is_empty() {
        // Root path: prefer preview.html (SPA preview entry), fall back to index.html
        let preview = base_dir.join("preview.html");
        if preview.is_file() {
            return Some(preview);
        }
        return Some(base_dir.join("index.html"));
    }
    let candidate = base_dir.join(rel);
    let canonical = candidate.canonicalize().ok()?;
    let base_canonical = base_dir.canonicalize().ok()?;
    if canonical.starts_with(&base_canonical) {
        Some(canonical)
    } else {
        None
    }
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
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
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

// ── 构建管线 ──────────────────────────────────────────────────

/// Node.js 环境检查结果
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeCheckResult {
    pub node_available: bool,
    pub npm_available: bool,
    pub node_version: Option<String>,
    pub npm_version: Option<String>,
}

/// 构建结果
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResult {
    pub success: bool,
    pub framework: String,
    pub project_dir: String,
    pub dist_dir: String,
    pub file_count: u32,
    pub duration_ms: u64,
    pub error: Option<String>,
    pub logs: Vec<String>,
}

/// 构建进度事件
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BuildProgress {
    pub step: String,
    pub message: String,
    pub percent: u8,
}

fn emit_build_progress(app: &AppHandle, step: &str, message: &str, percent: u8) {
    #[derive(Serialize, Clone)]
    #[serde(rename_all = "camelCase")]
    struct Payload<'a> {
        step: &'a str,
        message: &'a str,
        percent: u8,
    }
    let _ = app.emit("build-progress", Payload { step, message, percent });
}

/// 检查 Node.js 和 npm 是否可用
#[tauri::command]
pub fn check_node_available() -> Result<NodeCheckResult, String> {
    // 用 which/where 命令检测（跨平台）
    let node_available = check_command_exists("node");
    let npm_available = check_command_exists("npm");

    let node_version = if node_available {
        std::process::Command::new("node")
            .arg("--version")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
    } else {
        None
    };

    let npm_version = if npm_available {
        std::process::Command::new("npm")
            .arg("--version")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
    } else {
        None
    };

    Ok(NodeCheckResult {
        node_available,
        npm_available,
        node_version,
        npm_version,
    })
}

/// 检测命令是否可用（跨平台：Unix 用 which，Windows 用 where）
fn check_command_exists(cmd: &str) -> bool {
    let checker = if cfg!(target_os = "windows") { "where" } else { "which" };
    std::process::Command::new(checker)
        .arg(cmd)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// 构建工程 — 运行 npm install + build，或直接复制 static-html 文件
///
/// 对于 static-html 框架：直接将项目目录内容复制到 dist/
/// 对于 React/Vue/Angular 框架：运行 npm install && npm run build
///
/// 构建完成后，将 dist/ 复制到 output_dist（通常为 {localWorkDir}/dist/），
/// 供 DeployService 读取并上传。
#[tauri::command(async)]
pub async fn build_project(
    dir: String,
    framework: String,
    output_dist: Option<String>,
    app: AppHandle,
) -> Result<BuildResult, String> {
    let start = std::time::Instant::now();
    let project_dir = PathBuf::from(&dir);

    if !project_dir.is_dir() {
        return Err(format!("项目目录不存在: {}", project_dir.display()));
    }

    let mut logs: Vec<String> = Vec::new();
    let framework_lower = framework.to_lowercase();

    // 计算最终 dist 目录（dist 在框架子目录下，避免多框架互相覆盖）
    let final_dist = output_dist.unwrap_or_else(|| {
        project_dir
            .join("dist")
            .to_string_lossy()
            .to_string()
    });

    emit_build_progress(&app, "start", &format!("开始构建 {} 工程", framework), 5);

    if framework_lower == "static-html" {
        // ── static-html：直接复制到 dist/ ──
        emit_build_progress(&app, "copy", "复制静态文件到 dist/", 30);

        let dist_path = PathBuf::from(&final_dist);
        // 清空旧 dist（manifest 守卫，见 prepare_dist_dir）
        prepare_dist_dir(&dist_path, &app)?;

        let count = copy_dir_recursive(&project_dir, &dist_path, &mut logs)
            .map_err(|e| format!("复制文件失败: {}", e))?;

        emit_build_progress(&app, "done", &format!("构建完成，{} 个文件", count), 100);

        return Ok(BuildResult {
            success: true,
            framework,
            project_dir: dir,
            dist_dir: final_dist,
            file_count: count,
            duration_ms: start.elapsed().as_millis() as u64,
            error: None,
            logs,
        });
    }

    // ── React / Vue / Angular：npm install + npm run build ──
    emit_build_progress(&app, "check", "检查 Node.js 环境", 10);

    // 检查 npm 是否可用
    if !check_command_exists("npm") {
        let msg = "npm 不可用。请安装 Node.js 后重试。";
        logs.push(msg.to_string());
        emit_build_progress(&app, "error", msg, 0);
        return Ok(BuildResult {
            success: false,
            framework,
            project_dir: dir,
            dist_dir: final_dist,
            file_count: 0,
            duration_ms: start.elapsed().as_millis() as u64,
            error: Some(msg.to_string()),
            logs,
        });
    }

    emit_build_progress(&app, "install", "安装依赖 (npm install)", 20);

    // npm install
    let install_output = std::process::Command::new("npm")
        .arg("install")
        .current_dir(&project_dir)
        .output()
        .map_err(|e| format!("npm install 启动失败: {}", e))?;

    if !install_output.status.success() {
        let stderr = String::from_utf8_lossy(&install_output.stderr).to_string();
        let stdout = String::from_utf8_lossy(&install_output.stdout).to_string();
        let err_msg = format!("npm install 失败:\n{}\n{}", stdout, stderr);
        logs.push(err_msg.clone());
        emit_build_progress(&app, "error", "安装依赖失败", 0);
        return Ok(BuildResult {
            success: false,
            framework,
            project_dir: dir,
            dist_dir: final_dist,
            file_count: 0,
            duration_ms: start.elapsed().as_millis() as u64,
            error: Some(err_msg),
            logs,
        });
    }

    logs.push("npm install 完成".to_string());
    emit_build_progress(&app, "build", "构建工程 (npm run build)", 40);

    // npm run build
    let build_output = std::process::Command::new("npm")
        .args(["run", "build"])
        .current_dir(&project_dir)
        .output()
        .map_err(|e| format!("npm run build 启动失败: {}", e))?;

    if !build_output.status.success() {
        let stderr = String::from_utf8_lossy(&build_output.stderr).to_string();
        let stdout = String::from_utf8_lossy(&build_output.stdout).to_string();
        let err_msg = format!("npm run build 失败:\n{}\n{}", stdout, stderr);
        logs.push(err_msg.clone());
        emit_build_progress(&app, "error", "构建失败", 0);
        return Ok(BuildResult {
            success: false,
            framework,
            project_dir: dir,
            dist_dir: final_dist,
            file_count: 0,
            duration_ms: start.elapsed().as_millis() as u64,
            error: Some(err_msg),
            logs,
        });
    }

    logs.push("npm run build 完成".to_string());
    emit_build_progress(&app, "collect", "收集构建产物", 70);

    // 找到构建输出目录
    let built_dist = find_built_dist(&project_dir, &framework_lower);
    let built_dist = match built_dist {
        Some(p) => p,
        None => {
            let msg = format!("找不到构建产物 dist/ 目录");
            logs.push(msg.clone());
            return Ok(BuildResult {
                success: false,
                framework,
                project_dir: dir,
                dist_dir: final_dist,
                file_count: 0,
                duration_ms: start.elapsed().as_millis() as u64,
                error: Some(msg),
                logs,
            });
        }
    };

    emit_build_progress(&app, "copy", "复制构建产物到部署目录", 80);

    // 找到构建输出目录（Vite 默认即 {project}/dist）。
    let dist_path = PathBuf::from(&final_dist);
    let same_dist = built_dist
        .canonicalize()
        .ok()
        .zip(dist_path.canonicalize().ok())
        .map(|(a, b)| a == b)
        .unwrap_or(built_dist == dist_path);

    let count = if same_dist {
        // 2026-11-23 P0：npm 构建输出目录与部署目标目录是同一个时，
        // prepare_dist_dir 会把刚编译好的文件整个 wipe 掉，再从空目录自我复制
        // → success:true / fileCount:0 / dist 空 → 部署报"本地构建产物不存在"。
        // 此时文件已在正确位置，只登记清单，绝不清理。
        register_existing_dist(&dist_path)?
    } else {
        // 复制到最终 dist 目录（不同路径时先清旧产物）
        prepare_dist_dir(&dist_path, &app)?;
        copy_dir_recursive(&built_dist, &dist_path, &mut logs)
            .map_err(|e| format!("复制构建产物失败: {}", e))?
    };

    emit_build_progress(&app, "done", &format!("构建完成，{} 个文件", count), 100);

    Ok(BuildResult {
        success: true,
        framework,
        project_dir: dir,
        dist_dir: final_dist,
        file_count: count,
        duration_ms: start.elapsed().as_millis() as u64,
        error: None,
        logs,
    })
}

/// 构建输出目录与部署 dist 目录同路径时：保留现有产物，仅把相对路径登记进清单。
/// 绝不 wipe —— 那是"npm build 成功但 dist 空"的根因（2026-11-23 实测）。
fn register_existing_dist(dist: &Path) -> Result<u32, String> {
    fn collect(dir: &Path, prefix: &str, rels: &mut Vec<String>) -> Result<u32, String> {
        let mut count = 0u32;
        for entry in std::fs::read_dir(dir).map_err(|e| format!("读取目录失败: {}", e))? {
            let entry = entry.map_err(|e| format!("读取目录条目失败: {}", e))?;
            let name = entry.file_name().to_string_lossy().to_string();
            if name == OUTPUT_MANIFEST_NAME || name == "node_modules" || name == ".git" {
                continue;
            }
            let path = entry.path();
            let rel = if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            };
            if path.is_dir() {
                count += collect(&path, &rel, rels)?;
            } else {
                rels.push(rel);
                count += 1;
            }
        }
        Ok(count)
    }
    let mut rels: Vec<String> = Vec::new();
    let count = collect(dist, "", &mut rels)?;
    rels.sort();
    let mut m = init_manifest("dist");
    m.files = rels;
    save_manifest(dist, &m)?;
    Ok(count)
}

/// 准备 dist 目录（构建产物落点）
///
/// dist 由构建器（vite / npm）生成，一般不在本工具清单里，因此判定链是：
/// - dist 的父工程目录带本工具清单 → 整个工程目录是我们生成的，dist 可安全整体清空；
/// - 否则走通用清理守卫（空目录 / 有清单 / app_data 内之外一律拒绝），
///   避免把用户已有项目里的 `dist/`（可能是手工维护的产物）连锅删掉。
fn prepare_dist_dir(dist: &Path, app: &AppHandle) -> Result<(), String> {
    let parent_owned = dist
        .parent()
        .map(|p| load_manifest(p).tool == OUTPUT_MANIFEST_TOOL)
        .unwrap_or(false);

    if parent_owned {
        if dist.exists() {
            if !dist.is_dir() {
                return Err(format!("WC_NOT_A_DIR: {} 不是目录", dist.display()));
            }
            wipe_dir_contents(dist).map_err(|e| format!("清理旧 dist 失败: {}", e))?;
        }
        std::fs::create_dir_all(dist).map_err(|e| format!("创建 dist 失败: {}", e))?;
        save_manifest(dist, &init_manifest("dist"))
    } else {
        let inside = dir_inside_app_data(dist, app);
        clean_output_dir_at(dist, inside, false, "dist")
    }
}

/// 递归复制目录，返回文件数。
/// 复制完成后把写入的相对路径登记进目标目录清单，
/// 使后续清理只删除本工具复制进去的产物，不动目标目录原有内容。
fn copy_dir_recursive(src: &Path, dst: &Path, logs: &mut Vec<String>) -> Result<u32, String> {
    let mut rels: Vec<String> = Vec::new();
    let count = copy_dir_into(src, dst, "", logs, &mut rels)?;

    rels.sort();
    rels.dedup();
    let mut m = init_manifest("dist");
    m.files = rels;
    if let Err(e) = save_manifest(dst, &m) {
        tracing::warn!("copy_dir_recursive: save manifest failed: {}", e);
    }
    Ok(count)
}

fn copy_dir_into(
    src: &Path,
    dst: &Path,
    rel_prefix: &str,
    logs: &mut Vec<String>,
    rels: &mut Vec<String>,
) -> Result<u32, String> {
    if !src.is_dir() {
        return Err(format!("源目录不存在: {}", src.display()));
    }

    // 自我保护：源与目标相同（如 built_dist 与输出 dist 同路径）时无操作，
    // 避免清空后自我复制导致产物丢失。
    if src == dst {
        return Ok(0);
    }

    let mut count = 0u32;

    for entry in std::fs::read_dir(src).map_err(|e| format!("读取目录失败: {} - {}", src.display(), e))? {
        let entry = entry.map_err(|e| format!("读取目录条目失败: {}", e))?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy().to_string();
        let src_path = entry.path();
        let dst_path = dst.join(&name);

        // 跳过 node_modules / .git / 归属清单本身
        if name_str == "node_modules" || name_str == ".git" || name_str == OUTPUT_MANIFEST_NAME {
            continue;
        }

        // 关键防护：当输出目录位于源目录内部时（output_dist 常为
        // {workDir}/{framework}/dist，恰是源目录的子目录），遍历到该子目录条目时
        // 必须跳过，否则会把 dist 递归复制进 dist/dist/dist/... 导致文件名无限变长。
        if src_path == dst {
            continue;
        }

        let rel = if rel_prefix.is_empty() {
            name_str
        } else {
            format!("{}/{}", rel_prefix, name_str)
        };

        if src_path.is_dir() {
            std::fs::create_dir_all(&dst_path)
                .map_err(|e| format!("创建目录失败: {} - {}", dst_path.display(), e))?;
            count += copy_dir_into(&src_path, &dst_path, &rel, logs, rels)?;
        } else {
            std::fs::copy(&src_path, &dst_path)
                .map_err(|e| format!("复制文件失败: {} - {}", src_path.display(), e))?;
            rels.push(rel);
            count += 1;
        }
    }

    Ok(count)
}

/// 查找框架构建后的 dist 目录
fn find_built_dist(project_dir: &Path, framework: &str) -> Option<PathBuf> {
    let dist = project_dir.join("dist");
    if dist.is_dir() {
        // Angular 默认输出到 dist/{project-name}/，检查是否有子目录
        if framework == "angular" {
            // 查找 dist 下的第一个子目录
            if let Ok(entries) = std::fs::read_dir(&dist) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() && p.join("index.html").exists() {
                        return Some(p);
                    }
                }
            }
        }
        // 检查 dist/index.html 存在
        if dist.join("index.html").exists() {
            return Some(dist);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_output_rel() {
        assert_eq!(normalize_output_rel("index.html"), Some("index.html".into()));
        assert_eq!(normalize_output_rel("src/pages/Home.tsx"), Some("src/pages/Home.tsx".into()));
        assert_eq!(normalize_output_rel("src\\components\\Nav.vue"), Some("src/components/Nav.vue".into()));
        assert_eq!(normalize_output_rel("./assets/logo.png"), Some("assets/logo.png".into()));

        // 越界 / 绝对路径拒绝
        assert_eq!(normalize_output_rel("/etc/passwd"), None);
        assert_eq!(normalize_output_rel("../outside.txt"), None);
        assert_eq!(normalize_output_rel("src/../../outside.txt"), None);
        assert_eq!(normalize_output_rel(""), None);
        assert_eq!(normalize_output_rel("   "), None);
    }

    #[test]
    fn test_decide_clean_action() {
        // 空目录：Init
        assert_eq!(decide_clean_action(false, false, 0, false), CleanAction::Init);
        assert_eq!(decide_clean_action(true, false, 0, false), CleanAction::Init);

        // 有清单且非空：ManifestClean
        assert_eq!(decide_clean_action(true, false, 5, false), CleanAction::ManifestClean);

        // 无清单且非空、在外部（如用户已有项目）：RejectForeign
        assert_eq!(decide_clean_action(false, false, 5, false), CleanAction::RejectForeign);

        // 无清单但在 app_data 独占沙箱内：FullClean
        assert_eq!(decide_clean_action(false, true, 5, false), CleanAction::FullClean);

        // 用户显式允许清空：FullClean
        assert_eq!(decide_clean_action(false, false, 5, true), CleanAction::FullClean);
    }

    #[test]
    fn test_manifest_clean_protects_foreign_files() {
        let temp_dir = std::env::temp_dir().join(format!("webcraft_test_manifest_{}", now_secs()));
        let _ = std::fs::remove_dir_all(&temp_dir);
        std::fs::create_dir_all(&temp_dir).unwrap();

        // 模拟用户已有文件
        let user_source = temp_dir.join("src").join("main.rs");
        std::fs::create_dir_all(user_source.parent().unwrap()).unwrap();
        std::fs::write(&user_source, "fn main() {}").unwrap();

        let user_config = temp_dir.join("package.json");
        std::fs::write(&user_config, "{}").unwrap();

        // 此时目录非空且无清单 → 清理必须被拒绝，文件完好
        let err = clean_output_dir_at(&temp_dir, false, false, "react");
        assert!(err.is_err());
        assert!(user_source.exists());
        assert!(user_config.exists());

        // 模拟工具写入并登记生成文件
        let gen_file = temp_dir.join("preview.html");
        std::fs::write(&gen_file, "<html>generated</html>").unwrap();
        register_output_file(&temp_dir, "preview.html");

        let gen_sub = temp_dir.join("dist").join("app.js");
        std::fs::create_dir_all(gen_sub.parent().unwrap()).unwrap();
        std::fs::write(&gen_sub, "console.log('gen');").unwrap();
        register_output_file(&temp_dir, "dist/app.js");

        // 此时有清单 → 清理只删生成文件，用户源码和配置必须安然无恙！
        let res = clean_output_dir_at(&temp_dir, false, false, "react");
        assert!(res.is_ok());

        assert!(!gen_file.exists(), "生成文件应被清理");
        assert!(!gen_sub.exists(), "生成子文件应被清理");
        assert!(user_source.exists(), "用户已有源码必须被保护");
        assert!(user_config.exists(), "用户 package.json 必须被保护");

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    /// M5-B 破坏性测试（账本第八轮）：模拟 adopted 接管真实 Vue 项目后，
    /// 工具在 {projectRoot}/{framework}/ 下反复发布、切框架、跨框架清理，
    /// 断言用户源码 **0 丢失**。adopted 下 TS 侧已跳过 cleanOtherFrameworkDirs，
    /// 本测试验证即便调用方照常调用清理命令，Rust manifest 门禁也必须兜住。
    #[test]
    fn test_adopted_project_publish_and_switch_zero_source_loss() {
        let root = std::env::temp_dir().join(format!("webcraft_test_adopted_{}", now_secs()));
        let _ = std::fs::remove_dir_all(&root);

        // ─ 用户已有的 Vue 项目（绑定为 adopted 的 projectRoot）
        let user_files: [(&str, &str); 6] = [
            ("src/App.vue", "<template>mine</template>"),
            (".git/config", "[core]\n\trepositoryformatversion = 0"),
            ("node_modules/vue/index.js", "module.exports={}"),
            ("package.json", r#"{"dependencies":{"vue":"^3.4.0"}}"#),
            ("index.html", "<html>mine</html>"),
            ("README.md", "keep me"),
        ];
        for (rel, content) in &user_files {
            let p = root.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, content).unwrap();
        }

        // ─ 第一次发布：vue 框架目录不存在 → Init；产物写入并登记
        let vue_dir = root.join("vue");
        clean_output_dir_at(&vue_dir, false, false, "vue").expect("空目录 Init");
        for (rel, content) in [("index.html", "<html>gen</html>"), ("src/main.js", "console.log('gen')")] {
            let p = vue_dir.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, content).unwrap();
            register_output_file(&vue_dir, rel);
        }

        // ─ 切框架发布 static-html：先清 vue 目录（ManifestClean），再清其余框架目录
        clean_output_dir_at(&vue_dir, false, false, "vue").expect("有清单 → ManifestClean");
        assert!(!vue_dir.join("index.html").exists(), "旧框架生成文件应被清理");
        for fw in ["static-html", "react", "angular"] {
            // 不存在的框架目录 → Init（无害），绝不能碰到项目根本身
            clean_output_dir_at(&root.join(fw), false, false, fw).expect("Init");
        }

        // ─ 项目根从不清理，但若调用方误把项目根传给清理命令：
        //   根目录非空、无根级清单、不在 app_data → 必须 WC_FOREIGN_DIR 且 0 删除
        let err = clean_output_dir_at(&root, false, false, "").unwrap_err();
        assert!(err.contains("WC_FOREIGN_DIR"), "项目根必须被判定为他人目录: {}", err);

        // ─ 断言：用户源码 0 丢失（内容与路径原样）
        for (rel, content) in &user_files {
            let p = root.join(rel);
            assert!(p.is_file(), "接管项目的源码不允许丢失: {}", rel);
            assert_eq!(&std::fs::read_to_string(&p).unwrap(), content, "源码内容必须原样: {}", rel);
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    /// 用户项目里恰好存在与框架同名的目录（如 ./vue/ 存了用户自己的文件）：
    /// 无清单的非空目录必须拒绝清理，一个文件都不能少。
    #[test]
    fn test_adopted_name_collision_rejects_clean() {
        let root = std::env::temp_dir().join(format!("webcraft_test_collide_{}", now_secs()));
        let _ = std::fs::remove_dir_all(&root);
        let collide = root.join("vue");
        std::fs::create_dir_all(&collide).unwrap();
        std::fs::write(collide.join("custom-notes.md"), "user's own").unwrap();

        let err = clean_output_dir_at(&collide, false, false, "vue").unwrap_err();
        assert!(err.contains("WC_FOREIGN_DIR"), "同名冲突目录必须拒清: {}", err);
        assert!(collide.join("custom-notes.md").is_file(), "冲突目录内容必须原样保留");

        let _ = std::fs::remove_dir_all(&root);
    }

    /// 覆盖写门禁（M5-B 残片引擎半）：同名他人文件默认拒绝（0 写入、报错带 diff），
    /// 确认后先保留 `.orig` 再写；重复确认不覆盖首次备份；清单登记过的自家产物直接写。
    #[test]
    fn test_guarded_write_conflict_then_orig_backup() {
        let dir = std::env::temp_dir().join(format!("webcraft_test_guard_{}", now_secs()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<p>user original</p>").unwrap();

        // ① 未确认：拒绝，一个字节都不动，错误带机器可读冲突 JSON
        let err = guarded_write_at(&dir, "index.html", "<p>tool generated</p>", false, false)
            .unwrap_err();
        assert!(err.starts_with("WC_WRITE_CONFLICT:"), "必须回冲突前缀: {}", err);
        let payload: serde_json::Value =
            serde_json::from_str(err.trim_start_matches("WC_WRITE_CONFLICT:")).unwrap();
        assert_eq!(payload["rel"].as_str().unwrap(), "index.html");
        assert_eq!(payload["backupRel"].as_str().unwrap(), "index.html.orig");
        assert!(payload["diffPreview"].as_str().unwrap().contains("user original"));
        assert_eq!(std::fs::read_to_string(dir.join("index.html")).unwrap(), "<p>user original</p>");
        assert!(!dir.join("index.html.orig").exists(), "未确认不得留任何痕迹");

        // ② 已确认：原件进 .orig，新内容落盘
        let (path, made) = guarded_write_at(&dir, "index.html", "<p>tool generated</p>", false, true).unwrap();
        assert!(made);
        assert!(path.ends_with("index.html"));
        assert_eq!(std::fs::read_to_string(dir.join("index.html")).unwrap(), "<p>tool generated</p>");
        assert_eq!(std::fs::read_to_string(dir.join("index.html.orig")).unwrap(), "<p>user original</p>");

        // ③ 再次确认覆盖：.orig 仍是用户原件（首次备份优先）
        let (_, made2) = guarded_write_at(&dir, "index.html", "<p>tool v3</p>", false, true).unwrap();
        assert!(!made2);
        assert_eq!(std::fs::read_to_string(dir.join("index.html.orig")).unwrap(), "<p>user original</p>");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 清单登记过的文件 = 自家产物：无确认直接覆盖，不产生 .orig 噪音。
    #[test]
    fn test_guarded_write_manifest_owned_passes() {
        let dir = std::env::temp_dir().join(format!("webcraft_test_guard2_{}", now_secs()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        // 模拟一次正常产物写入并登记
        std::fs::write(dir.join("preview.html"), "v1").unwrap();
        register_output_file(&dir, "preview.html");

        let (_, made) = guarded_write_at(&dir, "preview.html", "v2", false, false).unwrap();
        assert!(!made);
        assert_eq!(std::fs::read_to_string(dir.join("preview.html")).unwrap(), "v2");
        assert!(!dir.join("preview.html.orig").exists());

        // app_data 独占目录同理直接写
        std::fs::write(dir.join("stray.js"), "user").unwrap();
        let (_, made2) = guarded_write_at(&dir, "stray.js", "tool", true, false).unwrap();
        assert!(!made2);
        assert_eq!(std::fs::read_to_string(dir.join("stray.js")).unwrap(), "tool");

        let _ = std::fs::remove_dir_all(&dir);
    }

    // ── 输出目录归属锁（三条链路共用出口）────────────────────────────

    fn owner(scene: &str, fw: &str, chain: &str) -> OutputOwner {
        OutputOwner {
            scene_id: scene.to_string(),
            framework: fw.to_string(),
            chain: chain.to_string(),
        }
    }

    fn temp_owner_dir(tag: &str) -> PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!(
            "wc_owner_{}_{}_{}_{}",
            tag,
            std::process::id(),
            now_secs(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&p);
        p
    }

    #[test]
    fn owner_lock_same_scene_regenerates_but_blocks_foreign_owner() {
        let dir = temp_owner_dir("flow");
        let a = owner("scene-A", "vue", "editor");

        // First write: Init, manifest stamped with owner + generation 1.
        clean_output_dir_with_owner(&dir, false, false, "vue", Some(&a), false).unwrap();
        let m1 = load_manifest(&dir);
        assert_eq!(m1.scene_id, "scene-A");
        assert_eq!(m1.chain, "editor");
        assert_eq!(m1.generation, 1);
        assert_eq!(m1.base_hash, owner_hash("scene-A", "vue", "editor", 1));

        std::fs::write(dir.join("index.html"), "editor output").unwrap();
        register_output_file(&dir, "index.html");

        // Same scene + same framework, different chain (external Agent) is a
        // legitimate regeneration: no confirm, generation increments.
        let c = owner("scene-A", "vue", "agent");
        clean_output_dir_with_owner(&dir, false, false, "vue", Some(&c), false).unwrap();
        let m2 = load_manifest(&dir);
        assert_eq!(m2.generation, 2);
        assert_eq!(m2.chain, "agent");
        assert_eq!(m2.base_hash, owner_hash("scene-A", "vue", "agent", 2));
        assert!(!dir.join("index.html").exists(), "same-owner clean removed old artifact");

        // Put an artifact back, then the SAME scene with a different framework
        // AND chain writes the same dir: allowed since 2026-11-23 (one product
        // dir per scene, dir name = English project name; framework is
        // provenance only) — the old artifact is cleaned, generation increments.
        std::fs::write(dir.join("index.html"), "agent output").unwrap();
        register_output_file(&dir, "index.html");
        let b = owner("scene-A", "static-html", "studio");
        clean_output_dir_with_owner(&dir, false, false, "static-html", Some(&b), false).unwrap();
        let m2b = load_manifest(&dir);
        assert_eq!(m2b.framework, "static-html");
        assert_eq!(m2b.chain, "studio");
        assert_eq!(m2b.generation, 3);
        assert!(!dir.join("index.html").exists(), "same-scene clean removed old artifact");

        // A DIFFERENT scene writes the same dir: must be refused with 0
        // deletions and the manifest unchanged.
        std::fs::write(dir.join("index.html"), "studio output").unwrap();
        register_output_file(&dir, "index.html");
        let before = load_manifest(&dir);
        let f = owner("scene-B", "static-html", "studio");
        let err = clean_output_dir_with_owner(&dir, false, false, "static-html", Some(&f), false)
            .unwrap_err();
        assert!(err.contains("WC_WRITE_CONFLICT"), "owner mismatch must be structured: {}", err);
        assert!(err.contains("owner-change"), "kind must be machine readable: {}", err);
        assert!(err.contains("另一个场景"), "cross-scene refusal must be explicit: {}", err);
        assert_eq!(
            std::fs::read_to_string(dir.join("index.html")).unwrap(),
            "studio output"
        );
        let after = load_manifest(&dir);
        assert_eq!(after.base_hash, before.base_hash, "refused write must not rewrite manifest");
        assert_eq!(after.generation, before.generation);

        // Explicit confirmation unblocks the foreign scene and restarts at gen 1.
        clean_output_dir_with_owner(&dir, false, false, "static-html", Some(&f), true).unwrap();
        let m3 = load_manifest(&dir);
        assert_eq!(m3.framework, "static-html");
        assert_eq!(m3.scene_id, "scene-B");
        assert_eq!(m3.generation, 1);
        assert_eq!(m3.base_hash, owner_hash("scene-B", "static-html", "studio", 1));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn owner_lock_legacy_manifest_and_tampered_hash() {
        // v1 manifest (no owner fields) must stay writable after upgrade.
        let legacy_dir = temp_owner_dir("legacy");
        std::fs::create_dir_all(&legacy_dir).unwrap();
        let v1 = r#"{"tool":"web-craft","version":1,"framework":"vue","files":["index.html"],"updatedAt":1}"#;
        std::fs::write(manifest_path_for(&legacy_dir), v1).unwrap();
        std::fs::write(legacy_dir.join("index.html"), "old gen").unwrap();
        clean_output_dir_with_owner(
            &legacy_dir, false, false, "vue", Some(&owner("scene-A", "vue", "editor")), false,
        )
        .expect("v1 manifest must not block writes");
        let m = load_manifest(&legacy_dir);
        assert_eq!(m.scene_id, "scene-A");
        assert_eq!(m.generation, 1);

        // A tampered ownership fingerprint must ask for confirmation.
        let mut bad = load_manifest(&legacy_dir);
        bad.base_hash = "deadbeef".to_string();
        save_manifest(&legacy_dir, &bad).unwrap();
        let err = clean_output_dir_with_owner(
            &legacy_dir, false, false, "vue", Some(&owner("scene-A", "vue", "editor")), false,
        )
        .unwrap_err();
        assert!(err.contains("owner-change"));
        assert!(err.contains("指纹"));

        let _ = std::fs::remove_dir_all(&legacy_dir);
    }

}

#[cfg(test)]
mod dist_registration_tests {
    use super::{load_manifest, register_existing_dist, OUTPUT_MANIFEST_NAME};
    use std::path::PathBuf;

    fn temp_dist(tag: &str) -> PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!(
            "wc_dist_reg_{}_{}_{}",
            tag,
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(p.join("assets")).unwrap();
        p
    }

    #[test]
    fn register_existing_dist_keeps_files_and_records_manifest() {
        // Regression 2026-11-23: build output == deploy dist (Vite default),
        // wiping before copying destroyed the freshly built index.html.
        let dist = temp_dist("same");
        std::fs::write(dist.join("index.html"), "<html/>").unwrap();
        std::fs::write(dist.join("assets/app.js"), "console.log(1)").unwrap();

        let count = register_existing_dist(&dist).unwrap();
        assert_eq!(count, 2);
        assert!(dist.join("index.html").exists(), "fresh build output must survive");
        assert!(dist.join("assets/app.js").exists());
        let m = load_manifest(&dist);
        assert_eq!(m.files, vec!["assets/app.js".to_string(), "index.html".to_string()]);
        assert!(!m.files.iter().any(|f| f == OUTPUT_MANIFEST_NAME));

        let _ = std::fs::remove_dir_all(&dist);
    }
}
