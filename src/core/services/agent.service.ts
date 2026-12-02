import { invoke } from '@tauri-apps/api/core';
import type { ProviderDto, EndpointDto, ModelDto, AgentDto, ConversationDto, MessageDto, OllamaModelInfo, OllamaStatusDto } from '../../proto/agent';

export async function listProviders(): Promise<ProviderDto[]> {
  return invoke('list_providers');
}

export async function saveProvider(provider: ProviderDto): Promise<void> {
  return invoke('save_provider', { provider });
}

export async function deleteProvider(id: string): Promise<void> {
  return invoke('delete_provider', { id });
}

export async function listEndpoints(): Promise<EndpointDto[]> {
  return invoke('list_endpoints');
}

export async function listEndpointsByProvider(providerId: string): Promise<EndpointDto[]> {
  return invoke('list_endpoints_by_provider', { providerId });
}

export async function saveEndpoint(endpoint: EndpointDto): Promise<void> {
  return invoke('save_endpoint', { endpoint });
}

export async function deleteEndpoint(id: string): Promise<void> {
  return invoke('delete_endpoint', { id });
}

export async function listModels(): Promise<ModelDto[]> {
  return invoke('list_models');
}

export async function listModelsByEndpoint(endpointId: string): Promise<ModelDto[]> {
  return invoke('list_models_by_endpoint', { endpointId });
}

export async function saveModel(model: ModelDto): Promise<void> {
  return invoke('save_model', { model });
}

export async function deleteModel(id: string): Promise<void> {
  return invoke('delete_model', { id });
}

export async function testEndpointConnection(endpointId: string): Promise<string> {
  return invoke('test_endpoint_connection', { endpointId });
}

export async function testModelChat(modelId: string): Promise<string> {
  return invoke('test_model_chat', { modelId });
}

export async function scanOllamaModels(baseUrl: string): Promise<OllamaModelInfo[]> {
  return invoke('scan_ollama_models', { baseUrl });
}

export async function checkOllamaStatus(baseUrl: string, modelName?: string): Promise<OllamaStatusDto> {
  return invoke('check_ollama_status', { baseUrl, modelName: modelName ?? null });
}

export async function listAgents(): Promise<AgentDto[]> {
  return invoke('list_agents');
}

export async function saveAgent(agent: AgentDto): Promise<void> {
  return invoke('save_agent', { agent });
}

export async function deleteAgent(id: string): Promise<void> {
  return invoke('delete_agent', { id });
}

export async function listConversations(agentId: string): Promise<ConversationDto[]> {
  return invoke('list_conversations', { agentId });
}

export async function createConversation(agentId: string, title: string, metadata?: Record<string, unknown>): Promise<ConversationDto> {
  return invoke('create_conversation', { agentId, title, metadata: metadata ? JSON.stringify(metadata) : undefined });
}

export async function deleteConversation(id: string): Promise<void> {
  return invoke('delete_conversation', { id });
}

export async function cleanupOldConversations(
  agentId: string,
  keepCount: number,
  maxAgeDays?: number,
): Promise<number> {
  return invoke('cleanup_old_conversations', { agentId, keepCount, maxAgeDays });
}

export async function updateConversationTitle(id: string, title: string): Promise<void> {
  return invoke('update_conversation_title', { id, title });
}

export async function listMessages(conversationId: string): Promise<MessageDto[]> {
  return invoke('list_messages', { conversationId });
}

export async function saveMessage(msg: MessageDto): Promise<void> {
  return invoke('save_message', { msg });
}

export async function deleteMessagesAfter(conversationId: string, afterMessageId: string): Promise<void> {
  return invoke('delete_messages_after', { conversationId, afterMessageId });
}

export async function runAgent(agentId: string, message: string, conversationId?: string, disableTools?: boolean, modelId?: string | null): Promise<string> {
  return invoke('run_agent', { agentId, message, conversationId: conversationId ?? null, disableTools: disableTools ?? null, modelId: modelId ?? null });
}

export async function setConversationModel(id: string, modelId: string | null): Promise<{ metadata: string }> {
  return invoke('set_conversation_model', { id, modelId });
}

export async function stopAgent(conversationId: string): Promise<boolean> {
  return invoke('stop_agent', { conversationId });
}

export async function writeFrontendLog(level: string, tag: string, message: string): Promise<void> {
  try {
    return invoke('write_frontend_log', { level, tag, message });
  } catch {
    console.log(`[${level}][${tag}] ${message}`);
  }
}

/** 写入 env-ops 调试日志（环境检测 & AI 修复全链路追踪） */
export async function appendEnvOpsLog(
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG',
  runId: string,
  phase: string,
  event: string,
  detail: string,
): Promise<void> {
  try {
    return invoke('append_env_ops_log', { level, runId, phase, event, detail });
  } catch {
    console.log(`[env-ops][${level}][${runId}][${phase}][${event}] ${detail}`);
  }
}

/**
 * 刀 99 · 写入 AI 执行流调试日志（scope=ai-exec，与后端引擎打点同格式、同文件）。
 * 工作台的人手动作（开工探针 / 落库 / 出码）经此进 debug.log，与后端 `[ai-exec]` 引擎行
 * 合成一条完整故事 —— 出问题时 `grep '\[ai-exec\]' logs/debug.log` 一眼看到"人点了什么、AI 跑了什么"。
 * fire-and-forget：命令层已吞异常，这里再兜一层，记账永不打断用户操作。
 */
export async function appendAiExecLog(
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG',
  runId: string,
  phase: string,
  event: string,
  detail: string,
): Promise<void> {
  try {
    return await invoke('append_ai_exec_log', { level, runId, phase, event, detail });
  } catch {
    console.log(`[ai-exec][${level}][${runId}][${phase}][${event}] ${detail}`);
  }
}

export async function respondPermission(conversationId: string, approved: boolean, alwaysAllow: boolean): Promise<void> {
  return invoke('respond_permission', { conversationId, approved, alwaysAllow });
}

export async function updateAgentAllowedTools(agentId: string, alwaysAllowedTools: string[]): Promise<void> {
  return invoke('update_agent_allowed_tools', { agentId, alwaysAllowedTools });
}

/// 确保「服务器环境安装助手」专用 Agent 存在（后端幂等播种），返回其固定 id。
export async function ensureServerEnvSetupAgent(modelId?: string, lang?: string): Promise<string> {
  return invoke('ensure_server_env_setup_agent', { modelId: modelId ?? null, lang: lang ?? null });
}

/// 确保「运维助手」专用 Agent 存在（后端幂等播种），返回其固定 id。
export async function ensureOpsAssistantAgent(modelId?: string, lang?: string): Promise<string> {
  return invoke('ensure_ops_assistant_agent', { modelId: modelId ?? null, lang: lang ?? null });
}

/// 确保「环境修复助手」专用 Agent 存在（后端幂等播种），返回其固定 id。
export async function ensureEnvFixAgent(modelId?: string, lang?: string): Promise<string> {
  return invoke('ensure_env_fix_assistant_agent', { modelId: modelId ?? null, lang: lang ?? null });
}
