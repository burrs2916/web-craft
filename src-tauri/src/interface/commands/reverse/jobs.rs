//! 反推作业的命令面（M4-B）：前端确定性管线 / 导入向导与 AI 工具共用的
//! 作业发现 + 产物读写 + LEDGER 写入口。
//!
//! 为什么存在：确定性管线（buildSiteIr → Mapper → 物化器）住在 TS 侧
//! （组件注册表、configSchema 都在前端），Rust 侧提供**受约束的作业目录 I/O**，
//! 让"AI 对话驱动"与"界面向导驱动"落在同一份实现、同一套路径校验上：
//! - 所有路径都收敛到 `{root}/.webcraft/reverse/{jobId}/` 之内（rel 段级白名单，无 `..`）；
//! - LEDGER 只经 [`ledger_write_at`] 内核写，格式不存在第二份实现；
//! - 只读命令（job_list / job_scan）与只写命令分离，向导确认前绝不触库。
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{AppHandle, Manager};

use crate::app::plugin_service::PluginService;
use crate::plugins::ai_agent::site_reverse_tool::{
    artifact_inventory, build_resume_report, excerpt, ledger_write_at, parse_ledger,
    pipeline_position, resolve_job_dir, LEDGER_FILE,
};

use super::commands::is_safe_ident;

/// 单个产物文件读上限（dom.json 大站可至数 MB；64MB 足够且拒巨物）
const MAX_ARTIFACT_BYTES: u64 = 64 * 1024 * 1024;

/// 作业目录内的相对路径白名单：`/` 分段，每段过 [`is_safe_ident`]。
/// （is_safe_ident 已拒 `..`、`/`、空白、非 ASCII、点开头）
pub fn safe_rel_path(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() || raw.len() > 512 {
        return Err(format!("WC_REVERSE_BAD_REL: 路径长度非法: {}", raw.len()));
    }
    let mut p = PathBuf::new();
    for seg in raw.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if !is_safe_ident(seg) {
            return Err(format!("WC_REVERSE_BAD_REL: 非法路径段: {}", seg));
        }
        p.push(seg);
    }
    if p.components().count() == 0 {
        return Err("WC_REVERSE_BAD_REL: 空路径".to_string());
    }
    Ok(p)
}

fn job_dir_of(
    default_root: &Path,
    job_root: Option<&str>,
    job_id: &str,
) -> Result<PathBuf, String> {
    resolve_job_dir(default_root, job_id, job_root)
}

/// 单作业对账视图：{jobDir, artifacts, ledger, resume}（无账本时 ledger.exists=false）
pub fn scan_job(
    default_root: &Path,
    job_root: Option<&str>,
    job_id: &str,
) -> Result<Value, String> {
    let job_dir = job_dir_of(default_root, job_root, job_id)?;
    let artifacts = artifact_inventory(&job_dir);
    let text = fs::read_to_string(job_dir.join(LEDGER_FILE)).unwrap_or_default();
    let (cur, notes, log) = parse_ledger(&text);
    let ledger = match &cur {
        Some(c) => json!({
            "exists": true,
            "stage": c.stage,
            "status": c.status,
            "nextAction": c.next_action,
            "updatedAt": c.updated_at,
            "notesExcerpt": excerpt(&notes, 400),
            "logTail": log.iter().rev().take(20).rev().collect::<Vec<_>>(),
        }),
        None => json!({ "exists": false }),
    };
    let resume = pipeline_position(&artifacts, cur.as_ref());
    Ok(json!({
        "jobId": job_id,
        "jobDir": job_dir.to_string_lossy(),
        "artifacts": artifacts,
        "ledger": ledger,
        "resume": resume,
    }))
}

/// 读作业目录内产物（文本）。文件不存在 → WC_REVERSE_ARTIFACT_MISSING（调用方按"缺"分支处理）。
pub fn read_artifact(
    default_root: &Path,
    job_root: Option<&str>,
    job_id: &str,
    rel: &str,
) -> Result<String, String> {
    let job_dir = job_dir_of(default_root, job_root, job_id)?;
    let rel_path = safe_rel_path(rel)?;
    let full = job_dir.join(&rel_path);
    if !full.starts_with(&job_dir) {
        return Err(format!("WC_REVERSE_BAD_REL: 路径逃逸作业目录: {}", rel));
    }
    let meta = fs::metadata(&full).map_err(|_| {
        format!("WC_REVERSE_ARTIFACT_MISSING: {} 不存在（job {}）", rel, job_id)
    })?;
    if !meta.is_file() {
        return Err(format!("WC_REVERSE_BAD_REL: 不是文件: {}", rel));
    }
    if meta.len() > MAX_ARTIFACT_BYTES {
        return Err(format!(
            "WC_REVERSE_ARTIFACT_TOO_LARGE: {} ({} bytes)",
            rel,
            meta.len()
        ));
    }
    fs::read_to_string(&full).map_err(|e| format!("WC_REVERSE_ARTIFACT_READ: {}", e))
}

/// 写作业目录内产物（自动建父目录）。确定性管线产物 / report 的唯一写入口。
pub fn write_artifact(
    default_root: &Path,
    job_root: Option<&str>,
    job_id: &str,
    rel: &str,
    content: &str,
) -> Result<Value, String> {
    let job_dir = job_dir_of(default_root, job_root, job_id)?;
    let rel_path = safe_rel_path(rel)?;
    let full = job_dir.join(&rel_path);
    if !full.starts_with(&job_dir) {
        return Err(format!("WC_REVERSE_BAD_REL: 路径逃逸作业目录: {}", rel));
    }
    if content.len() as u64 > MAX_ARTIFACT_BYTES {
        return Err(format!(
            "WC_REVERSE_ARTIFACT_TOO_LARGE: {} ({} bytes)",
            rel,
            content.len()
        ));
    }
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("WC_REVERSE_MKDIR: {}", e))?;
    }
    fs::write(&full, content).map_err(|e| format!("WC_REVERSE_ARTIFACT_WRITE: {}", e))?;
    Ok(json!({ "path": full.to_string_lossy(), "bytes": content.len() }))
}

// ───────────────────────── Tauri 命令（wire = camelCase） ─────────────────────────

fn app_default_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.try_state::<Arc<PluginService>>()
        .map(|s| s.data_dir().clone())
        .ok_or_else(|| "WC_REVERSE_NO_PLUGIN_STATE: PluginService 未注册（应用未就绪）".to_string())
}

/// 作业发现（`site_reverse.job_list` 动作的命令面孪生，同一实现 [`build_resume_report`]）。
/// 导入向导"在途作业"列表与 AI 工具看到的是同一份事实。
#[tauri::command]
pub async fn reverse_job_list(app: AppHandle) -> Result<Value, String> {
    let default_root = app_default_root(&app)?;
    let mut roots: Vec<PathBuf> = Vec::new();
    if default_root.is_dir() {
        roots.push(default_root);
    }
    if let Some(db) = app.try_state::<Arc<crate::infra::storage::database::Database>>() {
        use crate::infra::storage::site_repo::SiteRepo;
        match SiteRepo::list_summaries(db.inner()) {
            Ok(summaries) => {
                for s in summaries {
                    let w = s.site.local_workdir.trim().to_string();
                    if w.is_empty() {
                        continue;
                    }
                    let p = PathBuf::from(w);
                    if p.is_dir() && !roots.contains(&p) {
                        roots.push(p);
                    }
                }
            }
            Err(e) => tracing::warn!("[reverse-jobs] 站点清单读取失败，仅扫默认根: {}", e),
        }
    }
    Ok(build_resume_report(&roots))
}

/// 单作业对账（产物清单 + 账本 + 磁盘优先续跑定位）
#[tauri::command]
pub async fn reverse_job_scan(
    app: AppHandle,
    job_root: Option<String>,
    job_id: String,
) -> Result<Value, String> {
    let default_root = app_default_root(&app)?;
    scan_job(&default_root, job_root.as_deref(), &job_id)
}

/// 读作业产物（dom.json / site.ir.json / blocks.map.json / scene.draft.json / report.md / LEDGER.md…）
#[tauri::command]
pub async fn reverse_artifact_read(
    app: AppHandle,
    job_root: Option<String>,
    job_id: String,
    rel_path: String,
) -> Result<String, String> {
    let default_root = app_default_root(&app)?;
    read_artifact(&default_root, job_root.as_deref(), &job_id, &rel_path)
}

/// 写作业产物（确定性管线唯一写口；不触库、不触用户源码目录——路径锁死在作业目录内）
#[tauri::command]
pub async fn reverse_artifact_write(
    app: AppHandle,
    job_root: Option<String>,
    job_id: String,
    rel_path: String,
    content: String,
) -> Result<Value, String> {
    let default_root = app_default_root(&app)?;
    write_artifact(&default_root, job_root.as_deref(), &job_id, &rel_path, &content)
}

/// LEDGER 写入（与 AI 工具 ledger_write 同一内核）
#[tauri::command]
pub async fn reverse_ledger_write(
    app: AppHandle,
    job_root: Option<String>,
    job_id: String,
    stage: String,
    status: String,
    next_action: String,
    notes: Option<String>,
    log_line: Option<String>,
) -> Result<Value, String> {
    let default_root = app_default_root(&app)?;
    let job_dir = job_dir_of(&default_root, job_root.as_deref(), &job_id)?;
    ledger_write_at(
        &job_dir,
        &job_id,
        &stage,
        &status,
        &next_action,
        notes.as_deref(),
        log_line.as_deref(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wc-rev-jobs-{}-{}-{}",
            tag,
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rel_paths_whitelisted_per_segment() {
        assert_eq!(safe_rel_path("capture/home/1440/dom.json").unwrap().components().count(), 4);
        assert!(safe_rel_path("../escape").is_err());
        assert!(safe_rel_path("a/../../b").is_err());
        assert!(safe_rel_path("").is_err());
        assert!(safe_rel_path("中文.json").is_err());
        assert!(safe_rel_path("LEDGER.md").is_ok());
    }

    #[test]
    fn artifact_roundtrip_stays_inside_job_dir() {
        // 默认根 = /tmp 下三层路径（normalize_capture_root 要求层级 ≥2）
        let root = temp_root("roundtrip");
        write_artifact(&root, None, "j1", "site.ir.json", "{\"jobId\":\"j1\"}").unwrap();
        let got = read_artifact(&root, None, "j1", "site.ir.json").unwrap();
        assert_eq!(got, "{\"jobId\":\"j1\"}");
        // 嵌套自动建目录
        write_artifact(&root, None, "j1", "capture/home/1440/dom.json", "{}").unwrap();
        // 缺文件 → MISSING 语义错误码
        let err = read_artifact(&root, None, "j1", "nope.json").unwrap_err();
        assert!(err.starts_with("WC_REVERSE_ARTIFACT_MISSING"), "{}", err);
        // 非法 jobId / 非法根拒绝
        assert!(read_artifact(&root, None, "..", "x").is_err());
        assert!(write_artifact(&root, Some("/"), "j1", "x", "y").is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn scan_job_reports_disk_first_resume_view() {
        let root = temp_root("scan");
        let job = root.join(".webcraft/reverse/j1");
        fs::create_dir_all(job.join("capture/home/1440")).unwrap();
        fs::write(job.join("capture/home/1440/dom.json"), "{}").unwrap();
        fs::write(job.join("capture/home/1440/computed.json"), "{}").unwrap();

        let v = scan_job(&root, None, "j1").unwrap();
        assert_eq!(v["artifacts"]["capturedPages"].as_array().unwrap().len(), 1);
        assert_eq!(v["ledger"]["exists"], json!(false));
        assert_eq!(v["resume"]["diskStage"], json!("structure"));

        let _ = fs::remove_dir_all(&root);
    }
}
