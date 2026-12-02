/**
 * 件级样式在画布端的落笔点（刀 93）。
 *
 * 为什么需要它：`SceneComponent.style` / `responsiveOverrides[].style` 长期是
 * **产物端在读、画布端无人读**的字段（`types/editor.ts:822 getEffectiveStyle` 全仓零调用）。
 * 刀 93 给 AI 开了件级样式的写门，如果画布不接，就成了「回包 applied、屏幕不会变」——
 * 这正是刀 61 对图层死键（metadata/blendMode）显式拒收的同一条理由。所以写门与落笔点同轮落地。
 *
 * 三条同源判据（缺一端就会出现"画布与产物对不上"）：
 *  1. 单位：`shared/cssValue.formatCSSValue`（产物端 `codegen/layout.ts` 用的是同一把尺）；
 *  2. 跳过规则：`null` / 空串不参与渲染 —— 与 `styleRecordToCSS` 的 `if (value == null || value === "") continue` 一致。
 *     （写侧闸门已禁止空串入库，这里再兜一层，是因为人手/历史数据可能存过空值）
 *  3. 键形：库里存 camelCase；这里对 kebab 做兜底归一（React 只认 camelCase，
 *     而产物端 camelToKebab 对 camelCase 与 kebab 的结果相同 ⇒ 归一后两端必然一致）。
 */

import type { BreakpointId, SceneComponent } from "../../types/editor";
import { getEffectiveStyle } from "../../types/editor";
import { formatCSSValue } from "../../shared/cssValue";

/** kebab → camel（`background-color` → `backgroundColor`）；已是 camelCase 时原样返回 */
function toCamel(key: string): string {
  return key.includes("-")
    ? key.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())
    : key;
}

/**
 * 组件在指定断点下应当落到画布 DOM 上的件级样式（React style 对象，值一律为字符串）。
 * 无样式时返回空对象 —— 调用处直接展开，不给既有渲染路径添加任何多余声明。
 */
export function componentCanvasStyle(
  comp: SceneComponent,
  bp: BreakpointId,
): Record<string, string> {
  const record = getEffectiveStyle(comp, bp);
  const out: Record<string, string> = {};
  if (!record) return out;
  for (const [rawKey, value] of Object.entries(record)) {
    if (value == null || value === "") continue;
    const key = toCamel(rawKey);
    out[key] = formatCSSValue(key, value);
  }
  return out;
}
