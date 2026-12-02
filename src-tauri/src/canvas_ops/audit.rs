//! canvas_ops 审计账 —— 内置 AI 助手与外部 Agent API **共用同一份**流水。
//!
//! 之前 `audit.jsonl` 只由 `agent_api/guardrails.rs`（外部入口）写，于是
//! `audit_read` 只能看到外部 Agent 动过什么，内置 AI 删掉的组件在账上完全隐形。
//! 审计是「谁改了场景」的全局事实，不属于任何一端的入口策略，所以住在中立层。
//!
//! 文件位置仍是 `{appData}/agent-api/audit.jsonl`（契约与历史都指向它，不改路径）。

use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub fn unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn audit_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("WC_AUDIT_PATH: {e}"))?
        .join("agent-api");
    fs::create_dir_all(&dir).map_err(|e| format!("WC_AUDIT_MKDIR: {e}"))?;
    Ok(dir.join("audit.jsonl"))
}

/// 追加一条流水。失败只回 false，绝不阻断画布动作本身（审计不是权限闸门）。
pub fn append_audit(app: &AppHandle, entry: &Value) -> Result<(), String> {
    let path = audit_path(app)?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("WC_AUDIT_OPEN: {e}"))?;
    writeln!(file, "{}", entry).map_err(|e| format!("WC_AUDIT_WRITE: {e}"))
}

/// 记一次动作（供内置 AI 通道调用；外部入口由 guardrails 写带 checkpointId 的完整条目）。
/// 返回是否真的落盘，调用方可据此在回包里如实说明审计状态。
pub fn record_action(
    app: &AppHandle,
    source: &str,
    action: &str,
    args: &Value,
    ok: bool,
    error: Option<&str>,
    note: &str,
) -> bool {
    append_audit(
        app,
        &json!({
            "ts": unix_secs(),
            "source": source,
            "action": action,
            "confirm": args.get("confirm").and_then(|v| v.as_bool()).unwrap_or(false),
            "args": args,
            "ok": ok,
            "error": error,
            "guard": note,
            "hint": "内置通道：回滚请用 checkpoint_restore {id}（编辑器「检查点」列表里有对应版本）。",
        }),
    )
    .is_ok()
}

/// Read the most recent audit entries (newest first).
pub fn audit_read(app: &AppHandle, args: &Value) -> Result<Value, String> {
    let limit = args
        .get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(20)
        .clamp(1, 200) as usize;
    let path = audit_path(app)?;
    let content = fs::read_to_string(&path).unwrap_or_default();
    let total = content.lines().count();
    let entries: Vec<Value> = content
        .lines()
        .rev()
        .take(limit)
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .collect();
    Ok(json!({
        "path": path.to_string_lossy(),
        "total": total,
        "limit": limit,
        "entries": entries,
        "hint": "要回退某次破坏性动作，取 entries[].checkpointId 调 checkpoint_restore {id}；内置通道的条目没有 checkpointId，请用编辑器「检查点」列表回退。",
    }))
}
