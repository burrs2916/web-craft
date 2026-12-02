import { ALL_AGENT_TOOLS } from './constants';

export interface AgentFormData {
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
  /** 刀 98 · 有序备用链（无上限）。保存时链首同步进 fallbackModelId（老读取方零感知）。 */
  fallbackModelIds: string[];
  workspaceDir: string;
  createdAt: number;
}

/**
 * ── 刀 98 · 备用链纯函数（vitest 锁在 __tests__/fallbackChain.test.ts）──
 * 规则与后端 `AiAgentRepo::save` / `effective_fallback_chain_ids` 同款：
 * 链是唯一真身，旧单枚字段只是链首的影子（空链 ⇒ null）。
 */
export function chainFromAgentDto(agent: {
  fallbackModelIds?: string[] | null;
  fallbackModelId?: string | null;
}): string[] {
  if (agent.fallbackModelIds && agent.fallbackModelIds.length > 0) return [...agent.fallbackModelIds];
  return agent.fallbackModelId ? [agent.fallbackModelId] : [];
}

/** 保存形态：去空白后的链 + 影子列（链首或 null）。 */
export function chainForSave(chain: string[]): { fallbackModelIds: string[]; fallbackModelId: string | null } {
  const clean = chain.map((s) => s.trim()).filter((s) => s !== '');
  return { fallbackModelIds: clean, fallbackModelId: clean[0] ?? null };
}

/** 上移/下移（delta = ±1）；越界原样返回，不炸。 */
export function moveInChain(chain: string[], idx: number, delta: number): string[] {
  const to = idx + delta;
  if (idx < 0 || idx >= chain.length || to < 0 || to >= chain.length) return [...chain];
  const next = [...chain];
  const [it] = next.splice(idx, 1);
  next.splice(to, 0, it);
  return next;
}

export function removeFromChain(chain: string[], idx: number): string[] {
  return chain.filter((_, i) => i !== idx);
}

/** ＋ 号取第一个"非主模型且未在册"的候选；没有就不动（按钮同口径 disabled）。 */
export function addToChain(chain: string[], candidateIds: string[]): string[] {
  const free = candidateIds.find((id) => id && !chain.includes(id));
  return free ? [...chain, free] : [...chain];
}

/**
 * r210 · 批量勾选面板的候选口径（李先生真机点名：「扫描已配置的模型，只要能联通的，
 * 全列出来让我勾」）：启用 + 非主模型 + 未在链上 + **健康账未标不可达**。
 * 判定不现场发 ping —— 联通性判据 = 刀 98 落库的健康账（引擎撞死即标、手动测试清账），
 * 弹窗里发请求 = 打开设置页把每个接入点都打一遍，那是骚扰不是扫描。
 */
export function chainCandidateIds(
  models: Array<{ id: string; enabled?: boolean; healthStatus?: string }>,
  primaryModelId: string | null | undefined,
  chain: string[],
): string[] {
  return models
    .filter(
      (m) =>
        m.enabled !== false &&
        m.id !== (primaryModelId ?? '') &&
        !chain.includes(m.id) &&
        m.healthStatus !== 'unreachable',
    )
    .map((m) => m.id);
}

/** 一次入链多枚：按候选**列表次序**追加（勾选乱序不影响接班次序的可预期性），去重。 */
export function addManyToChain(chain: string[], orderedCandidateIds: string[]): string[] {
  const next = [...chain];
  for (const id of orderedCandidateIds) {
    if (id && !next.includes(id)) next.push(id);
  }
  return next;
}

export function defaultFormData(): AgentFormData {
  return {
    id: '',
    name: '',
    description: '',
    modelId: null,
    systemPrompt: '',
    temperature: 0.7,
    maxIterations: 10,
    toolIds: [...ALL_AGENT_TOOLS],
    triggerType: 'manual',
    autoConfirm: false,
    permissionMode: 'confirm',
    alwaysAllowedTools: [],
    fallbackModelId: null,
    fallbackModelIds: [],
    workspaceDir: '',
    createdAt: 0,
  };
}