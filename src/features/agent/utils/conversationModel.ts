/**
 * 刀 77a：会话级模型覆盖（conversation.metadata.modelOverride）的纯函数面。
 *
 * 裁决背景（2026-11-02）：反推是长时作业，中途换模型是常态 —— 换模型必须带着
 * 整条对话记忆走。上下文本就每轮从库重放（run_agent 读 ai_messages），所以缺的
 * 只是"会话级选择器 + 传参"。优先级 = 会话 override > 助手绑定模型；override
 * 只影响本会话，不写回助手（换模型试跑不该改动助手的长期配置）。
 */

/** 从 conversation.metadata（JSON 字符串）读 modelOverride；坏 JSON / 缺失一律 null（= 用助手模型）。 */
export function parseModelOverride(metadata: string | null | undefined): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const v = (parsed as Record<string, unknown>).modelOverride;
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 刀 57：模型故障特征表 —— "换一个模型大概率能救"的那类错误。
 * 口径克制：只收 token 失效 / 配额 / 限流 / 渠道不可达 / 模型名失效。
 * 权限确认、工具报错、用户内容问题**不在其中**（乱切换只会掩盖真因）。
 */
const MODEL_FAULT_PATTERNS = [
  "401", "unauthorized", "invalid api key", "invalid_api_key", "incorrect api key", "authentication",
  "403", "forbidden", "quota", "429", "rate limit", "too many requests", "insufficient",
  "balance", "arrearage", "502", "503", "overloaded", "service unavailable",
  "connection refused", "econnrefused", "timed out", "timeout", "model not found",
  "no such model", "does not exist",
];

/**
 * 刀 59（体验优先）：把模型错误分型 —— 顶部横幅要说人话，不能都糊成"模型错误"。
 * 额度不足（商业模型要充值/关"仅免费"）与鉴权失效（换 key）与限流（稍等或换）
 * 对用户的下一步动作完全不同，分型才有用。
 */
export type ModelFaultKind = "quota" | "auth" | "rate" | "unreachable" | "other";
export function describeModelFaultKind(errorText: string | null | undefined): ModelFaultKind {
  const t = (errorText ?? "").toLowerCase();
  if (!t) return "other";
  if (/(quota|insufficient|balance|arrearage|free tier|free quota|额度|欠费)/.test(t)) return "quota";
  if (/(401|403|unauthorized|invalid api key|invalid_api_key|incorrect api key|authentication|鉴权|密钥)/.test(t)) return "auth";
  if (/(429|rate limit|too many requests|overloaded|限流|繁忙)/.test(t)) return "rate";
  if (/(timeout|timed out|connection|econn|502|503|service unavailable|网络|无法连接)/.test(t)) return "unreachable";
  return "other";
}

/** 该错误文本是否属于"值得自动切备用模型"的模型级故障。 */
export function isModelFaultError(errorText: string | null | undefined): boolean {
  if (!errorText) return false;
  const t = errorText.toLowerCase();
  return MODEL_FAULT_PATTERNS.some((p) => t.includes(p));
}

/**
 * 选下一个备用模型：列表序 current 之后开始、跳过已试过的、绕回一圈；找不到返回 null。
 * tried 由调用方持有（同一条消息的重试链内累积），保证不会 A↔B 无限横跳。
 */
export function pickFallbackModel(
  modelIds: readonly string[],
  currentId: string | null,
  tried: ReadonlySet<string>,
): string | null {
  if (modelIds.length < 2) return null;
  const start = currentId ? modelIds.indexOf(currentId) : -1;
  for (let i = 1; i <= modelIds.length; i++) {
    const cand = modelIds[(start + i + modelIds.length) % modelIds.length];
    if (!tried.has(cand)) return cand;
  }
  return null;
}

/** 本会话实际生效的模型 id：override 存在且仍在模型列表里才算数（模型被删要能静默回退）。 */
export function effectiveConversationModel(
  metadata: string | null | undefined,
  agentModelId: string | null | undefined,
  knownModelIds: ReadonlySet<string> | readonly string[],
): string | null {
  const override = parseModelOverride(metadata);
  const known: Set<string> =
    knownModelIds instanceof Set ? (knownModelIds as Set<string>) : new Set<string>(knownModelIds as readonly string[]);
  if (override && known.has(override)) return override;
  return agentModelId ?? null;
}
