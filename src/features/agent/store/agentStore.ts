import { create } from 'zustand';
import type { ProviderDto, EndpointDto, ModelDto, AgentDto, ConversationDto, MessageDto, OllamaModelInfo, OllamaStatusDto } from '../../../proto/agent';
import * as agentService from '../../../core/services/agent.service';
import { localizeBackendError } from '../../../core/backendError';

// 裁决（2026-11-02 李先生）：**所有 AI 助手的工具默认全部开放** ——
// 载入时把每个 agent 的 toolIds 统一规范化为全部内置工具名（不再只看空值）：
// ① 各处 `agent.toolIds.includes(...)` 的判断与 Rust 运行层（tools.rs 同批裁决）同一事实；
// ② 落库值不动（窄白名单不丢），只是不再参与判定 —— tool_ids 唯一剩余语义是
//    site_reverse 说明书的显式 opt-in（prompt.rs），那是产品裁决不是工具权限。
const ALL_AGENT_TOOLS = ['terminal', 'file', 'command_history', 'terminal_session', 'plugin_manager', 'memory', 'repair_kb', 'site_reverse', 'canvas_ops'];

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface AgentState {
  providers: ProviderDto[];
  endpoints: EndpointDto[];
  models: ModelDto[];
  /**
   * 刀 58：后端容灾链**实际换成了哪枚模型**（按会话）。`agent-model-switch` 事件实时写入；
   * 工作台标题栏、机器人图标旁、模型下拉三处显示同源读它 —— 换模不再"界面还是旧模型"。
   */
  runtimeModelByConv: Record<string, { toModel: string; fromModel: string; at: number }>;
  setRuntimeModel: (convId: string, v: { toModel: string; fromModel: string; at: number }) => void;
  /**
   * 刀 59（李先生口径：「商业模型量不够要在最上面提示用户，然后告诉他怎么切」）：
   * 全局顶部横幅的一条模型提示（额度耗尽/鉴权失效/全部不可用…）。
   * tone=switched=已自动切好（橙，告知）；tone=unavailable=没有可用模型（红，要用户行动）。
   */
  /**
   * 刀 109 · 顶部横幅唯一状态源（**单写者 = ModelNoticeBridge**，见该文件）。
   * `action` 是本轮新增：模型故障且另有可用模型时，横幅给一个**一键切换**。
   * 为什么必须"一键"而不是自动切：`modelOverride` 是**用户数据**（写进 conversation.metadata），
   * 系统自动替用户写它 = 应急态变永久态 —— 运行前健康轮转在 override 存在时**刻意跳过**，
   * 于是主模型额度恢复了这条会话也不回头，只能手动点「跟随助手」。
   * 切换权还给用户；服务端容灾（链 + 健康 + TTL）照旧每轮临时裁决，一点能力没少。
   */
  modelNotice: { tone: "switched" | "unavailable"; text: string; at: number; action?: { modelId: string; label: string } } | null;
  setModelNotice: (v: { tone: "switched" | "unavailable"; text: string; at: number } | null) => void;
  agents: AgentDto[];
  conversations: ConversationDto[];
  messages: MessageDto[];
  activeConversationId: string | null;
  activeAgentId: string | null;
  loading: boolean;
  error: string | null;

  loadProviders: () => Promise<void>;
  saveProvider: (provider: ProviderDto) => Promise<void>;
  deleteProvider: (id: string) => Promise<void>;
  loadEndpoints: () => Promise<void>;
  loadEndpointsByProvider: (providerId: string) => Promise<void>;
  saveEndpoint: (endpoint: EndpointDto) => Promise<void>;
  deleteEndpoint: (id: string) => Promise<void>;
  loadModels: () => Promise<void>;
  loadModelsByEndpoint: (endpointId: string) => Promise<void>;
  saveModel: (model: ModelDto) => Promise<void>;
  deleteModel: (id: string) => Promise<void>;
  testEndpointConnection: (endpointId: string) => Promise<string>;
  testModelChat: (modelId: string) => Promise<string>;
  scanOllamaModels: (baseUrl: string) => Promise<OllamaModelInfo[]>;
  checkOllamaStatus: (baseUrl: string, modelName?: string) => Promise<OllamaStatusDto>;
  loadAgents: () => Promise<void>;
  saveAgent: (agent: AgentDto) => Promise<void>;
  deleteAgent: (id: string) => Promise<void>;
  loadConversations: (agentId: string) => Promise<void>;
  createConversation: (agentId: string, title: string, metadata?: Record<string, unknown>) => Promise<ConversationDto | null>;
  deleteConversation: (id: string) => Promise<void>;
  updateConversationTitle: (id: string, title: string) => Promise<void>;
  setConversationModel: (id: string, modelId: string | null) => Promise<void>;
  loadMessages: (conversationId: string) => Promise<void>;
  addMessage: (msg: MessageDto) => void;
  updateMessage: (id: string, content: string) => void;
  setActiveConversation: (id: string | null) => void;
  setActiveAgent: (id: string | null) => void;
  pendingAgentEditorId: string | null;
  pendingHighlightTool: string | null;
  requestAgentEditor: (agentId: string, toolId?: string | null) => void;
  clearPendingAgentEditor: () => void;
  deleteMessagesAfter: (conversationId: string, afterMessageId: string) => Promise<void>;
}

export const useAgentStore = create<AgentState>((set, get) => ({
  providers: [],
  endpoints: [],
  models: [],
  runtimeModelByConv: {},
  setRuntimeModel: (convId, v) => set((st) => ({
    runtimeModelByConv: { ...st.runtimeModelByConv, [convId]: v },
  })),
  modelNotice: null,
  setModelNotice: (v) => set({ modelNotice: v }),
  agents: [],
  conversations: [],
  messages: [],
  activeConversationId: null,
  activeAgentId: null,
  loading: false,
  error: null,

  loadProviders: async () => {
    set({ loading: true, error: null });
    try {
      const providers = await agentService.listProviders();
      set({ providers, loading: false, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e), loading: false });
    }
  },

  saveProvider: async (provider: ProviderDto) => {
    try {
      await agentService.saveProvider(provider);
      await get().loadProviders();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  deleteProvider: async (id: string) => {
    try {
      await agentService.deleteProvider(id);
      await get().loadProviders();
      await get().loadEndpoints();
      await get().loadModels();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadEndpoints: async () => {
    try {
      const endpoints = await agentService.listEndpoints();
      set({ endpoints, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadEndpointsByProvider: async (providerId: string) => {
    try {
      const endpoints = await agentService.listEndpointsByProvider(providerId);
      set({ endpoints, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  saveEndpoint: async (endpoint: EndpointDto) => {
    try {
      await agentService.saveEndpoint(endpoint);
      await get().loadEndpoints();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  deleteEndpoint: async (id: string) => {
    try {
      await agentService.deleteEndpoint(id);
      await get().loadEndpoints();
      await get().loadModels();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadModels: async () => {
    try {
      const models = await agentService.listModels();
      set({ models, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadModelsByEndpoint: async (endpointId: string) => {
    try {
      const models = await agentService.listModelsByEndpoint(endpointId);
      set({ models, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  saveModel: async (model: ModelDto) => {
    try {
      await agentService.saveModel(model);
      await get().loadModels();
    } catch (e) {
      set({ error: localizeBackendError(e) });
      throw e;
    }
  },

  deleteModel: async (id: string) => {
    try {
      await agentService.deleteModel(id);
      await get().loadModels();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  testEndpointConnection: async (endpointId: string) => {
    try {
      return await agentService.testEndpointConnection(endpointId);
    } catch (e) {
      throw e;
    }
  },

  testModelChat: async (modelId: string) => {
    try {
      return await agentService.testModelChat(modelId);
    } catch (e) {
      throw e;
    }
  },

  scanOllamaModels: async (baseUrl: string) => {
    return await agentService.scanOllamaModels(baseUrl);
  },

  checkOllamaStatus: async (baseUrl: string, modelName?: string) => {
    return await agentService.checkOllamaStatus(baseUrl, modelName);
  },

  loadAgents: async () => {
    set({ loading: true, error: null });
    try {
      const agents = await agentService.listAgents();
      const normalized = agents.map((a) => ({ ...a, toolIds: [...ALL_AGENT_TOOLS] }));
      set({ agents: normalized, loading: false, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e), loading: false });
    }
  },

  saveAgent: async (agent: AgentDto) => {
    try {
      await agentService.saveAgent(agent);
      await get().loadAgents();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  deleteAgent: async (id: string) => {
    try {
      await agentService.deleteAgent(id);
      await get().loadAgents();
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadConversations: async (agentId: string) => {
    try {
      const conversations = await agentService.listConversations(agentId);
      set({ conversations, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  createConversation: async (agentId: string, title: string) => {
    try {
      const conv = await agentService.createConversation(agentId, title);
      const conversations = [...get().conversations, conv];
      set({ conversations, activeConversationId: conv.id });
      return conv;
    } catch (e) {
      set({ error: localizeBackendError(e) });
      return null;
    }
  },

  deleteConversation: async (id: string) => {
    try {
      await agentService.deleteConversation(id);
      const conversations = get().conversations.filter((c) => c.id !== id);
      const activeConversationId = get().activeConversationId === id ? null : get().activeConversationId;
      set({ conversations, activeConversationId, messages: [] });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  updateConversationTitle: async (id: string, title: string) => {
    try {
      await agentService.updateConversationTitle(id, title);
      const conversations = get().conversations.map((c) => c.id === id ? { ...c, title } : c);
      set({ conversations });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },
  setConversationModel: async (id: string, modelId: string | null) => {
    // 刀 77a：会话级模型覆盖。Rust 回合并后的 metadata，前端整包换 —— 单一写者，无本地脑补。
    try {
      const { metadata } = await agentService.setConversationModel(id, modelId);
      set((st) => ({
        conversations: st.conversations.map((c) => (c.id === id ? { ...c, metadata } : c)),
      }));
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  loadMessages: async (conversationId: string) => {
    try {
      const messages = await agentService.listMessages(conversationId);
      set({ messages, error: null });
    } catch (e) {
      set({ error: localizeBackendError(e) });
    }
  },

  addMessage: (msg: MessageDto) => {
    const messages = [...get().messages, msg];
    set({ messages });
  },

  updateMessage: (id: string, content: string) => {
    const messages = get().messages.map((m) =>
      m.id === id ? { ...m, content } : m
    );
    set({ messages });
  },

  setActiveConversation: (id: string | null) => set({ activeConversationId: id }),
  setActiveAgent: (id: string | null) => set({ activeAgentId: id }),

  pendingAgentEditorId: null,
  pendingHighlightTool: null,
  requestAgentEditor: (agentId: string, toolId: string | null = null) =>
    set({ pendingAgentEditorId: agentId, pendingHighlightTool: toolId }),
  clearPendingAgentEditor: () => set({ pendingAgentEditorId: null, pendingHighlightTool: null }),

  deleteMessagesAfter: async (conversationId: string, afterMessageId: string) => {
    await agentService.deleteMessagesAfter(conversationId, afterMessageId);
    const msgs = get().messages;
    const afterIdx = msgs.findIndex((m) => m.id === afterMessageId);
    if (afterIdx === -1) {
      set({ messages: [] });
      return;
    }
    const remaining = msgs.slice(0, afterIdx);
    set({ messages: remaining });
  },
}));

export { genId };
