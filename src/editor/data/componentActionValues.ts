/**
 * 组件动作参数的「实例级可选值」单一真源（P1-10 甲 · 层 3 V2）。
 *
 * 背景：`event_actions_doc.componentActions` 只说「openModal 要 modalId，来自
 * config.modals[].id」。外部黑盒 Agent 拿到这句人话仍然不知道**当前场景里到底有哪几个
 * modalId**，只能瞎编一个，表现就是「绑定创建成功、点了没反应」。词表列了动作不等于能用。
 *
 * 本模块把那句人话升级成机读的 `valuesFrom`，并从目标组件实例的真实 config 里
 * 枚举出候选值，随 `event_actions_doc` / `editor_introspect` 一起回给 Agent。
 *
 * ⚠️ 口径铁律：`modals` / `tabs` 在 defaultConfig 里是 **JSON 字符串**，不是数组
 * （`registerLayoutComponents/content.ts:187`、`tabs.ts:18`）。绝不能写 `Array.isArray`
 * 就完事 —— 那样候选值永远是空列表，等于造了个更隐蔽的假控件。
 * - modal / drawer：与 `codegen/components/layout/{modal,drawer}.ts` 同款 JSON 解析 + 缺省回落；
 * - tabs：直接复用编辑区/发布端共用的 `parseTabs()`，不写第二份解析。
 * `componentActionValues.test.ts` 用产物里的真实 `data-*-id` 集合反向锁住这两份口径。
 */
import { parseTabs } from "../utils/tabsConfig";

/** 机读取值来源。新增组件动作时，必填参数必须声明一种（或明确标注不可枚举）。 */
export type ParamValueSource = "modalIds" | "drawerIds" | "tabIds";

/**
 * 与 codegen modal/drawer 同款：JSON 数组字符串 → id 列表；解析不出 / 空数组 → 缺省条目。
 * codegen 在列表为空时会 fallback 出一个默认弹窗，候选值必须跟着回落到同一个 id，
 * 否则 Agent 拿到的候选值和产物里真实存在的 `data-modal-id` 对不上。
 */
function parseEntryIds(raw: unknown, fallbackId: string): string[] {
  const text = String(raw ?? "").trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) {
        const ids = parsed
          .map((m) => (m && typeof m === "object" ? String((m as Record<string, unknown>).id ?? "") : ""))
          .filter(Boolean);
        if (ids.length > 0) return ids;
      }
    } catch {
      // 落到底下的缺省条目
    }
  }
  return [fallbackId];
}

/** 按 kind 从某个组件实例的 config 里取该参数的真实可选值。 */
export function componentActionParamValues(
  kind: ParamValueSource,
  config: Record<string, unknown>,
): string[] {
  switch (kind) {
    case "modalIds":
      return parseEntryIds(config.modals, "modal-1");
    case "drawerIds":
      return parseEntryIds(config.modals, "drawer-1");
    case "tabIds":
      return parseTabs(config).map((t) => t.id);
  }
}
