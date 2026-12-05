/**
 * Mapper 提案校验器（Stage 3 → Stage 4 之间的确定性闸门）
 *
 * ## 为什么必须有这一层
 * `siteIr.ts` 已定契约：**画布永不直接消费 LLM 输出**。LLM 只交 `MappingProposal`
 * （"这块我建议用哪个组件、填哪些字段、有多大把握"），能否落画布由本文件裁决：
 *
 *   1. `componentType` 必须在组件注册表里存在 —— 否则降级为 `container` / `text`；
 *   2. `config` 的键必须落在该 type 的 `configSchema`（含 group 递归子字段）
 *      与 `defaultConfig` 之内 —— 越界键丢弃，绝不带病落地；
 *   3. 值必须是可 JSON 序列化的纯数据（深度上限）—— 函数 / 循环引用 / 超深结构丢弃；
 *   4. 一切丢弃与降级都写进 `unresolved`，供 `report.md` 与 needs-review 清单消费；
 *   5. 刀 D · 提案可携带 `eventBindings`（交互），由注入的事件闸门裁决
 *      （动作 ∈ 注册表、事件 ∈ 类型事件表、参数与 canvas_ops 同款闸门）；
 *      裁决细则与落地面在 `eventRules.ts`（唯一事实源）。
 *
 * 这三条把"幻觉"限制在**可观测、可回退**的范围内：最坏结果是"这块没映射上、待人工确认"，
 * 而不是"画布上出现一个属性栏里不存在、发布端不认的假组件"。
 *
 * ## 依赖注入的理由
 * 组件规格来源以 `ComponentSpecSource` 接口注入：
 *   - 运行时（M4-B）传 `componentRegistry` 的适配层（`registrySpecSource`）；
 *   - 单测传 fake，避免为跑纯函数而加载 157 个组件定义与它们的渲染器。
 * 这样校验器本身零编辑器依赖，可在 node / Rust 透传层之外独立演进。
 *
 * ## 不可变性
 * 入参提案与 blocksMap 一律只读；产出新对象。重放同一份 `blocks.map.json`
 * 必须得到逐字段相同的结果（LEDGER 续跑重放的前提）。
 */

import i18n from "../../core/i18n";
import type { BlocksMap, BlockRole, MappingProposal } from "../siteIr";
import {
  validateProposalEventBindings,
  type EventGateSource,
  type ValidatedEventBinding,
} from "./eventRules";
import { judgeFieldValue, type FieldValueRuleInput } from "../../editor/data/fieldValueGate";

/**
 * 组件规格来源（注入点）。
 * `configKeys` 返回 `null` 表示"该 type 无 schema 可查"（例如组件未声明 configSchema）：
 * 此时按宽容处理 —— 保留字段，但写一条 unresolved 提示人工复核，不静默放行。
 */
export interface ComponentSpecSource {
  has(type: string): boolean;
  configKeys(type: string): Set<string> | null;
  /**
   * 字段值级校验（2026-11-19）：返回某 type 某键的字段最小视图（type/options/min/max/
   * editable/dynamicOptions），供 judgeFieldValue 做值裁决。可选 —— 未实现（旧 fake spec）
   * 时值级不裁决，行为与历史版本逐字节一致（宁漏报不误报）。
   */
  configField?(type: string, key: string): FieldValueRuleInput | null | undefined;
}

/** 校验过程的单条审计（进 unresolved 的可读文案由 reason 拼装） */
export type ProposalIssueCode =
  | "malformed-proposal"
  | "unknown-type"
  | "config-not-object"
  | "key-not-in-schema"
  | "key-value-unserializable"
  | "schema-unknown"
  | "confidence-clamped"
  | "event-binding-dropped"
  | "value-rejected"
  | "value-coerced";

export interface ProposalIssue {
  code: ProposalIssueCode;
  detail: string;
}

/** 校验通过的提案（可直接被 Mapper 消费的形态） */
export interface ValidatedProposal {
  blockId: string;
  /** 落画布用的最终类型（可能已由 requestedType 降级而来） */
  componentType: string;
  /** LLM 原本要求的类型；未降级时等于 componentType */
  requestedType: string;
  config: Record<string, unknown>;
  /** 0–1，越界已收敛 */
  confidence: number;
  reason?: string;
  /** 是否发生过类型降级 */
  degraded: boolean;
  /** 被丢弃的 config 键 */
  droppedKeys: string[];
  /** needs-review 条目（LLM 自报的 unresolved + 校验器追加的审计） */
  unresolved: string[];
  /** 结构化审计（给 report 分组统计用，与 unresolved 同源） */
  issues: ProposalIssue[];
  /**
   * 刀 D · 闸门裁决通过的交互绑定（字段名与 EventBinding 逐字同名；
   * 空数组 = 本块没有可落的交互，物化器据此落 view.eventBindings 或诚实不落）。
   */
  eventBindings: ValidatedEventBinding[];
}

/** 被完全拒绝、无法成为组件的提案 */
export interface RejectedProposal {
  blockId: string;
  reason: string;
}

export interface BlocksMapValidation {
  jobId: string;
  accepted: ValidatedProposal[];
  rejected: RejectedProposal[];
  stats: {
    total: number;
    accepted: number;
    degraded: number;
    droppedKeys: number;
    rejected: number;
  };
}

/**
 * 未知类型的兜底目标。
 *
 * 只允许两个承接位，二者都是"容器/文字"级别的无假设组件：
 * - `text`：语义角色本身就是纯文本；
 * - `container`：其余一律当容器落地，内部区块由 Mapper 下钻继续处理。
 * 不猜"这大概是个 pricing 卡"—— 猜错就是假组件，留在 needs-review 比猜错更省人。
 */
export function fallbackTypeForRole(role: BlockRole | undefined): string {
  return role === "text" ? "text" : "container";
}

/** 值的 JSON 纯度检查：纯对象/数组/原始值，深度上限 12，禁函数/符号/循环 */
function isPlainJsonValue(value: unknown, depth = 0): boolean {
  if (value === null) return true;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return true;
  if (t === "undefined" || t === "function" || t === "symbol" || t === "bigint") return false;
  if (depth >= 12) return false;
  if (Array.isArray(value)) return value.every((v) => isPlainJsonValue(v, depth + 1));
  if (t === "object") {
    // 只认普通对象字面量（原型为 Object.prototype 或 null）：Date/Map/Set/类实例等
    // 序列化后会静默变形，宁可丢弃并要求人工在面板里重配
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.values(value as Record<string, unknown>).every((v) =>
      isPlainJsonValue(v, depth + 1),
    );
  }
  return false;
}

function isProposalShape(p: unknown): p is MappingProposal {
  return (
    typeof p === "object" &&
    p !== null &&
    typeof (p as MappingProposal).blockId === "string" &&
    (p as MappingProposal).blockId.trim().length > 0
  );
}

/**
 * 校验单条提案。
 *
 * @param proposal LLM 产出（只读）
 * @param spec     组件规格来源
 * @param role     对应区块的语义角色（用于未知类型的降级选择）
 * @param events   刀 D · 事件闸门（缺省 = 未注入：提案若携带交互，一律诚实丢弃并点名）
 * @returns null = 结构畸形到无法归属某个区块（调用方记入 rejected）
 */
export function validateProposal(
  proposal: unknown,
  spec: ComponentSpecSource,
  role?: BlockRole,
  events?: EventGateSource | null,
): ValidatedProposal | null {
  if (!isProposalShape(proposal)) {
    return null;
  }

  const issues: ProposalIssue[] = [];
  const unresolved: string[] = [];
  const raw = proposal as MappingProposal;
  const requestedType = String(raw.componentType ?? "").trim();

  // ── ① 类型裁决 ──
  let componentType = requestedType;
  let degraded = false;
  if (!componentType || !spec.has(componentType)) {
    componentType = fallbackTypeForRole(role);
    degraded = true;
    issues.push({
      code: "unknown-type",
      detail: i18n.t(`reverse:validateProposal.t_2`, { p0: requestedType || i18n.t("reverse:validateProposal.s_1"), p1: componentType }),
    });
    unresolved.push(
      i18n.t(`reverse:validateProposal.t_4`, { p0: requestedType || i18n.t("reverse:validateProposal.s_3"), p1: componentType }),
    );
  }

  // ── ② config 容器裁决 ──
  let rawConfig: Record<string, unknown> = {};
  if (raw.config == null) {
    // 无 config = 全用组件默认值，合法
  } else if (typeof raw.config === "object" && !Array.isArray(raw.config)) {
    rawConfig = raw.config as Record<string, unknown>;
  } else {
    issues.push({ code: "config-not-object", detail: i18n.t("reverse:validateProposal.detail_5") });
    unresolved.push(i18n.t("reverse:validateProposal.s_6"));
  }

  // ── ③ 字段裁决 ──
  const allowed = spec.configKeys(componentType);
  const config: Record<string, unknown> = {};
  const droppedKeys: string[] = [];

  if (allowed === null && Object.keys(rawConfig).length > 0) {
    issues.push({ code: "schema-unknown", detail: i18n.t(`reverse:validateProposal.t_7`, { p0: componentType }) });
    unresolved.push(i18n.t(`reverse:validateProposal.t_8`, { p0: componentType }));
  }

  for (const [key, value] of Object.entries(rawConfig)) {
    if (value === undefined) continue; // 空键不落库（组件默认值优先）
    if (allowed !== null && !allowed.has(key)) {
      droppedKeys.push(key);
      issues.push({ code: "key-not-in-schema", detail: i18n.t(`reverse:validateProposal.t_9`, { p0: key, p1: componentType }) });
      unresolved.push(i18n.t(`reverse:validateProposal.t_10`, { p0: componentType, p1: key }));
      continue;
    }
    if (!isPlainJsonValue(value)) {
      droppedKeys.push(key);
      issues.push({ code: "key-value-unserializable", detail: i18n.t(`reverse:validateProposal.t_11`, { p0: key }) });
      unresolved.push(i18n.t(`reverse:validateProposal.t_12`, { p0: componentType, p1: key }));
      continue;
    }
    // 值级裁决（2026-11-19）：与 Agent API gateConfig 共用 judgeFieldValue 单一口径 ——
    // 非法枚举值（linkType/variant/inputType 等）、number 非数值、toggle 非布尔在此拦下，
    // 不再透传进场景。spec 未实现 configField（旧 fake spec）时跳过，行为与历史一致。
    const verdict = judgeFieldValue(spec.configField?.(componentType, key) ?? undefined, value);
    if (verdict.action === "drop") {
      droppedKeys.push(key);
      issues.push({ code: "value-rejected", detail: i18n.t(`reverse:validateProposal.t_13`, { p0: key, p1: verdict.reason }) });
      unresolved.push(i18n.t(`reverse:validateProposal.t_14`, { p0: componentType, p1: key, p2: verdict.reason }));
      continue;
    }
    if (verdict.action === "coerce") {
      config[key] = verdict.value;
      issues.push({ code: "value-coerced", detail: i18n.t(`reverse:validateProposal.t_15`, { p0: key, p1: verdict.reason, p2: JSON.stringify(verdict.value) }) });
      continue;
    }
    config[key] = value;
  }

  // ── ④ 置信度收敛 ──
  let confidence = Number(raw.confidence);
  if (!Number.isFinite(confidence)) {
    confidence = 0;
    issues.push({ code: "confidence-clamped", detail: i18n.t("reverse:validateProposal.detail_16") });
  } else if (confidence < 0 || confidence > 1) {
    issues.push({
      code: "confidence-clamped",
      detail: i18n.t(`reverse:validateProposal.t_17`, { p0: confidence }),
    });
    confidence = Math.min(1, Math.max(0, confidence));
  }

  // LLM 自报的"我处理不了"部分必须留痕，否则修复回路看不到
  if (Array.isArray(raw.unresolved)) {
    for (const u of raw.unresolved) {
      const text = String(u ?? "").trim();
      if (text) unresolved.push(`model-declared:${text}`);
    }
  }

  // ── ⑤ 刀 D · 交互闸门（动作 ∈ 注册表 / 事件 ∈ 类型事件表 / 参数同款闸门）──
  const eb = validateProposalEventBindings(raw.eventBindings, componentType, events);
  for (const u of eb.unresolved) {
    issues.push({ code: "event-binding-dropped", detail: u });
    unresolved.push(u);
  }

  return {
    blockId: raw.blockId,
    componentType,
    requestedType,
    config,
    confidence,
    reason: typeof raw.reason === "string" && raw.reason.trim() ? raw.reason : undefined,
    degraded,
    droppedKeys,
    unresolved,
    issues,
    eventBindings: eb.accepted,
  };
}

/**
 * 校验整份 `blocks.map.json`（Stage 3 产物）。
 *
 * @param map   提案集合（只读）
 * @param spec  组件规格来源
 * @param roles blockId → 语义角色（来自 SiteIR）；不给则降级统一落 container
 * @param events 刀 D · 事件闸门（注入见 eventRules.EventGateSource；缺省 = 交互一律不落）
 */
export function validateBlocksMap(
  map: unknown,
  spec: ComponentSpecSource,
  roles?: Map<string, BlockRole> | Record<string, BlockRole>,
  events?: EventGateSource | null,
): BlocksMapValidation {
  const accepted: ValidatedProposal[] = [];
  const rejected: RejectedProposal[] = [];

  const jobId =
    typeof (map as BlocksMap | null)?.jobId === "string" ? (map as BlocksMap).jobId : "";
  const proposals = Array.isArray((map as BlocksMap | null)?.proposals)
    ? (map as BlocksMap).proposals
    : null;

  if (!proposals) {
    rejected.push({ blockId: "(whole-file)", reason: i18n.t("reverse:validateProposal.reason_18") });
    return { jobId, accepted, rejected, stats: statsOf(accepted, rejected, 0) };
  }

  const roleOf = (blockId: string): BlockRole | undefined => {
    if (!roles) return undefined;
    return roles instanceof Map ? roles.get(blockId) : roles[blockId];
  };

  const seen = new Set<string>();
  for (const p of proposals) {
    const v = validateProposal(p, spec, roleOf(String((p as MappingProposal)?.blockId ?? "")), events);
    if (!v) {
      rejected.push({
        blockId: String((p as MappingProposal)?.blockId ?? i18n.t("reverse:validateProposal.s_19")),
        reason: i18n.t("reverse:validateProposal.reason_20"),
      });
      continue;
    }
    // 同一区块多条提案：后到的不覆盖先到的（确定性重放的前提）
    if (seen.has(v.blockId)) {
      rejected.push({ blockId: v.blockId, reason: i18n.t("reverse:validateProposal.reason_21") });
      continue;
    }
    seen.add(v.blockId);
    accepted.push(v);
  }

  return { jobId, accepted, rejected, stats: statsOf(accepted, rejected, proposals.length) };
}

function statsOf(
  accepted: ValidatedProposal[],
  rejected: RejectedProposal[],
  total: number,
): BlocksMapValidation["stats"] {
  return {
    total,
    accepted: accepted.length,
    degraded: accepted.filter((a) => a.degraded).length,
    droppedKeys: accepted.reduce((n, a) => n + a.droppedKeys.length, 0),
    rejected: rejected.length,
  };
}

/**
 * `componentRegistry` → `ComponentSpecSource` 的适配器。
 *
 * 单独导出而不在本文件 import 注册表：保持校验器零编辑器依赖（可进 node 直渲 harness、
 * 可被 Rust 侧离线重放脚本复用）。M4-B 向导与 site_reverse 工具调用形如：
 *   validateBlocksMap(map, registrySpecSource(componentRegistry), roles)
 */
export function registrySpecSource(registry: {
  has(type: string): boolean;
  get(type: string): { configSchema?: readonly unknown[]; defaultConfig?: Record<string, unknown> } | undefined;
}): ComponentSpecSource {
  const cache = new Map<string, Set<string> | null>();
  const fieldCache = new Map<string, Map<string, FieldValueRuleInput>>();
  const fieldsOf = (type: string): Map<string, FieldValueRuleInput> => {
    if (fieldCache.has(type)) return fieldCache.get(type)!;
    const out = new Map<string, FieldValueRuleInput>();
    const def = registry.get(type);
    if (def && Array.isArray(def.configSchema)) {
      const walk = (fields: readonly unknown[]): void => {
        for (const f of fields) {
          if (!f || typeof f !== "object") continue;
          const field = f as {
            key?: unknown; type?: unknown; options?: unknown; min?: unknown; max?: unknown;
            editable?: unknown; dynamicOptions?: unknown; fields?: unknown;
          };
          if (typeof field.key === "string" && field.key) {
            out.set(field.key, {
              ...(typeof field.type === "string" ? { type: field.type } : {}),
              ...(Array.isArray(field.options)
                ? { options: field.options
                    .filter((o): o is { value: unknown; label?: unknown } => Boolean(o) && typeof o === "object")
                    .map((o) => ({ value: o.value, label: o.label })) }
                : {}),
              ...(typeof field.min === "number" ? { min: field.min } : {}),
              ...(typeof field.max === "number" ? { max: field.max } : {}),
              ...(field.editable === true ? { editable: true } : {}),
              ...(typeof field.dynamicOptions === "function" ? { dynamicOptions: true } : {}),
            });
          }
          if (Array.isArray(field.fields)) walk(field.fields);
        }
      };
      walk(def.configSchema);
    }
    fieldCache.set(type, out);
    return out;
  };
  return {
    has: (type) => registry.has(type),
    configField(type, key) {
      return fieldsOf(type).get(key) ?? undefined;
    },
    configKeys(type) {
      if (cache.has(type)) return cache.get(type)!;
      const def = registry.get(type);
      if (!def) {
        cache.set(type, null);
        return null;
      }
      const keys = new Set<string>(Object.keys(def.defaultConfig ?? {}));
      const schema = def.configSchema;
      if (!schema || schema.length === 0) {
        // 组件只有 defaultConfig 时仍可校验（这些键它一定认）；两者皆空才判"无 schema"
        cache.set(type, keys.size > 0 ? keys : null);
        return cache.get(type)!;
      }
      collectFieldKeys(schema, keys);
      cache.set(type, keys);
      return keys;
    },
  };
}

/** 递归收集 ConfigField 的 key（group 型字段的子键在 fields 里，同样可写入 config） */
function collectFieldKeys(fields: readonly unknown[], out: Set<string>): void {
  for (const f of fields) {
    if (!f || typeof f !== "object") continue;
    const field = f as { key?: unknown; fields?: unknown };
    if (typeof field.key === "string" && field.key) out.add(field.key);
    if (Array.isArray(field.fields)) collectFieldKeys(field.fields, out);
  }
}
