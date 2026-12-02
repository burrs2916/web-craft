export interface ProviderDto {
  id: string;
  name: string;
  apiKey: string;
  logo: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface EndpointDto {
  id: string;
  providerId: string;
  name: string;
  apiType: string;
  baseUrl: string;
  authType: string;
  customAuthHeader: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ModelDto {
  id: string;
  name: string;
  refKey: string;
  endpointId: string;
  reasoning: boolean;
  inputTypes: string[];
  contextWindow: number;
  maxTokens: number;
  enabled: boolean;
  // 刀 98 · 模型健康账（'' = 未标/健康；'unreachable' = 访问中判死）。
  // 可选：读取端（list_models）恒带；写入端（新建/保存）不要求，后端 serde 兜底并整行重置。
  healthStatus?: string;
  healthError?: string;
  healthAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AgentDto {
  id: string;
  name: string;
  description: string;
  modelId: string | null;
  systemPrompt: string;
  temperature: number;
  maxIterations: number;
  toolIds: string[];
  triggerType: string;
  autoConfirm: boolean;
  permissionMode: string;
  alwaysAllowedTools: string[];
  fallbackModelId: string | null;
  /** 刀 98 · 有序备用链（无上限）。旧单枚字段由后端保存时自动同步为链首。 */
  fallbackModelIds: string[];
  workspaceDir: string;
  createdAt: number;
  updatedAt: number;
}

export interface ConversationDto {
  id: string;
  agentId: string;
  title: string;
  metadata: string;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  role: string;
  content: string;
  toolCalls: string;
  isError: number;
  createdAt: number;
}

export interface OllamaModelInfo {
  name: string;
  refKey: string;
  size: number;
  modifiedAt: string;
  parameterSize: string;
  quantizationLevel: string;
  family: string;
}

export interface OllamaStatusDto {
  serviceAvailable: boolean;
  version: string;
  modelLoaded: boolean;
  modelName: string;
  runningModels: string[];
  error: string | null;
}
