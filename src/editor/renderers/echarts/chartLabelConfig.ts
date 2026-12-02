/**
 * 「数值标签」共享消费器 —— 编辑区唯一本体（2026-10-30 按柱状图规格基座化）。
 *
 * 为什么要抽这一份：柱状图 2026-10-27 把数值标签四项（显隐 / 位置 / 颜色 / 字号）接成真实能力后，
 * 其余 26 个图表各写各的：折线族、散点、雷达、箱线、K 线**整套都没有**（想在拐点显示数值
 * 只能去写「自定义配置」JSON）；旭日图连标签都不读面板；漏斗有颜色没字号、桑基只有颜色、
 * 树图/地图/主题河流只有个开关。同一个能力在 27 张图上有 11 种写法，是「面板加字段全靠手抄、
 * 抄漏就成假控件」这类缺陷的温床。这里把柱状图的标签门控做成共用的一份代码，
 * 发布端 `codegen/components/echarts.ts` 的运行时 `applySeriesLabel` 是它的孪生实现。
 *
 * 三条硬约束（与 echart-bar-full-props / echart-family-spec 契约锁同源）：
 *  1. **缺省 = 原行为**：四个键任一都没写过 → 对 series **一个键都不加**（连 label 对象都不建），
 *     老实例的画面与发布产物字节零变化；写了哪个键才覆盖哪个键，未写的沿用各图自己构造的缺省值。
 *  2. **只改不建**：标签的基础样式（各图原本写死的缺省色 / 缩放后字号 / 缺省位置）仍由渲染器自己
 *     决定 → 共用代码不会把箱线图观感改成柱状图，也不会给本没有标签的图凭空造出标签样式。
 *  3. **两端同构**：这里的判据必须与发布端 applySeriesLabel 逐 key 一致，否则「编辑区一样、
 *     发布变样」。数值判据刻意用 parseFloat 与发布端同口径（与 chartLegacyPair.pairNum 同理），
 *     不用 Number —— 两者对 "12px" 这类脏值结论不同，一旦分叉就是两端异形。
 *
 * 形态门控：`positions` 声明该图 ECharts 真正支持的位置，面板给了别的值也不上屏（防止把
 *旭日图的 "radial" 写进折线图）；`withRotate` 只给扇形/环形形态（旭日图），其余图不产出该键。
 */

/** 面板四个可写键（labelRotate 仅旭日图形态产出；labelContent 仅多维数据项的图产出） */
export interface SeriesLabelCfg {
  showLabel?: boolean;
  labelPosition?: string;
  labelColor?: string;
  labelFontSize?: number | string;
  labelRotate?: string;
  labelContent?: string;
}

export interface SeriesLabelOptions {
  /** 该图允许的位置值；不传 = 位置不门控（各图自己保证面板选项就是合法值） */
  positions?: string[];
  /** 该图形态是否支持 label.rotate（旭日图 / 环形文字类） */
  withRotate?: boolean;
  /**
   * 该图允许的「标签内容」档位（顺序即面板下拉顺序，**第一档 = 用户只开了开关时的落点**，
   * 与面板下拉显示的缺省项同一个口径）；不传 = 本图数据项本来就是单个数值，不需要内容档。
   */
  contents?: string[];
}

/** 「本系列编码的那一列」占位模板 —— 按 series.encode.y 逐系列解析（数据集折线一条线 = 一列） */
const LABEL_CONTENT_DIM_Y = "{@[y]}";

/**
 * 「标签内容」档位 → ECharts 标签模板（唯一本体；发布端 codegen/components/echarts.ts 有一份
 * 同名镜像表，由 echart-label-family F 条逐键比对，禁止两端各写一套语义）。
 *
 * 档位值是稳定的语义标识（存进 config 的东西），不是 ECharts 语法 —— 换渲染库时只改这张表。
 * 模板语义全部经 ECharts 6.1 SSR(SVG) 实测确认（见 echart-label-ssr.test.ts，那里是常驻实测锁）：
 *  - `{b}`   数据项名称；纯坐标数据（散点 [x,y]）没有名称 → 该形态不提供 name 档
 *  - `{c}`   数据项的值；数据项是数组时会把整组值一起打出来 → 只给单数值形态
 *  - `{@[n]}` 数组数据项的第 n 维 —— 多维图形唯一「打了就看得懂」的写法
 */
export const LABEL_CONTENT_TEMPLATES: Record<string, string> = {
  /** 数据项名称（地图区域名 / 航线与涟漪散点的点名称 / 数据集行名称） */
  name: "{b}",
  /** 数据项数值（地图区域数值：单值数据项，`{c}` 语义确定） */
  value: "{c}",
  /** 名称 + 数值（地图区域读数） */
  name_value: "{b}: {c}",
  /** 数组数据项第 0 维（散点 X 坐标 / 极坐标角度） */
  dim0: "{@[0]}",
  /** 数组数据项第 1 维（散点 Y 坐标 / 极坐标半径方向数值） */
  dim1: "{@[1]}",
  /** 本系列 encode.y 那一列（数据集折线） */
  dimY: LABEL_CONTENT_DIM_Y,
};

/** 空串 / null / undefined / 非数字 → undefined，与发布端 labNumL 的 parseFloat 同判据 */
function labNum(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? undefined : n;
}

/** 面板是否写过任一键 —— 全没写就该整体不动画面（缺省 = 原行为的唯一判据） */
export function hasSeriesLabelCfg(cfg: Record<string, unknown>, opts: SeriesLabelOptions = {}): boolean {
  return (
    cfg.showLabel === true ||
    cfg.showLabel === false ||
    Boolean(cfg.labelPosition) ||
    Boolean(cfg.labelColor) ||
    cfg.labelFontSize != null ||
    (opts.withRotate === true && Boolean(cfg.labelRotate)) ||
    (opts.contents != null && Boolean(cfg.labelContent))
  );
}

/** 该系列编码的数值列（数据集折线一条线 = 一列）；没有 encode 时按 ECharts 缺省的第 1 维 */
function dimYIndexOf(series: Record<string, unknown>): number {
  const enc = series.encode;
  if (enc && typeof enc === "object" && !Array.isArray(enc)) {
    const y = (enc as Record<string, unknown>).y;
    const n = typeof y === "number" ? y : parseFloat(String(y ?? ""));
    if (!Number.isNaN(n) && n >= 0) return n;
  }
  return 1;
}

/**
 * 解出本系列该写的标签模板；返回 null = 不动 formatter（缺省 = 原行为）。
 * 三条门控与发布端逐字同：档位外不上屏 / 没写内容但开了开关 → 落第一档 / 模板表没这一档 → 不写。
 */
export function resolveLabelContent(
  cfg: Record<string, unknown>,
  series: Record<string, unknown>,
  contents: string[],
): string | null {
  let v = cfg.labelContent ? String(cfg.labelContent) : "";
  if (!v) {
    // 只开了开关没选内容：落第一档。这一档同时是面板下拉的缺省显示项，两边读同一个口径。
    // （开关都没碰 → 上面 hasSeriesLabelCfg 已经把整个函数挡在外面，不会走到这里。）
    if (cfg.showLabel !== true) return null;
    v = contents[0];
  }
  if (contents.indexOf(v) < 0) return null;
  const tpl = LABEL_CONTENT_TEMPLATES[v];
  if (!tpl) return null;
  return tpl === LABEL_CONTENT_DIM_Y ? "{@[" + dimYIndexOf(series) + "]}" : tpl;
}

/** 只认普通对象 series；数组系列（多系列）逐个施加 */
function plainSeries(t: unknown): Record<string, unknown> | null {
  return t && typeof t === "object" && !Array.isArray(t) ? (t as Record<string, unknown>) : null;
}

function labelOf(series: Record<string, unknown>): Record<string, unknown> {
  const cur = series.label;
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return cur as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  series.label = next;
  return next;
}

/**
 * 把面板「数值标签」四（五）项施加到已构造好的 series 上（就地突变，与 applyAxisCfg 同款用法）。
 * 调用顺序固定在「该图 series 构造之后、通用组 useEchartOptions 之前」。
 *
 * `silent: true` 的装饰系列（柱状图的双层外框条那一类）跳过：它们本就不该出标签，
 * 出了就是给用户画面添乱。
 */
export function applySeriesLabel(
  cfg: Record<string, unknown>,
  target: unknown,
  opts: SeriesLabelOptions = {},
): void {
  if (!hasSeriesLabelCfg(cfg, opts)) return;
  const list = Array.isArray(target) ? target : [target];
  for (const raw of list) {
    const s = plainSeries(raw);
    if (!s || s.silent === true) continue;
    const lb = labelOf(s);
    if (cfg.showLabel === true) lb.show = true;
    else if (cfg.showLabel === false) lb.show = false;
    if (cfg.labelPosition) {
      const pv = String(cfg.labelPosition);
      if (!opts.positions || opts.positions.indexOf(pv) >= 0) lb.position = pv;
    }
    if (cfg.labelColor) lb.color = String(cfg.labelColor);
    const fs = labNum(cfg.labelFontSize);
    if (fs != null) lb.fontSize = fs;
    if (opts.withRotate === true && cfg.labelRotate) lb.rotate = String(cfg.labelRotate);
    if (opts.contents && opts.contents.length) {
      const tpl = resolveLabelContent(cfg, s, opts.contents);
      if (tpl) lb.formatter = tpl;
    }
  }
}
