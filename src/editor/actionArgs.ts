/**
 * Thin adapter over the Capability Registry (architecture Phase 2).
 *
 * ACTION_ARGS used to be a hand-maintained 51-row table. It is now derived from
 * `src/canvasops/capabilities.ts`, the single source of truth, so the runtime
 * gate scan in `actionArgsParity.test.ts`, the generated contracts and the
 * Rust compile-time table can never disagree about argument names.
 *
 * Kept as a separate module so existing importers and contract tests are
 * unchanged and the generator stays a pure function.
 */

import { ACTION_ARGS as REGISTRY_ARGS } from "../canvasops/capabilities";
import { CANVAS_ARG_SCHEMA } from "../canvasops/canvasContract";
import { argSchemaOfKey } from "./argSemantics";

export interface ActionArgsContract {
  /** Every argument key the runtime gate actually consumes for this action. */
  keys: string[];
  /** Required keys; a missing one is rejected by the runtime gate. */
  required: string[];
}

export const ACTION_ARGS: Record<string, ActionArgsContract> = Object.fromEntries(
  Object.entries(REGISTRY_ARGS).map(([name, c]) => [
    name,
    { keys: [...c.keys], required: [...c.required] },
  ]),
);

/** Build the human-readable argument hint from the contract (replaces hand-written hints). */
export function argsHintOf(action: string): string {
  const c = ACTION_ARGS[action];
  if (!c) return "{}";
  const req = new Set(c.required);
  return "{ " + c.keys.map((k) => (req.has(k) ? k : k + "?")).join(", ") + " }";
}

/**
 * Per-action, per-key schema overrides for arguments whose runtime gate
 * accepts a rich nested object. Everything else keeps the generic placeholder
 * so the frozen action vocabulary and its shape stay byte-comparable.
 *
 * `canvas` is the first such key: an external agent must be able to learn the
 * whole canvas (especially how to set a background) from the STATIC contract,
 * without first calling the editor. The schema is imported from the same leaf
 * module that feeds gateCanvas and canvas_get, so the three can never drift.
 */
export const ARGS_SCHEMA_OVERRIDES: Record<string, Record<string, unknown>> = {
  canvas_set: { canvas: CANVAS_ARG_SCHEMA },
};

/**
 * Build a JSON Schema shared by OpenAPI, MCP inputSchema and actions.json.
 *
 * 2026-11-14 黑盒复检：此处旧实现给 180 个参数里的 179 个只写占位描述
 * 「运行期闸门消费的键：xxx」，没有 type / 合法值 / 示例 / 拼写规则 —— 交付出去
 * 外部 Agent 只有这份静态契约，等于让它猜。现改为按 `argSemantics` 单一源补真语义，
 * `ARGS_SCHEMA_OVERRIDES`（canvas_set.canvas 的富嵌套 schema）仍保持最高优先级。
 */
export function argsSchemaOf(action: string): Record<string, unknown> {
  const c = ACTION_ARGS[action] ?? { keys: [], required: [] };
  const properties: Record<string, unknown> = {};
  for (const k of c.keys) {
    properties[k] = ARGS_SCHEMA_OVERRIDES[action]?.[k] ?? argSchemaOfKey(action, k);
  }
  return { type: "object", properties, required: c.required, additionalProperties: false };
}
