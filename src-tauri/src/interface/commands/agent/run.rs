use std::sync::Arc;
use std::collections::HashMap;
use tauri::{Emitter, State};
use tokio_util::sync::CancellationToken;

use crate::app::agent_service::AgentService;
use crate::app::plugin_service::PluginService;
use crate::infra::logging::debug_log;

use super::PENDING_PERMISSIONS;

mod events;
mod llm;
mod permission;
mod persist;
mod prompt;
mod repair;
mod scene;
mod tools;

use llm::build_llm_provider;

static CANCEL_TOKENS: std::sync::LazyLock<tokio::sync::Mutex<HashMap<String, CancellationToken>>> =
    std::sync::LazyLock::new(|| tokio::sync::Mutex::new(HashMap::new()));

#[tauri::command]
pub async fn run_agent(
    agent_id: String,
    message: String,
    conversation_id: Option<String>,
    disable_tools: Option<bool>,
    model_id: Option<String>,
    app_handle: tauri::AppHandle,
    service: State<'_, Arc<AgentService>>,
    plugin_service: State<'_, Arc<PluginService>>,
    terminal_service: State<'_, Arc<crate::app::terminal_service::TerminalService>>,
) -> Result<String, String> {
    run_agent_direct(
        agent_id,
        message,
        conversation_id,
        disable_tools.unwrap_or(false),
        model_id,
        app_handle,
        service.inner().clone(),
        plugin_service.inner().clone(),
        terminal_service.inner().clone(),
    )
    .await
}

/// 一次完整对话执行内核（Rust 侧可直接 await，Tauri 命令契约不变）。
///
/// 第二个调用方是自动化任务的 `agent_task` 步骤（账本第二十轮，诉求 4）：
/// 同一套 provider/模型/工具/权限/持久化装配，agent-chunk / agent-tool-call /
/// agent-done 等事件照发（带 conversationId，前端可过滤观看）。
/// 权限模式沿用 agent 自身配置——被编排进无人值守任务的 agent 建议设为 auto。
pub async fn run_agent_direct(
    agent_id: String,
    message: String,
    conversation_id: Option<String>,
    skip_tools: bool,
    model_id_override: Option<String>,
    app_handle: tauri::AppHandle,
    service: Arc<AgentService>,
    plugin_service: Arc<PluginService>,
    terminal_service: Arc<crate::app::terminal_service::TerminalService>,
) -> Result<String, String> {
    tracing::info!("[run_agent] called agent_id={}, conv_id={:?}, message_len={}, disable_tools={}", agent_id, conversation_id, message.len(), skip_tools);
    tracing::debug!("[run_agent] message preview: {}...", crate::plugins::ai_agent::engine::truncate_bytes(&message, 200));
    let agent = service.get_agent_by_id(&agent_id)?
        .ok_or_else(|| "Agent not found".to_string())?;
    let run_id = format!("agent-{}", chrono::Local::now().format("%Y%m%d-%H%M%S%3f"));
    // 刀 100 · scope 归流：运行账与引擎账走**同一把尺**（util::is_env_ops_agent）。
    // 此前这几行硬编码 env-ops scope ⇒ 在 §6 的新通道 `grep '[ai-exec]'` 里看不见
    // 一次普通运行的开工/轮转/装配/终态 —— 一个故事的账拆在两个柜子里。
    let is_env_ops = crate::plugins::ai_agent::engine::is_env_ops_agent(&agent_id);
    let log_run = |level: &str, phase: &str, event: &str, detail: &str| {
        if is_env_ops {
            debug_log::env_ops(level, &run_id, phase, event, detail);
        } else {
            debug_log::ai_exec(level, &run_id, phase, event, detail);
        }
    };
    log_run("INFO", "agent_run", "start",
        &format!("agent_id={} agent_name={} conv_id={:?} message_len={} skip_tools={}",
            agent_id, agent.name, conversation_id, message.len(), skip_tools));

    // 刀 77a：模型解析优先级 = 会话级 override（对话面板现选）> 助手绑定模型。
    // override 只影响本次运行，不写回助手 —— 换模型试跑不该改动助手的长期配置。
    let model_id = resolve_run_model_id(model_id_override.as_deref(), agent.model_id.as_deref())?;
    let mut model = service.get_model_by_id(&model_id)?
        .ok_or_else(|| "Model not found".to_string())?;
    // 刀 98 · 有序备用链的唯一解析判据（纯函数，见文件尾测试锁）。
    let chain_ids = effective_fallback_chain_ids(&agent, &model.id);
    // 刀 98 · 主模型健康轮转：只作用于**助手绑定的模型**。会话里手选的 override
    // 照选定的跑 —— 用户就是想试它，死了也该当场撞见，不该被悄悄换掉。
    let override_active = model_id_override.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    // 刀 108 · 健康账带 TTL。`health_status` 是**上次撞墙时拍的照片**，不是判决书：
    // 额度按天/按月刷新、密钥改了、本地服务起来了，照片却还挂着，而读它的两处
    // （下面的轮转 + 链上健康快照）都拿它当永久事实 —— `health_at` 此前只写不读（grep 证实）。
    // 后果：一枚模型一旦被打上 unreachable，除非整链全死触发探测、或用户手动测试，永不归队。
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    // 这轮跑要不要用工具 = 装配面唯一需要知道的"角色"信息（刀 110）
    let needs_tools = !skip_tools;
    let primary_dead = health_blocks_role_now(&model.health_status, model.health_at, now_ms, HEALTH_TTL_MS, needs_tools);
    if !primary_dead && model.health_status == "unreachable" {
        // 标记过期 ⇒ 本轮按"可试"派上：活了由 health sink 清账，又死了会重新拍照
        log_run("INFO", "agent_run", "health_expired",
            &format!("主模型 {} 的健康标记({})已超过 TTL({}s) ⇒ 本轮降级为可试",
                model.ref_key, model.health_status, HEALTH_TTL_MS / 1000));
    }
    if !override_active && primary_dead {
        let mut rotated = false;
        for cid in &chain_ids {
            if let Ok(Some(cm)) = service.get_model_by_id(cid) {
                if !health_blocks_role_now(&cm.health_status, cm.health_at, now_ms, HEALTH_TTL_MS, needs_tools) {
                    log_run("INFO", "agent_run", "model_rotated",
                        &format!("primary {} 已标不可达 ⇒ 链上顶主为 {}（chat 不出声，健康徽标为准）", model.ref_key, cm.ref_key));
                    model = cm;
                    rotated = true;
                    break;
                }
            }
        }
        if !rotated {
            // 刀 100：轮转失败也要有账 —— 不然"为什么还是派死人上场"只能靠猜
            log_run("WARN", "agent_run", "rotation_no_healthy",
                &format!("primary {} 已标不可达，链上无健康枚可顶 ⇒ 照派主模型（撞死走换链）chain={:?}",
                    model.ref_key, chain_ids));
        }
    }

    let endpoint = service.get_endpoint_by_id(&model.endpoint_id)?
        .ok_or_else(|| "Endpoint not found".to_string())?;

    let provider = service.get_provider_by_id(&endpoint.provider_id)?
        .ok_or_else(|| "Provider not found".to_string())?;

    let (llm_provider_arc, is_ollama) = build_llm_provider(&provider, &endpoint);

    tracing::info!("[run_agent] provider setup: agent={}, model={}, provider_type={}, endpoint={}, api_type={}",
        agent_id, model.ref_key,
        if is_ollama { "ollama_native" } else { "openai_compat" },
        endpoint.base_url, endpoint.api_type);

    // 刀 98：**有序备用链装配（无上限）**。逐枚解析 model→endpoint→provider；
    // 解析失败的条目（已删除/断链）跳过并记录日志 —— 单条异常配置不得阻塞整条链路。
    let mut fallback_chain: Vec<crate::plugins::ai_agent::engine::ChainSlot> = Vec::new();
    let mut chain_skipped: Vec<String> = Vec::new();
    let mut unhealthy_in_chain = 0usize;
    for cid in &chain_ids {
        if cid == &model.id {
            continue; // 轮转后的主模型不回头当自己的备用
        }
        let fb_model = match service.get_model_by_id(cid) {
            Ok(Some(m)) => m,
            _ => {
                chain_skipped.push(format!("{}:模型解析不到(已删?)", cid));
                log_run("WARN", "model", "chain_skip", &format!("备用链模型 {} 解析不到（已删？）⇒ 跳过该枚", cid));
                continue;
            }
        };
        let fb_endpoint = match service.get_endpoint_by_id(&fb_model.endpoint_id) {
            Ok(Some(e)) => e,
            _ => {
                chain_skipped.push(format!("{}:接入点缺失", fb_model.ref_key));
                log_run("WARN", "model", "chain_skip", &format!("备用链模型 {} 的接入点缺失 ⇒ 跳过该枚", fb_model.ref_key));
                continue;
            }
        };
        let fb_provider_row = match service.get_provider_by_id(&fb_endpoint.provider_id) {
            Ok(Some(p)) => p,
            _ => {
                chain_skipped.push(format!("{}:provider缺失", fb_model.ref_key));
                log_run("WARN", "model", "chain_skip", &format!("备用链模型 {} 的 provider 缺失 ⇒ 跳过该枚", fb_model.ref_key));
                continue;
            }
        };
        let (fb_provider, _fb_is_ollama) = build_llm_provider(&fb_provider_row, &fb_endpoint);
        // 刀 104：装配时拍健康快照。`unreachable`（含"额度烧完"这类）仍入链但排到队尾，
        // 接班选择在 try_fallback 侧执行：有健康枚 ⇒ 死枚不占重试预算；全死 ⇒ 整链探测兜底
        // （健康账可能误判/已恢复），探活成功由 health sink 清账复活。
        let fb_healthy = !health_blocks_role_now(&fb_model.health_status, fb_model.health_at, now_ms, HEALTH_TTL_MS, needs_tools);
        if !fb_healthy {
            unhealthy_in_chain += 1;
        }
        // 刀 108 · 第四元 = 该枚上下文窗口（0=未知）：接班不只看谁活着，还得装得下这条会话
        fallback_chain.push((fb_provider, fb_model.ref_key.clone(), fb_healthy, fb_model.context_window));
    }
    // 刀 104：健康枚优先顶前（稳定排序 = 健康枚之间、死枚之间维持用户配置的接班次序）
    fallback_chain.sort_by_key(|(_, _, healthy, _)| !*healthy);
    // 刀 100 · 接班名册装配账：配置了哪些、真装上了哪些、坏的为什么被跳 —— 开工前就可对
    log_run("INFO", "model", "chain_assembled",
        &format!("configured={} usable={} unhealthy_in_chain={} primary={} health={} override={} chain_ids=[{}] skipped=[{}]",
            chain_ids.len(), fallback_chain.len(), unhealthy_in_chain, model.ref_key,
            if model.health_status.is_empty() { "ok" } else { &model.health_status },
            override_active,
            chain_ids.join(","),
            chain_skipped.join(" | ")));

    let tools = Arc::new(tokio::sync::Mutex::new(crate::plugins::ai_agent::engine::ToolRegistry::new()));

    // 空 tool_ids 表示「全部工具」：注册所有内置工具 + 全部已启用插件工具。
    let effective_tool_ids = tools::resolve_effective_tool_ids(&agent, &plugin_service);

    if !skip_tools {
        tools::register_agent_tools(
            &tools,
            &agent,
            &effective_tool_ids,
            service.db(),
            service.terminal(),
            &plugin_service,
            &service,
            app_handle.clone(),
        ).await;
    }

    let conv_id = conversation_id.unwrap_or_else(|| {
        uuid::Uuid::new_v4().to_string()
    });

    let cancel_token = CancellationToken::new();
    let cancel_token_clone = cancel_token.clone();
    {
        let mut tokens = CANCEL_TOKENS.lock().await;
        // 如果已有旧的取消令牌，先取消（防止之前的会话残留）
        if let Some(old_token) = tokens.get(&conv_id) {
            tracing::warn!("[run_agent] found stale cancel token for {}, cancelling first", conv_id);
            old_token.cancel();
        }
        tokens.insert(conv_id.clone(), cancel_token_clone);
    }

    // 清理可能残留的权限请求
    {
        let mut pending_perms = PENDING_PERMISSIONS.lock().await;
        if pending_perms.remove(&conv_id).is_some() {
            tracing::warn!("[run_agent] cleaned up stale permission request for {}", conv_id);
        }
    }

    let mut system_prompt = prompt::build_system_prompt(
        &agent,
        &effective_tool_ids,
        &plugin_service,
        skip_tools,
    );

    let permission_mode = match agent.permission_mode.as_str() {
        "auto" => crate::plugins::ai_agent::permission::PermissionMode::Auto,
        _ => crate::plugins::ai_agent::permission::PermissionMode::Confirm,
    };

    let permission_requester = permission::build_permission_requester(
        conv_id.clone(),
        agent.id.clone(),
        app_handle.clone(),
        service.db(),
    );

    // 场景化上下文注入：把会话 metadata 中的目标终端会话/站点信息注入 system prompt。
    let mut auto_continue_rd = false;
    if let Ok(Some(conv_row)) = service.find_conversation(&conv_id) {
        if !conv_row.compaction_summary.is_empty() {
            system_prompt.push_str(&format!(
                "\n\n[Previous Conversation Summary]\n{}\n[/Previous Conversation Summary]",
                conv_row.compaction_summary
            ));
        }
        if !conv_row.metadata.is_empty() && conv_row.metadata != "{}" {
            if let Ok(meta) = serde_json::from_str::<serde_json::Value>(&conv_row.metadata) {
                scene::check_external_session_alive(&meta, &terminal_service, &run_id)?;
                auto_continue_rd = scene::inject_scene_context(&mut system_prompt, &meta, &terminal_service);
            }
        }
    }

    if let Ok(Some(conv_meta_row)) = service.find_conversation(&conv_id) {
        prompt::push_language_rule(&mut system_prompt, &conv_meta_row.metadata);
    }

    // 刀 105（李先生点名：大项目不许跑一半停下来等人）：反推工作台专属助手的会话
    // = 无人值守续跑对象。换模（刀98/104）/压缩（刀77b）本就自动，这一把补上
    // "模型中途返回纯文本就停"这一段：引擎自动注入画布口径的续跑提醒（上限 10 次 + max_iterations 双兜底）。
    let studio_scene = crate::plugins::ai_agent::engine::is_reverse_studio_agent(&agent.id);
    if studio_scene {
        scene::inject_studio_unattended(&mut system_prompt);
    }

    let mut engine_builder = crate::plugins::ai_agent::engine::AgentEngine::new(
        llm_provider_arc.clone(),
        tools,
        model.ref_key.clone(),
        system_prompt.clone(),
        agent.temperature,
        agent.max_iterations,
    )
    .with_cancel_token(cancel_token)
    .with_agent_id(agent.id.clone())
    // 刀 99：把 run_id 交给引擎 —— 引擎内换模/健康账等打点（retry.rs）此前无身份证，
    // 全靠这条把一次运行的 `[ai-exec]` 行串到同一条链上。
    .with_run_id(&run_id)
    .with_permission_mode(permission_mode)
    .with_always_allowed_tools(agent.always_allowed_tools.clone())
    .with_permission_requester(permission_requester)
    .with_auto_continue(auto_continue_rd || studio_scene)
    .with_studio_scene(studio_scene)
    .with_max_tokens(model.max_tokens)
    // 刀 77b：把模型表里的窗口大小交给引擎 —— 此前从不传 ⇒ estimate 恒 None、
    // 压缩永不触发（r131 抓出的死链）。0 = 未知时引擎按 max_estimated_tokens 兜底。
    .with_context_window(model.context_window)
    // 视觉回读闸门：agent 有效模型集含视觉模型才打开。打开后引擎允许带图历史送上线路；
    // 关闭则一律纯文本（与 preview_screenshot 工具层 vision_enabled 双保险）。
    .with_vision_enabled(service.agent_supports_vision(&agent));

    if !fallback_chain.is_empty() {
        engine_builder = engine_builder.with_fallback_chain(fallback_chain);
    }
    // 刀 98 · 健康落账装配：引擎报 ref_key，这里按名寻行写库。记账失败只进日志，
    // **永不**反压模型调用（引擎侧同样吞回调错，两处只保一层响）。
    {
        let svc_for_health = service.clone();
        engine_builder = engine_builder.with_model_health_sink(Arc::new(
            move |ref_key: String, status: String, error: String| {
                if let Err(e) = svc_for_health.set_model_health_by_ref_key(&ref_key, &status, &error) {
                    // 刀 100：健康落账失败从裸 warn 提级入流 —— 徽标和日志对不上是最坑的账
                    debug_log::ai_exec("ERROR", "", "model", "health_persist_failed",
                        &format!("model={} status={} err={}", ref_key, status, debug_log::clamp(&e, 160)));
                }
            },
        ));
    }

    // 刀 58（李先生口径：「切换了哪个模型要明说、要联动」）：备用链换模 → `agent-model-switch`
    // 事件推给所有窗口（工作台头部/机器人图标旁/模型下拉实时联动真正在用的模型）。
    // 发射失败只丢一次显示联动，绝不影响运行（与 health sink 同一哲学）。
    {
        let app_for_switch = app_handle.clone();
        let conv_for_switch = conv_id.clone();
        engine_builder = engine_builder.with_model_switch_sink(Arc::new(move |from: String, to: String, reason: String| {
            if let Err(e) = app_for_switch.emit("agent-model-switch", serde_json::json!({
                "conversationId": conv_for_switch,
                "fromModel": from,
                "toModel": to,
                "reason": reason,
            })) {
                debug_log::ai_exec("WARN", "", "model", "switch_emit_failed",
                    &format!("to={} err={}", conv_for_switch, debug_log::clamp(&format!("{:?}", e), 160)));
            }
        }));
    }

    // 环境修复类 agent：启用修复计划追踪 + 注入历史经验
    let is_env_fix_agent = agent.id == "env-fix-assistant"
        || agent.id.contains("env-fix");
    if is_env_fix_agent {
        engine_builder = repair::configure_repair_engine(
            engine_builder,
            &agent,
            &plugin_service,
            &app_handle,
            &conv_id,
            &system_prompt,
            &message,
            &llm_provider_arc,
            &model.ref_key,
            is_ollama,
        );
    }

    let engine = engine_builder
        .with_memory_auto_summary(true, "daily", 6);

    let mut history: Vec<crate::plugins::ai_agent::provider::ChatMessage> = if let Ok(db_msgs) = service.list_messages(&conv_id) {
        tracing::info!("[run_agent] loaded {} messages from DB for conv_id={}", db_msgs.len(), conv_id);
        db_msgs.iter().map(|m| {
            let tool_calls: Option<Vec<crate::plugins::ai_agent::provider::ToolCall>> = 
                if m.tool_calls.is_empty() || m.tool_calls == "[]" {
                    None
                } else {
                    serde_json::from_str(&m.tool_calls).ok()
                };
            let tool_call_id = if m.role == "tool" {
                Some(m.id.strip_prefix("tool-")
                    .map(|s| {
                        let parts: Vec<&str> = s.splitn(2, '-').collect();
                        parts.get(1).map(|p| p.to_string()).unwrap_or_else(|| m.id.clone())
                    })
                    .unwrap_or_else(|| m.id.clone()))
            } else {
                None
            };
            crate::plugins::ai_agent::provider::ChatMessage {
                role: m.role.clone(),
                content: m.content.clone(),
                reasoning_content: None,
                tool_calls,
                tool_call_id,
            
                images: None,}
        }).collect::<Vec<_>>()
    } else {
        Vec::new()
    };

    // Deduplicate: the frontend saves the user message to DB before calling run_agent,
    // so the same message appears in both history and the `message` parameter.
    // Remove the last message from history if it's a user message matching the current input,
    // to avoid sending duplicate messages to the LLM.
    if let Some(last) = history.last() {
        if last.role == "user" && last.content == message {
            tracing::info!("[run_agent] deduplicating: removing last user message from history (matches current input)");
            history.pop();
        }
    }

    let old_fingerprints = persist::message_fingerprints(&history);

    tracing::info!("[run_agent] history after dedup: {} messages, old_fingerprints: {}", history.len(), old_fingerprints.len());

    let (message_persister, persisted_ids, persister_run_ts) =
        persist::create_message_persister(service.clone(), conv_id.clone());

    let mut engine = engine.with_message_persister(message_persister);

    // 记忆相关性检索：基于用户消息搜索相关记忆，注入到对话上下文中
    // 这样比全部加载更节省 token，且更有针对性
    let enhanced_message = if prompt::agent_uses_tool(&agent, "memory") {
        let agent_memory_dir = plugin_service.data_dir()
            .join("agents").join(&agent.id);
        let memory_tool = crate::plugins::ai_agent::memory_tool::MemoryTool::new(agent_memory_dir);
        let relevant = memory_tool.search_relevant_for_prompt(&message, 15);
        if !relevant.is_empty() {
            format!("{}\n\n{}", relevant.trim(), message)
        } else {
            message
        }
    } else {
        message
    };

    // 标记会话为运行中
    if let Err(e) = service.update_conversation_status(&conv_id, "running") {
        tracing::warn!("[run_agent] failed to set conversation status to running: {}", e);
    }

    let chunk_counter = Arc::new(std::sync::atomic::AtomicUsize::new(0));

    tracing::info!("[run_agent] starting engine.run, conv_id={}", conv_id);
    log_run("INFO", "agent_run", "engine_start",
        &format!("conv_id={} tools_enabled={} max_iterations={}", conv_id, !skip_tools, agent.max_iterations));

    let result = engine.run(&enhanced_message, history,
        events::make_chunk_emitter(app_handle.clone(), conv_id.clone(), chunk_counter.clone()),
        events::make_tool_emitter(app_handle.clone(), conv_id.clone()),
        events::make_status_emitter(app_handle.clone(), conv_id.clone()),
    ).await;

    let total_chunks = chunk_counter.load(std::sync::atomic::Ordering::Relaxed);
    tracing::info!("[run_agent] engine.run completed, result={}, conv_id={}, total_chunks={}", result.is_ok(), conv_id, total_chunks);
    log_run(if result.is_ok() { "INFO" } else { "ERROR" }, "agent_run", "engine_done",
        &format!("success={} total_chunks={} conv_id={}", result.is_ok(), total_chunks, conv_id));

    // 标记会话为空闲（运行结束）
    if let Err(e) = service.update_conversation_status(&conv_id, "idle") {
        tracing::warn!("[run_agent] failed to set conversation status to idle: {}", e);
    }

    {
        let mut tokens = CANCEL_TOKENS.lock().await;
        tokens.remove(&conv_id);
    }

    // 清理待处理的权限请求（如果有的话）
    {
        let mut pending_perms = PENDING_PERMISSIONS.lock().await;
        if pending_perms.remove(&conv_id).is_some() {
            tracing::warn!("[run_agent] cleaning up stale permission request for {}", conv_id);
        }
    }

    match result {
        Ok(run_result) => {
            tracing::info!("[run_agent] run_result: final_content_len={}, total_messages={}", run_result.final_content.len(), run_result.messages.len());
            let already_persisted: Vec<String> = persisted_ids.lock()
                .map_err(|e| format!("Agent persister error: {}", e))?.drain(..).collect();
            tracing::info!(
                "[run_agent] {} messages already persisted incrementally, checking for any missed",
                already_persisted.len()
            );
            persist::final_sweep_persist(
                &service,
                &conv_id,
                &run_result.messages,
                &old_fingerprints,
                &already_persisted,
                persister_run_ts,
            );

            if let Err(e) = service.touch_conversation(&conv_id) {
                tracing::warn!("[run_agent] failed to touch conversation {}: {}", conv_id, e);
            }

            tracing::info!("[run_agent] emitting agent-done, conv_id={}, response_len={}", conv_id, run_result.final_content.len());
            if let Err(e) = app_handle.emit("agent-done", serde_json::json!({
                "conversationId": conv_id,
                "response": run_result.final_content,
            })) {
                tracing::warn!("[run_agent] failed to emit agent-done for {}: {}", conv_id, e);
            }
            tracing::info!("[run_agent] agent-done emitted successfully, conv_id={}", conv_id);
            Ok(run_result.final_content)
        }
        Err(e) => {
            tracing::error!("[run_agent] engine.run failed: {}, conv_id={}", e, conv_id);
            log_run("ERROR", "agent_run", "engine_failed",
                &format!("error={} conv_id={} —— 聊天流同文（agent-error 事件原文转发）", debug_log::clamp(&e, 300), conv_id));
            if let Err(emit_err) = app_handle.emit("agent-error", serde_json::json!({
                "conversationId": conv_id,
                "error": e,
            })) {
                tracing::warn!("[run_agent] failed to emit agent-error for {}: {}", conv_id, emit_err);
            }
            tracing::info!("[run_agent] agent-error emitted, conv_id={}", conv_id);
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn stop_agent(
    conversation_id: String,
) -> Result<bool, String> {
    tracing::info!("[stop_agent] called, conversation_id={}", conversation_id);

    // 1. 触发取消令牌
    let tokens: tokio::sync::MutexGuard<'_, HashMap<String, CancellationToken>> = CANCEL_TOKENS.lock().await;
    let cancelled = if let Some(token) = tokens.get(&conversation_id) {
        token.cancel();
        tracing::info!("[stop_agent] cancellation token triggered for {}", conversation_id);
        true
    } else {
        tracing::warn!("[stop_agent] no cancellation token found for {}", conversation_id);
        false
    };
    drop(tokens);

    // 2. 清理待处理的权限请求（拒绝并移除）
    let mut pending_perms = PENDING_PERMISSIONS.lock().await;
    if let Some((tx, _agent_id, tool_name)) = pending_perms.remove(&conversation_id) {
        tracing::info!("[stop_agent] cleaning up pending permission request for {} (tool: {})",
            conversation_id, tool_name);
        let _ = tx.send((false, false)); // 拒绝权限请求
    }
    drop(pending_perms);

    Ok(cancelled)
}

/// 刀 77a：模型解析优先级 —— 会话级 override > 助手绑定。空串视为未设置。
pub fn resolve_run_model_id(override_id: Option<&str>, agent_model: Option<&str>) -> Result<String, String> {
    override_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| agent_model.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .ok_or_else(|| "Agent has no model configured".to_string())
}

/// 刀 98：**有效备用链的唯一解析判据**（纯函数锁死，装配与测试共用）。
/// 规则：`fallback_model_ids` 优先；为空 ⇒ 旧单列升格为单元素链（存量配置零迁移）。
/// 去空串、去重、**去主模型自己**（给自己接班 = 死循环换模型）。
/// 刀 108 · 不可达标记的保质期：**30 分钟**。
/// 取这个值的理由（不是随手数）：① 短于一轮长反推作业 ⇒ 同一次作业内不会中途把死枚当活枚反复烧预算；
/// ② 长于"改完 key / 重启本地服务"的人工反应时间 ⇒ 用户修好了不必手动去点测试清账；
/// ③ 真死透的代价封顶 = 每 30 分钟一次撞墙（撞完重新拍照，又续 30 分钟）。
pub const HEALTH_TTL_MS: i64 = 30 * 60 * 1000;

/// 刀 108 · 健康账 TTL 判据（唯一读 `health_at` 的地方，纯函数可单测）。
/// `unreachable` 只是上次撞墙的照片：超过 ttl 就**降级为可试**（额度会刷新、密钥会被修好），
/// 但**时间戳缺失(<=0) 时尊重标记**视为死 —— 没有时间戳 = 不知道拍了多久，不敢当新鲜的可试。
/// 时钟回拨（health_at 在未来）也按"新鲜"处理：宁可多试一次，不发永久判决。
/// 新鲜度唯一的尺（**只有这一处**算年龄，两种挡道标记共用）：
/// 无时间戳(<=0) ⇒ 尊重标记按新鲜；时钟回拨 ⇒ 按新鲜（宁多试一次，不发永久判决）。
pub fn health_mark_is_fresh(health_at: i64, now_ms: i64, ttl_ms: i64) -> bool {
    if health_at <= 0 {
        return true;
    }
    now_ms.saturating_sub(health_at) <= ttl_ms
}

pub fn health_is_dead_now(status: &str, health_at: i64, now_ms: i64, ttl_ms: i64) -> bool {
    status == "unreachable" && health_mark_is_fresh(health_at, now_ms, ttl_ms)
}

/// 刀 110 · **按这轮活儿的角色**决定一枚模型的健康标记挡不挡路（纯函数 + 锁）。
///
/// 刀 104 之前只有"活没活"一维；`no_tools` 是另一种"活着但干不了这活"：
/// 把依赖 `canvas_ops` 的反推作业换给一枚不会发 function calling 的模型，
/// 表现为"仅返回文本未执行切换"，而链路却记录了一次**成功**的 `switched`。
///
/// * `needs_tools = false`（纯对话 / `skip_tools`）⇒ 只有真·不可达挡路，`no_tools` 放行；
/// * `needs_tools = true`（工作台、任何带工具的智能体）⇒ `no_tools` 同样让位。
///
/// 两者共用同一条 TTL：过期 ⇒ 归队可试（用户升级了本地模型不必手动清账）。
pub fn health_blocks_role_now(
    status: &str, health_at: i64, now_ms: i64, ttl_ms: i64, needs_tools: bool,
) -> bool {
    match status {
        "unreachable" => health_mark_is_fresh(health_at, now_ms, ttl_ms),
        "no_tools" => needs_tools && health_mark_is_fresh(health_at, now_ms, ttl_ms),
        _ => false,
    }
}

/// 刀 108 · 备用链一枚的形状（含窗口），见 `engine::types::ChainSlot`。
pub fn effective_fallback_chain_ids(
    agent: &crate::infra::storage::agent_repo::AiAgentRow,
    primary_model_id: &str,
) -> Vec<String> {
    let raw: Vec<String> = if !agent.fallback_model_ids.is_empty() {
        agent.fallback_model_ids.clone()
    } else if let Some(legacy) = agent.fallback_model_id.as_ref() {
        vec![legacy.to_string()]
    } else {
        Vec::new()
    };
    let mut seen = std::collections::HashSet::new();
    raw.into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != primary_model_id && seen.insert(s.clone()))
        .collect()
}

#[cfg(test)]
mod model_override_tests {
    use super::*;

    #[test]
    fn conversation_override_wins_over_agent_model() {
        assert_eq!(resolve_run_model_id(Some("m_b"), Some("m_a")).unwrap(), "m_b");
    }

    #[test]
    fn blank_or_empty_override_falls_back_to_agent_model() {
        assert_eq!(resolve_run_model_id(Some("   "), Some("m_a")).unwrap(), "m_a");
        assert_eq!(resolve_run_model_id(None, Some("m_a")).unwrap(), "m_a");
    }

    #[test]
    fn no_anywhere_model_is_an_error_not_a_panic() {
        assert!(resolve_run_model_id(Some(""), None).is_err());
    }

    // ── 刀 98 · 备用链解析锁 ──
    fn agent_row(legacy: Option<&str>, chain: &[&str]) -> crate::infra::storage::agent_repo::AiAgentRow {
        crate::infra::storage::agent_repo::AiAgentRow {
            id: "a".into(), name: "n".into(), description: String::new(),
            model_id: Some("m_main".into()), system_prompt: String::new(),
            temperature: 0.7, max_iterations: 10, tool_ids: vec![],
            trigger_type: "manual".into(), auto_confirm: false,
            permission_mode: "confirm".into(), always_allowed_tools: vec![],
            fallback_model_id: legacy.map(String::from),
            fallback_model_ids: chain.iter().map(|s| s.to_string()).collect(),
            workspace_dir: String::new(), created_at: 0, updated_at: 0,
        }
    }

    #[test]
    fn chain_prefers_new_column_and_drops_primary_blanks_dups() {
        let a = agent_row(Some("m_legacy"), &["m_b", " m_a ", "m_b", "", "m_main"]);
        assert_eq!(effective_fallback_chain_ids(&a, "m_main"), vec!["m_b".to_string(), "m_a".to_string()]);
    }

    #[test]
    fn legacy_column_upgrades_to_one_element_chain() {
        let a = agent_row(Some("m_legacy"), &[]);
        assert_eq!(effective_fallback_chain_ids(&a, "m_main"), vec!["m_legacy".to_string()]);
        let b = agent_row(Some("   "), &[]);
        assert!(effective_fallback_chain_ids(&b, "m_main").is_empty(), "空白旧列不算链");
        let c = agent_row(None, &[]);
        assert!(effective_fallback_chain_ids(&c, "m_main").is_empty());
    }

    #[test]
    fn chain_of_only_the_primary_yields_empty() {
        let a = agent_row(None, &["m_main"]);
        assert!(effective_fallback_chain_ids(&a, "m_main").is_empty(), "给自己接班 = 死循环换模型，必须空");
    }
}

/// 刀 108 · 健康账 TTL 锁。核心口径：`unreachable` 是**上次撞墙拍的照片**，不是判决书 ——
/// 没有保质期，一次额度耗尽就把这枚模型永久逐出轮转与接班名册（`health_at` 此前只写不读）。
#[cfg(test)]
mod health_ttl_tests {
    use super::health_is_dead_now;
    use super::HEALTH_TTL_MS;

    const NOW: i64 = 1_700_000_000_000;

    #[test]
    fn fresh_unreachable_mark_still_counts_as_dead() {
        assert!(health_is_dead_now("unreachable", NOW - 60_000, NOW, HEALTH_TTL_MS),
            "一分钟前刚撞死 ⇒ 本轮仍要让位（这就是刀 104 省下的重试预算）");
    }

    #[test]
    fn expired_mark_ages_back_into_the_pool() {
        assert!(!health_is_dead_now("unreachable", NOW - HEALTH_TTL_MS - 1, NOW, HEALTH_TTL_MS),
            "刚过保质期 ⇒ 降级为可试：额度会刷新、密钥会被修好，不能一次撞墙就永久逐出");
    }

    #[test]
    fn healthy_and_never_marked_are_not_dead() {
        assert!(!health_is_dead_now("ok", NOW, NOW, HEALTH_TTL_MS));
        assert!(!health_is_dead_now("", NOW - 10 * 60_000, NOW, HEALTH_TTL_MS), "空串 = 从未标过 = 未知");
    }

    #[test]
    fn mark_without_timestamp_is_respected_and_clock_skew_stays_fresh() {
        assert!(health_is_dead_now("unreachable", 0, NOW, HEALTH_TTL_MS),
            "没有时间戳 = 不知道这照片拍了多久 ⇒ 保守尊重标记");
        assert!(health_is_dead_now("unreachable", NOW + 9_999_999, NOW, HEALTH_TTL_MS),
            "时钟回拨按'新鲜'处理，绝不因为脏时间戳发出永久判决");
    }

    #[test]
    fn no_tools_blocks_only_runs_that_need_tools() {
        use super::health_blocks_role_now;
        let at = NOW - 60_000;
        assert!(health_blocks_role_now("no_tools", at, NOW, HEALTH_TTL_MS, true),
            "吃 tool_calls 的活儿（反推工作台）：不会发工具调用的枚必须让位");
        assert!(!health_blocks_role_now("no_tools", at, NOW, HEALTH_TTL_MS, false),
            "纯对话轮不该被 no_tools 挡住 —— 它聊天是好的");
        assert!(!health_blocks_role_now("no_tools", NOW - HEALTH_TTL_MS - 1, NOW, HEALTH_TTL_MS, true),
            "过期即归队：用户升级了本地模型不必手动清账");
    }

    #[test]
    fn unreachable_blocks_both_roles_but_no_tools_does_not() {
        use super::health_blocks_role_now;
        let at = NOW - 60_000;
        assert!(health_blocks_role_now("unreachable", at, NOW, HEALTH_TTL_MS, true));
        assert!(health_blocks_role_now("unreachable", at, NOW, HEALTH_TTL_MS, false),
            "连不上的模型纯对话也用不了 ⇒ 两种角色都挡（这正是它与 no_tools 的分工）");
        assert!(!health_blocks_role_now("", at, NOW, HEALTH_TTL_MS, true), "没标过 = 可试");
    }

    #[test]
    fn ttl_is_thirty_minutes_by_design() {
        // 改这个值要连带改注释里的三条理由（一轮作业内不翻转 / 够人工修 key / 死透代价封顶）
        assert_eq!(HEALTH_TTL_MS, 30 * 60 * 1000);
    }
}
