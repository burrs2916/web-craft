/**
 * 仪表盘族「读数 / 名称 / 刻度文字 / 刻度线」共享消费器 —— 编辑区唯一本体
 * （2026-10-30 按柱状图「数值标签四项」同格规格基座化）。
 *
 * 为什么要抽这一份：仪表盘三兄弟（基础 / 进度条 / 百分比）是全家唯一**文字全部写死**的一组 ——
 * 大读数（detail）的颜色与字号、仪表名称（title）的颜色与字号、刻度数字（axisLabel）在工业风下
 * 根本不显示且无法打开、分段线与细分刻度没有显隐入口，全部只能靠「自定义配置」JSON 改。
 * 而同一族的柱状图早在 2026-10-27 就把「显隐 / 位置 / 颜色 / 字号」四项接成了真实能力。
 * 本文件把那四项搬到仪表盘的文字对象上：仪表盘的「数据标签」不是 series.label，
 * 而是 detail（读数）+ title（名称）+ axisLabel（刻度数字）三个各自独立的文字对象，
 * 因此不能直接复用 chartLabelConfig（那套只认 series.label），必须按本图特征另建一份，
 * 但门控口径与它逐字一致。
 *
 * 发布端 `codegen/components/echarts.ts` 运行时 `applyGaugeTextCfg` 是本函数的孪生实现，
 * 判据逐 key 对齐（契约锁：editor/__test__/chart-gauge-text.test.ts A 条真取出来跑）。
 *
 * 三条硬约束（与 chartLabelConfig / chartAxisConfig / chartLinkStyleConfig 同源）：
 *  1. **缺省 = 原行为**：GAUGE_TEXT_KEYS 一个都没写 → 对 series **一个键都不加**，
 *     老实例画面与发布产物字节零变化（hasGaugeTextCfg 是唯一入口闸门）。
 *  2. **只改不建默认值**：detail / title / axisLabel / splitLine / axisTick 五个子对象
 *     两端本来就构造好（含按主题分叉的暗亮双色、按 scale 缩放的字号与距离），
 *     这里只在用户写过那一个键时覆盖那一个属性，不替用户重建观感。
 *  3. **形态门控**：刻度数字是「三档」而不是开关 —— 工业风出厂不显示、现代风出厂显示，
 *     一个布尔开关必然对其中一档撒谎，因此 scaleLabelMode 用 ""(跟随风格) / "on" / "off"，
 *     档位外的脏值不上屏（与 applyLinkStyle 的 modes 门控同口径）。
 *
 * 数值判据刻意用 parseFloat 与发布端同口径（与 chartLinkStyleConfig.styleNum 同理）：
 * Number 与 parseFloat 对 "16px" 这类脏值结论不同，一旦分叉就是两端异形。
 */

/**
 * 本组消费的全部面板键 —— 契约锁与各端源码锁共用这一张表，不在测试里手抄名单
 * （手抄名单 = 每扩一次就要踩一遍的漂移源，见 echart-namevalue-charts ② 条注释）。
 */
export const GAUGE_TEXT_KEYS = [
  "showDetail", "detailColor", "detailFontSize", "detailOffsetY",
  "showGaugeName", "gaugeNameColor", "gaugeNameFontSize", "gaugeNameOffsetY",
  "scaleLabelMode", "scaleLabelColor", "scaleLabelFontSize", "scaleLabelOffset",
  "showScaleLine", "showScaleTick",
] as const;

/** 刻度数字三档：跟随风格（缺省）/ 强制显示 / 强制隐藏 */
export const GAUGE_SCALE_LABEL_MODES = ["", "on", "off"] as const;

/** 数值档：空串 / null / undefined / 非数字 → undefined（= 未写，不动画面） */
function styleNum(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? undefined : n;
}

/** 布尔档：只有真写过 true/false 才算「用户表过态」，undefined / 脏值一律视为未写 */
function styleBool(v: unknown): boolean | undefined {
  return v === true || v === false ? v : undefined;
}

/** 本组是否有任一键被写过 —— 全没写就该整体不动画面（缺省 = 原行为的唯一判据） */
export function hasGaugeTextCfg(cfg: Record<string, unknown>): boolean {
  if (styleBool(cfg.showDetail) != null || cfg.detailColor || styleNum(cfg.detailFontSize) != null || styleNum(cfg.detailOffsetY) != null) return true;
  if (styleBool(cfg.showGaugeName) != null || cfg.gaugeNameColor || styleNum(cfg.gaugeNameFontSize) != null || styleNum(cfg.gaugeNameOffsetY) != null) return true;
  if (cfg.scaleLabelMode || cfg.scaleLabelColor || styleNum(cfg.scaleLabelFontSize) != null || styleNum(cfg.scaleLabelOffset) != null) return true;
  if (styleBool(cfg.showScaleLine) != null || styleBool(cfg.showScaleTick) != null) return true;
  return false;
}

function plainObj(t: unknown): Record<string, unknown> | null {
  return t && typeof t === "object" && !Array.isArray(t) ? (t as Record<string, unknown>) : null;
}

/** 取子对象（两端都已构造好这些子对象；本函数只在缺时补一个空壳，绝不覆盖已有值） */
function subOf(host: Record<string, unknown>, name: string): Record<string, unknown> {
  const cur = host[name];
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return cur as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  host[name] = next;
  return next;
}

/**
 * 把面板「文字与刻度」四组施加到已构造好的 gauge series 上（就地突变，与 applySeriesLabel 同款用法）。
 * 调用顺序固定在「该图 series 构造之后、通用组 useEchartOptions 之前」。
 *
 * 说明两个刻意的设计：
 *  · `showGaugeName === true` 不写 title.show —— 出厂 show 已是 `!!gaugeName`（名称留空就不该有字），
 *    写 true 等于替用户造一个空标签；只有显式 false 才是「我要关掉它」这个新信息。
 *  · `detailOffsetY` / `gaugeNameOffsetY` 写的是 `[0, "N%"]` 两元组，与两端出厂 offsetCenter 同形
 *    （ECharts gauge 的 offsetCenter 第二维是相对半径的百分比，不是像素）。
 */
export function applyGaugeText(cfg: Record<string, unknown>, target: unknown): void {
  if (!hasGaugeTextCfg(cfg)) return;
  const list = Array.isArray(target) ? target : [target];
  for (const raw of list) {
    const s = plainObj(raw);
    if (!s || s.type !== "gauge") continue;

    // ── 读数（detail）四项：显隐 / 纵向位置 / 颜色 / 字号 ──
    const sd = styleBool(cfg.showDetail);
    if (sd != null) subOf(s, "detail").show = sd;
    if (cfg.detailColor) subOf(s, "detail").color = String(cfg.detailColor);
    const dfs = styleNum(cfg.detailFontSize);
    if (dfs != null) subOf(s, "detail").fontSize = dfs;
    const doy = styleNum(cfg.detailOffsetY);
    if (doy != null) subOf(s, "detail").offsetCenter = [0, `${doy}%`];

    // ── 仪表名称（title）四项 ──
    if (styleBool(cfg.showGaugeName) === false) subOf(s, "title").show = false;
    if (cfg.gaugeNameColor) subOf(s, "title").color = String(cfg.gaugeNameColor);
    const gfs = styleNum(cfg.gaugeNameFontSize);
    if (gfs != null) subOf(s, "title").fontSize = gfs;
    const goy = styleNum(cfg.gaugeNameOffsetY);
    if (goy != null) subOf(s, "title").offsetCenter = [0, `${goy}%`];

    // ── 刻度数字（axisLabel）：三档显隐 + 颜色 / 字号 / 距离 ──
    const mode = cfg.scaleLabelMode ? String(cfg.scaleLabelMode) : "";
    if (mode === "on") subOf(s, "axisLabel").show = true;
    else if (mode === "off") subOf(s, "axisLabel").show = false;
    if (cfg.scaleLabelColor) subOf(s, "axisLabel").color = String(cfg.scaleLabelColor);
    const afs = styleNum(cfg.scaleLabelFontSize);
    if (afs != null) subOf(s, "axisLabel").fontSize = afs;
    const adist = styleNum(cfg.scaleLabelOffset);
    if (adist != null) subOf(s, "axisLabel").distance = adist;

    // ── 刻度线两项：分段线（splitLine）/ 细分刻度（axisTick）──
    const sl = styleBool(cfg.showScaleLine);
    if (sl != null) subOf(s, "splitLine").show = sl;
    const st = styleBool(cfg.showScaleTick);
    if (st != null) subOf(s, "axisTick").show = st;
  }
}
