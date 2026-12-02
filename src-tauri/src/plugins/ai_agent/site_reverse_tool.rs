//! site_reverse —— 网站反推 AI 工具（M4-A 骨架 + M4-C 跨会话衔接：作业发现 / 续跑定位）
//!
//! 管线位置见 `docs/网站反推为可运维组件-方案与账本-2026-10-30.md` 第五节。
//! 本工具是"AI 助手驱动反推管线"的落点，与「我的网站」向导共用：
//! - Rust 采集入口 [`crate::interface::commands::reverse::commands::start_capture`]（参数校验不双标）；
//! - 作业目录约定 `.webcraft/reverse/<jobId>/`（`src/reverse/siteIr.ts REVERSE_JOB_LAYOUT`）。
//!
//! 连续性契约（诉求 4 的执行面）：
//! 1. **新会话/新任务开工先 `job_list`**：不需要事先知道 jobId，工具会扫默认根 +
//!    各站点 localWorkDir，把在途作业连同"磁盘上真实停在哪一段"一起交回来；
//! 2. 任何反推工作**动手前 `ledger_read`**：已存在的产物不重采、不重算；
//! 3. 每个阶段推进**收工必 `ledger_write`**：stage/status/next_action 三项必填，
//!    `next_action` 是"下一个任务的第一个动作"，让下一次 run（或另一个会话）直接接上；
//! 4. **磁盘优先于账本**：`pipeline_position` 只用产物文件对账，账本自述与磁盘不符时
//!    （consistency=ledger-ahead/ledger-behind）以磁盘为准并回写账本——续跑机制不依赖模型自觉；
//! 5. 铁律：LLM 只经手提案与记录，**产物文件只能由确定性管线写入**，
//!    工具绝不把模型口述的内容当作已存在的采集/结构化结果。
//!
//! M4-B 起新增动作：
//! - `emit_scene`：请求应用内确定性管线（前端引擎，与导入向导同一份代码）把磁盘产物
//!   推进到 scene.draft.json + report.md；工具只触发与对账，产物永远不由模型口述；
//! - `verify`：对磁盘产物做确定性结构对账（IR/提案/草稿三件套 + provenance 覆盖率），
//!   回答"这条链完不完整"，不假装能看见数据库。
//! 落库（handoff）始终是用户在「我的网站 → 导入为可运维网站」里的确认动作。

use async_trait::async_trait;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

use super::engine::{AgentTool, ToolOutput};
use crate::interface::commands::reverse::commands::{
    is_safe_ident, normalize_capture_root, start_capture, ReverseCaptureSource,
    ReverseCaptureStartInput,
};
use crate::infra::storage::database::Database;
use crate::infra::storage::site_repo::SiteRepo;
use crate::interface::commands::reverse::{LocalStaticService, ReverseCaptureService};

/// 作业目录相对根（与 siteIr.ts REVERSE_JOB_LAYOUT.root 对齐）
pub const JOB_LAYOUT_REL: &str = ".webcraft/reverse";
/// 账本文件名（与 REVERSE_JOB_LAYOUT.ledger 对齐）
pub const LEDGER_FILE: &str = "LEDGER.md";
/// 账本格式版本标记（解析端可据此做兼容迁移）
const LEDGER_MARK: &str = "<!-- webcraft:reverse-ledger:v1 -->";

/// LEDGER 阶段词表（账本第五节 Stage 0–6 的作业面映射，确定性管线的状态机取值域）
pub const LEDGER_STAGES: [&str; 7] = [
    "capture",
    "structure",
    "map",
    "materialize",
    "verify",
    "handoff",
    "done",
];
/// LEDGER 状态取值域
pub const LEDGER_STATUSES: [&str; 4] = ["in_progress", "blocked", "done", "failed"];

// ───────────────────────── LEDGER 渲染 / 解析（纯函数） ─────────────────────────

#[derive(Debug, Clone, PartialEq, Default, serde::Serialize)]
pub struct LedgerCurrent {
    pub stage: String,
    pub status: String,
    pub next_action: String,
    pub updated_at: String,
}

/// 渲染整本 LEDGER（确定性输出：同输入同字节，diff 友好）
pub fn render_ledger(
    job_id: &str,
    current: &LedgerCurrent,
    notes: &str,
    log_lines: &[String],
) -> String {
    let mut out = String::new();
    out.push_str(&format!("# Reverse Job Ledger — {}\n{}\n\n", job_id, LEDGER_MARK));
    out.push_str("## CURRENT\n");
    out.push_str(&format!("- stage: {}\n", current.stage));
    out.push_str(&format!("- status: {}\n", current.status));
    out.push_str(&format!("- next_action: {}\n", current.next_action));
    out.push_str(&format!("- updated_at: {}\n\n", current.updated_at));
    out.push_str("## NOTES\n");
    let notes = notes.trim();
    if notes.is_empty() {
        out.push_str("(none)\n");
    } else {
        out.push_str(notes);
        out.push('\n');
    }
    out.push_str("\n## LOG\n");
    for line in log_lines {
        out.push_str(&format!("- {}\n", line));
    }
    out
}

/// 解析 LEDGER（宽容：缺段缺字段返回默认值，绝不抛错——坏账本也要能读出残值）
pub fn parse_ledger(text: &str) -> (Option<LedgerCurrent>, String, Vec<String>) {
    let mut cur = LedgerCurrent::default();
    let mut has_current = false;
    let mut notes_lines: Vec<String> = Vec::new();
    let mut log_lines: Vec<String> = Vec::new();
    let mut section = "";
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("## ") {
            section = trimmed[3..].trim();
            continue;
        }
        match section {
            "CURRENT" => {
                if let Some(rest) = trimmed.strip_prefix("- ") {
                    if let Some((k, v)) = rest.split_once(": ") {
                        match k.trim() {
                            "stage" => { cur.stage = v.trim().to_string(); has_current = true; }
                            "status" => cur.status = v.trim().to_string(),
                            "next_action" => cur.next_action = v.trim().to_string(),
                            "updated_at" => cur.updated_at = v.trim().to_string(),
                            _ => {}
                        }
                    }
                }
            }
            "NOTES" => {
                if !(trimmed == "(none)" && notes_lines.is_empty()) {
                    notes_lines.push(line.to_string());
                }
            }
            "LOG" => {
                if let Some(rest) = trimmed.strip_prefix("- ") {
                    log_lines.push(rest.to_string());
                }
            }
            _ => {}
        }
    }
    (
        if has_current { Some(cur) } else { None },
        notes_lines.join("\n").trim().to_string(),
        log_lines,
    )
}

// ───────────────────────── 产物对账（续跑的地基） ─────────────────────────

/// 扫描作业目录，产出"已有什么 / 还缺什么"的对账视图。
/// 磁盘是唯一事实源：应用重启、内存作业登记表清空后，这里仍能回答"接哪个活"。
pub fn artifact_inventory(job_dir: &Path) -> Value {
    let mut captured: Vec<String> = Vec::new();
    let cap_dir = job_dir.join("capture");
    if cap_dir.is_dir() {
        if let Ok(rd) = fs::read_dir(&cap_dir) {
            let mut slugs: Vec<String> = Vec::new();
            for e in rd.flatten() {
                if e.path().is_dir() {
                    if let Some(name) = e.path().file_name().and_then(|n| n.to_str()) {
                        slugs.push(name.to_string());
                    }
                }
            }
            slugs.sort();
            for slug in slugs {
                let slug_dir = cap_dir.join(&slug);
                let mut vps: Vec<String> = Vec::new();
                if let Ok(rd) = fs::read_dir(&slug_dir) {
                    for e in rd.flatten() {
                        let p = e.path();
                        if p.is_dir()
                            && p.join("dom.json").is_file()
                            && p.join("computed.json").is_file()
                        {
                            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                                vps.push(format!("{}@{}", slug, name));
                            }
                        }
                    }
                }
                vps.sort();
                captured.extend(vps);
            }
        }
    }
    let exists = |name: &str| job_dir.join(name).is_file();
    json!({
        "jobDir": job_dir.to_string_lossy(),
        "ledger": exists(LEDGER_FILE),
        "capturedPages": captured,
        "siteIr": exists("site.ir.json"),
        "blocksMap": exists("blocks.map.json"),
        "mappingHints": exists("mapping-hints.json"),
        "sceneDraft": exists("scene.draft.json"),
        "report": exists("report.md"),
        // M12 回归对照产物（只出现在回归作业目录；主链阶段阶梯不受影响）
        "regression": exists("regression.md"),
    })
}

/// 解析作业目录：`{root}/.webcraft/reverse/{jobId}`。
/// root 默认取工具构造时的目录（app 数据目录）；调用方可显式传项目根
/// （如站点 localWorkDir），走与采集命令同一套路径校验。
pub fn resolve_job_dir(
    default_root: &Path,
    job_id: &str,
    explicit_root: Option<&str>,
) -> Result<PathBuf, String> {
    if !is_safe_ident(job_id) {
        return Err(format!("WC_REVERSE_BAD_IDENT: 非法 jobId: {}", job_id));
    }
    let root = match explicit_root {
        Some(r) => normalize_capture_root(r)?,
        None => default_root.to_path_buf(),
    };
    Ok(root.join(JOB_LAYOUT_REL).join(job_id))
}

/// 阶段序号（词表外的值返回 None，供跨阶段比较）
pub fn stage_rank(stage: &str) -> Option<usize> {
    LEDGER_STAGES.iter().position(|s| *s == stage)
}

/// 解析工具参数 `source`（M9 第三来源）。纯函数、可单测：
/// - 缺省 / null / 空 kind → `None`（= url 采集，老调用零影响）
/// - `{"kind":"local-dir","localPath":"/abs/path","entry":"about.html"}` → Some(...)
/// - 模型写错（kind 非法、缺 localPath）**不在这猜**：原样交给
///   [`start_capture`] 的同一套校验去明确报错，保证命令面/工具面报错同形。
pub fn parse_capture_source(raw: Option<&Value>) -> Option<ReverseCaptureSource> {
    let obj = raw?.as_object()?;
    let kind = obj
        .get("kind")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    if kind.is_empty() {
        return None;
    }
    let str_field = |key: &str| {
        obj.get(key)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    Some(ReverseCaptureSource {
        kind,
        local_path: str_field("localPath"),
        entry: str_field("entry"),
    })
}

/// **确定性续跑定位**：只依据磁盘产物回答"这个作业真实停在管线哪一段、下一步该干什么"。
///
/// 为什么需要它：LEDGER 是模型写的，可能超前（声称 done 但产物不在）、也可能滞后
/// （干完忘了记）。续跑机制如果只读账本，就等于把任务衔接建立在模型自觉上。
/// 本函数让"下一个任务接哪个活"成为纯函数可算的结果，可测、可复现。
///
/// 注意 handoff/done 两段没有独立的磁盘产物（落库写的是 scenes 表），因此产物齐备时
/// 把下一动作指向落库，落库与否仍由账本 + 人工确认决定，这里不假装能看见数据库。
pub fn pipeline_position(artifacts: &Value, ledger: Option<&LedgerCurrent>) -> Value {
    let pages = artifacts["capturedPages"]
        .as_array()
        .map(|a| a.len())
        .unwrap_or_default();
    let has = |k: &str| artifacts[k].as_bool().unwrap_or(false);

    let (disk_stage, next_action) = if pages == 0 {
        (
            "capture",
            "capture_start 采集入口页（建议 viewports [1440,768,390]），采齐后 capture_close".to_string(),
        )
    } else if !has("siteIr") {
        (
            "structure",
            format!(
                "capture/ 已有 {} 个页面视口样本：用确定性管线（src/reverse/structure/buildSiteIr.ts）组装 site.ir.json，禁止重采",
                pages
            ),
        )
    } else if !has("blocksMap") {
        (
            "map",
            "site.ir.json 就绪：为其中区块产出组件提案写 blocks.map.json（提案必须过 componentRegistry + configSchema 校验，越界字段丢弃、未知 type 降级 container/text）".to_string(),
        )
    } else if !has("sceneDraft") {
        (
            "materialize",
            "blocks.map.json 就绪：物化为 scene.draft.json（views / canvasConfig.fitMode / 主题落位）".to_string(),
        )
    } else if !has("report") {
        (
            "verify",
            "scene.draft.json 就绪：跑保真度与两端同形校验产出 report.md，并列出 needs-review 清单".to_string(),
        )
    } else {
        (
            "handoff",
            "产物齐备：把 scene.draft.json 落库为可运维站点（向导确认），落库成功后 ledger_write stage=done".to_string(),
        )
    };

    let ledger_stage = ledger.map(|l| l.stage.as_str());
    let consistency = match ledger_stage {
        None => "no-ledger",
        Some(s) => match stage_rank(s) {
            None => "ledger-unknown-stage",
            Some(r) => {
                let d = stage_rank(disk_stage).unwrap_or_default();
                if r > d {
                    "ledger-ahead" // 账本声称得更远，磁盘上没有 → 以磁盘为准
                } else if r < d {
                    "ledger-behind" // 磁盘已推进，账本没记 → 先补记
                } else {
                    "ok"
                }
            }
        },
    };

    json!({
        "diskStage": disk_stage,
        "suggestedNextAction": next_action,
        "ledgerStage": ledger_stage,
        "ledgerStatus": ledger.map(|l| l.status.as_str()),
        "ledgerNextAction": ledger.map(|l| l.next_action.as_str()),
        "consistency": consistency,
        "blockedOn": ledger
            .filter(|l| l.status == "blocked")
            .map(|l| l.next_action.as_str())
            .filter(|s| !s.trim().is_empty()),
        "rule": "磁盘产物是唯一事实源：consistency=ledger-ahead 按 suggestedNextAction 补做后 ledger_write 纠正账本；ledger-behind 先 ledger_write 补记再接着干",
    })
}

/// 目录是否"像个反推作业"：有账本或有任一产物即认，避免把根下的无关目录报成作业
fn looks_like_job(dir: &Path) -> bool {
    dir.join(LEDGER_FILE).is_file()
        || dir.join("capture").is_dir()
        || dir.join("site.ir.json").is_file()
        || dir.join("blocks.map.json").is_file()
        || dir.join("scene.draft.json").is_file()
        || dir.join("report.md").is_file()
}

/// 扫描某个根下的作业目录 `{root}/.webcraft/reverse/<jobId>/`，按 jobId 升序返回。
/// 目录不可读 → 空表（发现机制绝不能因为一个坏目录整体失败）。
pub fn scan_jobs_under_root(root: &Path) -> Vec<(String, PathBuf)> {
    let base = root.join(JOB_LAYOUT_REL);
    let rd = match fs::read_dir(&base) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let mut out: Vec<(String, PathBuf)> = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        if !p.is_dir() || !looks_like_job(&p) {
            continue;
        }
        if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
            // 与 ledger_read 同一套 id 规则：目录名不合法就不报，防止越界面包
            if is_safe_ident(name) {
                out.push((name.to_string(), p));
            }
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// 截取前 n 个字符（按 char 边界，中文安全）——账本摘录用，避免整段 NOTES 灌进上下文
pub(crate) fn excerpt(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// 续跑排序权重：在途 / 阻塞的活排前面，已结案的垫底（"下一个任务先接谁"）
pub(crate) fn resume_priority(status: Option<&str>, has_ledger: bool) -> u8 {
    match (has_ledger, status) {
        (false, _) => 2,  // 有目录无账本：来路不明，优先弄清
        (true, Some("in_progress")) => 0,
        (true, Some("blocked")) => 1,
        (true, Some("failed")) => 3,
        _ => 4,
    }
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339()
}

// ───────────────────────── 共享内核（M4-B：命令面与工具面同一实现） ─────────────────────────

/// 单一处校验 + 合并 + 落盘 LEDGER。工具动作 `ledger_write` 与命令
/// `reverse_ledger_write`（前端向导消费）共用，账本格式不存在第二份实现。
pub fn ledger_write_at(
    job_dir: &Path,
    job_id: &str,
    stage: &str,
    status: &str,
    next_action: &str,
    notes: Option<&str>,
    log_line: Option<&str>,
) -> Result<Value, String> {
    if !LEDGER_STAGES.contains(&stage) {
        return Err(format!("WC_REVERSE_BAD_STAGE: stage 必须是 {:?}", LEDGER_STAGES));
    }
    if !LEDGER_STATUSES.contains(&status) {
        return Err(format!("WC_REVERSE_BAD_STATUS: status 必须是 {:?}", LEDGER_STATUSES));
    }
    if next_action.trim().is_empty() {
        return Err("WC_REVERSE_NO_NEXT_ACTION: next_action 必填——这是下一个任务的接续点".to_string());
    }
    let path = job_dir.join(LEDGER_FILE);
    let existing = fs::read_to_string(&path).unwrap_or_default();
    let (old_cur, old_notes, mut log) = parse_ledger(&existing);
    let _ = old_cur;
    let notes = match notes {
        Some(n) if !n.trim().is_empty() => n.trim().to_string(),
        _ => old_notes,
    };
    let stamp = now_rfc3339();
    if let Some(line) = log_line {
        if !line.trim().is_empty() {
            log.push(format!("{} stage={} status={} {}", stamp, stage, status, line.trim()));
        }
    }
    let cur = LedgerCurrent {
        stage: stage.to_string(),
        status: status.to_string(),
        next_action: next_action.to_string(),
        updated_at: stamp,
    };
    fs::create_dir_all(job_dir).map_err(|e| format!("WC_REVERSE_MKDIR: {}", e))?;
    fs::write(&path, render_ledger(job_id, &cur, &notes, &log))
        .map_err(|e| format!("WC_REVERSE_LEDGER_WRITE: {}", e))?;
    Ok(json!({
        "ledger": path.to_string_lossy(),
        "stage": stage,
        "status": status,
        "nextAction": next_action,
        "artifacts": artifact_inventory(job_dir),
    }))
}

/// 单作业的「最近回归对照」摘要（第二十九轮 · M12-B：diff 结论上作业审查面）。
/// 两侧语义都收敛成一个对象，向导表格/AI job_list/自动化摘要共用：
/// - 该作业**是回归作业**且 regression.json 可解析 → `role=regression`
///   （severity + baselineJobId + changeCount，事实全部出自 regression.json）；
/// - 该作业**是基线**（LOG 里有 regression-checked-by 交叉链）→ `role=baseline`
///   （checkedBy + severity，取最后一条——最新的对照覆盖旧的结论）；
/// - 两侧都没有 → `None`（缺就缺，不造字段）。
/// 纯读、可单测；解析宽容：正则不中的行直接跳过。
pub fn regression_brief(job_dir: &Path, log: &[String]) -> Option<Value> {
    if let Ok(text) = fs::read_to_string(job_dir.join("regression.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            if let Some(sev) = v["severity"].as_str() {
                return Some(json!({
                    "role": "regression",
                    "severity": sev,
                    "baselineJobId": v["baseline"]["jobId"],
                    "changeCount": v["changes"].as_array().map(|a| a.len()).unwrap_or(0),
                }));
            }
        }
    }
    // 基线侧：LOG 行形如 "regression-checked-by=<jobId> severity=<sev>"
    for line in log.iter().rev() {
        if let Some(pos) = line.find("regression-checked-by=") {
            let rest = &line[pos + "regression-checked-by=".len()..];
            let mut it = rest.split_whitespace();
            let checked_by = it.next().unwrap_or_default();
            if checked_by.is_empty() {
                continue;
            }
            let severity = it
                .find_map(|t| t.strip_prefix("severity="))
                .unwrap_or("?");
            return Some(json!({
                "role": "baseline",
                "checkedBy": checked_by,
                "severity": severity,
            }));
        }
    }
    None
}

/// 单个作业的「账本自述 + 磁盘事实 + 续跑建议」（命令面与工具面共用形状）
pub fn job_brief(job_id: &str, job_dir: &Path, root: &Path) -> Value {
    let text = fs::read_to_string(job_dir.join(LEDGER_FILE)).unwrap_or_default();
    let (cur, notes, log) = parse_ledger(&text);
    let artifacts = artifact_inventory(job_dir);
    let resume = pipeline_position(&artifacts, cur.as_ref());
    json!({
        "jobId": job_id,
        "root": root.to_string_lossy(),
        "jobDir": job_dir.to_string_lossy(),
        "hasLedger": artifacts["ledger"].as_bool().unwrap_or(false),
        "current": cur,
        "notesExcerpt": excerpt(&notes, 240),
        "logTail": log.iter().rev().take(5).rev().collect::<Vec<_>>(),
        "artifacts": artifacts,
        "resume": resume,
        // 第二十九轮：回归对照结论随行展示（无对照 = null，老消费者零影响）
        "regression": regression_brief(job_dir, &log),
    })
}

/// 续跑队列排序（在途/阻塞优先，同权重按账本时间新→旧）
pub fn sort_jobs_for_resume(jobs: &mut [Value]) {
    jobs.sort_by(|a, b| {
        let rank = |v: &Value| {
            resume_priority(
                v["current"]["status"].as_str(),
                v["hasLedger"].as_bool().unwrap_or(false),
            )
        };
        rank(a).cmp(&rank(b)).then_with(|| {
            let ta = a["current"]["updated_at"].as_str().unwrap_or_default();
            let tb = b["current"]["updated_at"].as_str().unwrap_or_default();
            tb.cmp(ta)
        })
    });
}

/// 扫描全部作业根，产出 {count, roots, resumeQueue, jobs, guidance}。
/// `job_list` 动作与 `reverse_job_list` 命令的唯一实现（双通道同形）。
pub fn build_resume_report(roots: &[PathBuf]) -> Value {
    let mut jobs: Vec<Value> = Vec::new();
    for root in roots {
        for (job_id, job_dir) in scan_jobs_under_root(root) {
            jobs.push(job_brief(&job_id, &job_dir, root));
        }
    }
    sort_jobs_for_resume(&mut jobs);
    let queue: Vec<Value> = jobs
        .iter()
        .map(|j| {
            json!({
                "jobId": j["jobId"],
                "root": j["root"],
                "diskStage": j["resume"]["diskStage"],
                "consistency": j["resume"]["consistency"],
                "suggestedNextAction": j["resume"]["suggestedNextAction"],
                // 审查面随行显示"最近对照"（role/severity；无对照 = null）
                "regression": j["regression"],
            })
        })
        .collect();
    let guidance = if jobs.is_empty() {
        "没有在途作业：新建作业时先定 jobId，再 capture_start；目标站点若已绑定工作目录，务必带 jobRoot=该站点 localWorkDir，作业才会随站点被后续会话发现".to_string()
    } else {
        "按 resumeQueue 顺序接续：选中作业先 ledger_read，再按其 resume.suggestedNextAction 动手；磁盘上已有的产物一律不重采、不重算。regression 非空的行给最近一次对照结论（role=regression 本作业是回归侧 / baseline 本作业被谁对照过），structural 档优先处置".to_string()
    };
    json!({
        "count": jobs.len(),
        "roots": roots.iter().map(|r| r.to_string_lossy()).collect::<Vec<_>>(),
        "resumeQueue": queue,
        "jobs": jobs,
        "guidance": guidance,
    })
}

/// 统计 SceneDSL 草稿里的组件总数与带 provenance 的数量（递归 children）。
/// 返回 (total, with_provenance)。
pub fn count_scene_components(value: &Value) -> (usize, usize) {
    let mut total = 0usize;
    let mut prov = 0usize;
    if let Some(arr) = value.as_array() {
        for c in arr {
            if !c.is_object() {
                continue;
            }
            total += 1;
            if c.get("metadata").and_then(|m| m.get("provenance")).is_some() {
                prov += 1;
            }
            let (t, p) = count_scene_components(&c["children"]);
            total += t;
            prov += p;
        }
    }
    (total, prov)
}

/// `verify` 动作的确定性内核：只用磁盘产物对账"这条反推链完不完整"。
/// 纯读、可测、不假装能看见数据库（落库与否永远由向导与用户决定）。
pub fn verify_chain(job_dir: &Path, job_id: &str) -> Value {
    let read_json = |name: &str| -> Option<Value> {
        fs::read_to_string(job_dir.join(name))
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
    };
    let mut checks: Vec<Value> = Vec::new();
    let push = |name: &str, ok: bool, detail: String, checks: &mut Vec<Value>| {
        checks.push(json!({ "name": name, "ok": ok, "detail": detail }));
    };

    let inv = artifact_inventory(job_dir);
    let pages = inv["capturedPages"].as_array().map(|a| a.len()).unwrap_or(0);
    push("capture", pages > 0, format!("{} 个页面视口样本（dom+computed 成对）", pages), &mut checks);

    let mut ir_pages = 0usize;
    let ir = read_json("site.ir.json");
    let ir_ok = match &ir {
        Some(v) => {
            ir_pages = v["pages"].as_array().map(|a| a.len()).unwrap_or(0);
            let job_match = v["jobId"].as_str().unwrap_or_default() == job_id;
            job_match && ir_pages > 0
        }
        None => false,
    };
    push("site.ir.json", ir_ok, match &ir { Some(_) => format!("{} 页", ir_pages), None => "缺失或不可解析".into() }, &mut checks);

    let map = read_json("blocks.map.json");
    let proposals = map.as_ref().and_then(|v| v["proposals"].as_array().map(|a| a.len()));
    let map_source = map.as_ref().and_then(|v| v["source"].as_str()).unwrap_or("rules").to_string();
    push("blocks.map.json", proposals.is_some(), match proposals { Some(n) => format!("{} 条提案 · source={}", n, map_source), None => "缺失或无 proposals 数组".into() }, &mut checks);

    let draft = read_json("scene.draft.json");
    let (views_n, comps, provs) = match &draft {
        Some(v) => {
            let views = v["views"].as_array().cloned().unwrap_or_default();
            let mut c = 0usize;
            let mut p = 0usize;
            for view in &views {
                let (t, pv) = count_scene_components(&view["components"]);
                c += t;
                p += pv;
            }
            (views.len(), c, p)
        }
        None => (0, 0, 0),
    };
    let draft_ok = match &draft {
        Some(v) => {
            let job_match = v["metadata"]["reverse"]["jobId"].as_str().unwrap_or_default() == job_id;
            job_match && views_n > 0
        }
        None => false,
    };
    push(
        "scene.draft.json",
        draft_ok,
        match &draft {
            Some(_) => format!("{} 视图 · {} 组件 · {} 带 provenance", views_n, comps, provs),
            None => "缺失或不可解析".into(),
        },
        &mut checks,
    );

    let report = fs::read_to_string(job_dir.join("report.md")).unwrap_or_default();
    push("report.md", !report.trim().is_empty(), format!("{} 字节", report.len()), &mut checks);

    let all_ok = checks.iter().all(|c| c["ok"].as_bool().unwrap_or(false));
    json!({
        "allOk": all_ok,
        "checks": checks,
        "stats": {
            "capturedPageViews": pages,
            "irPages": ir_pages,
            "proposals": proposals,
            "views": views_n,
            "components": comps,
            "componentsWithProvenance": provs,
        },
        "rule": "verify 只回答产物链完整性：provenance 覆盖数是\"可回源修复\"的底气指标；落库与否不在本检查范围（那是用户在向导里的确认动作）",
    })
}

/// 作业根清单：默认根（app 数据目录）+ 各站点的 local_workdir。
/// 只读枚举；单个站点路径不可达就跳过，绝不让整体发现失败。
pub fn collect_job_roots(default_root: &Path, app: &AppHandle) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if default_root.is_dir() {
        roots.push(default_root.to_path_buf());
    }
    if let Some(db) = app.try_state::<std::sync::Arc<Database>>() {
        match SiteRepo::list_summaries(db.inner()) {
            Ok(summaries) => {
                for s in summaries {
                    let w = s.site.local_workdir.trim();
                    if w.is_empty() {
                        continue;
                    }
                    let p = PathBuf::from(w);
                    if p.is_dir() && !roots.contains(&p) {
                        roots.push(p);
                    }
                }
            }
            Err(e) => tracing::warn!("[site_reverse] 站点清单读取失败，仅扫默认根: {}", e),
        }
    }
    roots
}

// ───────────────────────── 工具本体 ─────────────────────────

pub struct SiteReverseTool {
    app: AppHandle,
    /// 默认作业根（app 数据目录）；绑定站点的项目根由调用方按次传入 jobRoot
    default_root: PathBuf,
}

impl SiteReverseTool {
    pub fn new(app: AppHandle, default_root: PathBuf) -> Self {
        SiteReverseTool { app, default_root }
    }

    fn capture_service(&self) -> Result<std::sync::Arc<ReverseCaptureService>, String> {
        self.app
            .try_state::<std::sync::Arc<ReverseCaptureService>>()
            .map(|s| s.inner().clone())
            .ok_or_else(|| "WC_REVERSE_SERVICE_DOWN: 反推采集服务未注册".to_string())
    }

    /// 本地静态服务（M9 第三来源）。与命令面同一实例，因此对话里起的
    /// 本地采集服务和向导起的必然互斥、互见（同 jobId 同根 = 复用）。
    fn local_service(&self) -> Result<std::sync::Arc<LocalStaticService>, String> {
        self.app
            .try_state::<std::sync::Arc<LocalStaticService>>()
            .map(|s| s.inner().clone())
            .ok_or_else(|| "WC_REVERSE_LOCAL_DOWN: 本地静态服务未注册".to_string())
    }

    /// 作业根清单：默认根（app 数据目录）+ 各站点的 localWorkDir。
    ///
    /// 诉求 3 与诉求 4 在此交汇：站点一旦绑定了工作目录/已有项目，它的反推作业
    /// 就自动进入"可被发现"的范围，新会话不必让用户复述路径。
    /// 实现在共享内核 [`collect_job_roots`]（`reverse_job_list` 命令同形）。
    fn job_roots(&self) -> Vec<PathBuf> {
        collect_job_roots(&self.default_root, &self.app)
    }

    /// `job_list` 的实现：形状与 `reverse_job_list` 命令完全一致（单一实现 [`build_resume_report`]）。
    fn list_jobs(&self) -> ToolOutput {
        let roots = self.job_roots();
        let report = build_resume_report(&roots);
        ToolOutput {
            success: true,
            result: format!("```json\n{}\n```", report),
            metadata: json!({ "count": report["count"], "roots": roots.len() }),
            images: None,
        }
    }

}

/// best-effort 往 LEDGER 追加一行日志（采集动作自动留痕，LLM 忘了 ledger_write 也不丢线索）。
/// 共享内核：工具内部与自动化任务（[`log_line_to_job`]）同一实现，LOG 段格式不存在第二份。
pub fn append_ledger_log_line(job_id: &str, job_dir: &Path, line: &str) {
    let path = job_dir.join(LEDGER_FILE);
    let existing = fs::read_to_string(&path).unwrap_or_default();
    let (cur, notes, mut log) = parse_ledger(&existing);
    let cur = cur.unwrap_or(LedgerCurrent {
        stage: "capture".into(),
        status: "in_progress".into(),
        next_action: "(未设置——请 ledger_write)".into(),
        updated_at: now_rfc3339(),
    });
    log.push(line.to_string());
    let _ = fs::create_dir_all(job_dir);
    let _ = fs::write(&path, render_ledger(job_id, &cur, &notes, &log));
}

/// 共享内核（自动化任务 runner 消费，账本第二十轮，诉求 4）：
/// 往 `job_id` 对应作业的 LEDGER 追加一行 LOG，查找范围 = 全部已知作业根
/// （默认根 + 各站点 localWorkDir，与 job_list 同一发现面）。
/// 命中至少一个根返回 true；未命中/坏 id → false 且不报错——
/// LEDGER 留痕是加分项，绝不阻断自动化任务的收尾链路。
pub fn log_line_to_job(app: &AppHandle, job_id: &str, line: &str) -> bool {
    let default_root = match app.try_state::<std::sync::Arc<crate::app::plugin_service::PluginService>>() {
        Some(s) => s.data_dir().clone(),
        None => return false,
    };
    if !is_safe_ident(job_id) {
        return false;
    }
    let mut hit = false;
    for root in collect_job_roots(&default_root, app) {
        let job_dir = root.join(JOB_LAYOUT_REL).join(job_id);
        if job_dir.is_dir() {
            append_ledger_log_line(job_id, &job_dir, line);
            hit = true;
        }
    }
    hit
}

/// M10-3a（诉求 4 · 机制性衔接）：自动化任务的**唯一读回入口**——
/// [`log_line_to_job`] 的反方向（任务→作业）。按 jobId 在全部已知作业根
/// （默认根 + 各站点 localWorkDir，与 job_list 同一发现面）定位作业，
/// 产出紧凑对账摘要供 runner 注入步骤上下文：
/// `{jobId, jobDir, root, hasLedger, stage, status, nextAction, diskStage,
///   suggestedNextAction, consistency, blockedOn, notesExcerpt, logTail, capturedPages, artifacts}`。
///
/// 磁盘优先语义已内嵌（resume.* 出自 [`pipeline_position`]）：账本自述与产物不符时
/// 两侧都给 + consistency 说明差在哪，不粉饰。
///
/// 未命中 / 坏 id / PluginService 不可用 → `None`：调用方（runner）只跳过对账前言，
/// 任务照常执行——读回是加分项，绝不因作业不可达而失败任务（与 LOG 回写同一容错姿态）。
pub fn job_digest_for_automation(app: &AppHandle, job_id: &str) -> Option<Value> {
    let default_root = app
        .try_state::<std::sync::Arc<crate::app::plugin_service::PluginService>>()?
        .data_dir()
        .clone();
    if !is_safe_ident(job_id) {
        return None;
    }
    let mut briefs: Vec<Value> = Vec::new();
    for root in collect_job_roots(&default_root, app) {
        let job_dir = root.join(JOB_LAYOUT_REL).join(job_id);
        if job_dir.is_dir() {
            briefs.push(job_brief(job_id, &job_dir, &root));
        }
    }
    select_job_digest(briefs)
}

/// 同一 jobId 在多个根下都命中时的择善：磁盘阶段最靠前 > 有账本 > 账本更新更晚。
/// 只做内存选择，不改任何磁盘文件。纯函数、可单测。
pub fn select_job_digest(briefs: Vec<Value>) -> Option<Value> {
    let rank = |b: &Value| -> (usize, u8, String) {
        (
            stage_rank(b["resume"]["diskStage"].as_str().unwrap_or_default()).unwrap_or(0),
            if b["hasLedger"].as_bool().unwrap_or(false) { 1 } else { 0 },
            b["current"]["updated_at"].as_str().unwrap_or_default().to_string(),
        )
    };
    let best = briefs.into_iter().max_by_key(|b| rank(b))?;
    let captured: Vec<String> = best["artifacts"]["capturedPages"]
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect())
        .unwrap_or_default();
    Some(json!({
        "jobId": best["jobId"],
        "root": best["root"],
        "jobDir": best["jobDir"],
        "hasLedger": best["hasLedger"],
        "stage": best["current"]["stage"],
        "status": best["current"]["status"],
        "nextAction": best["current"]["next_action"],
        "diskStage": best["resume"]["diskStage"],
        "suggestedNextAction": best["resume"]["suggestedNextAction"],
        "consistency": best["resume"]["consistency"],
        "blockedOn": best["resume"]["blockedOn"],
        "notesExcerpt": best["notesExcerpt"],
        "logTail": best["logTail"],
        "capturedPages": captured,
        "artifacts": best["artifacts"],
        // 第二十九轮：自动化对账前言同样能引用"最近对照"（runner 的 ledger.* 注入是加性消费）
        "regression": best["regression"],
    }))
}

// ───────────────────────── Stage 3 映射内核（analyze_block / submit_proposals，第二十一轮） ─────────────────────────
//
// 设计定案（与 TS 侧 `runPipeline.mergeLlmOntoRules` 同契约）：
// - **提案不是结果**：本内核只做结构校验与合并落盘；类型/字段是否成立由 TS 闸门
//   （validateBlocksMap：type ∈ 注册表、config 键 ∈ configSchema）裁决，越界降级进 report.md。
//   Rust 不重复注册表校验（单一事实源在 TS，账本第十二节定案），也不给模型画不存在的能力。
// - **规则打底 + LLM 覆盖**：blocks.map.json 的 source 键标注来源；管线上"磁盘优先、
//   不覆盖模型作者文件"的语义对 LLM 文件同样成立（合并只发生在管线内存中）。
// - **IR 只读**：site.ir.json 由确定性管线写；本模块只解析 JSON 字段（Rust 不重复定义
//   SiteIR 类型，schema 由 `src/reverse/siteIr.ts` 独占）。

/// 区块命名空间 id（与 `roleRules.ts namespacedBlockId` 一致）：`"<viewSlug>#<blockId>"`
pub fn ns_block_id(view_slug: &str, block_id: &str) -> String {
    format!("{}#{}", view_slug, block_id)
}

fn array_len(v: &Value) -> usize {
    v.as_array().map(|a| a.len()).unwrap_or(0)
}

fn walk_block_tree<'a>(view_slug: &str, block: &'a Value, out: &mut Vec<(String, &'a Value)>) {
    if let Some(id) = block["id"].as_str() {
        if !id.is_empty() {
            out.push((ns_block_id(view_slug, id), block));
        }
    }
    if let Some(children) = block["children"].as_array() {
        for kid in children {
            walk_block_tree(view_slug, kid, out);
        }
    }
    if let Some(items) = block["items"].as_array() {
        for item in items {
            if let Some(rest) = item["blocks"].as_array() {
                for b in rest {
                    walk_block_tree(view_slug, b, out);
                }
            }
        }
    }
}

/// 全区块（含页根，确定性 DFS：children 先、items 残余子树后 —— 对齐 collectRoleMap）
pub fn iter_ir_blocks(ir: &Value) -> Vec<(String, &Value)> {
    let mut out: Vec<(String, &Value)> = Vec::new();
    if let Some(pages) = ir["pages"].as_array() {
        for page in pages {
            let slug = page["viewSlug"].as_str().unwrap_or_default();
            let root = &page["root"];
            if root.is_object() {
                walk_block_tree(slug, root, &mut out);
            }
        }
    }
    out
}

/// 工作清单视角的区块（不含页根：页根不出提案，与 mapIrPageToProposals 起点一致）
fn page_work_blocks<'a>(page: &'a Value) -> Vec<(String, &'a Value)> {
    let slug = page["viewSlug"].as_str().unwrap_or_default();
    let mut acc = Vec::new();
    if let Some(children) = page["root"]["children"].as_array() {
        for top in children {
            walk_block_tree(slug, top, &mut acc);
        }
    }
    acc
}

/// 从 blocks.map.json 提取 blockId → 首条提案 与来源标注（老文件缺 source 按 rules）
fn proposal_index(map: Option<&Value>) -> (HashMap<String, &Value>, String) {
    let mut idx: HashMap<String, &Value> = HashMap::new();
    let source = map
        .and_then(|m| m["source"].as_str())
        .unwrap_or("rules")
        .to_string();
    if let Some(arr) = map.and_then(|m| m["proposals"].as_array()) {
        for p in arr {
            if let Some(id) = p["blockId"].as_str() {
                idx.entry(id.to_string()).or_insert(p);
            }
        }
    }
    (idx, source)
}

/// `analyze_block`（无 blockId）内核：全站区块工作清单 + 覆盖状态（磁盘产物纯推导）。
/// 覆盖 = blocks.map.json 已有该块提案；lowConfidence = 现有提案置信 < 0.6。
/// 两者是"LLM 值得改进哪几块"的事实依据 —— 不让模型凭感觉全量重写。
pub fn mapping_worklist(ir: &Value, map: Option<&Value>, offset: usize, limit: usize) -> Value {
    let (idx, source) = proposal_index(map);
    let mut rows: Vec<Value> = Vec::new();
    let mut covered_n = 0usize;
    if let Some(pages) = ir["pages"].as_array() {
        for page in pages {
            for (ns, b) in page_work_blocks(page) {
                let prop = idx.get(&ns);
                if prop.is_some() {
                    covered_n += 1;
                }
                let conf = prop.and_then(|p| p["confidence"].as_f64());
                rows.push(json!({
                    "blockId": ns,
                    "role": b["role"],
                    "tag": b["tag"],
                    "rect": &b["provenance"]["sourceRect"],
                    "textExcerpt": excerpt(b["text"].as_str().unwrap_or_default(), 120),
                    "children": array_len(&b["children"]),
                    "items": array_len(&b["items"]),
                    "covered": prop.is_some(),
                    "coveredBy": if prop.is_some() { Some(source.as_str()) } else { None },
                    "confidence": conf,
                    "reasonExcerpt": prop.and_then(|p| p["reason"].as_str()).map(|r| excerpt(r, 80)),
                    "lowConfidence": conf.map(|c| c < 0.6).unwrap_or(false),
                }));
            }
        }
    }
    let total = rows.len();
    let page_rows: Vec<Value> = rows.into_iter().skip(offset).take(limit).collect();
    json!({
        "mode": "worklist",
        "total": total,
        "offset": offset,
        "returned": page_rows.len(),
        "coverage": { "covered": covered_n, "uncovered": total - covered_n },
        "mapSource": source,
        "rows": page_rows,
        "guidance": "改进候选 = covered=false / lowConfidence=true / reasonExcerpt 含 degraded|unmapped|unknown 的块；逐块 analyze_block?blockId= 取精简 IR 片段，映射结论用 submit_proposals 批量回写（提案不落闸门不算数）",
    })
}

/// content 采样：按 kind 截断长字段，控 token（片段是给模型的，不是给画布的）
fn cap_content_sample(content: &[Value]) -> Vec<Value> {
    content
        .iter()
        .take(40)
        .map(|c| match c["kind"].as_str().unwrap_or_default() {
            "text" => json!({ "kind": "text", "text": excerpt(c["text"].as_str().unwrap_or_default(), 240), "headingLevel": &c["headingLevel"] }),
            "image" => json!({ "kind": "image", "src": excerpt(c["src"].as_str().unwrap_or_default(), 200), "alt": &c["alt"] }),
            "link" => json!({ "kind": "link", "text": excerpt(c["text"].as_str().unwrap_or_default(), 120), "href": excerpt(c["href"].as_str().unwrap_or_default(), 200), "sameOrigin": &c["sameOrigin"], "anchor": &c["anchor"] }),
            "media" => json!({ "kind": "media", "mediaType": &c["mediaType"], "src": excerpt(c["src"].as_str().unwrap_or_default(), 200) }),
            "form" => json!({ "kind": "form", "action": &c["action"], "method": &c["method"], "submitText": &c["submitText"], "fields": c["fields"].as_array().map(|f| f.iter().take(20).cloned().collect::<Vec<_>>()) }),
            _ => c.clone(),
        })
        .collect()
}

fn texts_of_content_sample(content: &[Value], n: usize, t: usize) -> Vec<String> {
    content
        .iter()
        .filter(|c| c["kind"].as_str() == Some("text"))
        .take(n)
        .map(|c| excerpt(c["text"].as_str().unwrap_or_default(), t))
        .collect()
}

/// `analyze_block`（带 blockId）内核：单区块精简 IR 片段 + 磁盘提示 + 提案契约。
/// 刻意不喂整页（控 token，账本第五节 Stage 3 设计）；截断规则确定性（同 IR 同输出）。
pub fn block_fragment(
    ir: &Value,
    map: Option<&Value>,
    hints: Option<&Value>,
    ns_id: &str,
) -> Result<Value, String> {
    let mut found: Option<&Value> = None;
    if let Some(pages) = ir["pages"].as_array() {
        'outer: for page in pages {
            for (ns, b) in page_work_blocks(page) {
                if ns == ns_id {
                    found = Some(b);
                    break 'outer;
                }
            }
        }
    }
    let b = found.ok_or_else(|| {
        format!(
            "WC_REVERSE_BLOCK_NOT_FOUND: {} 不在 site.ir.json 的提案区块里（页根无提案/拼写偏差？）——先 analyze_block 不带 blockId 拿工作清单核对",
            ns_id
        )
    })?;
    let (idx, source) = proposal_index(map);
    let prop = idx.get(ns_id);
    let content = b["content"].as_array().cloned().unwrap_or_default();
    let items: Vec<&Value> = b["items"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    let items_sample: Vec<Value> = items
        .iter()
        .take(6)
        .map(|it| {
            let ic = it["content"].as_array().cloned().unwrap_or_default();
            json!({
                "selector": &it["selector"],
                "texts": texts_of_content_sample(&ic, 6, 200),
                "images": ic.iter().filter(|c| c["kind"].as_str() == Some("image")).take(3).map(|c| excerpt(c["src"].as_str().unwrap_or_default(), 160)).collect::<Vec<_>>(),
                "links": ic.iter().filter(|c| c["kind"].as_str() == Some("link")).take(8).map(|c| json!({ "text": excerpt(c["text"].as_str().unwrap_or_default(), 80), "href": excerpt(c["href"].as_str().unwrap_or_default(), 160) })).collect::<Vec<_>>(),
                "residualBlocks": array_len(&it["blocks"]),
            })
        })
        .collect();
    let children_outline: Vec<Value> = b["children"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|kid| {
                    json!({
                        "id": &kid["id"],
                        "role": &kid["role"],
                        "tag": &kid["tag"],
                        "textExcerpt": excerpt(kid["text"].as_str().unwrap_or_default(), 80),
                        "children": array_len(&kid["children"]),
                        "items": array_len(&kid["items"]),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(json!({
        "mode": "fragment",
        "blockId": ns_id,
        "role": &b["role"],
        "tag": &b["tag"],
        "rect": &b["provenance"]["sourceRect"],
        "sourceSelector": &b["provenance"]["sourceSelector"],
        "sourcePageUrl": &b["provenance"]["sourcePageUrl"],
        "style": &b["style"],
        "text": excerpt(b["text"].as_str().unwrap_or_default(), 600),
        "contentCount": content.len(),
        "contentSample": cap_content_sample(&content),
        "itemsCount": items.len(),
        "itemsSample": items_sample,
        "repeatOf": &b["repeatOf"],
        "childrenOutline": children_outline,
        "roleSignals": &b["roleSignals"],
        "covered": prop.is_some(),
        "coveredBy": if prop.is_some() { Some(source.as_str()) } else { None },
        "currentProposal": prop,
        "mappingHints": hints,
        "proposalContract": {
            "shape": { "blockId": ns_id, "componentType": "如 text/list/accordion（最终由闸门按注册表裁决）", "config": { "只填有把握的键": "越界键会被丢弃并写进 report.md" }, "confidence": 0.9, "reason": "一句话依据", "unresolved": ["处理不了/有损的部分"] },
            "rules": [
                "提案不是结果：submit_proposals 只落 blocks.map.json；须 emit_scene(regen=true) 重放闸门与物化才算生效",
                "规则版提案是回归下限：优先覆盖 covered=false / lowConfidence=true / reason 含 degraded|unmapped 的块",
                "不造假字段：config 键只写该组件真实存在的（没把握就把键名写进 unresolved 交人工）",
                "归并组（itemsCount>0）优先落自带 items 的组件（accordion/steps/carousel/table/list）——改项=改数组，这是可运维的表达",
                "一次一批（≤200 条）；同块重复提案取首条"
            ]
        }
    }))
}

/// `repair`（单块重问）内核：复用 analyze_block 的 fragment 通道，把 mode 翻成
/// `repair` 并附 repairReason + 单块覆写契约。**不覆写 IR、不覆写 blocks.map.json**——
/// 覆写发生在助手随后的 submit_proposals（source=mixed 合并语义已内建）与 emit_scene 重裁。
/// 纯函数，不触磁盘（LEDGER 记录由调用方 append_ledger_log_line 负责）。
pub fn repair_fragment(
    ir: &Value,
    map: Option<&Value>,
    hints: Option<&Value>,
    ns_id: &str,
    reason: &str,
) -> Result<Value, String> {
    let mut out = block_fragment(ir, map, hints, ns_id)?;
    if let Some(obj) = out.as_object_mut() {
        obj.insert("mode".to_string(), json!("repair"));
        obj.insert("repairReason".to_string(), json!(reason));
        obj.insert(
            "repairContract".to_string(),
            json!({
                "scope": "只重造这一块：submit_proposals 传单条提案（blockId 同上），不得顺带改动其他已验收块",
                "steps": [
                    "按 fragment + mappingHints 重新选组件/填字段（currentProposal 是上一版，带着用户不满看它）",
                    "submit_proposals（单条）",
                    "emit_scene regen=true（闸门重裁）",
                    "把本块新旧映射差异讲给用户，提示回「我的网站」向导重新生成确认落库"
                ],
                "honesty": "提案覆写后画布/库里仍是旧版——落库是用户在向导里的确认动作，永不代答已修复"
            }),
        );
    }
    Ok(out)
}

/// 单条提案结构净化（不过注册表 —— 那是 TS 闸门的职责）。Err = 拒绝原因。
pub fn sanitize_proposal(
    raw: &Value,
    valid_ids: &HashSet<String>,
    seen_in_batch: &mut HashSet<String>,
) -> Result<Value, String> {
    let block_id = raw["blockId"]
        .as_str()
        .ok_or_else(|| "blockId-missing: 需要命名空间 blockId（<viewSlug>#<id>，取自 analyze_block 清单）".to_string())?;
    if !valid_ids.contains(block_id) {
        return Err(format!("unknown-block: blockId {} 不在 site.ir.json 中", block_id));
    }
    if seen_in_batch.contains(block_id) {
        return Err("duplicate-blockId: 同批同块只取首条，去掉重复再提交".to_string());
    }
    let ctype = raw["componentType"].as_str().ok_or_else(|| "componentType-missing".to_string())?;
    if ctype.is_empty()
        || ctype.len() > 64
        || !ctype.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(format!("bad-componentType: {:?}（ASCII 标识符，≤64）", excerpt(ctype, 40)));
    }
    if !raw["config"].is_object() {
        return Err("config-not-object: config 必须是 JSON 对象".to_string());
    }
    let confidence = raw["confidence"].as_f64().map(|c| c.clamp(0.0, 1.0)).unwrap_or(0.5);
    let mut unresolved: Vec<String> = raw["unresolved"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(|s| excerpt(s, 300)))
                .take(20)
                .collect()
        })
        .unwrap_or_default();
    // 刀 D · 事件通道：本层只做「不丢键 + 防爆量」，绝不转译词汇 —— 交互的裁决权威
    // 是前端闸门 validateProposalEventBindings（动作 ∈ 注册表 / 事件 ∈ 类型事件表 /
    // 参数与 canvas_ops 同款 gateActionParams），这里复刻一套 = 第二事实源（禁）。
    // 非数组值也原样带过：前端会诚实点名 event-bindings-not-array；
    // 在本层静默丢键 = 「schema 教模型带、落盘却永远没有」的通道空转型（r228 收口时抓到）。
    let event_bindings: Option<Value> = raw.get("eventBindings").map(|eb| {
        match eb.as_array() {
            Some(arr) if arr.len() > 20 => {
                unresolved.push(format!(
                    "event-bindings-truncated: 单块交互上限 20 条，多余 {} 条已丢弃",
                    arr.len() - 20
                ));
                json!(arr.iter().take(20).cloned().collect::<Vec<Value>>())
            }
            _ => eb.clone(),
        }
    });
    let mut p = json!({
        "blockId": block_id,
        "componentType": ctype,
        "config": raw["config"].clone(),
        "confidence": confidence,
        "unresolved": unresolved
    });
    if let Some(ebv) = event_bindings {
        p["eventBindings"] = ebv;
    }
    if let Some(r) = raw["reason"].as_str() {
        p["reason"] = json!(excerpt(r, 500));
    }
    // 通过全部校验才占位：被拒的坏提案不得"占坑"挤掉同块的后续好提案（第二十一轮测试抓出）
    seen_in_batch.insert(block_id.to_string());
    Ok(p)
}

/// `submit_proposals` 内核：结构校验 + 与盘上 blocks.map.json 合并（纯函数，落盘归调用方）。
/// 合并序 = 盘上原序（同块原位替换）+ 新块尾追；source: llm→llm，其余→mixed。
pub fn merge_llm_proposals(
    ir: &Value,
    existing: Option<&Value>,
    incoming: &Value,
    job_id: &str,
) -> Result<Value, String> {
    let parsed: Value = match incoming {
        Value::String(s) => serde_json::from_str(s).map_err(|e| format!("WC_REVERSE_BAD_PROPOSALS: proposals 字符串不是合法 JSON: {}", e))?,
        v => v.clone(),
    };
    let arr = parsed
        .as_array()
        .ok_or_else(|| "WC_REVERSE_BAD_PROPOSALS: proposals 需要数组（或数组的 JSON 字符串）".to_string())?;
    if arr.is_empty() {
        return Err("WC_REVERSE_EMPTY_PROPOSALS: 空数组——至少一条提案".to_string());
    }
    if arr.len() > 200 {
        return Err(format!("WC_REVERSE_BATCH_TOO_LARGE: 单批上限 200（收到 {}），分批提交", arr.len()));
    }
    let valid_ids: HashSet<String> = iter_ir_blocks(ir).into_iter().map(|(ns, _)| ns).collect();
    // 盘上现状（含 source 与提案原序；无 source 的老档按 rules 对待）
    let mut order: Vec<String> = Vec::new();
    let mut by_id: HashMap<String, Value> = HashMap::new();
    if let Some(pa) = existing.and_then(|e| e["proposals"].as_array()) {
        for item in pa {
            if let Some(id) = item["blockId"].as_str() {
                if !by_id.contains_key(id) {
                    by_id.insert(id.to_string(), item.clone());
                    order.push(id.to_string());
                }
            }
        }
    }
    let existing_source = existing.and_then(|e| e["source"].as_str()).unwrap_or("rules");
    let mut new_n = 0usize;
    let mut over_n = 0usize;
    let mut rejected: Vec<Value> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (i, raw) in arr.iter().enumerate() {
        match sanitize_proposal(raw, &valid_ids, &mut seen) {
            Ok(p) => {
                let id = p["blockId"].as_str().unwrap_or_default().to_string();
                if by_id.contains_key(&id) {
                    over_n += 1;
                } else {
                    order.push(id.clone());
                    new_n += 1;
                }
                by_id.insert(id, p);
            }
            Err(reason) => rejected.push(json!({ "index": i, "blockId": &raw["blockId"], "error": reason })),
        }
    }
    let accepted = new_n + over_n;
    let mut out = json!({
        "written": accepted > 0,
        "stats": { "accepted": accepted, "new": new_n, "overwritten": over_n, "rejected": rejected.len(), "totalAfterMerge": order.len() },
        "rejected": rejected,
    });
    if accepted > 0 {
        let proposals: Vec<Value> = order.iter().filter_map(|id| by_id.get(id).cloned()).collect();
        // source 标注不翻烙饼：已带 LLM 成分（llm/mixed）保持原标注；rules/缺省 → mixed
        let source = match existing_source {
            "llm" | "mixed" => existing_source,
            _ => "mixed",
        };
        out["source"] = json!(source);
        out["map"] = json!({ "version": 1, "jobId": job_id, "source": source, "proposals": proposals });
        out["guidance"] = json!("提案已落 blocks.map.json，尚未影响画布：emit_scene(regen=true) 重放闸门（validateBlocksMap：类型/字段越界即降级/丢键）→ report.md 复核降级；仍有问题块再 analyze_block → submit_proposals 迭代");
    } else {
        out["guidance"] = json!("全部提案被拒，未写盘：按 rejected[].error 修正（先用 analyze_block 工作清单核对 blockId 命名空间）");
    }
    Ok(out)
}

/// 回归对照（M12 regression_check）的前置裁决。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RegressionPrep {
    /// regression.md 已在盘且未显式 regen：复用磁盘事实，不重放
    ShortCircuit,
    /// 两侧 IR 齐备，驱动前端 diff 内核产新对照
    Run,
}

/// 纯函数裁决（可单测）：两侧事实缺哪侧就明确报哪侧（宁报错不猜）；
/// 齐备后看盘上是否已有对照产物决定短路。regen 是显式重放例外
/// （回归作业换了新 jobId 时天然不会误短路）。
pub fn regression_prep(job_dir: &Path, baseline_dir: &Path, regen: bool) -> Result<RegressionPrep, String> {
    if !baseline_dir.join("site.ir.json").is_file() {
        return Err(format!(
            "WC_REVERSE_NO_IR: 基线作业 {} 没有 site.ir.json——基线应是至少跑过一次确定性管线（emit_scene）的作业；不确定坐标先 job_list",
            baseline_dir.display()
        ));
    }
    if !job_dir.join("site.ir.json").is_file() {
        return Err(format!(
            "WC_REVERSE_NO_IR: 回归作业 {} 没有 site.ir.json——先读基线 source.json 的同一来源 capture_start 采齐并 emit_scene（模型不得口述 IR），再来对照",
            job_dir.display()
        ));
    }
    if job_dir.join("regression.md").is_file() && !regen {
        return Ok(RegressionPrep::ShortCircuit);
    }
    Ok(RegressionPrep::Run)
}

/// regression.json → 工具结果用的摘要（缺/坏不装懂：明说并给出下一步）
fn regression_summary(job_dir: &Path) -> Value {
    fs::read_to_string(job_dir.join("regression.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map(|v| {
            json!({
                "severity": v["severity"],
                "stats": v["stats"],
                "changeCount": v["changes"].as_array().map(|a| a.len()).unwrap_or(0),
                "baselineJobId": v["baseline"]["jobId"],
            })
        })
        .unwrap_or_else(|| json!({ "note": "regression.json 缺失或不可读：以 regression.md 为准，或 regen=true 重放" }))
}

#[async_trait]
impl AgentTool for SiteReverseTool {
    fn name(&self) -> &str {
        "site_reverse"
    }

    fn description(&self) -> &str {
        "Reverse-engineer an existing website (URL) into a maintainable WebCraft site job. \
Job state lives at {root}/.webcraft/reverse/<jobId>/ (LEDGER.md + capture/ + site.ir.json + blocks.map.json + scene.draft.json + report.md). \
WORKFLOW CONTRACT: 1) In a NEW session or when the user says 继续/接着上次, call `job_list` first (no jobId needed) — it scans the app data dir plus every site's localWorkDir and returns each job with `resume.diskStage` + `resume.suggestedNextAction`, computed from artifacts on disk; \
2) before ANY work on a specific job call `ledger_read` — artifacts already on disk are the source of truth: NEVER recapture a page listed in `artifacts.capturedPages`, and when `resume.consistency` is ledger-ahead trust the disk over what the LEDGER claims; \
3) capture_start opens hidden measurement windows (real DOM geometry + computed styles) for one page at given viewports (e.g. [1440,768,390]); check progress with capture_status; call capture_close when the job is done; \
4) after EVERY stage transition call ledger_write with stage, status and a concrete next_action — next_action is the first thing the next run should do; \
5) NEVER fabricate artifact contents: structured/mapping files are produced only by deterministic pipeline tools, you only record and drive; \
6) once the entry page is captured call `emit_scene` — it drives the app's deterministic pipeline (structure→map→materialize→report, same code the import wizard uses) and waits for scene.draft.json + report.md on disk; a pre-existing complete set short-circuits it (disk is truth, nothing is redone); \
 7) STAGE-3 MAPPING (your semantic judgment, bounded): the rules map written by emit_scene (blocks.map.json source=rules) is the regression FLOOR — improve it, don't rewrite blindly. Workflow: `analyze_block` (no blockId → paginated worklist; rows with covered=false / lowConfidence=true / degraded reasons are your candidates) → `analyze_block` with that blockId for the compact IR fragment (registry-filtered mapping hints included) → craft MappingProposal JSON → `submit_proposals` (≤200 per batch, structure-checked only, unknown blockIds are rejected never guessed) → `emit_scene` with regen=true so the AUTHORITATIVE gate (validateBlocksMap: type ∈ registry, config keys ∈ configSchema) re-adjudicates → report.md degradations tell you whether to iterate. Your proposals NEVER touch the canvas directly; \
 8) `verify` cross-checks the artifact chain on disk (IR ↔ blocks.map ↔ scene.draft + provenance coverage, proposal source shown); DB import is ALWAYS a user action in 我的网站 → 导入为可运维网站 — you prepare and recommend, never claim a scene was imported; \
  9) REPAIR (single-block re-ask): when the user says one specific reverse-imported block is wrong (「这块反推不对」), call `repair` with jobId + blockId (namespaced '<viewSlug>#<id>', from the scene component metadata.provenance or the analyze_block worklist) plus their reason; it reuses the fragment channel and records the request in the LEDGER. Then re-craft ONLY that block and submit_proposals with that single proposal, followed by emit_scene regen=true. Never re-ask blocks the user did not flag. \\
  10) REGRESSION (post-import drift guard): to check whether a reverse-imported source site has changed since the baseline job was imported, run a FRESH dated regression job (e.g. '<baseline>-reg-YYYYMMDD') through the SAME source facts (read the baseline's source.json — never invent a URL/path): capture_start → emit_scene (rule mapping is enough; no LLM review needed) → `regression_check` with jobId=regression job, baselineJobId=baseline. The deterministic diff lands as regression.json + regression.md in the regression job dir; report its severity (structural/content/cosmetic/same) with concrete follow-up options — re-import, per-block repair, or theme tweak — and let the user decide. Never auto re-import."
    }

    fn parameters(&self) -> Value {
        json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["job_list", "detect_project", "ledger_read", "ledger_write", "capture_start", "capture_status", "capture_close", "analyze_block", "submit_proposals", "emit_scene", "verify", "repair", "regression_check"],
                    "description": "Job continuity + Stage 1 capture + Stage 3 mapping + deterministic pipeline actions. Call job_list FIRST in a fresh session — it needs no jobId and returns every in-flight reverse job with the pipeline stage its artifacts actually prove. analyze_block reads site.ir.json: without blockId it returns a paginated mapping worklist (coverage / low-confidence rows tell you WHICH blocks deserve LLM attention), with blockId a compact IR fragment + registry-filtered mapping hints. submit_proposals merges your MappingProposal batch into blocks.map.json (structure-gated only). emit_scene drives structure→map→materialize→report in one call (pass regen=true after submit_proposals so the authoritative gate re-adjudicates your LLM proposals); verify cross-checks the artifact chain on disk. repair is the single-block re-ask entry: pass jobId + blockId (optionally the user's reason, e.g. from the editor's 「这块反推不对」 button) — it returns that block's fragment flagged for re-mapping and records the request in the LEDGER; then re-craft ONLY that block's proposal via submit_proposals and emit_scene regen=true."
                },
                "localPath": { "type": "string", "description": "detect_project: absolute path of the target project dir (read-only probe: framework/packageManager/candidates[]/htmlEntries[]). Needs no jobId." },
                "jobId": { "type": "string", "description": "Reverse job id (directory name, ascii alphanumeric . _ -). Required for every action except job_list and detect_project." },
                "jobRoot": { "type": "string", "description": "Optional absolute project root for the job dir (e.g. the site's localWorkDir). Defaults to app data dir." },
                "url": { "type": "string", "description": "capture_start: page to measure (http/https). Omit when `source` is a local kind." },
                "source": { "type": "object", "description": "capture_start (optional): where the site comes from. {kind:'url'} (default) | {kind:'local-dir',localPath:'/abs/static/root',entry?:'about.html'} | {kind:'adopted-project',localPath:'/abs/project/root',entry?:'dist/index.html'}. Local kinds are projected onto a throwaway 127.0.0.1 static server for measurement (same capture kernel); the server stops on capture_close. Get localPath/entry candidates from detect_project (fields candidates[] / htmlEntries[]) — never invent a path. Multi-page: call capture_start once per page (pageSlug + entry)." },
                "pageSlug": { "type": "string", "description": "capture_start: ascii slug for the page (directory name), e.g. 'home', 'pricing'" },
                "viewports": { "type": "array", "items": { "type": "number" }, "description": "capture_start: viewport widths to sample, e.g. [1440, 768, 390]. Default [1440]" },
                "viewportHeight": { "type": "number", "description": "capture_start: viewport height (480..2160, default 900)" },
                "stage": { "type": "string", "enum": LEDGER_STAGES.to_vec(), "description": "ledger_write: pipeline stage reached" },
                "status": { "type": "string", "enum": LEDGER_STATUSES.to_vec(), "description": "ledger_write: stage status" },
                "nextAction": { "type": "string", "description": "ledger_write: the FIRST concrete action for the next run (continuity contract, required)" },
                "notes": { "type": "string", "description": "ledger_write: optional replacement for the NOTES section (decisions / open questions)" },
                "logLine": { "type": "string", "description": "ledger_write: one-line log entry to append" },
                "entryPageSlug": { "type": "string", "description": "emit_scene (optional): slug of the entry page among captured pages; default = 'home' or first captured page" },
                "waitSecs": { "type": "number", "description": "emit_scene (optional): how long to wait for the deterministic pipeline (5..180, default 60)" },
                "regen": { "type": "boolean", "description": "emit_scene (optional): force the pipeline even when scene.draft.json + report.md already exist on disk — REQUIRED after submit_proposals so the gate re-adjudicates your LLM proposals" },
                "forceRuleRemap": { "type": "boolean", "description": "emit_scene (optional): IGNORE the stale blocks.map.json on disk and regenerate Stage 3 proposals with the CURRENT rule mapper (no re-capture, no re-ask). Use after a mapper/capture-kernel upgrade so an old job picks up the new rules. A rules-authored map is rewritten on disk; an LLM-authored map (source=llm/mixed) is NEVER overwritten, the remap applies in memory only. Different from regen: regen re-adjudicates the EXISTING proposals, forceRuleRemap replaces them." },
                "blockId": { "type": "string", "description": "analyze_block / repair: namespaced block id '<viewSlug>#<blockId>' from the worklist or from a scene component's metadata.provenance; for analyze_block omit to get the paginated worklist" },
                "reason": { "type": "string", "description": "repair (optional): what the user says is wrong with this block (goes into the LEDGER log line and frames your re-mapping)" },
                "baselineJobId": { "type": "string", "description": "regression_check (required): the BASELINE job id (the job whose artifacts were imported). jobId side must be a FRESH regression job: capture_start from the baseline's source.json facts (never invent the source), emit_scene to produce its site.ir.json, then regression_check — it writes regression.json + regression.md into the regression job dir and links both LEDGERs" },
                "baselineJobRoot": { "type": "string", "description": "regression_check (optional): project root of the baseline job when it lives under a different root than jobId side (e.g. baseline in app data dir, regression in site localWorkDir). Defaults to jobRoot/app-data root." },
                "offset": { "type": "number", "description": "analyze_block worklist (optional): row offset for pagination, default 0" },
                "limit": { "type": "number", "description": "analyze_block worklist (optional): rows per page (1..300, default 80)" },
                "proposals": { "type": ["array", "string"], "description": "submit_proposals: MappingProposal[] (or its JSON string), each {blockId, componentType, config, confidence, reason?, unresolved?[], eventBindings?[]}; eventBindings entries are {sourceEvent,targetAction,targetBlockId,params?,condition?,enabled?} for INTRA-PAGE interactions (field names verbatim from EventBinding; targetBlockId = a block id of the same page). The mapper gate lands only component-state actions (hide/show/toggleVisible/highlight/setData/toggleData); everything else stays unresolved by design — wire those on the live scene via canvas_ops event_bind with ids read from component_get, never invent sceneId/viewId. max 200 per batch; blockId must come from analyze_block (unknown ids are rejected, never guessed)" }
            },
            "required": ["action"]
        })
    }

    fn category(&self) -> &str {
        "other"
    }

    fn risk_level(&self, params: &Value) -> crate::plugins::ai_agent::permission::ToolRiskLevel {
        use crate::plugins::ai_agent::permission::ToolRiskLevel;
        match params["action"].as_str() {
            // 起隐藏窗口抓外部页面：中风险（网络 + 窗口，无本机破坏面）
            Some("capture_start") => ToolRiskLevel::Moderate,
            // 只写作业目录内的账本/提案文件 / 驱动应用内确定性管线（产物只落作业目录）：低风险
            // repair 本身只读磁盘事实 + 记 LEDGER 一行；覆写提案发生在 submit_proposals
            Some("ledger_write") | Some("emit_scene") | Some("submit_proposals") | Some("repair") => ToolRiskLevel::Low,
            Some("job_list") | Some("ledger_read") | Some("capture_status") | Some("capture_close")
             | Some("analyze_block") | Some("verify") => ToolRiskLevel::Informational,
            // 回归对照：只写作业目录（regression.*）+ 两侧 LEDGER LOG 行：低风险
            Some("regression_check") => ToolRiskLevel::Low,
            _ => ToolRiskLevel::Low,
        }
    }

    fn permission_description(&self, params: &Value) -> String {
        let action = params["action"].as_str().unwrap_or("unknown");
        let job = params["jobId"].as_str().unwrap_or("<job>");
        match action {
            "capture_start" => {
                // 本地来源（M9）把"读了本机哪个目录"讲在授权文案里，不藏在参数里
                let target = match parse_capture_source(params.get("source")) {
                    Some(s) if s.kind != "url" => match s.local_path {
                        Some(p) => format!("{}:{}", s.kind, p),
                        None => s.kind,
                    },
                    _ => params["url"].as_str().unwrap_or("<url>").to_string(),
                };
                format!(
                    "反推采集：打开隐藏测量窗口抓取 {} 的 {} @ {:?}",
                    job,
                    target,
                    params["viewports"].as_array().map(|a| a.len()).unwrap_or(1)
                )
            }
            "ledger_write" => format!(
                "更新反推账本 {}：stage={} status={} next_action={}",
                job,
                params["stage"].as_str().unwrap_or("?"),
                params["status"].as_str().unwrap_or_default(),
                params["nextAction"].as_str().unwrap_or_default()
            ),
            "submit_proposals" => format!(
                "向作业 {} 的 blocks.map.json 提交 {} 条组件提案（结构校验后合并；闸门与画布不落库不受影响）",
                job,
                params["proposals"].as_array().map(|a| a.len()).unwrap_or(0)
            ),
            "regression_check" => format!(
                "反推回归对照：作业 {} 与基线 {} 的确定性 IR diff（只写回归作业目录 regression.*，不碰画布与数据库）",
                job,
                params["baselineJobId"].as_str().unwrap_or("<baseline>")
            ),
            other => format!("site_reverse.{} job={}", other, job),
        }
    }

    async fn execute(&self, params: Value) -> Result<ToolOutput, String> {
        let action = params["action"]
            .as_str()
            .ok_or_else(|| "Missing 'action' parameter".to_string())?;

        // 作业发现不需要 jobId —— 这是"上一个任务接上下一个任务"的入口：
        // 新会话既不知道有哪些 job，也不知道 job 停在哪一段，本动作一次答完。
        if action == "job_list" {
            return Ok(self.list_jobs());
        }

        // 刀 55C-1：本地项目探测（同样不需要 jobId）。此前工具描述让 AI "从 site_detect_project
        // 取候选目录/入口"，但该动作在本工具里**从未存在** —— 描述指向空气，AI 想探测本地项目
        // 只能等人从向导喂路径。反推工作台（独立窗口）把 AI 定为主执行者，探测是它的第一步，
        // 这里把这个断链补上：内核直接复用前端向导同一实现 project_binding::detect_project，
        // 两处（人/AI）拿到的探测事实永远同源。
        if action == "detect_project" {
            let raw = params["localPath"]
                .as_str()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "WC_REVERSE_DETECT: 缺参数 localPath（目标项目目录绝对路径，不许猜）".to_string())?;
            let probe = crate::app::project_binding::detect_project(raw)
                .map_err(|e| format!("WC_REVERSE_DETECT: {}", e))?;
            let pretty = serde_json::to_string_pretty(&probe)
                .map_err(|e| format!("WC_REVERSE_DETECT_SERIALIZE: {}", e))?;
            return Ok(ToolOutput {
                success: true,
                result: format!("```json\n{}\n```", pretty),
                metadata: json!({ "root": probe.root, "framework": probe.framework }),
            
                images: None,});
        }

        let job_id = params["jobId"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                "WC_REVERSE_NO_JOB_ID: 该 action 需要 jobId（不知道有哪些作业？先调 action=job_list）"
                    .to_string()
            })?;
        let job_root = params["jobRoot"].as_str();
        let job_dir = resolve_job_dir(&self.default_root, job_id, job_root)?;

        match action {
            "ledger_read" => {
                let path = job_dir.join(LEDGER_FILE);
                let inventory = artifact_inventory(&job_dir);
                match fs::read_to_string(&path) {
                    Ok(text) => {
                        let (cur, notes, log) = parse_ledger(&text);
                        let resume = pipeline_position(&inventory, cur.as_ref());
                        Ok(ToolOutput {
                            success: true,
                            result: format!(
                                "```json\n{}\n```",
                                json!({
                                    "exists": true,
                                    "current": cur,
                                    "notes": notes,
                                    "logTail": log.iter().rev().take(20).rev().collect::<Vec<_>>(),
                                    "artifacts": inventory,
                                    "resume": resume
                                })
                            ),
                            metadata: json!({ "jobDir": job_dir.to_string_lossy() }),
                        
                            images: None,})
                    }
                    Err(_) => Ok(ToolOutput {
                        success: true,
                        result: format!(
                            "```json\n{}\n```",
                            json!({
                                "exists": false,
                                "artifacts": inventory,
                                "guidance": "新作业或账本缺失：先规划 jobId，再用 capture_start 采集，然后 ledger_write 记录 stage=capture 与 next_action"
                            })
                        ),
                        metadata: json!({ "jobDir": job_dir.to_string_lossy() }),
                    
                        images: None,}),
                }
            }
            "ledger_write" => {
                // 与 reverse_ledger_write 命令共用内核 ledger_write_at（账本格式单一实现）
                let v = ledger_write_at(
                    &job_dir,
                    job_id,
                    params["stage"].as_str().unwrap_or_default(),
                    params["status"].as_str().unwrap_or_default(),
                    params["nextAction"].as_str().unwrap_or_default(),
                    params["notes"].as_str(),
                    params["logLine"].as_str(),
                )?;
                Ok(ToolOutput {
                    success: true,
                    result: format!(
                        "LEDGER 已更新：{} → stage={} status={}；下一步：{}",
                        job_id, v["stage"], v["status"], v["nextAction"]
                    ),
                    metadata: v,
                
                    images: None,})
            }
            "capture_start" => {
                let url = params["url"].as_str().unwrap_or_default();
                let page_slug = params["pageSlug"].as_str().unwrap_or_default();
                let source = parse_capture_source(params.get("source"));
                let viewports: Vec<u32> = match params["viewports"].as_array() {
                    Some(arr) => arr.iter().filter_map(|v| v.as_u64().map(|n| n as u32)).collect(),
                    None => vec![1440],
                };
                if viewports.is_empty() {
                    return Err("WC_REVERSE_BAD_VIEWPORTS: viewports 为空".to_string());
                }
                let input = ReverseCaptureStartInput {
                    job_id: job_id.to_string(),
                    capture_root: job_dir.join("capture").to_string_lossy().to_string(),
                    url: url.to_string(),
                    source: source.clone(),
                    page_slug: page_slug.to_string(),
                    viewports: viewports.clone(),
                    viewport_height: params["viewportHeight"].as_u64().map(|n| n as u32),
                    page_url: None,
                    append: false,
                };
                let started = start_capture(
                    self.app.clone(),
                    &self.capture_service()?,
                    &self.local_service()?,
                    input,
                )
                .await?;
                let source_note = match &source {
                    Some(s) if s.kind != "url" => format!(
                        "（来源 {} @ {}）",
                        s.kind,
                        s.local_path.clone().unwrap_or_default()
                    ),
                    _ => String::new(),
                };
                append_ledger_log_line(
                    job_id,
                    &job_dir,
                    &format!(
                        "stage=capture status=started capture_start {}@{}{}",
                        page_slug,
                        viewports
                            .iter()
                            .map(|v| v.to_string())
                            .collect::<Vec<_>>()
                            .join(","),
                        source_note
                    ),
                );
                Ok(ToolOutput {
                    success: true,
                    result: format!(
                        "采集已登记（采齐自动落盘并关窗）。jobDir={}，产物根={}。\n用 capture_status 轮询到 completed 后 ledger_write。\n```json\n{}\n```",
                        job_dir.to_string_lossy(),
                        job_dir.join("capture").to_string_lossy(),
                        started
                    ),
                    metadata: started,
                
                    images: None,})
            }
            "capture_status" => {
                let service = self.capture_service()?;
                let in_memory = service.job_status(job_id).await;
                Ok(ToolOutput {
                    success: true,
                    result: format!(
                        "```json\n{}\n```",
                        json!({
                            "inMemory": if let Some(v) = in_memory { json!({"exists": true, "job": v}) } else { json!({"exists": false}) },
                            "onDisk": artifact_inventory(&job_dir),
                            "note": "应用重启后 inMemory 为空属正常——onDisk.capturedPages 是续跑事实源"
                        })
                    ),
                    metadata: json!({}),
                
                    images: None,})
            }
            "capture_close" => {
                // 本地来源（M9）随作业一起停服务：loopback 端口不跨作业常驻
                let _ = self.local_service()?.stop(job_id).await;
                let closed = self.capture_service()?.finish_job(job_id).await;
                Ok(ToolOutput {
                    success: true,
                    result: format!(
                        "作业 {} {}（已落盘产物保留）\n```json\n{}\n```",
                        job_id,
                        if closed { "已出登记表" } else { "不在内存登记表（可能已结束/重启）" },
                        artifact_inventory(&job_dir)
                    ),
                    metadata: json!({}),
                
                    images: None,})
            }
            "emit_scene" => {
                // 驱动应用内确定性管线（structure→map→materialize→report）。
                // 产物只落作业目录；落库永远是用户在导入向导里的确认动作。
                let inv = artifact_inventory(&job_dir);
                let pages = inv["capturedPages"].as_array().map(|a| a.len()).unwrap_or(0);
                if pages == 0 {
                    return Err(format!(
                        "WC_REVERSE_NO_CAPTURE: 作业 {} 没有任何采集齐备的页面样本——先 capture_start 采集入口页（建议 viewports [1440,768,390]），capture_status 对账后再 emit_scene",
                        job_id
                    ));
                }
                let draft = job_dir.join("scene.draft.json");
                let report = job_dir.join("report.md");
                // 磁盘优先：产物已齐备就不重复驱动管线，直接返回事实。
                // regen=true 是显式例外（submit_proposals 之后必须重放）：磁盘上的
                // blocks.map.json 仍是唯一提案事实源，重放只是让闸门+物化消费它，不重采不重问。
                // forceRuleRemap=true 是第二个例外：盘上旧映射已过时，必须重新驱动管线
                // 让当前规则版 Mapper 重生成（与 regen 的区别见 schema 契约）。
                let regen = params["regen"].as_bool().unwrap_or_default();
                let force_rule_remap = params["forceRuleRemap"].as_bool().unwrap_or_default();
                if !regen && !force_rule_remap && draft.is_file() && report.is_file() {
                    let final_inv = artifact_inventory(&job_dir);
                    return Ok(ToolOutput {
                        success: true,
                        result: format!(
                            "scene.draft.json + report.md 已在盘上（无需重跑）。\n```json\n{}\n```",
                            json!({ "requested": false, "completed": true, "artifacts": final_inv, "guidance": "用 verify 对账产物链，然后引导用户在「我的网站 → 导入为可运维网站 → 在途作业」确认落库" })
                        ),
                        metadata: json!({ "completed": true, "shortCircuited": true }),
                    
                        images: None,});
                }
                let wait_secs = params["waitSecs"].as_u64().unwrap_or(60).clamp(5, 180);
                let request_id = format!(
                    "req-{}-{}",
                    std::process::id(),
                    chrono::Local::now().timestamp_millis()
                );
                append_ledger_log_line(
                    job_id,
                    &job_dir,
                    &format!("stage=materialize status=started pipeline_request {}", request_id),
                );
                // 重放类请求（regen / forceRuleRemap）盘上通常已有旧 draft/report。
                // 若完成判据只看 is_file()，emit 后第一轮轮询就会拿旧产物误报 completed，
                // 而管线其实还在后台跑。以 emit 前的 draft mtime 为基准，必须被本轮
                // 管线重写过才算完成（首次生成时无基准，保持原判据）。
                let baseline_mtime = if regen || force_rule_remap {
                    draft.metadata().and_then(|m| m.modified()).ok()
                } else {
                    None
                };
                let payload = json!({
                    "requestId": request_id,
                    "jobId": job_id,
                    "jobDir": job_dir.to_string_lossy(),
                    "entryPageSlug": params["entryPageSlug"].as_str(),
                    "source": "agent",
                    "forceRuleRemap": force_rule_remap,
                });
                self.app
                    .emit("reverse-pipeline-request", &payload)
                    .map_err(|e| format!("WC_REVERSE_EMIT: {}", e))?;
                let deadline =
                    tokio::time::Instant::now() + std::time::Duration::from_secs(wait_secs);
                let mut completed = false;
                while tokio::time::Instant::now() < deadline {
                    if draft.is_file() && report.is_file() {
                        let rewritten_this_run = match baseline_mtime {
                            Some(base) => draft
                                .metadata()
                                .and_then(|m| m.modified())
                                .map(|cur| cur > base)
                                .unwrap_or(false),
                            None => true,
                        };
                        if rewritten_this_run {
                            completed = true;
                            break;
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                }
                let final_inv = artifact_inventory(&job_dir);
                Ok(ToolOutput {
                    success: completed,
                    result: format!(
                        "```json\n{}\n```",
                        json!({
                            "requested": true,
                            "requestId": request_id,
                            "completed": completed,
                            "artifacts": final_inv,
                            "guidance": if completed {
                                "scene.draft.json + report.md 已生成：先 verify 对账，再引导用户到「我的网站 → 导入为可运维网站 → 在途作业」确认落库（工具永不代替用户落库）".to_string()
                            } else {
                                format!("确定性管线未在 {}s 内完成：可能应用界面未就绪。请确认应用主界面开着，重跑 emit_scene，或让用户直接用导入向导执行同一条管线", wait_secs)
                            }
                        })
                    ),
                    metadata: json!({ "completed": completed, "requestId": request_id }),
                
                    images: None,})
            }
            "analyze_block" => {
                // Stage 3 饲料通道（纯读）：无 blockId = 映射工作清单（覆盖态/分页），
                // 带 blockId = 单区块精简 IR 片段 + mapping hints + 提案契约。
                // 权威闸门在 TS（validateBlocksMap），本动作只保证"喂的是磁盘事实"。
                let ir_text = fs::read_to_string(job_dir.join("site.ir.json")).map_err(|_| {
                    format!(
                        "WC_REVERSE_NO_IR: 作业 {} 还没有 site.ir.json——先 capture_start 采齐入口页再 emit_scene 让确定性管线结构化（模型不得口述 IR）",
                        job_id
                    )
                })?;
                let ir: Value = serde_json::from_str(&ir_text).map_err(|e| format!("WC_REVERSE_IR_PARSE: {}", e))?;
                let map = fs::read_to_string(job_dir.join("blocks.map.json"))
                    .ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok());
                let hints = fs::read_to_string(job_dir.join("mapping-hints.json"))
                    .ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok());
                let out = match params["blockId"].as_str().filter(|s| !s.trim().is_empty()) {
                    Some(bid) => block_fragment(&ir, map.as_ref(), hints.as_ref(), bid)?,
                    None => {
                        let offset = params["offset"].as_u64().unwrap_or_default() as usize;
                        let limit = params["limit"].as_u64().unwrap_or(80).clamp(1, 300) as usize;
                        mapping_worklist(&ir, map.as_ref(), offset, limit)
                    }
                };
                Ok(ToolOutput {
                    success: true,
                    result: format!("```json\n{}\n```", out),
                    metadata: json!({ "mode": out["mode"], "jobDir": job_dir.to_string_lossy() }),
                
                    images: None,})
            }
            "submit_proposals" => {
                // Stage 3 提案落盘（只写作业目录）：结构校验 + 与盘上 blocks.map.json 合并。
                // 提案 ≠ 结果：类型/字段的最终裁决权在 TS 闸门，本动作绝不触碰画布/数据库。
                let ir_text = fs::read_to_string(job_dir.join("site.ir.json")).map_err(|_| {
                    format!(
                        "WC_REVERSE_NO_IR: 作业 {} 还没有 site.ir.json——提案的 blockId 以 IR 为准，先跑 emit_scene 产出 IR",
                        job_id
                    )
                })?;
                let ir: Value = serde_json::from_str(&ir_text).map_err(|e| format!("WC_REVERSE_IR_PARSE: {}", e))?;
                let map_path = job_dir.join("blocks.map.json");
                let existing = fs::read_to_string(&map_path)
                    .ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok());
                let incoming = params.get("proposals").cloned().unwrap_or(Value::Null);
                let mut outcome = merge_llm_proposals(&ir, existing.as_ref(), &incoming, job_id)?;
                let written = outcome["written"].as_bool().unwrap_or_default();
                if written {
                    let map_val = outcome["map"].clone();
                    let content = serde_json::to_string_pretty(&map_val).map_err(|e| format!("WC_REVERSE_MAP_SERIALIZE: {}", e))?;
                    fs::write(&map_path, content).map_err(|e| format!("WC_REVERSE_MAP_WRITE: {}", e))?;
                    append_ledger_log_line(
                        job_id,
                        &job_dir,
                        &format!(
                            "stage=map status=llm-submitted new={} overwritten={} rejected={}",
                            outcome["stats"]["new"], outcome["stats"]["overwritten"], outcome["stats"]["rejected"]
                        ),
                    );
                }
                if let Some(obj) = outcome.as_object_mut() {
                    obj.remove("map"); // 不把整档塞回对话（token 纪律；磁盘才是事实源）
                }
                if !written {
                    return Err(format!(
                        "WC_REVERSE_NO_VALID_PROPOSALS: 全部提案被拒未写盘\n```json\n{}\n```",
                        outcome
                    ));
                }
                Ok(ToolOutput {
                    success: true,
                    result: format!("```json\n{}\n```", outcome),
                    metadata: json!({ "written": true, "source": outcome["source"], "stats": outcome["stats"] }),
                
                    images: None,})
            }
            "verify" => {
                let report = verify_chain(&job_dir, job_id);
                let ok = report["allOk"].as_bool().unwrap_or(false);
                append_ledger_log_line(
                    job_id,
                    &job_dir,
                    &format!(
                        "stage=verify status={} deterministic verify allOk={}",
                        if ok { "done" } else { "failed" },
                        ok
                    ),
                );
                Ok(ToolOutput {
                    success: ok,
                    result: format!("```json\n{}\n```", report),
                    metadata: json!({ "allOk": ok }),
                
                    images: None,})
            }
            "repair" => {
                // 刀1-1c 修复回流：编辑器「这块反推不对」/ 用户口述问题的单块重问入口。
                // 确定性分工：本动作只保证"喂磁盘事实 + 留痕"——读 IR/Map/Hints、
                // 校验 blockId、复用 analyze_block 的 fragment 通道、LEDGER 记一行维修请求。
                // "重问"由助手完成：按 fragment+proposalContract 只重造这一块的提案，
                // submit_proposals 单块覆写（source=mixed 合并语义已内建），emit_scene regen=true
                // 让权威闸门重裁。绝不重写 IR、不碰画布与数据库。
                let bid = params["blockId"]
                    .as_str()
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| "WC_REVERSE_REPAIR_NO_BLOCK: repair 需要 blockId（命名空间 <viewSlug>#<id>：取自 analyze_block 清单或场景组件 metadata.provenance）".to_string())?;
                let reason = params["reason"]
                    .as_str()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "用户报告该块反推结果不对（未附具体描述）".to_string());
                let ir_text = fs::read_to_string(job_dir.join("site.ir.json")).map_err(|_| {
                    format!(
                        "WC_REVERSE_NO_IR: 作业 {} 还没有 site.ir.json——repair 依赖磁盘 IR，先 emit_scene 让确定性管线产出",
                        job_id
                    )
                })?;
                let ir: Value = serde_json::from_str(&ir_text).map_err(|e| format!("WC_REVERSE_IR_PARSE: {}", e))?;
                let map = fs::read_to_string(job_dir.join("blocks.map.json"))
                    .ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok());
                let hints = fs::read_to_string(job_dir.join("mapping-hints.json"))
                    .ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok());
                let out = repair_fragment(&ir, map.as_ref(), hints.as_ref(), bid, &reason)?;
                append_ledger_log_line(
                    job_id,
                    &job_dir,
                    &format!("stage=map status=repair-requested block={} reason={}", bid, excerpt(&reason, 120)),
                );
                Ok(ToolOutput {
                    success: true,
                    result: format!("```json\n{}\\n```", out),
                    metadata: json!({ "mode": "repair", "blockId": bid, "jobDir": job_dir.to_string_lossy() }),
                
                    images: None,})
            }
            "regression_check" => {
                // M12 · 回归对照：回归采集作业（jobId）vs 基线作业（baselineJobId）的确定性 IR diff。
                // 确定性分工：本动作只做"校验两侧磁盘事实 + 驱动前端 diff 内核 + 留痕"——
                // 产物只写回归作业目录（regression.json / regression.md）；基线作业只追加
                // 一行 LOG 交叉链（上一个任务 ↔ 下一个任务的机制性线索），CURRENT 不动。
                // 漂移的处置（再落库 / repair / 主题微调）永远是用户决策，工具不代做。
                let baseline_id = params["baselineJobId"]
                    .as_str()
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| {
                        "WC_REVERSE_NO_BASELINE: regression_check 需要 baselineJobId（落库时的基线作业 id；不知道有哪些作业先调 job_list）"
                            .to_string()
                    })?;
                let baseline_dir = resolve_job_dir(&self.default_root, baseline_id, params["baselineJobRoot"].as_str())?;
                let regen = params["regen"].as_bool().unwrap_or_default();
                match regression_prep(&job_dir, &baseline_dir, regen)? {
                    RegressionPrep::ShortCircuit => Ok(ToolOutput {
                        success: true,
                        result: format!(
                            "```json\n{}\\n```",
                            json!({
                                "requested": false,
                                "completed": true,
                                "summary": regression_summary(&job_dir),
                                "artifacts": artifact_inventory(&job_dir),
                                "guidance": "盘上已有对照：读 regression.md 汇报漂移（structural→引导 repair 或重走向导；content→编辑器改字段；cosmetic→主题微调）；要用更新的采集重对照，换回归 jobId 或 regen=true"
                            })
                        ),
                        metadata: json!({ "completed": true, "shortCircuitted": true }),
                    
                        images: None,}),
                    RegressionPrep::Run => {
                        let wait_secs = params["waitSecs"].as_u64().unwrap_or(60).clamp(5, 180);
                        let request_id = format!(
                            "req-{}-{}",
                            std::process::id(),
                            chrono::Local::now().timestamp_millis()
                        );
                        append_ledger_log_line(
                            job_id,
                            &job_dir,
                            &format!("stage=verify status=started regression_request {} baseline={}", request_id, baseline_id),
                        );
                        let payload = json!({
                            "requestId": &request_id,
                            "kind": "regression",
                            "jobId": job_id,
                            "jobDir": job_dir.to_string_lossy(),
                            "baselineJobId": baseline_id,
                            "baselineJobDir": baseline_dir.to_string_lossy(),
                            "source": "agent",
                        });
                        self.app
                            .emit("reverse-pipeline-request", &payload)
                            .map_err(|e| format!("WC_REVERSE_EMIT: {}", e))?;
                        let md = job_dir.join("regression.md");
                        let deadline =
                            tokio::time::Instant::now() + std::time::Duration::from_secs(wait_secs);
                        let mut completed = false;
                        while tokio::time::Instant::now() < deadline {
                            if md.is_file() {
                                completed = true;
                                break;
                            }
                            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                        }
                        let summary = regression_summary(&job_dir);
                        if completed {
                            // 交叉链：基线账本 LOG 记一笔"被谁对照过、结论如何"（CURRENT 不动）
                            append_ledger_log_line(
                                baseline_id,
                                &baseline_dir,
                                &format!(
                                    "regression-checked-by={} severity={}",
                                    job_id,
                                    summary["severity"].as_str().unwrap_or("?"),
                                ),
                            );
                        }
                        Ok(ToolOutput {
                            success: completed,
                            result: format!(
                                "```json\n{}\\n```",
                                json!({
                                    "requested": true,
                                    "requestId": request_id,
                                    "completed": completed,
                                    "summary": summary,
                                    "artifacts": artifact_inventory(&job_dir),
                                    "guidance": if completed {
                                        "对照已生成：读 regression.md 向用户汇报漂移与处置建议；再落库/repair 由用户决定（DB WRITE RULE 不变）"
                                    } else {
                                        "前端 diff 内核未在时限内产出 regression.md：确认应用主界面开着后重试（或让用户在向导侧触发）；两侧 IR 已校验存在，重放不重采"
                                    }
                                })
                            ),
                            metadata: json!({ "completed": completed, "requestId": request_id, "baselineJobId": baseline_id }),
                        
                            images: None,})
                    }
                }
            }
            other => Err(format!(
                "WC_REVERSE_UNKNOWN_ACTION: {}（当前支持 job_list/ledger_read/ledger_write/capture_start/capture_status/capture_close/analyze_block/submit_proposals/emit_scene/verify/repair/regression_check）",
                other
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ledger_roundtrip() {
        let cur = LedgerCurrent {
            stage: "capture".into(),
            status: "in_progress".into(),
            next_action: "capture page pricing @1440".into(),
            updated_at: "2026-10-30T20:00:00+08:00".into(),
        };
        let log = vec!["2026-10-30T19:00:00+08:00 stage=capture status=started go".to_string()];
        let text = render_ledger("job-1", &cur, "品牌色待人工确认", &log);
        let (parsed, notes, log2) = parse_ledger(&text);
        assert_eq!(parsed.as_ref().unwrap().stage, "capture");
        assert_eq!(parsed.as_ref().unwrap().next_action, "capture page pricing @1440");
        assert_eq!(notes, "品牌色待人工确认");
        assert_eq!(log2.len(), 1);
        // 重放幂等：再渲染一次内容稳定
        let again = render_ledger("job-1", parsed.as_ref().unwrap(), &notes, &log2);
        assert!(again.contains("- stage: capture"));
    }

    #[test]
    fn parse_ledger_is_lenient() {
        // CURRENT 段之外的字段不误收、坏账本不抛错
        let (cur, _notes, log) = parse_ledger("完全不是账本的东西\n- stage: x\n随便");
        assert!(cur.is_none());
        assert_eq!(log.len(), 0);
        // 空串也不抛
        let (c2, _, _) = parse_ledger("");
        assert!(c2.is_none());
    }

    fn temp_job_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wc-rev-{}-{}-{}",
            tag,
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn verify_chain_reports_every_missing_stage() {
        let dir = temp_job_dir("verify-empty");
        let report = verify_chain(&dir, "j1");
        assert_eq!(report["allOk"], json!(false));
        let checks = report["checks"].as_array().unwrap();
        assert_eq!(checks.len(), 5);
        assert!(checks.iter().all(|c| c["ok"] == json!(false)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn verify_chain_counts_components_and_provenance() {
        let dir = temp_job_dir("verify-full");
        // 一个采集齐备的页面 + 三件套 + 报告，全部指向 j1
        fs::create_dir_all(dir.join("capture/home/1440")).unwrap();
        fs::write(dir.join("capture/home/1440/dom.json"), "{}").unwrap();
        fs::write(dir.join("capture/home/1440/computed.json"), "{}").unwrap();
        fs::write(dir.join("site.ir.json"), json!({"jobId":"j1","pages":[1]}).to_string()).unwrap();
        fs::write(
            dir.join("blocks.map.json"),
            json!({ "proposals": [{ "blockId": "home#n1" }] }).to_string(),
        )
        .unwrap();
        fs::write(
            dir.join("scene.draft.json"),
            json!({
                "metadata": {"reverse": {"jobId": "j1"}},
                "views": [{ "components": [
                    { "id": "a", "metadata": {"provenance": {}}, "children": [
                        { "id": "b", "children": [] }
                    ]}
                ]}]
            })
            .to_string(),
        )
        .unwrap();
        fs::write(dir.join("report.md"), "# report").unwrap();

        let report = verify_chain(&dir, "j1");
        assert_eq!(report["allOk"], json!(true));
        assert_eq!(report["stats"]["components"], json!(2));
        assert_eq!(report["stats"]["componentsWithProvenance"], json!(1));

        // jobId 不一致必须抓出来（防止把别的作业的草稿算到本作业头上）
        let other = verify_chain(&dir, "j2");
        assert_eq!(other["allOk"], json!(false));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ledger_write_at_validates_and_roundtrips() {
        let dir = temp_job_dir("ledger-at");
        // next_action 必填
        assert!(ledger_write_at(&dir, "j1", "capture", "in_progress", "  ", None, None).is_err());
        // 词表外 stage 拒绝
        assert!(ledger_write_at(&dir, "j1", "guess", "in_progress", "x", None, None).is_err());
        let v = ledger_write_at(
            &dir,
            "j1",
            "capture",
            "in_progress",
            "emit_scene",
            Some("决策：balanced"),
            Some("采集完成 1 页"),
        )
        .unwrap();
        assert_eq!(v["stage"], json!("capture"));
        let text = fs::read_to_string(dir.join(LEDGER_FILE)).unwrap();
        let (cur, notes, log) = parse_ledger(&text);
        assert_eq!(cur.unwrap().next_action, "emit_scene");
        assert_eq!(notes, "决策：balanced");
        assert_eq!(log.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn build_resume_report_scans_shapes_shared_with_command() {
        let root = temp_job_dir("report-root");
        let job = root.join(JOB_LAYOUT_REL).join("jA");
        fs::create_dir_all(job.join("capture/home/1440")).unwrap();
        fs::write(job.join("capture/home/1440/dom.json"), "{}").unwrap();
        fs::write(job.join("capture/home/1440/computed.json"), "{}").unwrap();
        // 非作业目录必须被忽略
        fs::create_dir_all(root.join(JOB_LAYOUT_REL).join("notajob")).unwrap();

        let report = build_resume_report(std::slice::from_ref(&root));
        assert_eq!(report["count"], json!(1));
        assert_eq!(report["jobs"][0]["jobId"], json!("jA"));
        assert_eq!(report["jobs"][0]["resume"]["diskStage"], json!("structure"));
        assert_eq!(report["resumeQueue"][0]["jobId"], json!("jA"));
        // 无对照 = 显式 null（不是缺字段，老消费者按 falsy 处理即可）
        assert!(report["jobs"][0]["regression"].is_null());
        assert!(report["resumeQueue"][0]["regression"].is_null());
        let _ = fs::remove_dir_all(&root);
    }

    /// 第二十九轮（M12-B）：回归对照结论上作业审查面——
    /// 回归侧读 regression.json（role=regression），基线侧读 LOG 交叉链（role=baseline），
    /// 两者都要出现在 resumeQueue 行上（向导表格零二次请求）。
    #[test]
    fn job_brief_surfaces_latest_regression_on_both_sides() {
        let root = temp_job_dir("regression-brief");
        let base = root.join(JOB_LAYOUT_REL).join("siteA");
        let reg = root.join(JOB_LAYOUT_REL).join("siteA-reg-20261031");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&reg).unwrap();

        // 基线：账本 LOG 有交叉链（最后一条 = 最新结论）
        let cur = LedgerCurrent {
            stage: "done".into(),
            status: "done".into(),
            next_action: "等待回归守护".into(),
            updated_at: "2026-10-31T09:00:00+08:00".into(),
        };
        let ledger_text = render_ledger(
            "siteA",
            &cur,
            "",
            &[
                "regression-checked-by=siteA-reg-20261030 severity=structural".into(),
                "regression-checked-by=siteA-reg-20261031 severity=same".into(),
            ],
        );
        fs::write(base.join(LEDGER_FILE), ledger_text).unwrap();

        // 回归侧：regression.json 是事实源
        fs::write(
            reg.join("regression.json"),
            r#"{"severity":"structural","baseline":{"jobId":"siteA"},"changes":[1,2,3]}"#,
        )
        .unwrap();

        let base_brief = job_brief("siteA", &base, &root);
        assert_eq!(base_brief["regression"]["role"], json!("baseline"));
        assert_eq!(base_brief["regression"]["checkedBy"], json!("siteA-reg-20261031"));
        assert_eq!(base_brief["regression"]["severity"], json!("same"));

        let reg_brief = job_brief("siteA-reg-20261031", &reg, &root);
        assert_eq!(reg_brief["regression"]["role"], json!("regression"));
        assert_eq!(reg_brief["regression"]["severity"], json!("structural"));
        assert_eq!(reg_brief["regression"]["baselineJobId"], json!("siteA"));
        assert_eq!(reg_brief["regression"]["changeCount"], json!(3));

        // queue 行必须带出（否则向导要为每行发 N 次详情请求）
        let report = build_resume_report(std::slice::from_ref(&root));
        let row = report["resumeQueue"]
            .as_array()
            .unwrap()
            .iter()
            .find(|j| j["jobId"] == json!("siteA"))
            .unwrap();
        assert_eq!(row["regression"]["role"], json!("baseline"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn job_dir_resolution_rules() {
        let default = PathBuf::from("/app/data");
        // 默认根 + 合法 id
        assert_eq!(
            resolve_job_dir(&default, "job-1", None).unwrap(),
            PathBuf::from("/app/data/.webcraft/reverse/job-1")
        );
        // 非法 id 拒绝
        assert!(resolve_job_dir(&default, "../evil", None).is_err());
        assert!(resolve_job_dir(&default, "中文", None).is_err());
        // 显式根走同一套校验（相对路径 / .. / 层级过浅拒绝）
        assert!(resolve_job_dir(&default, "j", Some("/home/dev/proj")).is_ok());
        assert!(resolve_job_dir(&default, "j", Some("rel/path")).is_err());
        assert!(resolve_job_dir(&default, "j", Some("/home/dev/../../etc")).is_err());
    }

    #[test]
    fn inventory_detects_complete_capture_pages_only() {
        let root = std::env::temp_dir().join(format!(
            "wc-reverse-tool-test-{}-{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let job = root.join(JOB_LAYOUT_REL).join("j1");
        // 完整页 home@1440
        let full = job.join("capture").join("home").join("1440");
        fs::create_dir_all(&full).unwrap();
        fs::write(full.join("dom.json"), "{}").unwrap();
        fs::write(full.join("computed.json"), "{}").unwrap();
        // 缺 computed.json 的页不算
        let partial = job.join("capture").join("pricing").join("1440");
        fs::create_dir_all(&partial).unwrap();
        fs::write(partial.join("dom.json"), "{}").unwrap();
        let inv = artifact_inventory(&job);
        assert_eq!(inv["capturedPages"].as_array().unwrap().len(), 1);
        assert_eq!(inv["capturedPages"][0], "home@1440");
        assert_eq!(inv["ledger"], json!(false));
        assert_eq!(inv["siteIr"], json!(false));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn stage_status_domains_are_consistent() {
        // 与 siteIr.ts 的产物文件位命名对齐的 sanity：账本词表不能空、不能含拼写漂移
        assert_eq!(LEDGER_STAGES.len(), 7);
        assert!(LEDGER_STAGES.contains(&"materialize"));
        assert!(LEDGER_STATUSES.contains(&"in_progress"));
    }

    // ───────────────── M4-C 跨会话衔接 ─────────────────

    /// 造一份产物对账视图（形状与 artifact_inventory 输出一致）
    fn inv(pages: usize, site_ir: bool, blocks: bool, draft: bool, report: bool) -> Value {
        json!({
            "jobDir": "/tmp/j",
            "ledger": true,
            "capturedPages": (0..pages).map(|i| format!("p{}@1440", i)).collect::<Vec<String>>(),
            "siteIr": site_ir,
            "blocksMap": blocks,
            "sceneDraft": draft,
            "report": report,
        })
    }

    fn cur(stage: &str, status: &str, next: &str) -> LedgerCurrent {
        LedgerCurrent {
            stage: stage.into(),
            status: status.into(),
            next_action: next.into(),
            updated_at: "2026-10-30T20:00:00+08:00".into(),
        }
    }

    #[test]
    fn pipeline_position_ladder_follows_artifacts() {
        // 空盘 → 从采集起
        let p = pipeline_position(&inv(0, false, false, false, false), None);
        assert_eq!(p["diskStage"], "capture");
        assert_eq!(p["consistency"], "no-ledger");
        // 采了未结构化 → structure，且下一步写明禁止重采（衔接不靠模型自觉）
        let p = pipeline_position(&inv(3, false, false, false, false), None);
        assert_eq!(p["diskStage"], "structure");
        assert!(p["suggestedNextAction"]
            .as_str()
            .unwrap()
            .contains("禁止重采"));
        // 逐段推进的梯子锁：任一段产物缺失都不得跳过
        assert_eq!(
            pipeline_position(&inv(1, true, false, false, false), None)["diskStage"],
            "map"
        );
        assert_eq!(
            pipeline_position(&inv(1, true, true, false, false), None)["diskStage"],
            "materialize"
        );
        assert_eq!(
            pipeline_position(&inv(1, true, true, true, false), None)["diskStage"],
            "verify"
        );
        assert_eq!(
            pipeline_position(&inv(1, true, true, true, true), None)["diskStage"],
            "handoff"
        );
    }

    #[test]
    fn pipeline_position_trusts_disk_over_ledger() {
        // 账本声称 done，磁盘只有采集 → ledger-ahead：以磁盘为准
        let p = pipeline_position(&inv(2, false, false, false, false), Some(&cur("done", "done", "x")));
        assert_eq!(p["consistency"], "ledger-ahead");
        assert_eq!(p["diskStage"], "structure");
        // 账本停在 capture，磁盘已出 site.ir.json → ledger-behind：先补记
        let p = pipeline_position(
            &inv(2, true, false, false, false),
            Some(&cur("capture", "in_progress", "x")),
        );
        assert_eq!(p["consistency"], "ledger-behind");
        assert_eq!(p["diskStage"], "map");
        // 账本与磁盘一致
        let p = pipeline_position(
            &inv(2, true, false, false, false),
            Some(&cur("map", "in_progress", "x")),
        );
        assert_eq!(p["consistency"], "ok");
        // blocked：把阻塞点抬成结构化字段，job_list 可直接呈现"卡在哪"
        let p = pipeline_position(
            &inv(2, false, false, false, false),
            Some(&cur("capture", "blocked", "站点反爬，需要用户提供源码包")),
        );
        assert_eq!(p["blockedOn"], "站点反爬，需要用户提供源码包");
        // 词表外的自述 stage 不误判为一致
        let p = pipeline_position(&inv(2, false, false, false, false), Some(&cur("瞎写的", "in_progress", "x")));
        assert_eq!(p["consistency"], "ledger-unknown-stage");
    }

    // ───────────────── M10-3a 自动化读回（job_digest_for_automation 的纯内核） ─────────────────

    /// 造一份 job_brief 同形视图（多根择善只吃这个形状）
    fn brief(job_root: &str, disk_stage: &str, has_ledger: bool, updated_at: &str) -> Value {
        let cur_opt = if has_ledger {
            json!({"stage": disk_stage, "status": "in_progress", "next_action": format!("接 {}", updated_at), "updated_at": updated_at})
        } else {
            Value::Null
        };
        json!({
            "jobId": "j1",
            "root": job_root,
            "jobDir": format!("{}/.webcraft/reverse/j1", job_root),
            "hasLedger": has_ledger,
            "current": cur_opt,
            "notesExcerpt": "",
            "logTail": [],
            "artifacts": inv(2, false, false, false, false),
            "resume": pipeline_position(&inv(2, false, false, false, false), None),
        })
    }

    #[test]
    fn select_job_digest_picks_furthest_disk_copy() {
        // 同 jobId 在两个根下：磁盘阶段更靠前的那份胜出（structure > capture），
        // 且摘要是扁平的 digest 形状，runner 不用懂 brief 的嵌套结构。
        let mut b_ahead = brief("/rootA", "structure", true, "2026-10-30T10:00:00+08:00");
        b_ahead["resume"]["diskStage"] = json!("structure");
        let b_behind = brief("/rootB", "capture", false, "2026-10-31T10:00:00+08:00");
        let d = select_job_digest(vec![b_behind, b_ahead]).expect("有 brief 必有 digest");
        assert_eq!(d["jobDir"], "/rootA/.webcraft/reverse/j1");
        assert_eq!(d["diskStage"], "structure");
        assert_eq!(d["nextAction"], "接 2026-10-30T10:00:00+08:00");
        // capturedPages 抬平进 digest（resume 前缀列缺页对账要用）
        assert_eq!(d["capturedPages"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn select_job_digest_tie_breaks_on_ledger_freshness() {
        // 同阶段：有账本 > 无账本；都有账本：updated_at 新 > 旧
        let old = brief("/r1", "structure", true, "2026-10-01T00:00:00+08:00");
        let fresh = brief("/r2", "structure", true, "2026-10-31T00:00:00+08:00");
        let noledger = brief("/r3", "structure", false, "");
        let d = select_job_digest(vec![noledger.clone(), old.clone(), fresh]).unwrap();
        assert_eq!(d["jobDir"], "/r2/.webcraft/reverse/j1");
        // 无账本敌不过有账本（同阶段）
        let d2 = select_job_digest(vec![noledger, old]).unwrap();
        assert_eq!(d2["jobDir"], "/r1/.webcraft/reverse/j1");
    }

    #[test]
    fn select_job_digest_empty_is_none() {
        assert!(select_job_digest(Vec::new()).is_none());
    }

    #[test]
    fn scan_jobs_keeps_only_job_like_dirs() {
        let root = std::env::temp_dir().join(format!(
            "wc-reverse-scan-test-{}-{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let base = root.join(JOB_LAYOUT_REL);
        // 有账本的作业
        let b = base.join("zz-job");
        fs::create_dir_all(&b).unwrap();
        fs::write(b.join(LEDGER_FILE), "# x\n").unwrap();
        // 只有采集目录的作业（无账本也认——账本可能因崩溃没写出来）
        let a = base.join("aa-job");
        fs::create_dir_all(a.join("capture")).unwrap();
        // 非作业目录 + 非法 id 目录都要被忽略
        let junk = base.join("misc");
        fs::create_dir_all(&junk).unwrap();
        fs::write(junk.join("readme.txt"), "x").unwrap();
        fs::create_dir_all(base.join("bad id")).unwrap();

        let jobs = scan_jobs_under_root(&root);
        assert_eq!(
            jobs.iter().map(|j| j.0.as_str()).collect::<Vec<_>>(),
            vec!["aa-job", "zz-job"]
        );
        // 根不存在 / 根下无 .webcraft → 空表，不报错
        assert!(scan_jobs_under_root(&root.join("nope")).is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resume_queue_prioritizes_in_flight_work() {
        assert!(resume_priority(Some("in_progress"), true) < resume_priority(Some("blocked"), true));
        assert!(resume_priority(Some("blocked"), true) < resume_priority(None, false));
        assert!(resume_priority(None, false) < resume_priority(Some("failed"), true));
        assert!(resume_priority(Some("failed"), true) < resume_priority(Some("done"), true));
        // excerpt 按字符截断，中文不被切断
        assert_eq!(excerpt("反推作业衔接", 3), "反推作");
        assert_eq!(excerpt("abc", 10), "abc");
    }

    #[test]
    fn stage_rank_orders_the_pipeline() {
        assert!(stage_rank("capture").unwrap() < stage_rank("structure").unwrap());
        assert!(stage_rank("materialize").unwrap() < stage_rank("verify").unwrap());
        assert_eq!(stage_rank("handoff"), Some(5));
        assert_eq!(stage_rank("done"), Some(6));
        assert_eq!(stage_rank("nonsense"), None);
    }

    // ───────── Stage 3 映射内核（第二十一轮） ─────────

    fn ir_fixture() -> Value {
        json!({
            "version": 1, "jobId": "j1",
            "pages": [{
                "viewSlug": "home",
                "root": { "id": "root", "role": "section", "tag": "body",
                    "provenance": {"sourcePageUrl":"https://e.com/","sourceSelector":"body","sourceRect":{"x":0,"y":0,"width":1440,"height":900}},
                    "content": [], "children": [
                        { "id": "n1", "role": "hero", "tag": "section",
                          "provenance": {"sourcePageUrl":"https://e.com/","sourceSelector":".hero","sourceRect":{"x":0,"y":0,"width":1440,"height":400}},
                          "content": [{"kind":"text","text":"标题"},{"kind":"link","text":"开始","href":"/p"}],
                          "children": [], "roleSignals": ["hint=hero"] },
                        { "id": "n2", "role": "faq", "tag": "div",
                          "provenance": {"sourcePageUrl":"https://e.com/","sourceSelector":".faq","sourceRect":{"x":0,"y":400,"width":1440,"height":300}},
                          "content": [], "children": [],
                          "items": [{"selector":".q1","content":[{"kind":"text","text":"问题一"}],
                                     "blocks": [{"id":"n2b","role":"text","tag":"p",
                                                 "provenance":{"sourcePageUrl":"https://e.com/","sourceSelector":".q1 p","sourceRect":{"x":0,"y":0,"width":10,"height":10}},
                                                 "content": [], "children": []}]}],
                          "repeatOf": {"count": 3, "fingerprint": "fp"} }
                    ] }
            }]
        })
    }

    #[test]
    fn worklist_lists_blocks_with_coverage_and_pagination() {
        // 无提案档：全部 uncovered；页根 root 不进清单（与 mapIrPageToProposals 起点一致）
        let wl = mapping_worklist(&ir_fixture(), None, 0, 50);
        assert_eq!(wl["total"], json!(3));
        assert_eq!(wl["coverage"]["uncovered"], json!(3));
        let ids: Vec<&str> = wl["rows"].as_array().unwrap().iter().map(|r| r["blockId"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["home#n1", "home#n2", "home#n2b"]);
        // 有提案档（老档无 source → 按 rules）：覆盖态 + 低置信标记
        let map = json!({ "proposals": [
            { "blockId": "home#n1", "componentType": "text", "confidence": 0.9, "reason": "rule:hero→text" },
            { "blockId": "home#n2", "componentType": "container", "confidence": 0.3, "reason": "unknown-role: 兜底" }
        ]});
        let wl2 = mapping_worklist(&ir_fixture(), Some(&map), 0, 50);
        assert_eq!(wl2["coverage"]["covered"], json!(2));
        assert_eq!(wl2["mapSource"], json!("rules"));
        let rows = wl2["rows"].as_array().unwrap();
        assert_eq!(rows[0]["covered"], json!(true));
        assert_eq!(rows[0]["coveredBy"], json!("rules"));
        assert_eq!(rows[1]["lowConfidence"], json!(true));
        assert_eq!(rows[2]["covered"], json!(false));
        // 分页切片确定性
        let paged = mapping_worklist(&ir_fixture(), None, 1, 1);
        assert_eq!(paged["returned"], json!(1));
        assert_eq!(paged["rows"][0]["blockId"], json!("home#n2"));
    }

    #[test]
    fn block_fragment_truncates_samples_and_rejects_unknown_ids() {
        let ir = ir_fixture();
        let frag = block_fragment(&ir, None, None, "home#n2").unwrap();
        assert_eq!(frag["mode"], json!("fragment"));
        assert_eq!(frag["role"], json!("faq"));
        assert_eq!(frag["itemsCount"], json!(1));
        assert_eq!(frag["itemsSample"][0]["texts"][0], json!("问题一"));
        assert_eq!(frag["itemsSample"][0]["residualBlocks"], json!(1));
        assert!(frag["proposalContract"]["rules"].as_array().unwrap().len() >= 4);
        // 残件 n2b 可作为独立块取片段（修复回路的最小粒度）
        assert!(block_fragment(&ir, None, None, "home#n2b").is_ok());
        // 页根与不存在 id 都要明确拒绝（不静默给个"差不多"的块）
        assert!(block_fragment(&ir, None, None, "home#root").unwrap_err().starts_with("WC_REVERSE_BLOCK_NOT_FOUND"));
        assert!(block_fragment(&ir, None, None, "home#zzz").unwrap_err().starts_with("WC_REVERSE_BLOCK_NOT_FOUND"));
    }

    #[test]
    fn repair_fragment_reuses_channel_and_marks_single_block_scope() {
        let ir = ir_fixture();
        let existing = json!({ "proposals": [
            { "blockId": "home#n2", "componentType": "container", "config": {}, "confidence": 0.4, "reason": "unknown-role: 兜底" }
        ], "source": "mixed" });
        let frag = repair_fragment(&ir, Some(&existing), None, "home#n2", "FAQ 应该是折叠面板不是一个框").unwrap();
        // mode 翻转 + 原因与上一版提案随行（currentProposal = 用户否掉的那版）
        assert_eq_frag(&frag);
        // 未知块同样明确拒绝（repair 不猜块）
        assert!(repair_fragment(&ir, None, None, "home#ghost", "x").unwrap_err().starts_with("WC_REVERSE_BLOCK_NOT_FOUND"));
    }

    fn assert_eq_frag(frag: &Value) {
        assert_eq!(frag["mode"], json!("repair"));
        assert_eq!(frag["blockId"], json!("home#n2"));
        assert_eq!(frag["repairReason"], json!("FAQ 应该是折叠面板不是一个框"));
        assert_eq!(frag["covered"], json!(true));
        assert_eq!(frag["currentProposal"]["componentType"], json!("container"));
        assert!(frag["repairContract"]["steps"].as_array().unwrap().len() >= 3);
        assert!(frag["proposalContract"]["rules"].as_array().unwrap().len() >= 4);
    }

    #[test]
    fn merge_llm_proposals_rejects_bad_items_and_merges_good_ones() {
        let ir = ir_fixture();
        let existing = json!({ "proposals": [
            { "blockId": "home#n1", "componentType": "container", "config": {}, "confidence": 0.5, "unresolved": [] }
        ], "source": "rules" });
        let incoming = json!([
            { "blockId": "home#n1", "componentType": "accordion", "config": {"items": []}, "confidence": 1.7, "unresolved": ["x"] }, // 覆盖 + clamp
            { "blockId": "home#ghost", "componentType": "text", "config": {} },                                                    // 未知块
            { "blockId": "home#n2", "componentType": "bad type!", "config": {} },                                                  // 非法字符
            { "blockId": "home#n2b", "componentType": "text", "config": "nope" },                                                  // config 非对象
            { "blockId": "home#n1", "componentType": "text", "config": {} },                                                       // 同批重复
            { "blockId": "home#n2", "componentType": "list", "config": {"items": []} }                                             // 新增
        ]);
        let out = merge_llm_proposals(&ir, Some(&existing), &incoming, "j1").unwrap();
        assert_eq!(out["written"], json!(true));
        assert_eq!(out["stats"]["new"], json!(1));
        assert_eq!(out["stats"]["overwritten"], json!(1));
        assert_eq!(out["stats"]["rejected"], json!(4));
        assert_eq!(out["source"], json!("mixed"));
        let props = out["map"]["proposals"].as_array().unwrap();
        assert_eq!(props.len(), 2);
        assert_eq!(props[0]["blockId"], json!("home#n1"));
        assert_eq!(props[0]["componentType"], json!("accordion"));
        assert_eq!(props[0]["confidence"], json!(1.0)); // clamp
        assert_eq!(props[1]["blockId"], json!("home#n2")); // 追加在尾
        // 续提交：source 标注保持不翻烙饼（mixed 仍是 mixed，不回 rules）
        let out2 = merge_llm_proposals(&ir, Some(&out["map"]), &json!([
            { "blockId": "home#n2b", "componentType": "text", "config": {} }
        ]), "j1").unwrap();
        assert_eq!(out2["source"], json!("mixed"));
        // JSON 字符串形态同权接入（模型常把数组 stringify）
        let out3 = merge_llm_proposals(&ir, None, &json!("[{\"blockId\":\"home#n1\",\"componentType\":\"text\",\"config\":{}}]"), "j1").unwrap();
        assert_eq!(out3["stats"]["new"], json!(1));
        assert_eq!(out3["source"], json!("mixed")); // 无既有档 → 首份含 LLM 的图注 mixed
    }

    #[test]
    fn merge_llm_proposals_fails_loudly_on_empty_oversized_and_all_rejected() {
        let ir = ir_fixture();
        // 空批 / 超批：明确错误码（不静默产"什么都不改"的成功）
        assert!(merge_llm_proposals(&ir, None, &json!([]), "j1")
            .unwrap_err()
            .starts_with("WC_REVERSE_EMPTY_PROPOSALS"));
        let big: Vec<Value> = (0..201)
            .map(|i| json!({ "blockId": format!("home#n{}", i), "componentType": "text", "config": {} }))
            .collect();
        assert!(merge_llm_proposals(&ir, None, &json!(big), "j1")
            .unwrap_err()
            .starts_with("WC_REVERSE_BATCH_TOO_LARGE"));
        // 全拒：written=false 且不带 map（绝不写盘），rejected 逐条给原因
        let out = merge_llm_proposals(&ir, None, &json!([
            { "blockId": "home#ghost", "componentType": "text", "config": {} }
        ]), "j1")
        .unwrap();
        assert_eq!(out["written"], json!(false));
        assert!(out.get("map").is_none() || out["map"].is_null());
        assert_eq!(out["rejected"][0]["error"].as_str().unwrap().starts_with("unknown-block"), true);
        // 缺 confidence → 0.5 缺省（闸门前的宽容，越界性由闸门负责）
        let ok = merge_llm_proposals(&ir, None, &json!([
            { "blockId": "home#n1", "componentType": "text", "config": {} }
        ]), "j1")
        .unwrap();
        assert_eq!(ok["map"]["proposals"][0]["confidence"], json!(0.5));
        assert_eq!(ok["map"]["jobId"], json!("j1"));
    }

    #[test]
    fn regression_prep_reports_the_missing_side_then_short_circuits() {
        let root = temp_job_dir("regression-prep");
        let cur = root.join(JOB_LAYOUT_REL).join("j1-reg-20261031");
        let base = root.join(JOB_LAYOUT_REL).join("j1");
        fs::create_dir_all(&cur).unwrap();
        fs::create_dir_all(&base).unwrap();
        // 两侧都缺 → 先报基线（基线缺 = 坐标错，先修它才有意义）
        assert!(regression_prep(&cur, &base, false)
            .unwrap_err()
            .starts_with("WC_REVERSE_NO_IR"));
        assert!(regression_prep(&cur, &base, false)
            .unwrap_err()
            .contains("基线作业"));
        fs::write(base.join("site.ir.json"), "{}").unwrap();
        // 基线齐、回归缺 → 明确报回归侧并给出"先采再比"的路径
        let e2 = regression_prep(&cur, &base, false).unwrap_err();
        assert!(e2.contains("回归作业"), "实际: {}", e2);
        fs::write(cur.join("site.ir.json"), "{}").unwrap();
        assert_eq!(regression_prep(&cur, &base, false).unwrap(), RegressionPrep::Run);
        // 盘上已有对照 → 短路；regen=true 是显式重放例外
        fs::write(cur.join("regression.md"), "# 回归对照报告").unwrap();
        assert_eq!(
            regression_prep(&cur, &base, false).unwrap(),
            RegressionPrep::ShortCircuit
        );
        assert_eq!(regression_prep(&cur, &base, true).unwrap(), RegressionPrep::Run);
        // 摘要：regression.json 齐时给出 severity/stats，坏文件不装懂
        fs::write(
            cur.join("regression.json"),
            r#"{"severity":"structural","stats":{"pagesAdded":1},"changes":[1,2]}"#,
        )
        .unwrap();
        let s = regression_summary(&cur);
        assert_eq!(s["severity"], json!("structural"));
        assert_eq!(s["changeCount"], json!(2));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn sanitize_proposal_carries_event_bindings_without_translating() {
        // 刀 D · 通道收口锁：submit_proposals 落盘必须原样携带 eventBindings ——
        // schema 教模型带交互，sanitize 丢键 = 前端闸门永远等不到货（通道空转）。
        let ids: HashSet<String> = ["home#n1".to_string(), "home#n2".to_string()].into_iter().collect();
        let mut seen = HashSet::new();
        // ① 数组原样透传：键值逐字不改（裁决与转译的权威 = 前端闸门，本层复刻词汇 = 第二事实源，禁）
        let eb = json!([
            { "sourceEvent": "onClick", "targetAction": "show", "targetBlockId": "home#n2" },
            { "sourceEvent": "onMouseEnter", "targetAction": "setData", "targetBlockId": "n2",
              "params": { "property": "content", "value": "hi" }, "enabled": true }
        ]);
        let p = sanitize_proposal(
            &json!({ "blockId": "home#n1", "componentType": "text", "config": {}, "confidence": 0.8, "eventBindings": eb }),
            &ids, &mut seen,
        ).unwrap();
        assert_eq!(p["eventBindings"], eb);
        // ② 没带 ⇒ 不造键（老 blocks.map 形状零扰动，SITE_IR_VERSION 不动的前提）
        seen.clear();
        let plain = sanitize_proposal(
            &json!({ "blockId": "home#n1", "componentType": "text", "config": {} }), &ids, &mut seen,
        ).unwrap();
        assert!(plain.get("eventBindings").is_none());
        // ③ 非数组也原样带过：诚实点名归前端闸门（event-bindings-not-array），本层静默丢键 = 装没看见
        seen.clear();
        let weird = sanitize_proposal(
            &json!({ "blockId": "home#n1", "componentType": "text", "config": {}, "eventBindings": "onClick->hide" }),
            &ids, &mut seen,
        ).unwrap();
        assert_eq!(weird["eventBindings"], json!("onClick->hide"));
        // ④ 防爆量：>20 条截断并在 unresolved 点名（截的是量、留的是账，绝不静默）
        let many: Vec<Value> = (0..25)
            .map(|i| json!({ "sourceEvent": "onClick", "targetAction": "show", "targetBlockId": format!("n{}", i) }))
            .collect();
        seen.clear();
        let cut = sanitize_proposal(
            &json!({ "blockId": "home#n1", "componentType": "text", "config": {}, "eventBindings": many }),
            &ids, &mut seen,
        ).unwrap();
        assert_eq!(cut["eventBindings"].as_array().unwrap().len(), 20);
        assert!(cut["unresolved"]
            .as_array()
            .unwrap()
            .iter()
            .any(|u| u.as_str().unwrap_or_default().starts_with("event-bindings-truncated")));
    }
}
