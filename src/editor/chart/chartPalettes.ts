/**
 * 图表「逐数据项配色」的调色板回落表（2026-10-30 · 饼图/漏斗图 itemColors）
 *
 * 为什么单独一个模块：这张表过去只活在渲染器内部（PieChartRenderer 私有常量）和发布端
 * 内联副本里。现在属性面板也要用它 —— 颜色色块在用户没选色时必须显示**这一项真正会拿到的
 * 那个颜色**，否则面板给出的预览与画布对不上，属于本项目明令禁止的「面板撒谎」。
 * 而注册侧（editor/chart/*.ts）绝不能为了取一个常量去 import 渲染器文件：渲染器 import
 * echarts，注册表 import 进来会把整个 echarts 拖进属性面板/ node 直渲 harness。
 * 因此这里放**零依赖纯常量**，三处（面板 / 编辑区渲染器 / 契约锁比对的发布端内联副本）共读一份。
 *
 * ⚠ 值必须与既有序列逐字相同 —— 改一个字节都会改变所有历史实例的画面。
 *   三方一致性由 `src/codegen/__test__/echart-item-colors.test.ts` E 组逐键锁死。
 */

/** 饼图逐扇区工业色板（比柱状图系列色板多两色，避免 6 扇区以上重色） */
export const PIE_ITEM_COLORS = [
  "#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6", "#73DDFF", "#516b91",
];

/**
 * 通用主题色板回落（= `echartsCore.THEME_COLORS` 的值、= 发布端 `THEME_COLORS_SC` 的值）。
 * 漏斗图等按 `THEME_COLORS` 循环着色的图，在面板侧用这一张表显示色块缺省值。
 */
export const FALLBACK_PALETTE = [
  "#00c1de", "#1089E7", "#56D0E3", "#F8B448", "#8B78F6",
  "#F57474", "#73DDFF", "#516b91", "#59c4e6", "#93b7e3",
];

/**
 * 逐数据项着色的取色优先级（编辑区两个渲染器共用的唯一实现；发布端内联孪生同判据）：
 *
 *   ① `itemColors[i]` 非空 → 用这一项自己的颜色；
 *   ② 否则有全局色（饼图 `pieColor`）→ 用全局色（= 定稿前本图唯一的配色入口）；
 *   ③ 否则按调色板下标循环（= 出厂观感）。
 *
 * 三条口径都必须「空 = 未写」：`itemColors` 整个键缺位、数组比数据短、某项是空串，
 * 一律落回下一级，绝不注入 `color: ""`（ECharts 会把它当合法颜色 → 扇区变透明/黑，
 * 那就是「面板没勾东西却改了画面」的回归）。
 */
export function resolveItemColor(
  colors: unknown, index: number, globalColor: string, palette: readonly string[],
): string {
  const own = colorAt(colors, index);
  if (own) return own;
  if (globalColor) return globalColor;
  return palette[((index % palette.length) + palette.length) % palette.length]!;
}

/* ───────────────────────── 逐「系列」配色（seriesColors） ───────────────────────── */

/**
 * 逐系列工业五色（柱状图缺省回落 ≡ `BarChartRenderer.industrialColors` ≡ 发布端 `INDUSTRIAL_COLORS`）。
 * 2026-10-30 从 BarChartRenderer 私有常量提到这里：属性面板的系列色块也要用它 ——
 * 色块必须显示「这个系列实际会拿到的颜色」，否则面板与画布各说一套（面板撒谎）。
 */
export const SERIES_PALETTE = ["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6"];

/**
 * 折线族逐系列回落（= `echartsCore.THEME_COLORS` = 发布端 `THEME_COLORS_SC` = 上面的 FALLBACK_PALETTE）。
 *
 * 为什么折线族用十色而不是柱状图的五色：折线是多系列对比图，第 6 条线起就与第 1 条同色
 * 会直接读错图；雷达图（同为多系列线型图）一直用的就是这张十色表，两图对齐后同一画布上
 * 的折线与雷达缺省色系一致。值一字不改（照抄 THEME_COLORS）—— 改一个字节都会改历史实例画面。
 */
export const LINE_SERIES_PALETTE = FALLBACK_PALETTE;

/**
 * 只读「这一项自己写的颜色」：把各种「其实没写」的形态统一收敛成空串。
 *
 * 必须认 null / undefined / "null" / "undefined" 为未写，是因为面板写回过一个真实形态：
 * 用户先给第 2 个系列配色时，`colors[1] = "#fff"` 在一个空数组上会造出**稀疏数组**，
 * 存进 JSON 就是 `[null, "#fff"]`。旧实现 `arr.map(String)` 把洞变成字符串 `"null"`，
 * 它非空 → 被当成合法颜色写进 `lineStyle.color` → 该系列在画布与发布页双双变黑/不可见，
 * 而面板色块显示的是另一个颜色（2026-10-30 用户报「设置的颜色和预览对不上」的根因之一）。
 */
export function colorAt(colors: unknown, index: number): string {
  if (!Array.isArray(colors)) return "";
  const raw = (colors as unknown[])[index];
  if (raw == null) return "";
  const s = String(raw);
  return s === "null" || s === "undefined" ? "" : s;
}

/**
 * 逐系列取色优先级（编辑区渲染器与属性面板色块共用的唯一实现；发布端孪生 `resolveItemColorC` 同判据）：
 *
 *   ① `colors[i]` 自己写过（含柱状图 `seriesColors` / 折线 `seriesColors`）→ 用它；
 *   ② 否则有全局色（折线 `lineColor` / 柱图 `barColor`）→ 用全局色；
 *   ③ 否则按调色板下标循环（= 出厂观感，面板色块显示同一张表）。
 */
export function resolveSeriesColor(
  colors: unknown, index: number, globalColor: string, palette: readonly string[],
): string {
  const own = colorAt(colors, index);
  if (own) return own;
  if (globalColor) return String(globalColor);
  return palette[((index % palette.length) + palette.length) % palette.length]!;
}
