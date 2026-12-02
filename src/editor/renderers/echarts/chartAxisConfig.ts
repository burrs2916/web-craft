/**
 * 直角坐标系图表的「坐标系」组共享消费器（2026-10-29 按柱状图规格基座化）。
 *
 * 为什么要抽这一份：柱状图 2026-10-27 把坐标系十项（轴显隐 / 轴名 / 类目标签旋转 /
 * 类目轴标签色 / 数值轴量程 / 分隔线 / 数值轴标签色）接成真实能力后，其余直角坐标系图表
 * （热力图 / 箱线图 / K 线图 / 涟漪散点 / 象形柱）面板里连这一组都没有 —— 用户想让 Y 轴
 * 从 0 起、或把密集体类目标签转 30°，只能去写「自定义配置」JSON。这里把柱状图的轴门控
 * 做成所有直角坐标图共用的一份代码，发布端 `echarts.ts` 的 `applyAxisCfg` 是它的孪生实现。
 *
 * 三条硬约束（与 echart-bar-full-props / echart-family-spec 契约锁同源）：
 *  1. **缺省 = 原行为**：每个键都按 undefined/空值走原构造，加字段不改任何既有实例的画面；
 *  2. **只改不建**：只往渲染器已经构造好的 xAxis/yAxis 对象上施加门控，轴的基础样式
 *     （轴线色、默认标签色、字号）仍由各图表自己决定 → 共享代码不会把热力图的观感改成柱状图；
 *  3. **两端同构**：这里的判据必须与发布端 applyAxisCfg 逐 key 一致，否则「编辑区一样、
 *     发布变样」。axis 为数组（多轴）或缺位时整体跳过 = 该图表形态不适用，不硬套。
 */

export type ChartAxisMode =
  /** 一类目轴 + 一数值轴（柱状 / 箱线 / K 线 / 象形柱） */
  | "cat-value"
  /** 双类目轴（热力图：X/Y 都是类目，min/max 无意义） */
  | "dual-cat"
  /** 双数值轴（涟漪散点：两轴都要量程与标签色） */
  | "dual-value";

/** 只有普通对象轴才施加配置；数组轴（多轴系）与缺位一律跳过 */
function plainAxis(a: unknown): Record<string, unknown> | null {
  return a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : null;
}

function labelOf(axis: Record<string, unknown>): Record<string, unknown> {
  const cur = axis.axisLabel;
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return cur as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  axis.axisLabel = next;
  return next;
}

function splitLineOf(axis: Record<string, unknown>): Record<string, unknown> {
  const cur = axis.splitLine;
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return cur as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  axis.splitLine = next;
  return next;
}

/** 空串 / null / undefined / NaN 一律视为「未设置」，与发布端 toNum 判据一致 */
function numOf(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

/**
 * 把面板「坐标系」组的用户设定施加到已构造好的 option.xAxis / option.yAxis 上。
 * 就地突变并返回同一 option，调用顺序固定在「图表自身构造之后、通用组
 * （useEchartOptions / applyCommonOptions）之前」，让高级 JSON 逃生舱仍能覆盖一切。
 */
export function applyAxisCfg(
  cfg: Record<string, unknown>,
  option: Record<string, unknown>,
  mode: ChartAxisMode = "cat-value",
): Record<string, unknown> {
  const xa = plainAxis(option.xAxis);
  const ya = plainAxis(option.yAxis);
  if (!xa && !ya) return option;

  // —— 轴显隐：显式 false 才关（缺省 undefined 保持原写死行为）——
  if (xa && cfg.showXAxis === false) xa.show = false;
  if (ya && cfg.showYAxis === false) ya.show = false;

  // —— 轴名：非空才写（写了就会占位，空串不该动画面）——
  if (xa && cfg.xAxisName) xa.name = String(cfg.xAxisName);
  if (ya && cfg.yAxisName) ya.name = String(cfg.yAxisName);

  // —— 数值轴量程：只有真实数值轴才谈得上 min/max ——
  if (mode === "cat-value") {
    const mn = numOf(cfg.yAxisMin);
    const mx = numOf(cfg.yAxisMax);
    if (ya && mn != null) ya.min = mn;
    if (ya && mx != null) ya.max = mx;
  } else if (mode === "dual-value") {
    const xmn = numOf(cfg.xAxisMin);
    const xmx = numOf(cfg.xAxisMax);
    const ymn = numOf(cfg.yAxisMin);
    const ymx = numOf(cfg.yAxisMax);
    if (xa && xmn != null) xa.min = xmn;
    if (xa && xmx != null) xa.max = xmx;
    if (ya && ymn != null) ya.min = ymn;
    if (ya && ymx != null) ya.max = ymx;
  }

  // —— 轴标签颜色 / 旋转 ——
  // cat-value：catLabelColor 只给类目轴（X），valueLabelColor 给数值轴（Y）；
  // dual-cat：两轴都是类目轴 → 同一个颜色与旋转同时作用，min/max 不产出（面板也没有）；
  // dual-value：两轴各一个颜色键（与散点图同款命名）。
  const rot = numOf(cfg.axisLabelRotate);
  if (mode === "dual-value") {
    if (xa && cfg.xAxisLabelColor) labelOf(xa).color = String(cfg.xAxisLabelColor);
    if (ya && cfg.yAxisLabelColor) labelOf(ya).color = String(cfg.yAxisLabelColor);
    if (xa && rot != null && rot !== 0) labelOf(xa).rotate = rot;
  } else {
    const catColor = cfg.catLabelColor ? String(cfg.catLabelColor) : "";
    if (xa && catColor) labelOf(xa).color = catColor;
    if (mode === "dual-cat") {
      if (ya && catColor) labelOf(ya).color = catColor;
      if (ya && rot != null && rot !== 0) labelOf(ya).rotate = rot;
    } else {
      if (ya && cfg.valueLabelColor) labelOf(ya).color = String(cfg.valueLabelColor);
    }
    if (xa && rot != null && rot !== 0) labelOf(xa).rotate = rot;
  }

  // —— 分隔线（数值轴网格）——
  if (mode === "dual-cat") {
    // 类目轴 splitLine 的 ECharts 默认就是不显示 → 双向门控才有真实语义（开 = 出网格线）
    if (cfg.showSplitLine === false) {
      if (xa) splitLineOf(xa).show = false;
      if (ya) splitLineOf(ya).show = false;
    } else if (cfg.showSplitLine === true) {
      if (xa) splitLineOf(xa).show = true;
      if (ya) splitLineOf(ya).show = true;
    }
  } else {
    if (mode === "dual-value" && xa && cfg.showSplitLine === false) splitLineOf(xa).show = false;
    if (ya && cfg.showSplitLine === false) splitLineOf(ya).show = false;
  }

  return option;
}
