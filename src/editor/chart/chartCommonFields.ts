import type { ConfigField } from "../../types/editor";
import type { ChartAxisMode } from "../renderers/echarts/chartAxisConfig";

export type { ChartAxisMode };

/**
 * 图表通用面板字段组 —— 柱状图（echart-bar）全量化规格的共享产出器。
 *
 * 为什么抽这一份：柱状图 2026-10-27「属性栏全量化」把「辅助元素 / 主题与动效 / 高级」
 * 三组的字段名、类型、分组、条件显隐定稿后，其余 20+ 个图表组件各自手抄一份，
 * 抄漏、抄错组名（如把 theme 放「样式」、把 min/max 放「数据源」）的问题反复出现。
 * 这里做成唯一产出器，任何图表都要不到「缺哪一项」的豁免。
 *
 * 两条硬约束（与 echart-bar-full-props.test.ts 的契约锁同源）：
 *  1. 分组名必须落在面板 PRIORITY_GROUPS 白名单内，否则属性栏会把该组默认折叠，
 *     用户看不到 = 等于没有；因此这里固定使用「辅助元素 / 主题与动效 / 高级」三组名。
 *  2. 缺省 = 原行为。每个字段的消费端（编辑区 useEchartOptions 与发布端
 *     applyCommonOptions）都按 undefined 走原写死值，加字段不会改既有实例的画面。
 */

const POSITION_OPTIONS = [
  { label: "顶部居中", value: "top-center" },
  { label: "顶部居左", value: "top-left" },
  { label: "顶部居右", value: "top-right" },
  { label: "底部居中", value: "bottom-center" },
  { label: "底部居左", value: "bottom-left" },
  { label: "底部居右", value: "bottom-right" },
];

export interface ChartAuxFieldOptions {
  /**
   * 是否有直角坐标系（grid + 类目 x 轴）。
   * dataZoom 的 xAxisIndex 只对直角坐标系有意义，非坐标系图表（饼/雷达/树/桑基/旭日/
   * 地图/关系图/主题河流…）暴露它就是个改了没反应的假控件，因此默认不产出。
   */
  cartesian?: boolean;
  /** 提示框主用触发方式：坐标轴类以「坐标轴」为主，扇形/关系类以「数据项」为主（只影响下拉项次序） */
  tooltipPrimary?: "axis" | "item";
  /** 是否产出 title 文本项（组件另有专用标题字段时置 false） */
  withTitle?: boolean;
  /**
   * 是否产出「高级 → 自定义配置」JSON 逃生舱。
   * 逃生舱型图表（echart-custom）的 option 就是它的主内容而非兜底后门，需要自己带
   * 标签与分组声明，这里再产一份会形成同名字段重复 → 置 false。
   */
  withAdvanced?: boolean;
}

/**
 * 辅助元素组：标题五项 + 图例两项 + 提示框两项（+ 直角坐标系专属的数据缩放两项）。
 * 消费端：编辑区 useEchartOptions、发布端 applyCommonOptions —— 两端逐 key 同构。
 */
export function chartAuxFields(opts: ChartAuxFieldOptions = {}): ConfigField[] {
  const { cartesian = false, tooltipPrimary = "item", withTitle = true } = opts;
  const triggerOptions = tooltipPrimary === "axis"
    ? [{ label: "坐标轴", value: "axis" }, { label: "数据项", value: "item" }]
    : [{ label: "数据项", value: "item" }, { label: "坐标轴", value: "axis" }];

  const fields: ConfigField[] = [];
  if (withTitle) {
    fields.push(
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素", options: POSITION_OPTIONS },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素", hidden: (c) => c.showTitle === false },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showTitle === false },
    );
  }
  fields.push(
    { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
    { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", options: POSITION_OPTIONS, hidden: (c) => c.showLegend !== true },
    // 图例样式两项（2026-10-30 由饼图定稿口径推广到全家族）：此前 27 个图里只有饼图能改图例
    // 颜色与字号，其余图表的图例只能开关 + 定位，深色底上想把字色调浅一档只能去写「自定义配置」。
    // 消费端与饼图同判据：非空才覆盖，缺省走各站点原写死值 → 老实例画面与产物字节零变化。
    { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend !== true },
    { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend !== true },
    { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
    { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", options: triggerOptions, hidden: (c) => c.showTooltip !== true },
  );
  if (cartesian) {
    fields.push(
      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "辅助元素" },
      {
        key: "dataZoomType", label: "缩放方式", type: "select", group: "辅助元素",
        options: [{ label: "滑块", value: "slider" }, { label: "拖拽缩放", value: "inside" }],
        hidden: (c) => c.showDataZoom !== true,
      },
    );
  }
  return fields;
}

/**
 * 坐标系组 —— 柱状图定稿的「轴十项」共享产出器（2026-10-29 基座化）。
 *
 * 三种轴形态（各图表按自己的几何选一种，产出对应键集，不多不少）：
 *  - cat-value  一类目轴 + 一数值轴（柱状 / 箱线 / K 线 / 象形柱）→ 十项全给；
 *  - dual-cat   双类目轴（热力图）→ min/max 与「数值轴标签色」对它无意义，不产出假控件；
 *  - dual-value 双数值轴（涟漪散点）→ 两轴各自量程与标签色（沿用散点图既有键名）。
 *
 * 消费端：编辑区 `renderers/echarts/chartAxisConfig.ts` 的 `applyAxisCfg`、
 * 发布端 `codegen/components/echarts.ts` 运行时同名 `applyAxisCfg` —— 两端逐 key 同构。
 */
export function chartAxisFields(mode: ChartAxisMode = "cat-value"): ConfigField[] {
  const AXIS_GROUP = "坐标系";
  const fields: ConfigField[] = [
    { key: "showXAxis", label: mode === "cat-value" ? "显示 X 轴（类目轴）" : mode === "dual-cat" ? "显示 X 轴（类目）" : "显示 X 轴", type: "toggle", group: AXIS_GROUP },
    { key: "xAxisName", label: "X 轴名称", type: "text", group: AXIS_GROUP },
  ];
  if (mode === "dual-value") {
    fields.push(
      { key: "xAxisMin", label: "X 轴最小值", type: "number", group: AXIS_GROUP, help: "留空 = 按数据自动定范围" },
      { key: "xAxisMax", label: "X 轴最大值", type: "number", group: AXIS_GROUP },
      { key: "xAxisLabelColor", label: "X 轴标签颜色", type: "color", group: AXIS_GROUP },
    );
  }
  fields.push(
    { key: "axisLabelRotate", label: mode === "dual-value" ? "X 轴标签旋转" : "类目标签旋转", type: "number", min: 0, max: 90, group: AXIS_GROUP, help: "类目太长时转 30°~45° 避免叠字" },
  );
  if (mode !== "dual-value") {
    fields.push({
      key: "catLabelColor", label: mode === "dual-cat" ? "类目轴标签颜色（两轴同色）" : "类目轴标签颜色",
      type: "color", group: AXIS_GROUP,
    });
  }
  fields.push(
    { key: "showYAxis", label: mode === "cat-value" ? "显示 Y 轴（数值轴）" : mode === "dual-cat" ? "显示 Y 轴（类目）" : "显示 Y 轴", type: "toggle", group: AXIS_GROUP },
    { key: "yAxisName", label: "Y 轴名称", type: "text", group: AXIS_GROUP },
  );
  if (mode === "dual-value") {
    fields.push(
      { key: "yAxisMin", label: "Y 轴最小值", type: "number", group: AXIS_GROUP, help: "留空 = 按数据自动定范围" },
      { key: "yAxisMax", label: "Y 轴最大值", type: "number", group: AXIS_GROUP },
      { key: "yAxisLabelColor", label: "Y 轴标签颜色", type: "color", group: AXIS_GROUP },
      { key: "showSplitLine", label: "显示分隔线（网格）", type: "toggle", group: AXIS_GROUP },
    );
  } else if (mode === "dual-cat") {
    fields.push({ key: "showSplitLine", label: "显示分隔线（单元格网格）", type: "toggle", group: AXIS_GROUP, help: "类目轴默认不画分隔线；开启后按类目出网格" });
  } else {
    fields.push(
      { key: "yAxisMin", label: "数值轴最小值", type: "number", group: AXIS_GROUP, help: "留空 = 按数据自动定范围" },
      { key: "yAxisMax", label: "数值轴最大值", type: "number", group: AXIS_GROUP },
      { key: "showSplitLine", label: "显示分隔线（数值轴网格）", type: "toggle", group: AXIS_GROUP },
      { key: "valueLabelColor", label: "数值轴标签颜色", type: "color", group: AXIS_GROUP },
    );
  }
  return fields;
}

/**
 * 「数值标签」位置选项 —— 按图形形态预设，各图只挑自己那一档，不各自手抄一份。
 *
 * 为什么不是一套选项给所有图：ECharts 每种 series 的 label.position 合法值不同
 * （箱线图没有 "insideTop" 以外的内部档位、桑基节点只有左/右、折线点才有四向），
 * 把全部档位塞给每张图 = 面板给一堆改了没反应的选项（假控件）。
 */
export const CHART_LABEL_POSITIONS = {
  /** 数据点四向 + 点内：折线族 / 散点 / 雷达 / 涟漪散点 */
  point: [
    { label: "上", value: "top" },
    { label: "下", value: "bottom" },
    { label: "左", value: "left" },
    { label: "右", value: "right" },
    { label: "点内", value: "inside" },
  ],
  /** 箱体：箱线图（值写在箱体上，只有三档有意义） */
  box: [
    { label: "箱内", value: "inside" },
    { label: "箱上", value: "top" },
    { label: "箱下", value: "bottom" },
  ],
  /** K 线：蜡烛实体内部三档（写在影线上会飘） */
  candle: [
    { label: "实体内", value: "inside" },
    { label: "实体上方", value: "insideTop" },
    { label: "实体下方", value: "insideBottom" },
  ],
  /** 桑基节点：只有左右两侧 */
  sankey: [
    { label: "节点右侧", value: "right" },
    { label: "节点左侧", value: "left" },
  ],
  /** 柱体（象形柱 / 漏斗沿用各自既有档位，此处供条带类图形使用） */
  band: [
    { label: "上方", value: "top" },
    { label: "带内", value: "inside" },
    { label: "下方", value: "bottom" },
  ],
} as const;

/**
 * 「标签内容」档位预设（2026-10-30 基座化）—— 多维数据项的图必须挑一档，单数值图形不给该项。
 *
 * 为什么需要它：散点的一个数据项是 [x,y]、极坐标折线是 [角度,数值]、数据集折线一行多列、
 * 涟漪散点出厂只写点位名。这些图裸开标签，ECharts 会把整组值一起打出来（实测 `{c}` 在
 * 散点上打成 "10,200"），所以此前一律「有意不接」—— 接了就是半套假控件。有了内容档，
 * 「在点上标出纵坐标」这种诉求就能真的做成，而且各图只看到自己数据里真存在的档。
 *
 * ⚠ 顺序即面板下拉顺序，**第一档 = 用户只开开关没选内容时两端实际落的那一档**（同一口径，
 * 见 chartLabelConfig.resolveLabelContent）。所以第一档必须是「该图裸开标签时用户最想读的那个值」，
 * 且不许与出厂画面矛盾。
 *
 * 档位值 → ECharts 模板的映射在 chartLabelConfig.LABEL_CONTENT_TEMPLATES（两端各一份镜像表，
 * 由契约锁逐键比对），这里只负责「给不给这一档、怎么措辞」。
 */
export const CHART_LABEL_CONTENTS = {
  /** 散点：纯坐标数据没有「名称」可标，只给两轴数值（第一档 = ECharts 原生缺省落点：Y 值）
   *  ⚠ 刻意不给气泡第三维：成对编辑器只产 [x,y]，第三维只能手写 JSON —— 给了那一档
   *    对绝大多数实例就是「选了没反应」的假控件。 */
  xy: [
    { label: "纵坐标数值", value: "dim1" },
    { label: "横坐标数值", value: "dim0" },
  ],
  /** 涟漪散点：出厂就在写点名称（两端原写死 {b}）→ 第一档沿用名称，老实例与画面都不动 */
  namedPoint: [
    { label: "点位名称", value: "name" },
    { label: "纵坐标数值", value: "dim1" },
    { label: "横坐标数值", value: "dim0" },
  ],
  /** 极坐标折线：点 = [角度, 数值]，裸开标签 ECharts 打的是半径方向那个数 */
  polarPoint: [
    { label: "数值（半径方向）", value: "dim1" },
    { label: "角度", value: "dim0" },
  ],
  /** 数据集折线：一条线 = 表格里的一列，「本列数值」逐系列解析自己的列号 */
  datasetColumn: [
    { label: "本列数值", value: "dimY" },
    { label: "行名称", value: "name" },
  ],
  /** 地图：区域名是出厂画面（第一档 = 原行为），数值与「名+值」是读数需求 */
  mapRegion: [
    { label: "区域名", value: "name" },
    { label: "区域数值", value: "value" },
    { label: "区域名 + 数值", value: "name_value" },
  ],
} as const;

/**
 * 「数值标注」档位 —— 给 ECharts 原生 label 通路**不存在**的图形（箱线 / K 线）。
 *
 * 与「数值标签」（chartLabelFields，走 series.label）是两套能力，键名互不重叠：
 * SSR 实测这两张图 series.label 画不出任何字（echart-label-ssr.test.ts C 条钉死，
 * 并禁止面板给它们 label* 五键），因此标注走 markPoint 体系，由
 * `renderers/echarts/chartAnnotationConfig.ts` 与发布端运行时孪生消费。
 *
 * ⚠ 档位**顺序即面板下拉顺序，第一档 = 只开开关时两端实际落的档**（与标签内容档同口径）。
 *   档位值 ↔ 维度下标的对照表在 chartAnnotationConfig.ANNOTATION_DIM_INDEX，
 *   三方对齐由 echart-annotation.test.ts A 条逐键锁死。
 */
export const CHART_ANNOTATION_DIMS = {
  /** ECharts 五数概括按 [最小, Q1, 中位, Q3, 最大] 存储 */
  box: [
    { label: "中位数", value: "median" },
    { label: "下四分位", value: "q1" },
    { label: "上四分位", value: "q3" },
    { label: "最小值", value: "min" },
    { label: "最大值", value: "max" },
  ],
  /** ECharts K 线按 [开, 收, 低, 高] 存储 */
  candle: [
    { label: "收盘价", value: "close" },
    { label: "开盘价", value: "open" },
    { label: "最低价", value: "low" },
    { label: "最高价", value: "high" },
  ],
} as const satisfies Record<string, readonly { label: string; value: string }[]>;

/** 标注落点（markPoint label.position 五档 —— SSR 实测全部出字） */
export const CHART_ANNOTATION_POSITIONS = [
  { label: "上", value: "top" },
  { label: "下", value: "bottom" },
  { label: "左", value: "left" },
  { label: "右", value: "right" },
  { label: "点内", value: "inside" },
] as const;

export interface ChartAnnotationFieldOptions {
  /** 维度档位：从 CHART_ANNOTATION_DIMS 挑一档（必传 —— 档位由各图数据形态决定） */
  dims: readonly { label: string; value: string }[];
  /** 开关文案（按图形措辞：哪个数 / 哪一价） */
  toggleLabel?: string;
  /** 档位项文案 */
  dimLabel?: string;
  /** 分组名，默认「视觉样式」 */
  group?: string;
}

/**
 * 数值标注组五项（显隐 / 标哪个维度 / 位置 / 颜色 / 字号）—— 缺省 = 原行为：
 * showAnnotation 没写或不勾，画面一个标注都不出（老实例零变化），子项也不占面板。
 * 消费端：编辑区 chartAnnotationConfig.applySeriesAnnotation、
 * 发布端运行时同名孪生 —— 两端逐 key 同构（契约锁 echart-annotation.test.ts）。
 */
export function chartAnnotationFields(opts: ChartAnnotationFieldOptions): ConfigField[] {
  const { dims, group = "视觉样式" } = opts;
  const onChild = (c: Record<string, unknown>) => c.showAnnotation !== true;
  return [
    {
      key: "showAnnotation", label: opts.toggleLabel ?? "显示数值标注", type: "toggle", group,
      help: "在每个数据位旁写出所选数值。这类图形没有原生数据标签，标注由渲染端单独绘制（不进提示框与图例）",
    },
    {
      key: "annotationDim", label: opts.dimLabel ?? "标注哪个数", type: "select", group,
      options: [...dims], hidden: onChild,
      help: "列表第一项就是只开开关时标出的那个数",
    },
    { key: "annotationPosition", label: "标注位置", type: "select", group, options: [...CHART_ANNOTATION_POSITIONS], hidden: onChild },
    { key: "annotationColor", label: "标注颜色", type: "color", group, hidden: onChild },
    { key: "annotationFontSize", label: "标注字号", type: "number", min: 8, max: 40, group, hidden: onChild },
  ];
}

/** 旭日图形态的文字走向（扇形排布独有，其他图形不产出这一项） */
const ROTATE_OPTIONS = [
  { label: "继承（缺省切向）", value: "" },
  { label: "沿半径方向", value: "radial" },
  { label: "沿切线方向", value: "tangential" },
];

export interface ChartLabelFieldOptions {
  /** 位置选项：从 CHART_LABEL_POSITIONS 挑一档；不传则该图不产出位置项（如树图——位置由生长方向决定） */
  positions?: readonly { label: string; value: string }[];
  /**
   * 该图标签出厂是否默认显示。决定子项（位置/颜色/字号）的显隐判据：
   * 默认显示的图（树图 / 关系图 / 矩形树图）只有「显式关掉」才收起子项，
   * 默认不显示的图（折线 / 散点 / 主题河流）必须「显式打开」才占用面板 —— 两种情况下
   * 面板显示的状态都与画面真实一致。
   */
  defaultOn?: boolean;
  /** 开关文案（按图形特征措辞：数值标签 / 节点名 / 区域名 / 主题标签） */
  toggleLabel?: string;
  /** 颜色 / 字号项文案（默认「标签颜色」「标签字号」；节点类图常写作「节点文字颜色」） */
  colorLabel?: string;
  fontSizeLabel?: string;
  /** 产出「文字走向」（旭日图等扇形排布图形），其余图形不产出 */
  withRotate?: boolean;
  /**
   * 「标签内容」档位：从 CHART_LABEL_CONTENTS 挑一档。只有数据项不是单个数值的图形才需要
   * （散点 / 极坐标折线 / 数据集折线 / 涟漪散点 / 地图）；不给 = 该图不产出该项。
   */
  contents?: readonly { label: string; value: string }[];
  /** 「标签内容」项文案（默认「标签内容」；地图按区域读数措辞） */
  contentLabel?: string;
  /** 分组名，默认「视觉样式」（与柱状图 / 饼图现行位置一致，不让同一能力在面板跳来跳去） */
  group?: string;
}

/**
 * 数值标签组 —— 柱状图定稿的四项（显隐 / 位置 / 颜色 / 字号）共享产出器（2026-10-30 基座化）。
 *
 * 消费端：编辑区 `renderers/echarts/chartLabelConfig.ts` 的 `applySeriesLabel`、
 * 发布端 `codegen/components/echarts.ts` 运行时同名 `applySeriesLabel` —— 两端逐 key 同构。
 * 缺省 = 原行为：一个键都不写时两端都对 series 一个键都不加。
 */
export function chartLabelFields(opts: ChartLabelFieldOptions = {}): ConfigField[] {
  const { positions, defaultOn = false, withRotate = false, group = "视觉样式" } = opts;
  // 默认开的图：没写 showLabel 时标签是显示的 → 只有显式 false 才收起子项（否则用户会看到
  // 「面板上根本没有这一项，但画面有标签」的撒谎面板）。默认关的图反之。
  const offChild = (c: Record<string, unknown>) => (defaultOn ? c.showLabel === false : c.showLabel !== true);
  const fields: ConfigField[] = [
    {
      key: "showLabel",
      label: opts.toggleLabel ?? "显示数值标签",
      type: "toggle",
      group,
      help: defaultOn ? "默认显示；关掉后该图不再画这些数据文字" : "打开后在每个数据位上画出数值/名称",
    },
  ];
  if (positions && positions.length) {
    fields.push({ key: "labelPosition", label: "标签位置", type: "select", group, options: [...positions], hidden: offChild });
  }
  if (opts.contents && opts.contents.length) {
    fields.push({
      key: "labelContent", label: opts.contentLabel ?? "标签内容", type: "select", group,
      options: [...opts.contents], hidden: offChild,
      help: "这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面）",
    });
  }
  if (withRotate) {
    fields.push({ key: "labelRotate", label: "文字走向", type: "select", group, options: ROTATE_OPTIONS, hidden: offChild, help: "扇形排布时文字沿半径还是沿切线" });
  }
  fields.push(
    { key: "labelColor", label: opts.colorLabel ?? "标签颜色", type: "color", group, hidden: offChild },
    { key: "labelFontSize", label: opts.fontSizeLabel ?? "标签字号", type: "number", min: 8, max: 40, group, hidden: offChild },
  );
  return fields;
}

/**
 * 主题与动效组：主题 + 背景色 + 动画开关 + 动画时长。
 * 注：theme/backgroundColor 此前散落在各图表的「样式」组，统一迁到本组，
 * 让所有图表的同一能力落在面板同一位置（键名不变 → 老实例配置零变化）。
 */export function chartThemeFields(): ConfigField[] {
  return [
    { key: "theme", label: "主题", type: "select", group: "主题与动效", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }] },
    { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
    { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
    { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
  ];
}

/** 高级组：自定义 ECharts option（JSON 逃生舱，markPoint/rich/formatter 等结构性配置走这里） */
export function chartAdvancedFields(): ConfigField[] {
  return [{ key: "option", label: "自定义配置", type: "json", group: "高级" }];
}

/**
 * 接口数据映射字段（柱状图 2026-10-29 定稿的「非开发者友好」接口配法）。
 * 适用判据：组件的数据契约能收敛进 applyChartMapping 的产出形状
 * （categories/values[/seriesName]）—— 名称-数值类（饼/漏斗/地图）、坐标点类（散点/涟漪散点）、
 * 类目-数值类（柱状/象形柱/折线族）。节点/层级/多维结构类图表（桑基/关系/树/矩形树/旭日/
 * 平行坐标/热力/箱线/K线/主题河流/航线）契约不同形，映射产出无法消费 → 不产出该字段，
 * 避免「配了映射但画面不动」的假控件（面板诚实性）。
 * 键由面板渲染器与取数骨架（chartMap* 三键）统一消费，注册侧展开即用。
 */
export const CHART_API_MAPPER_FIELD: ConfigField = {
  key: "chartApiMapper",
  label: "接口数据映射",
  type: "chart-api-mapper",
  group: "数据源",
  hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
  help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
};

/**
 * 「连线取色方式」档位 —— 只列各图 ECharts 真认的值，不是一张表塞给所有图。
 * 桑基的 lineStyle.color 支持 gradient/source/target（'value' 语义是"按数据项值映射颜色"，
 * 桑基没有这个通路 → 给了就是选了没反应的假控件，故不给）；关系图没有 gradient 档。
 */
export const CHART_LINK_COLOR_MODES = {
  sankey: [
    { label: "渐变（起点→终点）", value: "gradient" },
    { label: "起点节点色", value: "source" },
    { label: "终点节点色", value: "target" },
  ],
  graph: [
    { label: "起点节点色", value: "source" },
    { label: "终点节点色", value: "target" },
  ],
} as const;

/** 「连线与节点配色」形态选项（消费端：renderers/echarts/chartLinkStyleConfig.applyLinkStyle） */
export interface ChartLinkFieldOptions {
  /** 取色档位（从 CHART_LINK_COLOR_MODES 挑一档）；不传 = 本图不产出档位项 */
  modes?: readonly { label: string; value: string }[];
  /** 档位项的键名（桑基 linkColorMode / 关系图 edgeColorMode）；与 modes 成对出现 */
  modeKey?: string;
  modeLabel?: string;
  /** 统一连线色（lineColor）；默认产出 */
  color?: boolean;
  colorLabel?: string;
  colorHelp?: string;
  /** 连线粗细 / 透明度 / 弯曲度三项，按各图"原来有没有这个旋钮"逐图开启 */
  width?: boolean;
  opacity?: boolean;
  curveness?: boolean;
  /** 弯曲度项的隐藏判据（树图只有 curve 边形状才吃曲率，折线档吃了也没反应 = 得收起来） */
  curvenessHidden?: (c: Record<string, unknown>) => boolean;
  /** 节点/图形统一着色（nodeColor）；默认不产出 —— 只有该图节点色真的由 series 决定的图才给 */
  nodeColor?: boolean;
  nodeColorLabel?: string;
  nodeColorHelp?: string;
  /** 分组名，默认「视觉样式」（与柱状图 / 饼图现行位置一致） */
  group?: string;
}

/**
 * 连线与节点配色组 —— 柱状图「视觉样式组齐全」这一条在结构型图表上的落地（2026-10-30）。
 *
 * 缺省 = 原行为：这些键都不进 defaultConfig，未写时 applyLinkStyle 对目标一个键都不加，
 * 各图按主题分叉的写死色 / 按 scale 缩放的线宽原样保留 → 老实例画面零变化。
 * 键名沿用家族既有口径：lineColor / lineWidth 与折线族、航线图、平行坐标同一能力同一键。
 */
export function chartLinkFields(opts: ChartLinkFieldOptions = {}): ConfigField[] {
  const group = opts.group ?? "视觉样式";
  const fields: ConfigField[] = [];
  if (opts.modes && opts.modes.length && opts.modeKey) {
    fields.push({
      key: opts.modeKey, label: opts.modeLabel ?? "连线配色", type: "select", group, options: [...opts.modes],
      help: "留空 = 出厂观感；选了「统一连线色」后这一项不再生效",
    });
  }
  if (opts.color !== false) {
    fields.push({
      key: "lineColor", label: opts.colorLabel ?? "连线统一色", type: "color", group,
      help: opts.colorHelp ?? "填了 = 所有连线一个色；留空 = 出厂观感（按主题）",
    });
  }
  if (opts.width) {
    fields.push({ key: "lineWidth", label: "连线粗细", type: "number", min: 0, max: 10, step: 0.5, group, help: "留空 = 按画布尺寸自动" });
  }
  if (opts.opacity) {
    fields.push({ key: "lineOpacity", label: "连线透明度", type: "number", min: 0, max: 1, step: 0.05, group, help: "留空 = 按主题（暗色更透一档）" });
  }
  if (opts.curveness) {
    fields.push({
      key: "lineCurveness", label: "连线弯曲度", type: "number", min: 0, max: 1, step: 0.1, group,
      help: "0 = 笔直 / 折线；越大弯得越夸张", hidden: opts.curvenessHidden,
    });
  }
  if (opts.nodeColor) {
    fields.push({
      key: "nodeColor", label: opts.nodeColorLabel ?? "节点颜色", type: "color", group,
      help: opts.nodeColorHelp ?? "留空 = 主题主色",
    });
  }
  return fields;
}

/**
 * 描边两键（borderWidth / borderColor）—— 键名沿用饼图定稿口径，同一能力在家族里只有一个名字。
 * 消费端：编辑区 chartLinkStyleConfig.applyBorderStyle、发布端运行时 applyBorderStyleCfg。
 */
export function chartBorderFields(opts: { widthLabel?: string; colorLabel?: string; help?: string; group?: string } = {}): ConfigField[] {
  const group = opts.group ?? "视觉样式";
  return [
    { key: "borderWidth", label: opts.widthLabel ?? "描边宽度", type: "number", min: 0, max: 10, step: 0.5, group, help: opts.help ?? "留空 = 出厂观感" },
    { key: "borderColor", label: opts.colorLabel ?? "描边颜色", type: "color", group, help: opts.help ?? "留空 = 出厂观感" },
  ];
}

/**
 * 一次性产出「辅助元素 + 主题与动效 + 高级」三组。
 * 图表注册时展开本函数即拿到柱状图同款通用规格。
 */
export function chartCommonFields(opts: ChartAuxFieldOptions = {}): ConfigField[] {
  const { withAdvanced = true } = opts;
  return [...chartAuxFields(opts), ...chartThemeFields(), ...(withAdvanced ? chartAdvancedFields() : [])];
}

/**
 * 通用显示类开关的 defaultConfig 片段 —— 与柱状图定稿口径一致：
 * 显示类开关默认全开 = 既有渲染行为（老实例无此键，两端按 undefined 走原行为）。
 * 由各图表按需展开到自己的 defaultConfig。
 */
export const CHART_COMMON_DEFAULTS = {
  showTooltip: true,
  showAnimation: true,
  titlePosition: "top-center",
} as const;

/** 直角坐标系图表的额外默认值（轴与网格线默认显示） */
export const CHART_CARTESIAN_DEFAULTS = {
  showXAxis: true,
  showYAxis: true,
  showSplitLine: true,
} as const;
