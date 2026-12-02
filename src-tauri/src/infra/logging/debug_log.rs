//! Shared `debug.log` sink.
//!
//! `debug.log` is a plain-text, session-scoped diagnostics file that is
//! **independent of the `tracing` pipeline** (which writes `webcraft.log`).
//! It is truncated at every startup and is the file users are asked to attach
//! when reporting a bug, so it must stay readable and self-contained.
//!
//! Historically only `lib.rs` could write to it (bootstrap / webview / panic
//! diagnostics) because the resolved paths lived in a local variable. This
//! module lifts the paths into a process-global registry so any layer
//! (services, commands, and the frontend via an IPC command) can append to the
//! same file, which is what makes an end-to-end trace of a multi-step,
//! frontend-driven workflow — such as the Remote Desktop setup guide — possible.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};

/// Maximum size of debug.log before it gets truncated in-place.
/// 5 MB is enough for a full session of diagnostics without bloating disk.
pub const DEBUG_LOG_MAX_SIZE: u64 = 5 * 1024 * 1024;

/// Hard cap for a single detail payload. Remote command output can be
/// arbitrarily large; truncating per-entry keeps one noisy command from
/// evicting the rest of the session via the 5 MB rotation.
const MAX_DETAIL_LEN: usize = 8192;

pub type DebugLogPaths = Arc<Vec<PathBuf>>;

static PATHS: OnceLock<DebugLogPaths> = OnceLock::new();
static SEQ: AtomicU64 = AtomicU64::new(0);

/// Register the resolved debug.log locations for process-global writes.
/// Called once from `run()`; later calls are ignored.
pub fn init_paths(paths: DebugLogPaths) {
    let _ = PATHS.set(paths);
}

/// Append a line to a single debug log file.
/// Best-effort: ignores errors so it never breaks startup.
/// If the file exceeds `DEBUG_LOG_MAX_SIZE`, it is truncated to empty
/// before writing, preventing unbounded growth during a single session.
pub fn write_line(path: &Path, message: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    // Check file size; truncate if it has grown too large.
    if let Ok(metadata) = std::fs::metadata(path) {
        if metadata.len() >= DEBUG_LOG_MAX_SIZE {
            let _ = std::fs::OpenOptions::new()
                .write(true)
                .truncate(true)
                .open(path);
        }
    }

    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    writeln!(file, "[{}] {}", timestamp, message)?;
    Ok(())
}

/// Append to every registered location of an explicit path set.
pub fn write_to(paths: &DebugLogPaths, message: &str) {
    for path in paths.iter() {
        let _ = write_line(path, message);
    }
}

/// Append to the process-global debug.log locations.
/// No-op (apart from stderr in debug builds) before `init_paths` has run.
pub fn write(message: &str) {
    match PATHS.get() {
        Some(paths) => write_to(paths, message),
        None => {
            #[cfg(debug_assertions)]
            eprintln!("[debug_log:uninitialized] {message}");
        }
    }
}

/// Monotonic, process-wide sequence number.
///
/// Frontend and backend entries interleave in a single file and the second-
/// resolution prefix of `write_line` cannot order them. The sequence number
/// gives an unambiguous total order for reconstructing a run.
pub fn next_seq() -> u64 {
    SEQ.fetch_add(1, Ordering::Relaxed)
}

/// Wall-clock time with millisecond precision, for correlating an entry with
/// what the user saw on screen.
fn now_hms_millis() -> String {
    chrono::Local::now().format("%H:%M:%S%.3f").to_string()
}

/// Collapse newlines/tabs so one logical entry stays on one physical line.
/// Multi-line shell scripts and remote command output would otherwise break
/// line-oriented tooling (`grep`, `tail -f`) used to read this file.
pub fn one_line(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out
}

/// Truncate an over-long payload, keeping the length visible so a reader can
/// tell the difference between "empty output" and "output elided".
///
/// `max` is counted in `char`s, never bytes: remote output is frequently
/// non-ASCII and byte slicing would panic on a multi-byte boundary.
pub fn clamp(value: &str, max: usize) -> String {
    let total = value.chars().count();
    if total <= max {
        return value.to_string();
    }
    let head: String = value.chars().take(max).collect();
    format!("{head}…<truncated, total {total} chars>")
}

/// Replace every occurrence of a secret with a fixed mask.
///
/// The setup guide moves SSH and VNC passwords through commands and PTY
/// buffers. Those strings must never reach disk: debug.log is explicitly
/// meant to be shared with support.
pub fn redact(value: &str, secrets: &[&str]) -> String {
    let mut out = value.to_string();
    for secret in secrets {
        if secret.len() < 3 {
            // Too short to match reliably; masking it would mangle unrelated text.
            continue;
        }
        if out.contains(secret) {
            out = out.replace(secret, "***REDACTED***");
        }
    }
    out
}

/// Describe a secret without revealing it (presence + length only).
pub fn secret_shape(secret: Option<&str>) -> String {
    match secret {
        Some(s) if !s.is_empty() => format!("set(len={})", s.chars().count()),
        Some(_) => "empty".to_string(),
        None => "none".to_string(),
    }
}

/// One structured entry in the shared trace format.
///
/// Format (after the `[unix_secs]` prefix added by `write_line`):
/// `[scope] #000123 12:34:56.789 LEVEL src=be run=<id> phase=<p> evt=<e> | <detail>`
///
/// Fixed-width sequence and level keep columns aligned, and every field is a
/// `key=value` token so entries can be filtered with plain `grep`.
pub fn structured(
    scope: &str,
    level: &str,
    source: &str,
    run_id: &str,
    phase: &str,
    event: &str,
    detail: &str,
) -> String {
    let line = format_entry(
        scope,
        next_seq(),
        &now_hms_millis(),
        level,
        source,
        run_id,
        phase,
        event,
        detail,
    );
    write(&line);
    line
}

/// Pure formatter behind [`structured`], split out so the on-disk shape of an
/// entry is covered by tests instead of only by inspection.
#[allow(clippy::too_many_arguments)]
fn format_entry(
    scope: &str,
    seq: u64,
    time: &str,
    level: &str,
    source: &str,
    run_id: &str,
    phase: &str,
    event: &str,
    detail: &str,
) -> String {
    format!(
        "[{scope}] #{seq:06} {time} {level:<5} src={source} run={run} phase={phase} evt={event} | {detail}",
        run = if run_id.is_empty() { "-" } else { run_id },
        phase = if phase.is_empty() { "-" } else { phase },
        detail = one_line(&clamp(detail, MAX_DETAIL_LEN)),
    )
}

// ===== Terminal transport diagnostics trace =====

/// Scope tag for the Terminal diagnostics trace (PTY spawn, ConPTY handshake,
/// native SSH transport, output coalescing).
pub const TERM_SCOPE: &str = "term";

/// Backend-side entry of the Terminal diagnostics trace.
pub fn term(level: &str, phase: &str, event: &str, detail: &str) {
    structured(TERM_SCOPE, level, "be", "-", phase, event, detail);
}

/// Frontend-side entry of the Terminal diagnostics trace
/// (bridged through the `append_terminal_log` command).
pub fn term_frontend(level: &str, phase: &str, event: &str, detail: &str) {
    structured(TERM_SCOPE, level, "fe", "-", phase, event, detail);
}

/// Scope tag for webview-level diagnostics (uncaught errors, unhandled
/// rejections, CSP violations) bridged from the frontend.
pub const WEBVIEW_SCOPE: &str = "webview";

/// Frontend-side entry of the webview diagnostics trace.
pub fn webview_frontend(level: &str, phase: &str, detail: &str) {
    structured(WEBVIEW_SCOPE, level, "fe", "-", phase, "log", detail);
}

// ===== Env Ops (环境检测 & AI 修复) trace =====

/// Scope tag for the environment detection & AI fix trace.
pub const ENV_OPS_SCOPE: &str = "env-ops";

/// Backend-side entry of the env-ops trace.
pub fn env_ops(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    structured(ENV_OPS_SCOPE, level, "be", run_id, phase, event, detail);
}

/// Frontend-side entry of the env-ops trace.
pub fn env_ops_frontend(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    structured(ENV_OPS_SCOPE, level, "fe", run_id, phase, event, detail);
}

// ===== AI 执行流（通用 agent 引擎全链路）trace =====

/// 刀 99 · scope 标签：**所有** AI 助手/工作台运行都归流到这里（李先生口径：
/// 「把 AI 的执行流程、过程统一输出到日志，出问题通过日志反馈去修复」）。
/// 与 env-ops 的分工：env-fix/ops 那三路保原 scope 不动（既有 grep 习惯与文档不破坏），
/// 其余 agent 走本 scope —— 一条 `grep '\[ai-exec\]'` 看全任意一次运行的完整故事。
pub const AI_EXEC_SCOPE: &str = "ai-exec";

/// 刀 106（李先生点名：「日志要输出到目录里，到时候看一看」）：AI 执行流的**跨启动**留痕。
/// `debug.log` 是会话口径 —— 每次启动清零（lib.rs 截断），跑完 AI 再重启对账就没了。
/// 本文件对照探针文件的成功模式：**只追加、重启不清**；2MB 上限，打满换 `.old`（自愈式，
/// 永不停写）。目录跟着注册路径走：项目 `logs/` 与 AppData 各一份，和 debug.log 同盘同侪。
pub const AI_EXEC_LOG_FILE: &str = "ai-exec.log";
const AI_EXEC_LOG_MAX_SIZE: u64 = 2 * 1024 * 1024;

/// 从 debug.log 路径派生同目录文件（纯函数 = 可单测）。无父目录时退回裸文件名。
pub fn sibling_log_path(debug_log: &Path, file: &str) -> PathBuf {
    debug_log
        .parent()
        .map(|dir| dir.join(file))
        .unwrap_or_else(|| PathBuf::from(file))
}

/// 纯判据：打满换档（>=，与探针口径一致）。
fn should_rotate_ai_exec(current_len: u64) -> bool {
    current_len >= AI_EXEC_LOG_MAX_SIZE
}

/// 本进程首笔前写一行会话标头（每次启动各留一段，供跨启动对账切段）。
static AI_EXEC_BANNER_DONE: AtomicBool = AtomicBool::new(false);

fn append_ai_exec_trace(line: &str) {
    let is_first = !AI_EXEC_BANNER_DONE.swap(true, Ordering::SeqCst);
    let Some(registry) = PATHS.get() else { return };
    for path in registry.iter() {
        let target = sibling_log_path(&path, AI_EXEC_LOG_FILE);
        // 换档自愈：打满先整份换 .old，新文件从标头重写
        if std::fs::metadata(&target).map(|m| should_rotate_ai_exec(m.len())).unwrap_or(false) {
            let old = sibling_log_path(&path, &format!("{AI_EXEC_LOG_FILE}.old"));
            let _ = std::fs::rename(&target, &old);
        }
        let mut contents = String::new();
        if is_first {
            contents.push_str(&format!(
                "=== [{}] ai-exec 留痕开始（追加制 · 跨启动存活）===\n",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or_default()
            ));
        }
        contents.push_str(line);
        contents.push('\n');
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(&target)
            .and_then(|mut f| f.write_all(contents.as_bytes()));
    }
}

/// Backend-side entry of the generic AI agent execution trace.
pub fn ai_exec(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    let line = structured(AI_EXEC_SCOPE, level, "be", run_id, phase, event, detail);
    append_ai_exec_trace(&line);
}

/// Frontend-side entry (kickoff click / probe / 落库 / 出码 —— 工作台的人手动作)。
pub fn ai_exec_frontend(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    let line = structured(AI_EXEC_SCOPE, level, "fe", run_id, phase, event, detail);
    append_ai_exec_trace(&line);
}

// ===== Deploy (站点部署) trace =====

/// Scope tag for the site deployment trace.
pub const DEPLOY_SCOPE: &str = "deploy";

/// Backend-side entry of the deployment trace.
pub fn deploy(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    structured(DEPLOY_SCOPE, level, "be", run_id, phase, event, detail);
}

/// Frontend-side entry of the deployment trace.
pub fn deploy_frontend(level: &str, run_id: &str, phase: &str, event: &str, detail: &str) {
    structured(DEPLOY_SCOPE, level, "fe", run_id, phase, event, detail);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_line_escapes_control_characters() {
        assert_eq!(one_line("a\nb\tc\rd"), "a\\nb\\tc\\rd");
    }

    /// 刀 99：ai-exec 落盘形状锁 —— 换行折成字面 \\n、run/phase/evt 槽位齐、scope 前缀固定。
    /// 这条锁的是"排查者能不能一条 grep 读懂一次运行"，改格式必须先过这里。
    #[test]
    fn ai_exec_entry_shape_carries_run_phase_event_on_one_line() {
        let line = format_entry(
            AI_EXEC_SCOPE,
            7,
            "12:00:00.000",
            "ERROR",
            "be",
            "run-42",
            "model_fallback",
            "primary_dead",
            "model=gpt-x\terr=403 quota\n第二行会被折进来",
        );
        assert!(line.starts_with("[ai-exec] #000007 12:00:00.000 ERROR src=be run=run-42 phase=model_fallback evt=primary_dead | "));
        assert!(!line.contains('\n'), "日志行必须物理单行，否则 grep/tail 会割裂一次运行");
        assert!(line.contains("\\n第二行"));
        assert!(!line.contains("run=-"), "带 run_id 的条目不许把槽位写成占位符");
    }

    #[test]
    fn redact_masks_secret_occurrences() {
        let masked = redact("printf 'hunter2' | vncpasswd -f", &["hunter2"]);
        assert!(!masked.contains("hunter2"));
        assert!(masked.contains("***REDACTED***"));
    }

    #[test]
    fn redact_ignores_too_short_secrets() {
        // A 2-char secret would match everywhere and destroy the log's meaning.
        let masked = redact("ls -la /var", &["la"]);
        assert_eq!(masked, "ls -la /var");
    }

    #[test]
    fn secret_shape_never_leaks_the_value() {
        let shape = secret_shape(Some("hunter2"));
        assert_eq!(shape, "set(len=7)");
        assert!(!shape.contains("hunter2"));
    }

    #[test]
    fn clamp_marks_truncation_and_keeps_total_length() {
        let long = "x".repeat(MAX_DETAIL_LEN + 10);
        let clamped = clamp(&long, MAX_DETAIL_LEN);
        assert!(clamped.contains("truncated"));
        assert!(clamped.contains(&(MAX_DETAIL_LEN + 10).to_string()));
    }

    #[test]
    fn sibling_log_path_keeps_the_same_directory() {
        // 刀 106：ai-exec.log 必须落在 debug.log 的同目录（项目 logs/ 与 AppData 各一份）
        assert_eq!(
            sibling_log_path(Path::new("/proj/logs/debug.log"), "ai-exec.log"),
            PathBuf::from("/proj/logs/ai-exec.log")
        );
        assert_eq!(
            sibling_log_path(Path::new("debug.log"), "ai-exec.log"),
            PathBuf::from("ai-exec.log"),
            "无父目录退回裸名，不许 panic"
        );
    }

    #[test]
    fn ai_exec_rotates_at_cap_and_never_stops_writing() {
        assert!(!should_rotate_ai_exec(AI_EXEC_LOG_MAX_SIZE - 1));
        assert!(should_rotate_ai_exec(AI_EXEC_LOG_MAX_SIZE));
    }

    #[test]
    fn clamp_leaves_short_payloads_untouched() {
        assert_eq!(clamp("short", MAX_DETAIL_LEN), "short");
    }

    #[test]
    fn clamp_never_splits_a_multibyte_char() {
        // Remote output is routinely non-ASCII; byte slicing would panic here.
        let value = "中文输出内容";
        let clamped = clamp(value, 2);
        assert!(clamped.starts_with("中文"));
        assert!(clamped.contains("total 6 chars"));
    }

    #[test]
    fn seq_is_monotonic() {
        let a = next_seq();
        let b = next_seq();
        assert!(b > a);
    }

    #[test]
    fn entry_is_one_greppable_line() {
        let line = format_entry(
            TERM_SCOPE,
            42,
            "12:34:56.789",
            "INFO",
            "be",
            "rd-host-1",
            "probe",
            "probe.output",
            "line1\nline2",
        );
        assert_eq!(
            line,
            "[term] #000042 12:34:56.789 INFO  src=be run=rd-host-1 phase=probe evt=probe.output | line1\\nline2"
        );
        // A multi-line detail must never become multiple physical lines, or
        // `grep`/`tail -f` on debug.log would split one event into fragments.
        assert!(!line.contains('\n'));
    }

    #[test]
    fn entry_falls_back_to_dash_for_missing_context() {
        let line = format_entry(TERM_SCOPE, 0, "00:00:00.000", "WARN", "fe", "", "", "boot", "x");
        assert!(line.contains("run=- phase=- evt=boot"));
    }

    #[test]
    fn deploy_scope_is_greppable_and_distinct() {
        let line = format_entry(
            DEPLOY_SCOPE,
            7,
            "12:34:56.789",
            "INFO",
            "be",
            "dep-1",
            STEP_UPLOAD_LABEL,
            "upload_failed",
            "dir=/srv/x error=路径不存在",
        );
        // 部署链路要能靠 scope 单独 grep 出来，且与 env-ops 区分开
        assert!(line.starts_with("[deploy] #000007 "));
        assert!(line.contains("run=dep-1"));
        assert!(line.contains("phase=upload"));
        assert!(line.contains("evt=upload_failed"));
        assert!(!line.contains('\n'));
    }

    #[test]
    fn deploy_secrets_are_redacted_before_written() {
        // 部署命令里带明文口令；debug.log 是要拿给别人排查的，绝不能落盘明文
        let cmd = "PGPASSWORD='ad42ada5683148fe' psql -w -h 127.0.0.1 -U postgres";
        let masked = redact(cmd, &["ad42ada5683148fe"]);
        assert!(!masked.contains("ad42ada5683148fe"));
        assert!(masked.contains("***REDACTED***"));
        // 掩码不能把命令本身搞没了，否则日志失去排查价值
        assert!(masked.contains("psql -w -h 127.0.0.1 -U postgres"));
    }

    /// 与 `deploy_service::STEP_UPLOAD` 一致，仅用于断言输出形态。
    const STEP_UPLOAD_LABEL: &str = "upload";

    // ===== 刀 100 · AI 执行流细化词表锁 =====

    /// 源码级锁（先例：kickoffBrief STUDIO_SURFACES 扫描）：测试对象是 .rs 源文件本身。
    /// 这些事件名就是李先生统一自测时要 grep 的通道口径 —— 谁把打点删了/改名了，
    /// 锁先红，账不能悄悄断。（刻意不抽 event-name 常量表：那是为测试重构生产码。）
    fn read_engine_source(rel: &str) -> String {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(rel);
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("读不到 {}（文件被移动？先对上路径再谈锁）: {}", path.display(), e))
    }

    #[test]
    fn ai_exec_stream_vocabulary_covers_quota_switch_and_chat_out() {
        let retry = read_engine_source("src/plugins/ai_agent/engine/retry.rs");
        for evt in [
            "not_eligible", "quota_exhausted", "primary_dead", "chain_skip_same_name",
            "chain_empty", "chain_ready", "params_adjust", "try", "switched",
            "candidate_retry", "candidate_dead", "chain_exhausted", "health_mark", "model_retry",
        ] {
            assert!(retry.contains(&format!("\"{}\"", evt)), "retry.rs 缺换模决策树事件 {}（日志断链）", evt);
        }
        let llm = read_engine_source("src/plugins/ai_agent/engine/run/llm_call.rs");
        for evt in [
            "chat_out", "provider_error", "provider_error_after_compression",
            "fallback_result", "truncate_exhausted",
        ] {
            assert!(llm.contains(&format!("\"{}\"", evt)), "llm_call.rs 缺聊天合流/恢复事件 {}（提示了什么将无从对账）", evt);
        }
        // scope 归流：命令层运行账不许再硬编码回 env-ops 一路
        let cmd = read_engine_source("src/interface/commands/agent/run.rs");
        assert!(cmd.contains("is_env_ops_agent"), "命令层运行账必须走共用判据分 scope");
        assert!(cmd.contains("chain_assembled") && cmd.contains("rotation_no_healthy"),
            "接班名册装配账与轮转失败账不许删 —— 「配了链怎么没换」全靠这两行回答");
    }

    #[test]
    fn env_ops_identity_predicate_is_the_single_source() {
        // 三路保原 scope 的名单若被改动，必须同时过这条锁与 util 里的同族锁
        assert!(crate::plugins::ai_agent::engine::is_env_ops_agent("env-fix-assistant"));
        assert!(!crate::plugins::ai_agent::engine::is_env_ops_agent("reverse-studio-assistant"));
    }
}
