use super::*;
use super::util::*;
use super::vars::*;
use serde_json::Value;

/// 一次完整跑（全部步骤 × 全部服务器）的汇总结论，供任务级重试判断。
#[derive(Default)]
struct AttemptRunOutcome {
    failed: bool,
    cancelled: bool,
    error_summary: String,
}

/// AI 助手步骤缺省超时（秒）。对话执行远慢于 shell 步骤（多轮工具调用），
/// 不复用 DEFAULT_STEP_TIMEOUT=60；可被 step.timeout_secs 覆盖。
const DEFAULT_AGENT_STEP_TIMEOUT: u64 = 1800;

/// local_build 缺省超时（秒）：真实前端项目构建普遍 1–5 分钟，60s 会误杀。
const DEFAULT_BUILD_TIMEOUT: u64 = 600;

impl AutomationService {
    /// 当前是否具备 Pro 权限（已购买，或仍在试用期内）。
    ///
    /// **取不到 licensing service 时按"无权限"处理**（fail-closed）：
    /// 门禁失效的方向必须是"不放行"，不能是"默默放行"。
    fn premium_access(&self) -> bool {
        self.app
            .try_state::<Arc<crate::app::licensing::LicensingService>>()
            .map(|s| s.inner().is_premium_access())
            .unwrap_or(false)
    }

    /// 构造一个"该步骤需要 Pro"的失败结果。
    fn pro_required_outcome(feature_cn: &str) -> AttemptOutcome {
        AttemptOutcome {
            ok: false,
            exit_code: None,
            stdout: String::new(),
            stderr: format!(
                "{}是 WebCraft Pro 功能，试用已结束。请在应用内升级 Pro 后重试。",
                feature_cn
            ),
            assertion_passed: None,
        }
    }

    /// Kick off an async run. Returns immediately with the `run_id`.
    /// `trigger_type` 记录触发来源（manual / schedule / startup），落库供运维追溯。
    pub fn run_task(&self, task_id: &str, trigger_type: &str) -> Result<String> {
        let task = AutomationTaskRepo::get_by_id(&self.db, task_id)?
            .ok_or_else(|| Error::Validation(format!("任务不存在: {}", task_id)))?;
        self.start_run(task, trigger_type, RunCheckpoint::default(), None)
    }

    /// 从检查点续跑（账本 §7.1 P5-3）：**新建一个 run**（trigger=resume，
    /// `resumed_from` 记血缘），源 run 原样保留为历史；检查点里已成功的步骤在新
    /// run 中记 `reused` 行不重复执行，其产物种回变量上下文 —— 中断的链从这里接上。
    pub fn resume_run(&self, run_id: &str) -> Result<String> {
        let source = TaskRunRepo::get_run(&self.db, run_id)?
            .ok_or_else(|| Error::Validation(format!("运行记录不存在: {}", run_id)))?;
        let resumable = [run_interrupted_status(), run_failed_status(), run_cancelled_status()];
        if !resumable.contains(&source.status.as_str()) {
            return Err(Error::Validation(format!(
                "只有中断/失败/取消的运行可续跑（当前状态: {}）",
                source.status
            )));
        }
        let cp = parse_checkpoint(&source.checkpoint_json);
        if cp.done_step_ids.is_empty() {
            return Err(Error::Validation(
                "源运行没有可复用的检查点（首步未完成或旧版本运行），请使用「重跑」".into(),
            ));
        }
        let task = AutomationTaskRepo::get_by_id(&self.db, &source.task_id)?
            .ok_or_else(|| Error::Validation(format!("任务不存在: {}", source.task_id)))?;
        self.start_run(task, "resume", cp, Some(source.id.clone()))
    }

    fn start_run(
        &self,
        task: AutomationTask,
        trigger_type: &str,
        seed: RunCheckpoint,
        resumed_from: Option<String>,
    ) -> Result<String> {
        if !task.enabled {
            return Err(Error::Validation("任务已停用".into()));
        }
        // 未绑模型预检（2026-12 口径：模型由用户自己绑）：任务链引用的所有 AI 步骤
        // 助手必须已绑模型——启动前一次性拦截并列出全部缺绑步骤，而不是跑到中途
        // 逐步失败（步骤级闸门见 run_inner 的 AgentTask 分支，这里是整链前置防线）。
        if let Some(agent_service) = self
            .app
            .try_state::<Arc<crate::app::agent_service::AgentService>>()
            .map(|s| s.inner().clone())
        {
            let mut missing: Vec<String> = Vec::new();
            for step in &task.steps {
                if step.step_type == crate::core::automation::StepType::AgentTask {
                    let id = step.agent_id.clone().unwrap_or_default();
                    let bound = agent_service
                        .get_agent_by_id(id.trim())
                        .ok()
                        .flatten()
                        .and_then(|a| a.model_id)
                        .map(|m| !m.trim().is_empty())
                        .unwrap_or(false);
                    if !bound {
                        missing.push(format!(
                            "步骤「{}」→ 助手「{}」",
                            step.name,
                            if id.trim().is_empty() { "未指定" } else { id.trim() }
                        ));
                    }
                }
            }
            if !missing.is_empty() {
                return Err(Error::Validation(format!(
                    "以下 AI 步骤的助手尚未绑定模型：{}。请先到「设置 → AI 模型」完成接入，再到 AI 助手页为助手选择模型，然后重跑",
                    missing.join("、"),
                )));
            }
        }
        let task_id = task.id.clone();
        {
            let mut set = self.running.lock().unwrap();
            if set.contains(&task_id) {
                return Err(Error::Validation("任务正在运行中，请勿重复触发".into()));
            }
            set.insert(task_id.clone());
        }

        let run_id = uuid::Uuid::new_v4().to_string();
        let started_at = now_ms();
        TaskRunRepo::insert_run(
            &self.db,
            &TaskRun {
                id: run_id.clone(),
                task_id: task_id.clone(),
                trigger_type: trigger_type.to_string(),
                connection_id: task.connection_ids.first().cloned(),
                status: run_run_status().into(),
                started_at,
                finished_at: None,
                duration_ms: None,
                error_summary: String::new(),
                checkpoint_json: String::new(),
                resumed_from,
            },
        )?;
        AutomationTaskRepo::touch_last_run(&self.db, &task_id, started_at)?;

        let token = CancellationToken::new();
        self.cancel_tokens.lock().unwrap().insert(run_id.clone(), token.clone());

        let svc = self.clone();
        let run_id_for_spawn = run_id.clone();
        let trigger_owned = trigger_type.to_string();
        tauri::async_runtime::spawn(async move {
            svc.run_inner(task, run_id_for_spawn, token, &trigger_owned, seed).await;
        });
        Ok(run_id)
    }

    /// 启动后台周期调度器，保证自动化任务的「工作连续性」：
    /// - 应用启动时（首次 tick）对 `run_on_startup` 的启用任务触发一次（trigger=startup）；
    /// - 此后每 30s 轮询，对启用了周期调度的任务按 schedule 规则触发（trigger=schedule）。
    /// 调度只调用 `run_task`，复用既有的运行锁 + 落库 + 事件推送，零额外副作用。
    pub fn start_scheduler(&self) {
        let svc = self.clone();
        tauri::async_runtime::spawn(async move {
            // 首次 tick 前先等一小段，避免与启动期其它初始化抢资源。
            tokio::time::sleep(Duration::from_secs(5)).await;
            let mut startup_done = false;
            loop {
                tokio::time::sleep(Duration::from_secs(30)).await;
                let now = now_ms();
                let tasks = match svc.list_tasks() {
                    Ok(t) => t,
                    Err(e) => {
                        tracing::warn!("[scheduler] list_tasks failed: {}", e);
                        continue;
                    }
                };
                for task in tasks {
                    if !task.enabled {
                        continue;
                    }
                    // 启动触发：仅首次 tick 对 run_on_startup 任务触发一次。
                    if !startup_done && task.run_on_startup {
                        if let Err(e) = svc.run_task(&task.id, "startup") {
                            tracing::warn!("[scheduler] startup run {} failed: {}", task.id, e);
                        }
                        continue;
                    }
                    // 周期调度：按 schedule 规则判断是否到期。
                    if task.is_due(now) {
                        if let Err(e) = svc.run_task(&task.id, "schedule") {
                            tracing::warn!("[scheduler] scheduled run {} failed: {}", task.id, e);
                        }
                    }
                }
                startup_done = true;
            }
        });
    }

    /// 运行总控：任务级重试（复活 task.retry）+ 收尾（落库/事件/通知）。
    /// `seed` 为续跑检查点（普通跑为 default，即全步骤重跑）。
    async fn run_inner(
        &self,
        task: AutomationTask,
        run_id: String,
        token: CancellationToken,
        trigger_type: &str,
        seed: RunCheckpoint,
    ) {
        let task_id = task.id.clone();
        let started_at = now_ms();
        let attempts = task.retry.as_ref().map(|r| r.attempts() as usize).unwrap_or(1).max(1);
        let backoff = task.retry.as_ref().map(|r| r.backoff_secs).unwrap_or(0);
        let mut outcome = AttemptRunOutcome::default();
        for task_attempt in 1..=attempts {
            if token.is_cancelled() {
                outcome.cancelled = true;
                break;
            }
            // 检查点只服务第一次尝试；任务级重试是"整体重跑"，不复用旧产物。
            let seed_for_attempt = if task_attempt == 1 { seed.clone() } else { RunCheckpoint::default() };
            outcome = self.run_attempt(&task, &run_id, &token, trigger_type, seed_for_attempt).await;
            if outcome.cancelled || !outcome.failed {
                break;
            }
            if task_attempt < attempts {
                if backoff > 0 {
                    tokio::time::sleep(Duration::from_secs(backoff)).await;
                }
                tracing::info!(
                    "[automation] 任务「{}」失败，任务级重试 {}/{}",
                    task.name,
                    task_attempt + 1,
                    attempts
                );
            }
        }
        self.finish_run_records(&task, &run_id, &task_id, started_at, outcome, trigger_type).await;
    }

    /// 一次完整尝试：全部步骤 × 全部服务器，边跑边落检查点。
    async fn run_attempt(
        &self,
        task: &AutomationTask,
        run_id: &str,
        token: &CancellationToken,
        trigger_type: &str,
        seed: RunCheckpoint,
    ) -> AttemptRunOutcome {
        let multi_server = task.connection_ids.len() > 1;

        // 变量上下文（{{step_id.name}}）：普通跑为空；续跑时从检查点种回。
        let mut vars: HashMap<String, String> = vars_from_checkpoint(&seed);
        // 已完成步骤（续跑时继承不重跑）；键 = "{conn_id}::{step_id}"，多服务器各自对账。
        let mut done: HashSet<String> = seed.done_step_ids.iter().cloned().collect();

        // M10-3a（诉求 4 · 机制性衔接）：任务绑定 reverse_job_id 时，开工前把反推作业的
        // LEDGER + 磁盘事实读回一次。此前 job_list/ledger_read 能力齐备，但"模型开工
        // 第一动作"只靠提示词规范约束（第十九/二十一轮）；从这里起由 runner 机制注入：
        // ledger.* 变量全步骤可引用，agent_task 步骤指令前拼对账前言。
        // 作业不可达 → 只跳过注入并 warn，绝不失败任务（与 LEDGER LOG 回写同一容错姿态）。
        let mut ledger_preamble: Option<String> = None;
        {
            let job_id = task.reverse_job_id.trim();
            if !job_id.is_empty() {
                let digest =
                    crate::plugins::ai_agent::site_reverse_tool::job_digest_for_automation(&self.app, job_id);
                if digest.is_none() {
                    tracing::warn!(
                        "[automation] 任务绑定反推作业 {} 未在发现面命中（默认根+站点工作目录），跳过对账前言",
                        job_id
                    );
                }
                let mut done_ids: Vec<String> = seed.done_step_ids.clone();
                done_ids.sort();
                let (preamble, ledger_vars) = ledger_injection(digest.as_ref(), trigger_type, &done_ids);
                for (k, v) in ledger_vars {
                    vars.insert(k, v);
                }
                ledger_preamble = preamble;
            }
        }
        let mut checkpoint = RunCheckpoint {
            updated_at: now_ms(),
            ..seed.clone()
        };

        // 无目标连接时跑一轮（remote_exec 等步骤会失败并给出明确错误）；
        // 有连接时在每台服务器上各跑一轮（依次执行，run 内连续编号）。
        let server_ids: Vec<String> = if task.connection_ids.is_empty() {
            vec![String::new()]
        } else {
            task.connection_ids.clone()
        };

        let mut overall_failed = false;
        let mut cancelled = false;
        let mut error_summary = String::new();
        let mut row_idx: i64 = 0;

        for conn_id in &server_ids {
            // 解析连接；失败则记一条失败步骤并继续下一台服务器
            let (ssh, server_label) = if conn_id.is_empty() {
                (None, String::new())
            } else {
                match resolve_ssh(&self.db, conn_id) {
                    Ok(s) => (Some(s), connection_name(&self.db, conn_id)),
                    Err(e) => {
                        let msg = format!("连接服务器失败: {}", e);
                        let _ = TaskRunRepo::insert_step(
                            &self.db,
                            &TaskRunStep {
                                id: uuid::Uuid::new_v4().to_string(),
                                run_id: run_id.to_string(),
                                step_index: row_idx,
                                step_id: format!("conn-{}", conn_id),
                                step_type: "connection".into(),
                                command_rendered: truncate_io(&msg, IO_HEAD, IO_HEAD),
                                status: "failed".into(),
                                exit_code: None,
                                stdout: String::new(),
                                stderr: msg.clone(),
                                assertion_passed: None,
                                attempt: 0,
                                duration_ms: 0,
                                ..Default::default()
                            },
                        );
                        overall_failed = true;
                        if error_summary.is_empty() {
                            error_summary = format!("[{}] {}", server_fallback_name(&self.db, conn_id), msg);
                        }
                        continue;
                    }
                }
            };
            let prefix = if multi_server { format!("[{}] ", server_label) } else { String::new() };
            let mut server_failed = false;

            'steps: for step in task.steps.iter() {
                if token.is_cancelled() {
                    cancelled = true;
                    break;
                }
                // 检查点命中：记 reused 行、产物种回变量上下文，不重复执行（连续性铁律）。
                let ck_key = format!("{}::{}", conn_id, step.id);
                if done.contains(&ck_key) {
                    let step_outputs = seed.outputs.get(&step.id).cloned().unwrap_or_default();
                    self.record_reused(run_id, row_idx, step, &prefix, &step_outputs).await;
                    for (name, value) in &step_outputs {
                        vars.insert(var_key(&step.id, name), value.clone());
                    }
                    row_idx += 1;
                    continue;
                }
                if !condition_allows(step.condition.as_ref(), server_failed) {
                    self.record_skipped(run_id, row_idx, step, &prefix).await;
                    row_idx += 1;
                    continue;
                }

                // 变量渲染：上游产物以 {{step_id.name}} 注入本步命令/路径/URL/请求体。
                // 无变量时零改动，老任务行为不变。
                let mut step = render_step(step, &vars);
                // M10-3a：对账前言拼在**渲染之后**进 agent_task 指令——运行详情与审计
                // 会话看到的就是模型真实收到的完整指令（可审计），不是模型视角的隐形系统文。
                if let Some(pre) = ledger_preamble.as_deref() {
                    if step.step_type.as_str() == "agent_task" {
                        let base = step.command.clone().unwrap_or_default();
                        step.command = Some(format!("{}\n\n{}", pre, base));
                    }
                }
                let step = &step;

                let attempts = step.retry.as_ref().map(|r| r.attempts()).unwrap_or(1).max(1) as usize;
                let backoff = step.retry.as_ref().map(|r| r.backoff_secs).unwrap_or(0);
                let label = format!("{}{}", prefix, step.rendered_label());

                // 步骤先以 running 状态落库：运行中途打开详情也能看到现场。
                let step_row_id = uuid::Uuid::new_v4().to_string();
                let _ = TaskRunRepo::insert_step(
                    &self.db,
                    &TaskRunStep {
                        id: step_row_id.clone(),
                        run_id: run_id.to_string(),
                        step_index: row_idx,
                        step_id: step.id.clone(),
                        step_type: step.step_type.as_str().to_string(),
                        command_rendered: truncate_io(&label, IO_HEAD, IO_HEAD),
                        status: "running".into(),
                        exit_code: None,
                        stdout: String::new(),
                        stderr: String::new(),
                        assertion_passed: None,
                        attempt: 1,
                        duration_ms: 0,
                        ..Default::default()
                    },
                );

                let mut outcome: Option<AttemptOutcome> = None;
                let mut attempt_used = 1u64;
                let mut step_duration_ms: i64 = 0;
                for attempt in 1..=attempts {
                    if token.is_cancelled() {
                        cancelled = true;
                        break;
                    }
                    attempt_used = attempt as u64;
                    let _ = self.app.emit(
                        "task-step-started",
                        json!({
                            "run_id": run_id,
                            "step_id": step.id,
                            "step_index": row_idx,
                            "step_type": step.step_type.as_str(),
                            "command_rendered": label,
                            "attempt": attempt,
                        }),
                    );
                    let t0 = std::time::Instant::now();
                    let o = self
                        .execute_step_once(ssh.as_ref(), step, non_empty(conn_id), trigger_type)
                        .await;
                    let dur = t0.elapsed().as_millis() as i64;
                    step_duration_ms = dur;
                    if o.ok || attempt == attempts || token.is_cancelled() {
                        outcome = Some(o);
                        break;
                    }
                    if backoff > 0 {
                        tokio::time::sleep(Duration::from_secs(backoff)).await;
                    }
                }

                let mut o = match outcome {
                    Some(o) => o,
                    None => {
                        cancelled = true;
                        break 'steps;
                    }
                };

                // 产物抽取：严格定义（lenient=false）抽取失败 → 判步骤失败，
                // 坏数据不流向下游；宽容定义只是跳过该产物。
                let extracted = extract_outputs(&step.outputs, &o);
                if !extracted.errors.is_empty() {
                    o.ok = false;
                    o.stderr.push_str(&format!("\n{}", extracted.errors.join("\n")));
                }
                let outputs_json = serde_json::to_string(&extracted.outputs).unwrap_or_default();

                let step_status = if o.ok { "success" } else { "failed" };
                let _ = TaskRunRepo::update_step_result(
                    &self.db,
                    &step_row_id,
                    step_status,
                    o.exit_code,
                    &o.stdout,
                    &o.stderr,
                    o.assertion_passed,
                    attempt_used as i64,
                    step_duration_ms,
                    &outputs_json,
                );
                self.app.emit(
                    "task-step-finished",
                    json!({
                        "run_id": run_id,
                        "step_id": step.id,
                        "step_index": row_idx,
                        "status": step_status,
                        "exit_code": o.exit_code,
                        "duration_ms": step_duration_ms,
                    }),
                );

                // 变量注入（成败都注入：on_fail 步骤要用 {{x.stderr}}）+ 检查点落库（只记成功步骤）。
                inject_step_vars(&mut vars, &step.id, &o, &extracted.outputs);
                if o.ok {
                    done.insert(ck_key);
                    checkpoint.done_step_ids = done.iter().cloned().collect();
                    checkpoint
                        .outputs
                        .insert(step.id.clone(), snapshot_step_vars(&vars, &step.id));
                    checkpoint.updated_at = now_ms();
                    checkpoint.next_step_index = row_idx + 1;
                    let _ = TaskRunRepo::update_checkpoint(
                        &self.db,
                        run_id,
                        &write_checkpoint(&checkpoint),
                    );
                }

                if !o.ok && !step.continue_on_fail {
                    server_failed = true;
                    if error_summary.is_empty() {
                        error_summary = format!("{}步骤「{}」失败: {}", prefix, step.name, summarize(&o.stderr));
                    }
                }
                row_idx += 1;
            }
            if server_failed {
                overall_failed = true;
            }
            if cancelled {
                break;
            }
        }

        AttemptRunOutcome {
            failed: overall_failed,
            cancelled: cancelled || token.is_cancelled(),
            error_summary,
        }
    }

    /// 收尾：落库运行结论 + 事件 + 通知 + 释放单飞锁（任务级重试的最终一次才走到这里）。
    async fn finish_run_records(
        &self,
        task: &AutomationTask,
        run_id: &str,
        task_id: &str,
        started_at: i64,
        outcome: AttemptRunOutcome,
        trigger_type: &str,
    ) {
        let AttemptRunOutcome { failed, cancelled, error_summary } = outcome;
        let status = if cancelled {
            run_cancelled_status()
        } else if failed {
            run_failed_status()
        } else {
            run_success_status()
        };
        let finished_at = now_ms();
        let duration_ms = finished_at - started_at;
        let _ = TaskRunRepo::finish_run(&self.db, run_id, status, finished_at, duration_ms, &error_summary);
        self.cancel_tokens.lock().unwrap().remove(run_id);
        self.running.lock().unwrap().remove(task_id);
        self.app.emit(
            "task-run-finished",
            json!({ "run_id": run_id, "task_id": task_id, "status": status, "duration_ms": duration_ms }),
        );

        // 系统通知：notify 开启的任务，失败必达；成功也简短播报（用户显式选择开启的任务）。
        if task.notify {
            let status_label = match status {
                "success" => "成功",
                "cancelled" => "已取消",
                _ => "失败",
            };
            let body = if failed || cancelled {
                if error_summary.is_empty() { status_label.to_string() } else { error_summary.clone() }
            } else {
                format!("耗时 {} 秒", duration_ms / 1000)
            };
            use tauri_plugin_notification::NotificationExt;
            let _ = self
                .app
                .notification()
                .builder()
                .title(format!("任务「{}」{}", task.name, status_label))
                .body(body)
                .show();
        }

        // 反推作业关联（账本第二十轮，诉求 4）：run 结论回写作业 LEDGER 的 LOG 段，
        // 把「任务内检查点」与「跨会话账本」合成同一条链——下一个会话 job_list /
        // ledger_read 直接看到自动化链跑到哪，不需要用户复述。best-effort：
        // 作业目录不可达只 warn，绝不阻断收尾（留痕是加分项，成败以 run 记录为准）。
        let job_id = task.reverse_job_id.trim();
        if !job_id.is_empty() {
            let line = format!(
                "[automation] 任务「{}」run={} trigger={} status={} 耗时{}s{}",
                task.name,
                &run_id[..run_id.len().min(8)],
                trigger_type,
                status,
                duration_ms / 1000,
                if error_summary.is_empty() { String::new() } else { format!("；错误: {}", error_summary) },
            );
            if !crate::plugins::ai_agent::site_reverse_tool::log_line_to_job(&self.app, job_id, &line) {
                tracing::warn!("[automation] 反推作业 {} 未找到或不可达，LEDGER 回写跳过", job_id);
            }
        }
    }

    async fn record_skipped(&self, run_id: &str, idx: i64, step: &TaskStep, prefix: &str) {
        let label = format!("{}{}", prefix, step.rendered_label());
        let _ = TaskRunRepo::insert_step(
            &self.db,
            &TaskRunStep {
                id: uuid::Uuid::new_v4().to_string(),
                run_id: run_id.to_string(),
                step_index: idx,
                step_id: step.id.clone(),
                step_type: step.step_type.as_str().to_string(),
                command_rendered: truncate_io(&label, IO_HEAD, IO_HEAD),
                status: step_skipped_status().to_string(),
                exit_code: None,
                stdout: String::new(),
                stderr: String::new(),
                assertion_passed: None,
                attempt: 0,
                duration_ms: 0,
                ..Default::default()
            },
        );
        let _ = self.app.emit(
            "task-step-finished",
            json!({ "run_id": run_id, "step_id": step.id, "status": "skipped", "exit_code": null, "duration_ms": 0 }),
        );
    }

    /// 续跑：检查点命中的步骤记 `reused` 行（不重复执行），产物摘要进 stdout 供审计。
    async fn record_reused(
        &self,
        run_id: &str,
        idx: i64,
        step: &TaskStep,
        prefix: &str,
        outputs: &HashMap<String, String>,
    ) {
        let label = format!("{}{}（检查点继承）", prefix, step.rendered_label());
        let mut lines: Vec<String> =
            outputs.iter().map(|(k, v)| format!("{} = {}", k, v)).collect();
        lines.sort();
        let stdout = if lines.is_empty() {
            "续跑：跳过已完成的步骤（无登记产物）".to_string()
        } else {
            format!("续跑继承产物:\n{}", lines.join("\n"))
        };
        let outputs_json = serde_json::to_string(outputs).unwrap_or_default();
        let _ = TaskRunRepo::insert_step(
            &self.db,
            &TaskRunStep {
                id: uuid::Uuid::new_v4().to_string(),
                run_id: run_id.to_string(),
                step_index: idx,
                step_id: step.id.clone(),
                step_type: step.step_type.as_str().to_string(),
                command_rendered: truncate_io(&label, IO_HEAD, IO_HEAD),
                status: step_reused_status().to_string(),
                exit_code: outputs
                    .get("exit_code")
                    .and_then(|s| s.parse::<i32>().ok()),
                stdout,
                stderr: String::new(),
                assertion_passed: None,
                attempt: 0,
                duration_ms: 0,
                outputs_json,
            },
        );
        let _ = self.app.emit(
            "task-step-finished",
            json!({ "run_id": run_id, "step_id": step.id, "step_index": idx, "status": step_reused_status(), "duration_ms": 0 }),
        );
    }

    async fn execute_step_once(
        &self,
        ssh: Option<&SshConnectionInfo>,
        step: &TaskStep,
        conn_id: Option<&str>,
        trigger_type: &str,
    ) -> AttemptOutcome {
        match step.step_type {
            StepType::Delay => {
                let secs = step.seconds.unwrap_or(0);
                tokio::time::sleep(Duration::from_secs(secs)).await;
                AttemptOutcome { ok: true, exit_code: Some(0), stdout: format!("sleep {}s", secs), stderr: String::new(), assertion_passed: None }
            }
            StepType::RemoteExec => {
                let command = step.command.clone().unwrap_or_default();
                if let Some(hit) = is_dangerous_command(&command) {
                    return blocked(&command, hit);
                }
                match ssh {
                    Some(s) => {
                        let result = self
                            .remote_exec
                            .execute(s, RemoteExecRequest {
                                connection_id: conn_id.unwrap_or_default().to_string(),
                                command: command.clone(),
                                cwd: None,
                                timeout_secs: step.timeout_secs.unwrap_or(DEFAULT_STEP_TIMEOUT),
                            })
                            .await;
                        finish_with_assertions(result, step, &command)
                    }
                    None => AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "步骤需要绑定目标服务器连接".into(), assertion_passed: None },
                }
            }
            StepType::LocalShell => {
                let command = step.command.clone().unwrap_or_default();
                if let Some(hit) = is_dangerous_command(&command) {
                    return blocked(&command, hit);
                }
                let outcome = run_local_shell(&command, step.timeout_secs.unwrap_or(DEFAULT_STEP_TIMEOUT)).await;
                finish_with_assertions(outcome, step, &command)
            }
            StepType::SftpTransfer => {
                // Pro 门禁：SFTP 文件传输是 Pro 功能。自动化任务本身免费，
                // 但不能靠它绕过 SFTP 的付费门禁——否则试用到期的用户能用
                // 定时任务白嫖文件上传/下载。判定放在**执行时**（而不是
                // 配置时），这样试用期内建的任务到期后同样会被拦下。
                if !self.premium_access() {
                    return Self::pro_required_outcome("SFTP 文件传输");
                }
                let local = step.local_path.clone().unwrap_or_default();
                let remote = step.remote_path.clone().unwrap_or_default();
                if local.is_empty() || remote.is_empty() {
                    return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "sftp 步骤需要本地路径与远程路径".into(), assertion_passed: None };
                }
                match ssh {
                    Some(s) => {
                        let ok_msg = format!("上传 {} -> {} 完成", local, remote);
                        let res = self.sftp.upload(s, &[local], &remote, None, None, false);
                        match res {
                            Ok(()) => AttemptOutcome { ok: true, exit_code: Some(0), stdout: ok_msg, stderr: String::new(), assertion_passed: None },
                            Err(e) => AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: e, assertion_passed: None },
                        }
                    }
                    None => AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "sftp 步骤需要绑定目标服务器连接".into(), assertion_passed: None },
                }
            }
            StepType::LocalBuild => {
                // M10-3d：绑定项目/本地项目的构建步骤（诉求 3 的反推下游）。
                // 根目录二选一（顺序即优先级）：step.local_path（支持 {{var}}，渲染后到此）
                // → step.site_id 指向站点的 local_workdir（数据库事实，不用人肉复述路径）。
                // stdout = 纯 JSON 契约 {dir, command, outputDir}（下游 outputs 用
                // type:json 即可抽产物，如 {{build.outputDir}}）；构建原始输出进 stderr
                // ——运行详情看得见过程，又不把脏数据混进下游要解析的通道。
                let dir = match step.local_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    Some(p) => std::path::PathBuf::from(p),
                    None => match step.site_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                        Some(sid) => match crate::infra::storage::site_repo::SiteRepo::get_by_id(&self.db, sid) {
                            Ok(Some(site)) => std::path::PathBuf::from(site.local_workdir.trim()),
                            Ok(None) => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: format!("站点不存在: {}", sid), assertion_passed: None },
                            Err(e) => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: format!("读取站点失败: {}", e), assertion_passed: None },
                        },
                        None => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "local_build 需要 local_path，或 site_id 指向已设置工作目录的站点".into(), assertion_passed: None },
                    },
                };
                let custom = step.command.clone().unwrap_or_default();
                if !custom.trim().is_empty() {
                    if let Some(hit) = is_dangerous_command(&custom) {
                        return blocked(&custom, hit);
                    }
                }
                let (program, args, desc) = match plan_local_build(&dir, step.command.as_deref()) {
                    Ok(v) => v,
                    Err(e) => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: e, assertion_passed: None },
                };
                let timeout = step.timeout_secs.unwrap_or(DEFAULT_BUILD_TIMEOUT);
                let (code, build_stdout, build_stderr) = run_local_build(&dir, &program, &args, timeout).await;
                let out_dir = if code == 0 { pick_build_output_dir(&dir) } else { None };
                let stdout = serde_json::json!({
                    "dir": dir.to_string_lossy(),
                    "command": desc,
                    "outputDir": out_dir,
                })
                .to_string();
                let log = [build_stdout, build_stderr]
                    .into_iter()
                    .filter(|s| !s.trim().is_empty())
                    .collect::<Vec<_>>()
                    .join("\n");
                AttemptOutcome {
                    ok: code == 0,
                    exit_code: Some(code),
                    stdout,
                    stderr: log,
                    assertion_passed: None,
                }
            }
            StepType::AgentTask => {
                // Pro 门禁：AI 助手（Agent）执行是 Pro 功能。无人值守任务链
                // 不能成为绕过 AI 付费门禁的后门。
                if !self.premium_access() {
                    return Self::pro_required_outcome("AI 助手执行");
                }
                // AI 助手步骤（账本第二十轮）：直接 await 与聊天窗口同一执行内核
                // run_agent_direct。指令 = command 字段（已 {{var}} 渲染），最终回复进
                // stdout 供下游抽产物；每次执行落一条审计会话，聊天历史可回看全过程。
                let agent_id = step.agent_id.clone().unwrap_or_default().trim().to_string();
                let instruction = step.command.clone().unwrap_or_default();
                let agent_service = match self.app.try_state::<Arc<crate::app::agent_service::AgentService>>() {
                    Some(s) => s.inner().clone(),
                    None => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "AI 助手服务未就绪".into(), assertion_passed: None },
                };
                // 未绑模型闸门（2026-12 口径：模型由用户自己绑，没绑给行动指引）：
                // 无人值守任务链跑到这一步才撞后端英文报错（resolve_run_model_id）
                // 太晚也看不懂——前置检查，中文指路，步骤快速失败。
                {
                    let bound = agent_service
                        .get_agent_by_id(&agent_id)
                        .ok()
                        .flatten()
                        .and_then(|a| a.model_id)
                        .map(|m| !m.trim().is_empty())
                        .unwrap_or(false);
                    if !bound {
                        return AttemptOutcome {
                            ok: false,
                            exit_code: None,
                            stdout: String::new(),
                            stderr: format!(
                                "助手「{}」未绑定模型：先到「设置 → AI 模型」完成接入，再到 AI 助手页为该助手选择模型，然后重跑本任务步骤",
                                if agent_id.is_empty() { "（未指定）" } else { &agent_id }
                            ),
                            assertion_passed: None,
                        };
                    }
                }
                let plugin_service = match self.app.try_state::<Arc<crate::app::plugin_service::PluginService>>() {
                    Some(s) => s.inner().clone(),
                    None => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "插件服务未就绪".into(), assertion_passed: None },
                };
                let terminal_service = match self.app.try_state::<Arc<crate::app::terminal_service::TerminalService>>() {
                    Some(s) => s.inner().clone(),
                    None => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: "终端服务未就绪".into(), assertion_passed: None },
                };
                // 审计会话：任务链里的 AI 执行必须可回看（标题带步骤名，聊天历史可检索）。
                let conv_id = match agent_service.create_conversation(&agent_id, &format!("自动化任务 · {}", step.name)) {
                    Ok(row) => row.id,
                    Err(e) => return AttemptOutcome { ok: false, exit_code: None, stdout: String::new(), stderr: format!("创建审计会话失败: {}", e), assertion_passed: None },
                };
                let timeout_secs = step.timeout_secs.unwrap_or(DEFAULT_AGENT_STEP_TIMEOUT);
                let outcome = tokio::time::timeout(
                    Duration::from_secs(timeout_secs),
                    crate::interface::commands::agent::run_agent_direct(
                        agent_id.clone(),
                        instruction,
                        Some(conv_id.clone()),
                        false,
                        None, // 刀 77a：自动化任务无会话级模型覆盖，用助手绑定模型
                        self.app.clone(),
                        agent_service,
                        plugin_service,
                        terminal_service,
                    ),
                )
                .await;
                match outcome {
                    Ok(Ok(final_text)) => AttemptOutcome {
                        ok: true,
                        exit_code: Some(0),
                        stdout: format!("[conversation {}]\n{}", conv_id, final_text),
                        stderr: String::new(),
                        assertion_passed: None,
                    },
                    Ok(Err(e)) => AttemptOutcome {
                        ok: false,
                        exit_code: None,
                        stdout: String::new(),
                        stderr: format!("AI 步骤失败（会话 {}）: {}", conv_id, e),
                        assertion_passed: None,
                    },
                    Err(_) => AttemptOutcome {
                        ok: false,
                        exit_code: None,
                        stdout: String::new(),
                        stderr: format!("AI 步骤超时（{}s，会话 {}）；无人值守任务请确认助手权限模式为 auto", timeout_secs, conv_id),
                        assertion_passed: None,
                    },
                }
            }
            StepType::Deploy => {
                let site_id = match &step.site_id {
                    Some(s) if !s.trim().is_empty() => s.clone(),
                    _ => {
                        return AttemptOutcome {
                            ok: false,
                            exit_code: None,
                            stdout: String::new(),
                            stderr: "部署步骤需要指定站点 ID".into(),
                            assertion_passed: None,
                        }
                    }
                };
                let data_dir = match self.app.path().app_data_dir() {
                    Ok(p) => p,
                    Err(e) => {
                        return AttemptOutcome {
                            ok: false,
                            exit_code: None,
                            stdout: String::new(),
                            stderr: format!("无法获取应用数据目录: {}", e),
                            assertion_passed: None,
                        }
                    }
                };
                // 静默进度回调：部署进度由 DeployService 内部落库 + 资源登记，
                // 自动化运行仅关心最终成功/失败（失败可触发步骤重试，保证连续性）。
                let on_progress: std::sync::Arc<dyn Fn(DeployProgress) + Send + Sync> =
                    std::sync::Arc::new(|_p| {});
                // 触发来源：自动化调度/启动触发的部署记为 scheduled，使部署历史真实反映「工作连续性」。
                let deploy_trigger = if trigger_type == "manual" { "manual" } else { "scheduled" };
                match DeployService::deploy(&self.db, &self.sftp, &site_id, &data_dir, deploy_trigger, on_progress) {
                    Ok(o) => AttemptOutcome {
                        ok: true,
                        exit_code: Some(0),
                        stdout: format!(
                            "部署完成 deployment_id={} 上传{}文件/{}字节",
                            o.deployment_id, o.uploaded_count, o.total_bytes
                        ),
                        stderr: String::new(),
                        assertion_passed: None,
                    },
                    Err(e) => AttemptOutcome {
                        ok: false,
                        exit_code: None,
                        stdout: String::new(),
                        stderr: e.to_string(),
                        assertion_passed: None,
                    },
                }
            }
            StepType::Http => {
                let url = step.http_url.clone().unwrap_or_default();
                let method = step.http_method.clone().unwrap_or_else(|| "GET".into());
                let timeout_secs = step.timeout_secs.unwrap_or(30);

                let result = tokio::time::timeout(
                    std::time::Duration::from_secs(timeout_secs),
                    async {
                        let client = reqwest::Client::builder()
                            .timeout(std::time::Duration::from_secs(timeout_secs))
                            .build()
                            .map_err(|e| e.to_string())?;

                        let mut req = match method.to_uppercase().as_str() {
                            "GET" => client.get(&url),
                            "POST" => client.post(&url),
                            "PUT" => client.put(&url),
                            "DELETE" => client.delete(&url),
                            "PATCH" => client.patch(&url),
                            "HEAD" => client.head(&url),
                            other => {
                                let m = reqwest::Method::from_bytes(other.as_bytes())
                                    .map_err(|e| format!("无效 HTTP 方法: {}", e))?;
                                client.request(m, &url)
                            }
                        };

                        // 添加请求头
                        if let Some(headers_json) = &step.http_headers {
                            if !headers_json.trim().is_empty() {
                                if let Ok(map) = serde_json::from_str::<std::collections::HashMap<String, String>>(headers_json) {
                                    let mut header_map = reqwest::header::HeaderMap::new();
                                    for (k, v) in map {
                                        if let (Ok(name), Ok(val)) = (
                                            reqwest::header::HeaderName::from_bytes(k.as_bytes()),
                                            reqwest::header::HeaderValue::from_str(&v),
                                        ) {
                                            header_map.insert(name, val);
                                        }
                                    }
                                    req = req.headers(header_map);
                                }
                            }
                        }

                        // 添加请求体
                        if let Some(body) = &step.http_body {
                            if !body.trim().is_empty() {
                                req = req.body(body.clone());
                            }
                        }

                        let resp = req.send().await.map_err(|e| e.to_string())?;
                        let status = resp.status().as_u16();
                        let text = resp.text().await.map_err(|e| e.to_string()).unwrap_or_default();

                        Ok::<_, String>((status, text))
                    },
                )
                .await;

                match result {
                    Ok(Ok((status, body))) => {
                        let ok = if let Some(expected) = step.expect_status_code {
                            status == expected
                        } else {
                            status >= 200 && status < 400
                        };
                        AttemptOutcome {
                            ok,
                            exit_code: Some(status as i32),
                            stdout: format!("HTTP {}\n{}", status, body),
                            stderr: if ok { String::new() } else { format!("HTTP 状态码 {} 不符合预期", status) },
                            assertion_passed: None,
                        }
                    }
                    Ok(Err(e)) => AttemptOutcome {
                        ok: false,
                        exit_code: None,
                        stdout: String::new(),
                        stderr: format!("HTTP 请求失败: {}", e),
                        assertion_passed: None,
                    },
                    Err(_) => AttemptOutcome {
                        ok: false,
                        exit_code: None,
                        stdout: String::new(),
                        stderr: format!("HTTP 请求超时 ({}s)", timeout_secs),
                        assertion_passed: None,
                    },
                }
            }
        }
    }
}

// ───────────────── M10-3a：LEDGER 对账注入（纯函数，单测全分支） ─────────────────

/// 从 digest 取第一个非空字符串字段（digest 字段可能是 null——坏账本也要能读出残值）。
fn digest_str<'a>(d: &'a Value, key: &str) -> &'a str {
    d.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default()
}

/// 按作业摘要生成「对账前言」+ `ledger.*` 变量表（诉求 4 的机制半）。
///
/// - `digest=None`（任务未关联作业 / 作业不可达）→ `(None, [])`：零注入，老任务行为不变；
/// - 前言只拼给 `agent_task` 步骤（runner 把"先读账本再动手"从提示词自觉升级为机制锁定）；
///   变量对所有步骤 kind 的 `{{var}}` 渲染可用（render_step 已覆盖 command/local_path/…）；
/// - `trigger="resume"` 时追加检查点对账（已完成步骤 / 采集仍为空的重采警示）；
/// - consistency ≠ ok 时明确"磁盘是唯一事实源"，不粉饰账本与产物的分歧。
pub(super) fn ledger_injection(
    digest: Option<&Value>,
    trigger: &str,
    done_step_ids: &[String],
) -> (Option<String>, Vec<(String, String)>) {
    let d = match digest {
        Some(v) => v,
        None => return (None, Vec::new()),
    };
    let job_id = digest_str(d, "jobId");
    let disk_stage = digest_str(d, "diskStage");
    let ledger_stage = digest_str(d, "stage");
    let status = digest_str(d, "status");
    let consistency = digest_str(d, "consistency");
    let next_action = digest_str(d, "nextAction");
    let suggested = digest_str(d, "suggestedNextAction");
    let pages: Vec<&str> = d
        .get("capturedPages")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();

    let mut lines: Vec<String> = Vec::new();
    lines.push(format!(
        "【反推作业对账｜自动化 runner 机制注入】job={}｜磁盘阶段={}｜账本自述={}{}｜一致性={}",
        job_id,
        if disk_stage.is_empty() { "?" } else { disk_stage },
        if ledger_stage.is_empty() { "(无账本)" } else { ledger_stage },
        if status.is_empty() { String::new() } else { format!("/{}", status) },
        if consistency.is_empty() { "?" } else { consistency },
    ));
    if !next_action.is_empty() {
        lines.push(format!("- 账本 next_action：{}", next_action));
    }
    if !suggested.is_empty() {
        lines.push(format!("- 磁盘推断下一动作：{}", suggested));
    }
    let tick = |k: &str| -> &'static str {
        if d.get("artifacts")
            .and_then(|a| a.get(k))
            .and_then(Value::as_bool)
            .unwrap_or(false)
        {
            "✓"
        } else {
            "✗"
        }
    };
    lines.push(format!(
        "- 采集样本：{} 页-视口{}｜产物链：site.ir={} blocks.map={} scene.draft={} report={}",
        pages.len(),
        if pages.is_empty() { String::new() } else { format!("（{}）", pages.join(", ")) },
        tick("siteIr"),
        tick("blocksMap"),
        tick("sceneDraft"),
        tick("report"),
    ));
    if !consistency.is_empty() && consistency != "ok" {
        lines.push(match consistency {
            "ledger-ahead" => "  ⚠ 账本超前于磁盘：磁盘产物是唯一事实源——先按磁盘推断补做缺失段，再 ledger_write 纠正账本。".into(),
            "ledger-behind" => "  ⚠ 磁盘已推进而账本未记：先 ledger_write 补记再接着干。".into(),
            _ => "  ⚠ 账本无法与磁盘对上（缺账本/词表外阶段）：以磁盘产物清单为准行动。".into(),
        });
    }
    if let Some(blocked) = d.get("blockedOn").and_then(Value::as_str).map(str::trim) {
        if !blocked.is_empty() {
            lines.push(format!("  ⚠ 账本标记阻塞：{}", blocked));
        }
    }
    if trigger == "resume" {
        if done_step_ids.is_empty() {
            lines.push("- 续跑对账：检查点无已完成步骤记录，全部步骤将重跑。".into());
        } else {
            lines.push(format!(
                "- 续跑对账：以下步骤由检查点继承、不会再执行：{}",
                done_step_ids.join(", ")
            ));
        }
        if pages.is_empty() && disk_stage == "capture" {
            lines.push("  ⚠ 但采集产物为空：第一动作仍是 capture_start，不得把上一次 run 的自述当成已采集。".into());
        }
    }
    let notes = digest_str(d, "notesExcerpt");
    if !notes.is_empty() {
        lines.push(format!("- 账本备注：{}", notes));
    }
    if let Some(arr) = d.get("logTail").and_then(Value::as_array) {
        let tails: Vec<&str> = arr.iter().rev().take(3).rev().filter_map(Value::as_str).collect();
        if !tails.is_empty() {
            lines.push(format!("- 最近账本日志：{}", tails.join(" ｜ ")));
        }
    }
    lines.push(format!(
        "- 规矩（机制要求，不是建议）：第一动作 site_reverse.ledger_read(jobId={})；磁盘已有的一律不重采、不重算；每推进一段收工 ledger_write。",
        job_id
    ));
    let preamble = lines.join("\n");

    let stage_var = if !ledger_stage.is_empty() { ledger_stage } else { disk_stage };
    let next_var = if !next_action.is_empty() { next_action } else { suggested };
    let mut pairs: Vec<(&str, &str)> = vec![
        ("ledger.jobId", job_id),
        ("ledger.stage", stage_var),
        ("ledger.diskStage", disk_stage),
        ("ledger.status", status),
        ("ledger.nextAction", next_var),
        ("ledger.suggestedNextAction", suggested),
        ("ledger.consistency", consistency),
    ];
    pairs.push(("ledger.digest", "")); // 占位：digest 是 JSON 串，单独走 push
    let mut vars_out: Vec<(String, String)> = pairs
        .into_iter()
        .filter_map(|(k, v)| if v.is_empty() { None } else { Some((k.to_string(), v.to_string())) })
        .collect();
    vars_out.push(("ledger.digest".to_string(), d.to_string()));
    (Some(preamble), vars_out)
}

#[cfg(test)]
mod ledger_tests {
    use super::*;

    fn sample_digest() -> Value {
        json!({
            "jobId": "site-a-import",
            "root": "/data",
            "jobDir": "/data/.webcraft/reverse/site-a-import",
            "hasLedger": true,
            "stage": "map",
            "status": "in_progress",
            "nextAction": "为 low-confidence 块重写提案后 emit_scene regen",
            "diskStage": "structure",
            "suggestedNextAction": "capture/ 已有 3 个页面视口样本：组装 site.ir.json，禁止重采",
            "consistency": "ledger-ahead",
            "blockedOn": null,
            "notesExcerpt": "首页 hero 用了 canvas，DOM 结构弱",
            "logTail": ["a", "b", "c", "d"],
            "capturedPages": ["home@1440", "about@1440", "about@768"],
            "artifacts": {"ledger": true, "capturedPages": ["home@1440"], "siteIr": false, "blocksMap": false, "sceneDraft": false, "report": false}
        })
    }

    #[test]
    fn no_digest_means_zero_injection() {
        let (pre, vars) = ledger_injection(None, "manual", &[]);
        assert!(pre.is_none());
        assert!(vars.is_empty());
    }

    #[test]
    fn preamble_carries_facts_and_mandatory_first_action() {
        let d = sample_digest();
        let (pre, vars) = ledger_injection(Some(&d), "manual", &[]);
        let pre = pre.expect("有摘要必有前言");
        assert!(pre.contains("site-a-import"));
        assert!(pre.contains("ledger-ahead")); // 不一致要摊开说
        assert!(pre.contains("禁止重采")); // 磁盘建议原样带上
        assert!(pre.contains("第一动作 site_reverse.ledger_read")); // 机制钩子
        assert!(pre.contains("✗")); // 样例产物链全缺 → 四枚 ✗ 如实呈现
        assert!(!pre.contains("✓"));
        // 有产物才亮 ✓（诚实性：不为缺的东西打勾）
        let mut d_full = sample_digest();
        d_full["artifacts"]["siteIr"] = json!(true);
        let (pre2, _) = ledger_injection(Some(&d_full), "manual", &[]);
        assert!(pre2.expect("前言").contains("site.ir=✓"));
        // logTail 只带最后 3 条（上下文成本控制）
        assert!(!pre.contains(" a ") && pre.contains("d"));
        // ledger.* 变量齐备且可被 {{var}} 引用
        let map: HashMap<String, String> = vars.into_iter().collect();
        assert_eq!(map["ledger.jobId"], "site-a-import");
        assert_eq!(map["ledger.stage"], "map"); // 账本自述优先（人工写的更具体）
        assert_eq!(map["ledger.diskStage"], "structure");
        assert!(map["ledger.nextAction"].contains("emit_scene"));
        assert!(map["ledger.digest"].contains("capturedPages"));
    }

    #[test]
    fn ledger_stage_falls_back_to_disk_when_no_ledger() {
        let mut d = sample_digest();
        d["stage"] = json!(null);
        d["status"] = json!(null);
        d["nextAction"] = json!(null);
        d["consistency"] = json!("no-ledger");
        let (pre, vars) = ledger_injection(Some(&d), "manual", &[]);
        assert!(pre.expect("前言").contains("(无账本)"));
        let map: HashMap<String, String> = vars.into_iter().collect();
        assert_eq!(map["ledger.stage"], "structure"); // 无账本 → 磁盘阶段兜底
        assert!(map["ledger.nextAction"].contains("禁止重采")); // next 用磁盘建议兜底
    }

    #[test]
    fn resume_trigger_reconciles_checkpoint_and_empty_capture() {
        let d = sample_digest();
        let (pre, _) = ledger_injection(Some(&d), "resume", &["s1".to_string(), "s2".to_string()]);
        let pre = pre.expect("前言");
        assert!(pre.contains("s1, s2"));
        assert!(!pre.contains("第一动作仍是 capture_start")); // 有采集样本 → 不误报缺采集
        let mut empty = sample_digest();
        empty["capturedPages"] = json!([]);
        empty["diskStage"] = json!("capture");
        let (pre2, _) = ledger_injection(Some(&empty), "resume", &[]);
        assert!(pre2.expect("前言").contains("第一动作仍是 capture_start"));
    }
}
