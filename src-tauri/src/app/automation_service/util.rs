use super::*;

pub(super) fn validate_step(step: &TaskStep) -> Result<()> {
    if step.name.trim().is_empty() {
        return Err(Error::Validation("步骤名称不能为空".into()));
    }
    match step.step_type {
        StepType::RemoteExec | StepType::LocalShell => {
            if step.command.as_deref().unwrap_or("").trim().is_empty() {
                return Err(Error::Validation(format!("步骤「{}」缺少命令", step.name)));
            }
        }
        StepType::SftpTransfer => {
            if step.local_path.as_deref().unwrap_or("").trim().is_empty()
                || step.remote_path.as_deref().unwrap_or("").trim().is_empty()
            {
                return Err(Error::Validation(format!("步骤「{}」缺少本地或远程路径", step.name)));
            }
        }
        StepType::Delay => {
            if step.seconds.unwrap_or(0) == 0 {
                return Err(Error::Validation(format!("步骤「{}」延时不能为 0", step.name)));
            }
        }
        StepType::LocalBuild => {
            // M10-3d：构建根二选一（显式路径 / 站点工作目录）——保存时就拦，
            // 不留到运行时才发现"在哪个目录跑"没答案。
            let has_dir = step.local_path.as_deref().map(str::trim).unwrap_or("") ;
            let has_site = step.site_id.as_deref().map(str::trim).unwrap_or_default();
            if has_dir.is_empty() && has_site.is_empty() {
                return Err(Error::Validation(format!(
                    "步骤「{}」缺少构建目录：local_path 与站点至少填一个",
                    step.name
                )));
            }
        }
        StepType::Deploy => {
            if step.site_id.as_deref().unwrap_or("").trim().is_empty() {
                return Err(Error::Validation(format!("步骤「{}」缺少部署站点", step.name)));
            }
        }
        StepType::Http => {
            if step.http_url.as_deref().unwrap_or("").trim().is_empty() {
                return Err(Error::Validation(format!("步骤「{}」缺少 URL", step.name)));
            }
        }
        StepType::AgentTask => {
            if step.agent_id.as_deref().unwrap_or("").trim().is_empty() {
                return Err(Error::Validation(format!("步骤「{}」缺少 AI 助手", step.name)));
            }
            if step.command.as_deref().unwrap_or("").trim().is_empty() {
                return Err(Error::Validation(format!("步骤「{}」缺少给 AI 助手的指令", step.name)));
            }
        }
    }
    Ok(())
}

pub(super) fn condition_allows(condition: Option<&StepCondition>, has_failed: bool) -> bool {
    match condition {
        None | Some(StepCondition::Always) => true,
        Some(StepCondition::OnSuccess) => !has_failed,
        Some(StepCondition::OnFail) => has_failed,
    }
}

pub(super) fn blocked(command: &str, hit: &str) -> AttemptOutcome {
    AttemptOutcome {
        ok: false,
        exit_code: None,
        stdout: String::new(),
        stderr: format!("命令被安全策略拦截（{}）: {}", hit, command),
        assertion_passed: None,
    }
}

pub(super) fn assert_step(step: &TaskStep, result: &RemoteExecResult) -> Option<bool> {
    let has_expect = step.expect_stdout.is_some()
        || step.expect_stderr.is_some()
        || step.expect_exit_code.is_some();
    if !has_expect {
        return None;
    }
    let mut passed = true;
    if let Some(exp) = step.expect_stdout.as_deref() {
        if !exp.is_empty() && !result.stdout.contains(exp) {
            passed = false;
        }
    }
    if let Some(exp) = step.expect_stderr.as_deref() {
        if !exp.is_empty() && !result.stderr.contains(exp) {
            passed = false;
        }
    }
    if let Some(code) = step.expect_exit_code {
        if result.exit_code != code {
            passed = false;
        }
    }
    Some(passed)
}

pub(super) fn finish_with_assertions(result: RemoteExecResult, step: &TaskStep, command: &str) -> AttemptOutcome {
    let assertion_passed = assert_step(step, &result);
    let ok = result.success && assertion_passed.unwrap_or(true);
    let stderr = if ok {
        result.stderr
    } else if result.success {
        format!("断言未通过: {}", summarize_assert(step, &result))
    } else if result.stderr.is_empty() {
        format!("命令执行失败（exit {}）", result.exit_code)
    } else {
        result.stderr
    };
    let _ = command;
    AttemptOutcome {
        ok,
        exit_code: Some(result.exit_code),
        stdout: result.stdout,
        stderr,
        assertion_passed,
    }
}

pub(super) async fn run_local_shell(command: &str, timeout: u64) -> RemoteExecResult {
    let start = std::time::Instant::now();
    let is_windows = cfg!(target_os = "windows");
    let mut cmd = tokio::process::Command::new(if is_windows { "cmd" } else { "sh" });
    if is_windows {
        cmd.arg("/C").arg(command);
    } else {
        cmd.arg("-c").arg(command);
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return RemoteExecResult {
                success: false,
                exit_code: -1,
                stdout: String::new(),
                stderr: e.to_string(),
                merged: false,
                duration_ms: 0,
                channel: "local_shell".into(),
                truncated: false,
            }
        }
    };
    let mut stdout = String::new();
    let mut stderr = String::new();
    if let Some(mut o) = child.stdout.take() {
        let _ = AsyncReadExt::read_to_string(&mut o, &mut stdout).await;
    }
    if let Some(mut e) = child.stderr.take() {
        let _ = AsyncReadExt::read_to_string(&mut e, &mut stderr).await;
    }
    let status = match tokio::time::timeout(Duration::from_secs(timeout), child.wait()).await {
        Ok(res) => res.ok(),
        Err(_) => {
            let _ = child.kill().await;
            None
        }
    };
    let exit_code = status.and_then(|s| s.code()).unwrap_or(-1);
    let duration_ms = start.elapsed().as_millis() as u64;
    let truncated = (stdout.len() + stderr.len()) > IO_HEAD;
    RemoteExecResult {
        success: exit_code == 0,
        exit_code,
        stdout,
        stderr,
        merged: true,
        duration_ms,
        channel: "local_shell".into(),
        truncated,
    }
}

pub(super) fn summarize(e: &str) -> String {
    let t = e.trim();
    if t.len() <= 120 { t.to_string() } else { format!("{}…", &t[..120]) }
}

pub(super) fn summarize_assert(step: &TaskStep, result: &RemoteExecResult) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(e) = step.expect_stdout.as_deref() {
        if !e.is_empty() && !result.stdout.contains(e) { parts.push(format!("stdout 未包含「{}」", e)); }
    }
    if let Some(e) = step.expect_stderr.as_deref() {
        if !e.is_empty() && !result.stderr.contains(e) { parts.push(format!("stderr 未包含「{}」", e)); }
    }
    if let Some(code) = step.expect_exit_code {
        if result.exit_code != code { parts.push(format!("期望退出码 {} 实际 {}", code, result.exit_code)); }
    }
    if parts.is_empty() { "断言失败".to_string() } else { parts.join("；") }
}

pub(super) fn resolve_ssh(db: &Database, connection_id: &str) -> Result<SshConnectionInfo> {
    let conn = ConnectionRepo::get_by_id(db, connection_id)?
        .ok_or_else(|| Error::Validation(format!("服务器连接不存在: {}", connection_id)))?;
    serde_json::from_str(&conn.config_json).map_err(|e| Error::Internal(format!("连接配置解析失败: {}", e)))
}

/// 连接显示名（多服务器执行时用于步骤标签前缀）。
pub(super) fn connection_name(db: &Database, connection_id: &str) -> String {
    ConnectionRepo::get_by_id(db, connection_id)
        .ok()
        .flatten()
        .map(|c| c.name)
        .unwrap_or_else(|| server_fallback_name(db, connection_id))
}

/// 连接名不可得时的兜底显示（取 id 前 8 位）。
pub(super) fn server_fallback_name(_db: &Database, connection_id: &str) -> String {
    let short: String = connection_id.chars().take(8).collect();
    if short.is_empty() { "服务器".to_string() } else { format!("服务器 {}", short) }
}

/// 空字符串转 None（无连接时 execute_step_once 需要 None 而非 Some("")）。
pub(super) fn non_empty(s: &str) -> Option<&str> {
    if s.is_empty() { None } else { Some(s) }
}

pub(super) fn fmt_timestamp(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|t| t.format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_else(|| ms.to_string())
}

// ───────────────── local_build（M10-3d：绑定项目 / 本地项目的构建步骤） ─────────────────

/// 按锁文件识别包管理器（顺序即优先级：pnpm > yarn > bun > npm）。
/// 纯函数：只探测文件存在性，不执行任何进程。无锁文件回 npm（生态最大公约数）。
pub(crate) fn detect_package_manager(dir: &std::path::Path) -> &'static str {
    if dir.join("pnpm-lock.yaml").is_file() {
        "pnpm"
    } else if dir.join("yarn.lock").is_file() {
        "yarn"
    } else if dir.join("bun.lockb").is_file() || dir.join("bun.lock").is_file() {
        "bun"
    } else {
        "npm"
    }
}

/// 组装 local_build 的 argv（纯函数，可单测）：
/// - `command` 非空 = 全自定义命令：走 shell（与 local_shell 同形，危险命令闸在调用方已查），cwd 恒为项目根；
/// - 为空 = `<pm> run build`；目录无 package.json 且未给自定义命令 → 明确报错（绝不猜目录瞎跑）。
/// 返回 (program, args, 人类可读描述)。
/// `pub(crate)`：反推向导一键构建（M14 `reverse_build_project`）与自动化步骤共用同一装配规则。
pub(crate) fn plan_local_build(
    dir: &std::path::Path,
    command: Option<&str>,
) -> std::result::Result<(String, Vec<String>, String), String> {
    if !dir.is_dir() {
        return Err(format!("构建目录不存在：{}", dir.display()));
    }
    let custom = command.unwrap_or("").trim();
    let windows = cfg!(target_os = "windows");
    if !custom.is_empty() {
        let (prog, flag) = if windows { ("cmd", "/C") } else { ("sh", "-c") };
        return Ok((prog.into(), vec![flag.into(), custom.into()], custom.into()));
    }
    if !dir.join("package.json").is_file() {
        return Err(format!(
            "{} 下没有 package.json：请确认 local_path 指向项目根，或填写自定义构建命令",
            dir.display()
        ));
    }
    let pm = detect_package_manager(dir);
    if windows {
        Ok((
            "cmd".into(),
            vec!["/C".into(), format!("{} run build", pm)],
            format!("{} run build", pm),
        ))
    } else {
        Ok((pm.into(), vec!["run".into(), "build".into()], format!("{} run build", pm)))
    }
}

/// 构建产物目录推荐：复用 project_binding 的静态候选（与反推 M9 同一推荐序，
/// 不存在第二套"哪里算产物"的规则）。取第一个真实存在且有 index.html 的候选，
/// 退而求其次取第一个存在的目录；全无 = None（下游可据此判断要不要继续部署）。
pub(crate) fn pick_build_output_dir(dir: &std::path::Path) -> Option<String> {
    let cands = crate::app::project_binding::static_candidates(dir);
    cands
        .iter()
        .find(|c| c.exists && c.has_index_html)
        .or_else(|| cands.iter().find(|c| c.exists))
        .map(|c| c.path.clone())
}

/// 在指定目录执行构建 argv（不经 shell 拼接路径——目录含空格/引号也不破）。
/// 超时杀进程组语义与 run_local_shell 一致；返回 (exit_code, stdout, stderr)。
pub(crate) async fn run_local_build(
    dir: &std::path::Path,
    program: &str,
    args: &[String],
    timeout: u64,
) -> (i32, String, String) {
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(args).current_dir(dir);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return (-1, String::new(), format!("启动构建失败（{} {}）: {}", program, args.join(" "), e)),
    };
    let mut stdout = String::new();
    let mut stderr = String::new();
    if let Some(mut o) = child.stdout.take() {
        let _ = AsyncReadExt::read_to_string(&mut o, &mut stdout).await;
    }
    if let Some(mut e) = child.stderr.take() {
        let _ = AsyncReadExt::read_to_string(&mut e, &mut stderr).await;
    }
    let status = match tokio::time::timeout(Duration::from_secs(timeout), child.wait()).await {
        Ok(res) => res.ok(),
        Err(_) => {
            let _ = child.kill().await;
            return (-1, stdout, format!("{}\n构建超时（{}s），进程已终止", stderr, timeout));
        }
    };
    (status.and_then(|s| s.code()).unwrap_or(-1), stdout, stderr)
}

#[cfg(test)]
mod local_build_tests {
    use super::*;

    fn tmp(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "wc-local-build-test-{}-{}-{}",
            std::process::id(),
            name,
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ))
    }

    #[test]
    fn detect_pm_lockfile_priority_and_fallback() {
        let d = tmp("pm");
        std::fs::create_dir_all(&d).unwrap();
        // 无锁文件 → npm 兜底
        assert_eq!(detect_package_manager(&d), "npm");
        std::fs::write(d.join("package-lock.json"), "{}").unwrap();
        std::fs::write(d.join("yarn.lock"), "").unwrap();
        assert_eq!(detect_package_manager(&d), "yarn"); // yarn 压过 npm
        std::fs::write(d.join("pnpm-lock.yaml"), "").unwrap();
        assert_eq!(detect_package_manager(&d), "pnpm"); // pnpm 最高
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn plan_prefers_custom_and_rejects_non_project_dir() {
        let d = tmp("plan");
        std::fs::create_dir_all(&d).unwrap();
        // 目录存在但无 package.json 且无自定义命令 → 明确报错（不猜）
        assert!(plan_local_build(&d, None).unwrap_err().contains("package.json"));
        // 自定义命令直通 shell（不要求 package.json）
        let (_prog, args, desc) = plan_local_build(&d, Some("make site")).unwrap();
        assert_eq!(desc, "make site");
        assert!(args.last().unwrap() == "make site");
        // 默认走检测出的包管理器
        std::fs::write(d.join("package.json"), "{}").unwrap();
        std::fs::write(d.join("pnpm-lock.yaml"), "").unwrap();
        let (prog2, args2, desc2) = plan_local_build(&d, None).unwrap();
        if cfg!(target_os = "windows") {
            assert_eq!(prog2, "cmd");
            assert!(desc2 == "pnpm run build");
        } else {
            assert_eq!(prog2, "pnpm");
            assert_eq!(args2, vec!["run".to_string(), "build".to_string()]);
        }
        let _ = std::fs::remove_dir_all(&d);
        // 目录不存在 → 报错带路径，绝不静默换目录
        assert!(plan_local_build(&d.join("nope"), None).unwrap_err().contains("不存在"));
    }

    #[tokio::test]
    async fn run_build_executes_in_project_dir() {
        let d = tmp("run");
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("package.json"), "{}").unwrap();
        // 自定义命令 pwd：验证 cwd 注入（unix 路径；windows 下逻辑同形跳过）
        if cfg!(target_os = "windows") {
            return;
        }
        let (prog, args, _) = plan_local_build(&d, Some("pwd")).unwrap();
        let (code, stdout, _) = run_local_build(&d, &prog, &args, 30).await;
        assert_eq!(code, 0);
        // macOS 的 temp_dir 可能带 /private 软链，比较 canonical 后的前缀
        let real = std::fs::canonicalize(&d).unwrap();
        assert!(std::path::Path::new(stdout.trim()).ends_with(real.file_name().unwrap()), "{}", stdout);
        let _ = std::fs::remove_dir_all(&d);
    }
}
