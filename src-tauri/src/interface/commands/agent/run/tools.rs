use std::sync::Arc;

use crate::app::agent_service::AgentService;
use crate::app::plugin_service::PluginService;
use crate::app::terminal_service::TerminalService;
use crate::infra::storage::agent_repo::AiAgentRow;
use crate::infra::storage::database::Database;
use crate::plugins::ai_agent::engine::ToolRegistry;

/// 内置工具全集（9 枚）。测试锁住 canvas_ops/file 在内 ⇒ 谁摘谁红。
pub const BUILTIN_TOOL_IDS: [&'static str; 9] = ["terminal", "file", "command_history", "terminal_session", "plugin_manager", "memory", "repair_kb", "site_reverse", "canvas_ops"];

/// 纯函数版解析：内置全集 + 给定插件工具名（去重保序）。
pub fn full_tool_ids(plugin_tool_names: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut effective_tool_ids: Vec<String> = BUILTIN_TOOL_IDS.iter().map(|s| s.to_string()).collect();
    for name in plugin_tool_names {
        if !effective_tool_ids.contains(&name) {
            effective_tool_ids.push(name);
        }
    }
    effective_tool_ids
}

/// 解析该 agent 实际生效的工具 id 列表。
///
/// 裁决（2026-11-02 李先生）：**所有 AI 助手的工具默认全部开放** ——
/// 项目内置工具 + 已启用插件工具一律可用，`agent.tool_ids` 不再作为运行期限缩。
/// 逐助手勾工具没有安全收益（执行确认归 permission_mode / always_allowed_tools 管），
/// 只会造出「反推工作台开工被自己的工具面拦死」这类死路。
/// `tool_ids` 唯一剩余语义：prompt.rs 的 site_reverse 旧管线说明书按显式 opt-in 注入
/// （kickoffBrief 明令禁止旧管线回潮 —— 那是产品裁决不是工具权限，不得被"全开"顺带复活）。
pub fn resolve_effective_tool_ids(
    _agent: &AiAgentRow,
    plugin_service: &PluginService,
) -> Vec<String> {
    let plugins = plugin_service.list_plugins().unwrap_or_default();
    let mut names: Vec<String> = Vec::new();
    for p in &plugins {
        if p.enabled {
            for t in &p.tools {
                names.push(t.name.clone());
            }
        }
    }
    full_tool_ids(names)
}

#[cfg(test)]
mod tool_open_tests {
    use super::*;

    #[test]
    fn builtin_floor_keeps_the_two_hands_of_reverse_studio() {
        assert!(BUILTIN_TOOL_IDS.contains(&"canvas_ops"), "canvas_ops 是反推主线的唯一画布手，被摘 = 主线死锁红");
        assert!(BUILTIN_TOOL_IDS.contains(&"file"), "file 是读目标项目的唯一眼");
        assert_eq!(BUILTIN_TOOL_IDS.len(), 9);
    }

    #[test]
    fn full_tool_ids_starts_from_the_floor_and_dedups_plugins() {
        // 裁决核心：任何 agent（含窄白名单的内置专属助手）拿到的都是全集起步。
        let got = full_tool_ids(vec!["file".to_string(), "notify".to_string()]);
        let floor: Vec<String> = BUILTIN_TOOL_IDS.iter().map(|s| s.to_string()).collect();
        assert_eq!(got[..9], floor[..]);
        assert_eq!(got.len(), 10, "同名去重、新名追加");
        assert!(got.iter().any(|t| t == "notify"));
    }
}

/// 注册 agent 可用的内置工具与已启用插件工具。
pub async fn register_agent_tools(
    tools: &Arc<tokio::sync::Mutex<ToolRegistry>>,
    agent: &AiAgentRow,
    effective_tool_ids: &[String],
    db: Arc<Database>,
    terminal_svc: Arc<TerminalService>,
    plugin_service: &Arc<PluginService>,
    service: &Arc<AgentService>,
    app_handle: tauri::AppHandle,
) {
    for tool_id in effective_tool_ids {
        match tool_id.as_str() {
            "terminal" => {
                // 反推工作站：参考目录只读是硬要求，shell 可写任意位置，
                // 故不向该代理暴露 terminal（读改用 file 工具）。
                if crate::plugins::ai_agent::engine::is_reverse_studio_agent(&agent.id) {
                    continue;
                }
                let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::terminal_tool::TerminalTool::new().with_working_dir(ws_dir.to_string_lossy().to_string())));
            }
            "file" => {
                let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
                let mut reg = tools.lock().await;
                // 反推工作站：把写操作收窄到代理自身 workspace（参考目录对其写操作即只读）。
                let file_tool = if crate::plugins::ai_agent::engine::is_reverse_studio_agent(&agent.id) {
                    crate::plugins::ai_agent::file_tool::FileTool::new(ws_dir.clone())
                        .with_writable_roots(vec![ws_dir.join("output")])
                } else {
                    crate::plugins::ai_agent::file_tool::FileTool::new(ws_dir)
                };
                reg.register(Arc::new(file_tool));
            }
            "command_history" => {
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::command_history_tool::CommandHistoryTool::new(db.clone())));
            }
            "terminal_session" => {
                // 反推工作站：与 terminal 同理，不暴露可写任意位置的会话终端。
                if crate::plugins::ai_agent::engine::is_reverse_studio_agent(&agent.id) {
                    continue;
                }
                let mut reg = tools.lock().await;
                let kb_dir = plugin_service.data_dir()
                    .join("agents").join(&agent.id);
                let audit_log = std::sync::Arc::new(
                    crate::plugins::ai_agent::command_audit::CommandAuditLog::new(kb_dir)
                );
                reg.register(Arc::new(crate::plugins::ai_agent::terminal_session_tool::TerminalSessionTool::new(terminal_svc.clone())
                    .with_agent_id(agent.id.clone())
                    .with_audit_log(audit_log)));
            }
            "plugin_manager" => {
                let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::plugin_manager_tool::PluginManagerTool::with_context(
                    plugin_service.clone(),
                    tools.clone(),
                    service.clone(),
                    agent.id.clone(),
                    ws_dir,
                )));
            }
            "memory" => {
                let agent_memory_dir = plugin_service.data_dir()
                    .join("agents").join(&agent.id);
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::memory_tool::MemoryTool::new(agent_memory_dir)));
            }
            "repair_kb" => {
                let kb_dir = plugin_service.data_dir()
                    .join("agents").join(&agent.id);
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::repair_kb_tool::RepairKbTool::new(kb_dir)));
            }
            "site_reverse" => {
                // 反推工作站：kickoffBrief 已明令禁止旧管线回潮，这里在工具层直接不注册，
                // 让"禁用"从 prompt 纪律升级为工具不可用（与 2026-11-02 裁决语义一致）。
                if crate::plugins::ai_agent::engine::is_reverse_studio_agent(&agent.id) {
                    continue;
                }
                // 反推作业默认落 app 数据目录；绑定站点的项目根由模型按次传 jobRoot（同一套路径校验）
                let mut reg = tools.lock().await;
                reg.register(Arc::new(crate::plugins::ai_agent::site_reverse_tool::SiteReverseTool::new(
                    app_handle.clone(),
                    plugin_service.data_dir().clone(),
                )));
            }
            "canvas_ops" => {
                // M12：画布组件级操作。共享状态缺失（异常启动）时宁可不注册，
                // 也不造一个收不到回包的孤儿工具（模型侧表现为"工具不可用"，比永远超时诚实）。
                use tauri::Manager;
                if let Some(pending) =
                    app_handle.try_state::<std::sync::Arc<crate::canvas_ops::PendingCanvasOps>>()
                {
                    // 视觉回读闸门：agent 有效模型集含视觉模型才打开 preview_screenshot 的截图路径；
                    // 非视觉模型时该动作退化为 preview_snapshot 的结构化文本（传统推理）。
                    let vision_enabled = service.agent_supports_vision(&agent);
                    let mut reg = tools.lock().await;
                    reg.register(Arc::new(crate::plugins::ai_agent::canvas_ops_tool::CanvasOpsTool::new(
                        app_handle.clone(),
                        pending.inner().clone(),
                        vision_enabled,
                    )));
                } else {
                    tracing::warn!("[agent] PendingCanvasOps 未注册，canvas_ops 工具本次不可用");
                }
            }
            _ => {
                if let Ok(Some((pid, plugin_tool))) = plugin_service.find_enabled_tool(tool_id) {
                    let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
                    let mut reg = tools.lock().await;
                    let agent_tool = crate::plugins::ai_agent::plugin_tool::PluginAgentTool::new(plugin_tool, ws_dir)
                        .with_logging(plugin_service.clone(), pid);
                    reg.register(Arc::new(agent_tool));
                }
            }
        }
    }
}
