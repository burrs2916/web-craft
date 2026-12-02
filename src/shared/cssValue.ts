/**
 * CSS 值的单位判据 —— 画布与产物共用的同一把尺（刀 93）。
 *
 * 为什么单独成文件：件级样式（`SceneComponent.style`）以前只有产物端一把尺
 * （`codegen/layout.ts` 私有的 `formatCSSValue`/`isUnitlessProperty`）。刀 93 给 AI
 * 开件级样式的写门时，画布也必须开始读这个字段 —— 如果两端各持一份单位判据，
 * 就会出现「画布是 12、产物是 12px」这类看不见但对不上的差异（与配色三方共读同一条教训）。
 * 所以判据搬到这里，产物端改为引用，写侧闸门也用它把值**归一成带单位的字符串**：
 * 库里存的即最终 CSS 文本，React 侧不再自行补 px（React 的 unitless 名单与本表不同，
 * 让它参与决策就会产生第二种答案）。
 */

/** 不需要单位的 CSS 属性（原 `codegen/layout.ts` 的私有表，逐字搬来，语义不变） */
const UNITLESS_PROPERTIES = [
  "zIndex", "opacity", "fontWeight", "lineHeight",
  "flexGrow", "flexShrink", "order",
];

export function isUnitlessProperty(key: string): boolean {
  return UNITLESS_PROPERTIES.includes(key);
}

/**
 * 把 style 记录里的一个值格式化成 CSS 文本。
 * 数字且非 unitless 属性 ⇒ 补 `px`；其余一律 `String(value)`。
 */
export function formatCSSValue(key: string, value: unknown): string {
  const str = String(value);
  if (typeof value === "number" && !isUnitlessProperty(key)) {
    return `${str}px`;
  }
  return str;
}
