//! Agent API 推进记忆目录（第十九轮）：
//! 第三方 AI 助手做全站复刻是**多轮渐进**的——每轮完成都要把「做了什么、改了
//! 哪些视图/画布、下一步」按时间追加进 `{workDir}/agent-memory/YYYY-MM-DD.md`，
//! 下次会话先读取记忆再执行操作，不允许脱离既有进度重开。平台职责：
//! - 提供受约束的 append-only 写入口（时间戳 + 当日序号 = 推进频率，平台盖戳，
//!   agent 伪造不了顺序）；
//! - 提供全量读入口（按日期升序，最新在最后）；
//! - 路径锁死在 `{workDir}/agent-memory/` 之内（date 严格校验，防路径逃逸）。
//!
//! 为什么平台落盘而不是 agent 直接写文件：Agent API 没有裸文件动作（这是
//! 刻意的——裸文件 IO 等于把 workDir 整个暴露成读写面）。记忆是唯一被
//! 明确授权的写通道，路径白名单收敛在目录一级。
use std::fs;
use std::io::Write;
use std::path::PathBuf;

use chrono::Local;
use serde_json::{json, Value};

/// 单条记忆上限（一条进度记录 64KB 足够，超了说明该拆条）
const MAX_ENTRY_BYTES: usize = 64 * 1024;
/// 单日记忆文件上限
const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;
/// 记忆目录文件数上限（防无限膨胀；~400 天每日一档）
const MAX_FILES: usize = 400;
/// 记忆文件读取上限（read 单文件）
const MAX_READ_BYTES: u64 = 8 * 1024 * 1024;

/// `{workDir}/agent-memory/`，路径锁死在目录一级。
fn memory_dir_of(work_dir: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(work_dir.trim());
    if !root.is_absolute() {
        return Err("WC_MEMORY_BAD_DIR: workDir 必须是绝对路径（从 project.json.workDir 读，不要拼猜）".to_string());
    }
    if !root.is_dir() {
        return Err(format!("WC_MEMORY_BAD_DIR: workDir 不存在: {}", work_dir));
    }
    Ok(root.join("agent-memory"))
}

/// 日期严格校验（YYYY-MM-DD）：记忆文件名直接来自它，必须零逃逸面。
fn safe_date(raw: &str) -> Result<String, String> {
    let s = raw.trim();
    let b = s.as_bytes();
    let ok_shape = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b[..4].iter().all(|c| c.is_ascii_digit())
        && b[5..7].iter().all(|c| c.is_ascii_digit())
        && b[8..10].iter().all(|c| c.is_ascii_digit());
    if !ok_shape {
        return Err(format!("WC_MEMORY_BAD_DATE: date 必须是 YYYY-MM-DD: {}", s));
    }
    let month: u32 = s[5..7].parse().map_err(|_| "WC_MEMORY_BAD_DATE".to_string())?;
    let day: u32 = s[8..10].parse().map_err(|_| "WC_MEMORY_BAD_DATE".to_string())?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err(format!("WC_MEMORY_BAD_DATE: 月份/日期越界: {}", s));
    }
    Ok(s.to_string())
}

/// tag 单行化：条目结构靠换行分隔，tag 里的换行会破坏 `## #seq time · tag` 头。
fn sanitize_tag(raw: &str) -> String {
    let t: String = raw
        .trim()
        .chars()
        .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
        .collect();
    if t.is_empty() { "progress".to_string() } else { t.chars().take(48).collect() }
}

/// 当日已有条目数（`## ` 开头的行）→ 新条目序号 = 推进频率的可视化。
fn count_entries(content: &str) -> usize {
    content.lines().filter(|l| l.starts_with("## ")).count()
}

/// 追加一条推进记忆：`{workDir}/agent-memory/{date}.md`。
/// 平台盖戳（序号 + 时间），内容原样保留；append-only，绝不改写历史条目。
#[tauri::command]
pub async fn agent_memory_write(
    work_dir: String,
    content: String,
    tag: Option<String>,
    date: Option<String>,
) -> Result<Value, String> {
    if content.trim().is_empty() {
        return Err("WC_MEMORY_EMPTY: content 不能为空（记忆的价值在内容，不在条目数）".to_string());
    }
    if content.len() > MAX_ENTRY_BYTES {
        return Err(format!(
            "WC_MEMORY_TOO_LARGE: 单条记忆超上限 {} bytes（当前 {}），拆成多条写",
            MAX_ENTRY_BYTES,
            content.len()
        ));
    }
    let dir = memory_dir_of(&work_dir)?;
    let date = match date {
        Some(d) => safe_date(&d)?,
        None => Local::now().format("%Y-%m-%d").to_string(),
    };
    let file = dir.join(format!("{}.md", date));
    fs::create_dir_all(&dir).map_err(|e| format!("WC_MEMORY_MKDIR: {}", e))?;

    let existing = fs::read_to_string(&file).unwrap_or_default();
    if (existing.len() as u64) >= MAX_FILE_BYTES {
        return Err(format!(
            "WC_MEMORY_FILE_FULL: {} 已达上限 {} bytes，请新开一天（date 参数显式指定）",
            file.to_string_lossy(),
            MAX_FILE_BYTES
        ));
    }
    let seq = count_entries(&existing) + 1;
    let time = Local::now().format("%H:%M:%S");
    let tag = sanitize_tag(&tag.unwrap_or_default());
    let entry = format!("## #{} {} · {}\n{}\n\n", seq, time, tag, content.trim_end());

    let mut f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&file)
        .map_err(|e| format!("WC_MEMORY_OPEN: {}", e))?;
    f.write_all(entry.as_bytes())
        .map_err(|e| format!("WC_MEMORY_WRITE: {}", e))?;

    Ok(json!({
        "path": file.to_string_lossy(),
        "date": date,
        "seq": seq,
        "tag": tag,
        "bytes": content.len(),
    }))
}

/// 读取推进记忆：`date` 给定 → 只读那一天；缺省 → 全量（按日期升序，最新在最后）。
/// `latestOnly:true` → 只回最后一个文件（下次会话开工前的标准姿势）。
#[tauri::command]
pub async fn agent_memory_read(
    work_dir: String,
    date: Option<String>,
    latest_only: Option<bool>,
) -> Result<Value, String> {
    let dir = memory_dir_of(&work_dir)?;
    if !dir.is_dir() {
        return Ok(json!({
            "dir": dir.to_string_lossy(),
            "files": [],
            "latest": Value::Null,
            "note": "记忆目录还没有任何条目（首次开工）",
        }));
    }
    let mut names: Vec<String> = fs::read_dir(&dir)
        .map_err(|e| format!("WC_MEMORY_READ: {}", e))?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.ends_with(".md"))
        .collect();
    names.sort();
    if names.len() > MAX_FILES {
        return Err(format!(
            "WC_MEMORY_DIR_FULL: 记忆文件数超上限 {}，先归档旧档",
            MAX_FILES
        ));
    }

    let mut files: Vec<Value> = Vec::new();
    for name in &names {
        let day = &name[..name.len() - 3]; // 剥 .md
        if let Some(want) = &date {
            let want = safe_date(want)?;
            if day != &want {
                continue;
            }
        }
        let path = dir.join(name);
        let bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if bytes > MAX_READ_BYTES {
            files.push(json!({ "date": day, "path": path.to_string_lossy(), "bytes": bytes, "content": null, "truncated": true }));
            continue;
        }
        let content = fs::read_to_string(&path).unwrap_or_default();
        files.push(json!({
            "date": day,
            "path": path.to_string_lossy(),
            "bytes": bytes,
            "entries": count_entries(&content),
            "content": content,
        }));
    }
    // latestOnly:true → 只回最后一个日期档（下次会话开工前的标准姿势）
    if latest_only == Some(true) {
        let last = files.into_iter().last();
        files = last.into_iter().collect();
    }
    let latest = files.last().cloned().unwrap_or(Value::Null);
    Ok(json!({
        "dir": dir.to_string_lossy(),
        "fileCount": files.len(),
        "files": files,
        "latest": latest,
    }))
}

// ───────────────────────── 测试 ─────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn safe_date_rejects_escape_and_nonsense() {
        assert!(safe_date("2026-11-18").is_ok());
        assert!(safe_date("../evil").is_err());
        assert!(safe_date("2026-11-18.md").is_err());
        assert!(safe_date("2026/11/18").is_err());
        assert!(safe_date("2026-13-01").is_err());
        assert!(safe_date("2026-00-10").is_err());
        assert!(safe_date("2026-11-32").is_err());
        assert!(safe_date("").is_err());
        assert!(safe_date("2026-1-18").is_err());
    }

    #[test]
    fn memory_dir_locks_inside_workdir() {
        let tmp = std::env::temp_dir().join(format!("wc-memory-dir-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let wd = tmp.to_string_lossy().to_string();

        let ok = memory_dir_of(&wd).unwrap();
        assert!(ok.starts_with(&tmp));
        assert!(ok.ends_with("agent-memory"));
        assert!(memory_dir_of("relative/path").is_err());
        assert!(memory_dir_of("/definitely/not/exist-xyz").is_err());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn sanitize_tag_strips_newlines_and_caps_length() {
        assert_eq!(sanitize_tag("  画布定稿 \n第二行\r\n"), "画布定稿  第二行");
        assert_eq!(sanitize_tag(""), "progress");
        assert_eq!(sanitize_tag("x").len(), 1);
        let long = "字".repeat(60);
        assert_eq!(sanitize_tag(&long).chars().count(), 48);
    }

    #[test]
    fn count_entries_counts_h2_headers_only() {
        assert_eq!(count_entries(""), 0);
        assert_eq!(count_entries("## #1 10:00:00 · progress\n内容\n\n普通文本\n## #2 11:00:00 · t\nx\n"), 2);
        assert_eq!(count_entries("### #1 三级不算\n## #2 算"), 1);
    }

    #[test]
    fn write_then_read_roundtrip_appends_with_seq() {
        let tmp = std::env::temp_dir().join(format!("wc-memory-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let wd = tmp.to_string_lossy().to_string();

        let w1 = tokio_test_block_on(agent_memory_write(wd.clone(), "第一轮：定稿 5 视图画布".into(), Some("canvas".into()), Some("2026-11-18".into()))).unwrap();
        assert_eq!(w1["seq"], json!(1));
        let w2 = tokio_test_block_on(agent_memory_write(wd.clone(), "第二轮：navbar 联动".into(), None, Some("2026-11-18".into()))).unwrap();
        assert_eq!(w2["seq"], json!(2));

        let r = tokio_test_block_on(agent_memory_read(wd.clone(), None, None)).unwrap();
        assert_eq!(r["fileCount"], json!(1));
        let f0 = &r["files"][0];
        assert_eq!(f0["date"], json!("2026-11-18"));
        assert_eq!(f0["entries"], json!(2));
        let content = f0["content"].as_str().unwrap();
        assert!(content.contains("## #1"));
        assert!(content.contains("第一轮：定稿 5 视图画布"));
        assert!(content.contains("## #2"));
        // 缺省 tag 兜底
        assert!(content.contains("· progress"));

        // date 过滤：别的日期 → 空回包但 latest=null
        let r2 = tokio_test_block_on(agent_memory_read(wd.clone(), Some("2026-11-19".into()), None)).unwrap();
        assert_eq!(r2["files"], json!([]));
        assert!(r2["latest"].is_null());

        // 空内容拒绝
        assert!(tokio_test_block_on(agent_memory_write(wd.clone(), "   ".into(), None, None)).is_err());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn write_rejects_missing_workdir_and_bad_date() {
        assert!(tokio_test_block_on(agent_memory_write("/definitely/not/exist-xyz".into(), "x".into(), None, None)).is_err());
        assert!(tokio_test_block_on(agent_memory_write("/tmp".into(), "x".into(), None, Some("bad".into()))).is_err());
    }

    /// 极简 sync 包装：命令体都是纯 fs 操作，单测里直接 block_on。
    fn tokio_test_block_on<F: std::future::Future>(fut: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(fut)
    }
}
