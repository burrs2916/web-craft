/**
 * 反推 Mapper 的**规则行为版本**（与 SITE_IR_VERSION 正交）。
 *
 * 为什么要单独一份：SITE_IR_VERSION 标的是 IR *结构*，规则判定逻辑（某字段怎么降级、
 * 链接怎么提升、某键是否合法）改了但它不该动。旧作业的 report.md 会残留已被修复的
 * 文案（如 `link-button.borderEnabled`），第三方 Agent 拿它当当前能力限制就会判断偏差。
 * 本模块给「规则行为」一个可比对的版本，并列出已知废弃文案 → 当前修法。
 *
 * 谁消费：
 * - `renderFidelity` 把 RULE_VERSION 写进 fidelity.json（作业生成时的规则版本）；
 * - `component-brief.json`（gen:api）把 RULE_VERSION 写进 `reverseRuleVersion`（当前版本）；
 *   Agent 对比两者即可判 stale，不必连服务；
 * - `reverse_inspect` import 本模块，对旧作业直接给 ruleStale + 修法。
 *
 * 维护纪律：规则判定逻辑有实质变更（影响 needs-review / 组件类型 / config 键）时 bump
 * RULE_VERSION 并追加一条 STALE_MARKERS；纯重构、加注释不动版本。
 */

/** 当前规则行为版本。语义：日期.当日序号。变更需同步 STALE_MARKERS。 */
export const RULE_VERSION = "2026-11-18.r2" as const;

/** 规则版本变更摘要（给 Agent 判断「差了哪一代」，不读源码也能说明白） */
export const RULE_VERSION_NOTES: string[] = [
  "r2：link-button 源站无描边时改显式写 borderWidth:0（borderEnabled 不是合法键，旧作业残留 key-not-in-schema:link-button.borderEnabled 已被修复）。",
];

/**
 * 已知「旧作业会残留、当前规则已修」的文案标记。
 * reverse_inspect 在 report.md 文本里逐条扫，命中即判 stale 并给出当前修法——
 * 这条通道不依赖作业有 fidelity.json，老作业也拦得住。
 */
export interface StaleMarker {
  /** report.md / needs-review 里的旧文案片段（大小写敏感，取稳定子串） */
  marker: string;
  /** 当前版本的正确说法 / 修法 */
  currentFix: string;
}

export const STALE_MARKERS: StaleMarker[] = [
  {
    marker: "borderEnabled",
    currentFix:
      "link-button 关闭描边应写 borderWidth:0；borderEnabled 不是合法键。用 reverse_remap {jobId, forceRuleRemap:true} 按当前规则重放即可清掉这条 key-not-in-schema。",
  },
];
