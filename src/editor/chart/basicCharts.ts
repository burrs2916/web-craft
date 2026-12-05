import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";
import { chartAxisFields, chartCommonFields, chartLabelFields, CHART_LABEL_POSITIONS, CHART_LABEL_CONTENTS, CHART_CARTESIAN_DEFAULTS, CHART_COMMON_DEFAULTS } from "./chartCommonFields";
import { SERIES_PALETTE, LINE_SERIES_PALETTE } from "./chartPalettes";

export function registerBasicCharts(): void {
  // ─── 柱状图 ───
  componentRegistry.register({
    type: "echart-bar",
    name: i18n.t("editor:basicCharts.name_柱状图_375"),
    icon: "bar_chart",
    description: i18n.t("editor:basicCharts.description_ECharts_柱状图_支持纵向_横_369"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      orientation: "vertical",
      categories: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      values: [120, 200, 150, 80, 70, 110, 130],
      seriesName: i18n.t("editor:basicCharts.seriesName_数据_2"),
      // 柱宽默认 = 两端真实渲染默认（曾写 "50%" 但两端写死 45% —— 2026-10-27 barWidth 接线复活后
      // 默认值必须与渲染一致，否则新实例视觉漂移）
      barWidth: "45%",
      borderRadius: 4,
      showLabel: false,
      gradient: true,
      // 外框描边三件套：默认值与两端代码内兜底完全一致
      // （编辑区 BarChartRenderer ?? false/14/PALETTE.primary、发布端 codegen === true/toNum(14)/"#00c1de"，
      //   且 PALETTE.primary === "#00c1de"）→ 写入 defaultConfig 不改变任何既有实例的产物字节。
      showBorder: false,
      borderWidth: 14,
      borderColor: "#00c1de",
      // 显示类开关默认全开 = 既有渲染行为（老实例无此键，两端按 undefined 走原行为，零变化）
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/BarChartRenderer").then(m => ({ default: m.BarChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_376") }, { id: "dataChanged", name: i18n.t("editor:basicCharts.name_数据更新_377") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_378") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      // 非开发者友好的「接口数据映射」：选了「接口读取」才出现。点「获取并预览」拉真实返回，
      // 自动识别字段并直接出图表预览，不懂接口也能点两下拉配好。它把 chartMap* 三键写回 config，
      // 后续由 useChartData + 发布端 applyChartMapping（两端同构）收敛成图表契约。老实例无此键零变化。
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_1"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_235"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_394"),
      },
      // ─── 数据：坐标系的内容（横轴类目 + 各系列纵轴数值）───
      // 多系列编辑器：categories = 共享 X 轴类目（横）；values = number[][] 每系列在各类目的数值（纵）；
      // seriesName / seriesColors 可选。旧单系列经编辑器归一为 [[...]]，渲染逐字节一致，零回归。
      // colorGlobalKey/colorFallbacks（2026-10-30）：色块缺省值必须等于两端真正生效的回落
      //（本图 = barColor 全局柱体色 → 工业五色循环），源见 chartPalettes，一致性由 echart-series-colors 锁核对。
      { key: "multiSeries", label: i18n.t("editor:basicCharts.label_图表数据_2"), type: "series-values", group: i18n.t("editor:basicCharts.group_数据_236"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" }, colorGlobalKey: "barColor", colorFallbacks: SERIES_PALETTE, labelsLabel: i18n.t("editor:basicCharts.labelsLabel_X轴类目_横_419"), valuesLabel: i18n.t("editor:basicCharts.valuesLabel_Y轴数值_纵_423") },
      // ─── 坐标系：图表的骨架（X 轴=类目/横，Y 轴=数值/纵）───
      // orientation 决定类目轴落在哪个槽位（纵向默认 X=类目、Y=数值）。标签颜色/旋转作用于类目轴（默认即 X 轴）。
      { key: "orientation", label: i18n.t("editor:basicCharts.label_方向_3"), type: "select", options: [{ label: i18n.t("editor:basicCharts.label_纵向_4"), value: "vertical" }, { label: i18n.t("editor:basicCharts.label_横向_5"), value: "horizontal" }], group: i18n.t("editor:basicCharts.group_坐标系_237") },
      { key: "showXAxis", label: i18n.t("editor:basicCharts.label_显示_X_轴_6"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标系_238") },
      { key: "xAxisName", label: i18n.t("editor:basicCharts.label_X_轴名称_7"), type: "text", group: i18n.t("editor:basicCharts.group_坐标系_239") },
      // 数据属性（类目轴）：随 orientation 换槽（纵向=X 槽、横向=Y 槽），键不变、面板子节动态归属
      { key: "axisLabelRotate", label: i18n.t("editor:basicCharts.label_类目标签旋转_8"), type: "number", min: 0, max: 90, group: i18n.t("editor:basicCharts.group_坐标系_240") },
      { key: "catLabelColor", label: i18n.t("editor:basicCharts.label_类目轴标签颜色_9"), type: "color", group: i18n.t("editor:basicCharts.group_坐标系_241") },
      { key: "showYAxis", label: i18n.t("editor:basicCharts.label_显示_Y_轴_10"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标系_242") },
      { key: "yAxisName", label: i18n.t("editor:basicCharts.label_Y_轴名称_11"), type: "text", group: i18n.t("editor:basicCharts.group_坐标系_243") },
      // 数据属性（数值轴）：键名 yAxis* 为历史遗留（两端渲染层认旧键，零回归）；面板标签已诚实化为「数值轴」
      { key: "yAxisMin", label: i18n.t("editor:basicCharts.label_数值轴最小值_12"), type: "number", group: i18n.t("editor:basicCharts.group_坐标系_244") },
      { key: "yAxisMax", label: i18n.t("editor:basicCharts.label_数值轴最大值_13"), type: "number", group: i18n.t("editor:basicCharts.group_坐标系_245") },
      { key: "showSplitLine", label: i18n.t("editor:basicCharts.label_显示分隔线_数值轴网格_14"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标系_246") },
      { key: "valueLabelColor", label: i18n.t("editor:basicCharts.label_数值轴标签颜色_15"), type: "color", group: i18n.t("editor:basicCharts.group_坐标系_247") },
      // ─── 系列与对比：多维度关系（取代原隐藏的「堆叠标识」自由文本）───
      // barLayout 显式驱动渲染端/发布端 stack 语义：分组并排 = 不堆叠；堆叠/百分比堆叠 = 全部同栈。
      // 缺省 undefined = 分组并排（与旧无 stack 行为一致，老实例零回归）。百分比堆叠在渲染层按类目
      // 归一为 100%（不改存值），两端同源。
      { key: "barLayout", label: i18n.t("editor:basicCharts.label_布局方式_16"), type: "select", group: i18n.t("editor:basicCharts.group_系列与对比_248"),
        options: [
          { label: i18n.t("editor:basicCharts.label_分组并排_几组柱子并排比_17"), value: "grouped" },
          { label: i18n.t("editor:basicCharts.label_堆叠_几组叠成一根柱_18"), value: "stacked" },
          { label: i18n.t("editor:basicCharts.label_百分比堆叠_每根柱总占比_100_19"), value: "percent" },
        ] },
      // ─── 视觉样式：柱体外观 ───
      { key: "barWidth", label: i18n.t("editor:basicCharts.label_柱宽_20"), type: "text", group: i18n.t("editor:basicCharts.group_视觉样式_249") },
      { key: "barGap", label: i18n.t("editor:basicCharts.label_柱间距_21"), type: "text", group: i18n.t("editor:basicCharts.group_视觉样式_250"), placeholder: "30%" },
      { key: "barCategoryGap", label: i18n.t("editor:basicCharts.label_类目间距_22"), type: "text", group: i18n.t("editor:basicCharts.group_视觉样式_251"), placeholder: "20%" },
      { key: "borderRadius", label: i18n.t("editor:basicCharts.label_圆角_23"), type: "number", min: 0, group: i18n.t("editor:basicCharts.group_视觉样式_252") },
      { key: "gradient", label: i18n.t("editor:basicCharts.label_渐变色_24"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_253") },
      { key: "barColor", label: i18n.t("editor:basicCharts.label_默认柱体颜色_25"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_254") },
      { key: "showBackground", label: i18n.t("editor:basicCharts.label_显示背景条_26"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_255") },
      { key: "barBgColor", label: i18n.t("editor:basicCharts.label_背景条颜色_27"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_256"), hidden: (c) => c.showBackground !== true },
      // 外框描边三件套（2026-10-27 接入面板）：编辑区 BarChartRenderer 与发布端 codegen
      // 一直都在消费这三个 key，此前只藏在代码里、面板完全看不到 → 用户报「属性栏功能太少」。
      // 判据与两端严格同口径：showBorder === true 才启用；宽度/颜色子项按仓库既有范式
      // （表格 borderEnabled 同款 hidden 条件显隐）仅在开启描边时出现，避免无关项占面板。
      { key: "showBorder", label: i18n.t("editor:basicCharts.label_外框描边_28"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_257") },
      { key: "borderWidth", label: i18n.t("editor:basicCharts.label_边框宽度_29"), type: "number", min: 1, max: 30, group: i18n.t("editor:basicCharts.group_视觉样式_258"), hidden: (c) => c.showBorder !== true },
      { key: "borderColor", label: i18n.t("editor:basicCharts.label_边框颜色_30"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_259"), hidden: (c) => c.showBorder !== true },
      // ─── 视觉样式：数据标签 ───
      { key: "showLabel", label: i18n.t("editor:basicCharts.label_显示标签_31"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_260") },
      { key: "labelPosition", label: i18n.t("editor:basicCharts.label_标签位置_32"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_261"), hidden: (c) => c.showLabel !== true,
        options: [{ label: i18n.t("editor:basicCharts.label_上_33"), value: "top" }, { label: i18n.t("editor:basicCharts.label_下_34"), value: "bottom" }, { label: i18n.t("editor:basicCharts.label_左_35"), value: "left" }, { label: i18n.t("editor:basicCharts.label_右_36"), value: "right" }, { label: i18n.t("editor:basicCharts.label_内部_37"), value: "inside" }, { label: i18n.t("editor:basicCharts.label_内部上_38"), value: "insideTop" }, { label: i18n.t("editor:basicCharts.label_内部下_39"), value: "insideBottom" }] },
      { key: "labelColor", label: i18n.t("editor:basicCharts.label_标签颜色_40"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_262"), hidden: (c) => c.showLabel !== true },
      { key: "labelFontSize", label: i18n.t("editor:basicCharts.label_标签字号_41"), type: "number", min: 8, max: 40, group: i18n.t("editor:basicCharts.group_视觉样式_263"), hidden: (c) => c.showLabel !== true },
      // ─── 辅助元素：标题 / 图例 / 提示 / 缩放 ───
      { key: "title", label: i18n.t("editor:basicCharts.label_标题_42"), type: "text", group: i18n.t("editor:basicCharts.group_辅助元素_264") },
      { key: "showTitle", label: i18n.t("editor:basicCharts.label_显示标题_43"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_265") },
      { key: "titlePosition", label: i18n.t("editor:basicCharts.label_标题位置_44"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_266"),
        options: [
          { label: i18n.t("editor:basicCharts.label_顶部居中_45"), value: "top-center" },
          { label: i18n.t("editor:basicCharts.label_顶部居左_46"), value: "top-left" },
          { label: i18n.t("editor:basicCharts.label_顶部居右_47"), value: "top-right" },
          { label: i18n.t("editor:basicCharts.label_底部居中_48"), value: "bottom-center" },
          { label: i18n.t("editor:basicCharts.label_底部居左_49"), value: "bottom-left" },
          { label: i18n.t("editor:basicCharts.label_底部居右_50"), value: "bottom-right" },
        ] },
      { key: "titleColor", label: i18n.t("editor:basicCharts.label_标题颜色_51"), type: "color", group: i18n.t("editor:basicCharts.group_辅助元素_267") },
      { key: "titleFontSize", label: i18n.t("editor:basicCharts.label_标题字号_52"), type: "number", min: 8, max: 40, group: i18n.t("editor:basicCharts.group_辅助元素_268") },
      { key: "showLegend", label: i18n.t("editor:basicCharts.label_显示图例_53"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_269") },
      { key: "legendPosition", label: i18n.t("editor:basicCharts.label_图例位置_54"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_270"), hidden: (c) => c.showLegend !== true,
        options: [
          { label: i18n.t("editor:basicCharts.label_顶部居中_55"), value: "top-center" },
          { label: i18n.t("editor:basicCharts.label_顶部居左_56"), value: "top-left" },
          { label: i18n.t("editor:basicCharts.label_顶部居右_57"), value: "top-right" },
          { label: i18n.t("editor:basicCharts.label_底部居中_58"), value: "bottom-center" },
          { label: i18n.t("editor:basicCharts.label_底部居左_59"), value: "bottom-left" },
          { label: i18n.t("editor:basicCharts.label_底部居右_60"), value: "bottom-right" },
        ] },
      { key: "showTooltip", label: i18n.t("editor:basicCharts.label_显示提示框_61"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_271") },
      { key: "tooltipTrigger", label: i18n.t("editor:basicCharts.label_触发方式_62"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_272"), hidden: (c) => c.showTooltip !== true,
        options: [{ label: i18n.t("editor:basicCharts.label_数据项_63"), value: "item" }, { label: i18n.t("editor:basicCharts.label_坐标轴_64"), value: "axis" }] },
      // 图例样式（2026-10-30 由饼图定稿口径推广为全家族通用项）：非空才覆盖两端缺省值 → 老实例零变化。
      { key: "legendColor", label: i18n.t("editor:basicCharts.label_图例颜色_65"), type: "color", group: i18n.t("editor:basicCharts.group_辅助元素_273"), hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: i18n.t("editor:basicCharts.label_图例字号_66"), type: "number", min: 8, max: 40, group: i18n.t("editor:basicCharts.group_辅助元素_274"), hidden: (c) => c.showLegend !== true },
      { key: "showDataZoom", label: i18n.t("editor:basicCharts.label_数据缩放_67"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_275") },
      { key: "dataZoomType", label: i18n.t("editor:basicCharts.label_缩放方式_68"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_276"), hidden: (c) => c.showDataZoom !== true,
        options: [{ label: i18n.t("editor:basicCharts.label_滑块_69"), value: "slider" }, { label: i18n.t("editor:basicCharts.label_拖拽缩放_70"), value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: i18n.t("editor:basicCharts.label_主题_71"), type: "select", options: [{ label: i18n.t("editor:basicCharts.label_暗色_72"), value: "dark" }, { label: i18n.t("editor:basicCharts.label_亮色_73"), value: "light" }], group: i18n.t("editor:basicCharts.group_主题与动效_277") },
      { key: "backgroundColor", label: i18n.t("editor:basicCharts.label_背景色_74"), type: "color", group: i18n.t("editor:basicCharts.group_主题与动效_278") },
      { key: "showAnimation", label: i18n.t("editor:basicCharts.label_开启动画_75"), type: "toggle", group: i18n.t("editor:basicCharts.group_主题与动效_279") },
      { key: "animationDuration", label: i18n.t("editor:basicCharts.label_动画时长_ms_76"), type: "number", min: 0, max: 5000, step: 100, group: i18n.t("editor:basicCharts.group_主题与动效_280"), hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱，折叠收纳；markPoint/rich/formatter 等结构性配置走这里）───
      { key: "option", label: i18n.t("editor:basicCharts.label_自定义配置_77"), type: "json", group: i18n.t("editor:basicCharts.group_高级_281") },
    ],
  });

  // ═══════════════════════════════════════════════════════════════
  // 折线图分组 — 6 个独立组件（基础 / 堆叠 / 极坐标 / 数据集 / 迷你图 …），各自有专属属性面板
  // ═══════════════════════════════════════════════════════════════

  // ─── 基础折线图（趋势图）───
  // 折线家族的「第 0 号成员」：此前家族里只有堆叠 / 极坐标 / 数据集 / 迷你图四张特化图，
  // 想做一条最普通的趋势线只能拖「堆叠折线图」再把堆叠关掉 —— 而它的出厂画面是五条面积堆叠，
  // 与「读趋势」这个诉求正好相反（多条线叠起来读的是总量构成，不是各条线的走势）。
  //
  // 实现口径：与堆叠折线**共用同一条 normal 模式管线**（编辑区 LineChartRenderer →
  // buildNormalModeConfig；发布端 echart-line 与本 case 同块），差别只在默认值 —— 不堆叠、
  // 不填面积、拐点可见。面板键集按柱状图定稿的六条规格给齐：
  //  ① 通用组三项齐全（chartCommonFields）② 每个字段两端真消费（无半套假控件）
  //  ③ 缺省 = 原行为 ④ 两端同构 ⑤ 数据用 series-values 可视化编辑（无裸 JSON）
  //  ⑥ 分组名都在面板 PRIORITY_GROUPS 白名单内
  componentRegistry.register({
    type: "echart-line",
    name: i18n.t("editor:basicCharts.name_基础折线图_379"),
    icon: "show_chart",
    description: i18n.t("editor:basicCharts.description_多系列趋势折线_支持平滑_数据点_面_370"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 特征默认：一个类目轴上一组独立的线 —— 不堆叠、不填面积、拐点画出来。
      // 以下每个值都写成「两端实际渲染出来的那个值」，不是代码里的兜底值：
      // 例如 symbolSize 编辑区缺省按 6、发布端缺省不写（走 ECharts 出厂 4），
      // 新实例显式写 6 让两端所见即所得；老实例没这个键，行为一字不改。
      smooth: false,
      areaStyle: false,
      areaOpacity: 0.25,
      stack: "",
      showSymbol: true,
      symbolType: "circle",
      symbolSize: 6,
      lineWidth: 2,
      lineType: "solid",
      xAxisType: "category",
      yAxisType: "value",
      // 轴与网格、提示/动画/标题落点的默认状态写成真值（面板开关不许与画面相反）
      ...CHART_CARTESIAN_DEFAULTS,
      ...CHART_COMMON_DEFAULTS,
      seriesNames: [i18n.t("editor:basicCharts.s_1"), i18n.t("editor:basicCharts.s_2")],
      seriesData: [
        [120, 200, 150, 80, 170, 230, 190],
        [90, 140, 110, 130, 160, 150, 170],
      ],
      xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_380") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_381") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // ─── 数据源（共享字段组 + 接口映射）───
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_78"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_282"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_395"),
        // 形状随本图真实存储契约：本图读 xAxisData / seriesData / seriesNames（不是柱图的
        // categories/values）→ series-cats，装配直接写回这三个键，两端零新增消费代码。
        mapShape: "series-cats",
      },
      // ─── 数据：X 轴类目 + 每条线一行的 Y 轴数值（柱图定稿的多系列可视化编辑器）───
      // 逐系列配色接 seriesColors：非空项覆盖该系列线/点/面积色，空项回退全局线色 → 调色板。
      // defaultConfig 刻意不写该键 = 走回退链，与既有折线族兄弟同口径。
      { key: "multiSeries", label: i18n.t("editor:basicCharts.label_图表数据_79"), type: "series-values", group: i18n.t("editor:basicCharts.group_数据_283"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames", colors: "seriesColors" },
        colorGlobalKey: "lineColor", colorFallbacks: LINE_SERIES_PALETTE,
        labelsLabel: i18n.t("editor:basicCharts.labelsLabel_X轴类目_横_420"), valuesLabel: i18n.t("editor:basicCharts.valuesLabel_Y轴数值_纵_424") },
      // ─── 坐标轴：X = 类目/横，Y = 数值/纵（堆叠折线同款十二项，两端逐键手写消费）───
      { key: "xAxisType", label: i18n.t("editor:basicCharts.label_X_轴类型_80"), type: "select", group: i18n.t("editor:basicCharts.group_坐标轴_284"),
        options: [
          { label: i18n.t("editor:basicCharts.label_类目轴_81"), value: "category" }, { label: i18n.t("editor:basicCharts.label_时间轴_82"), value: "time" },
          { label: i18n.t("editor:basicCharts.label_数值轴_83"), value: "value" }, { label: i18n.t("editor:basicCharts.label_对数轴_84"), value: "log" },
        ],
        help: i18n.t("editor:basicCharts.help_横轴是_周一_周二_这种格子就选类目_396") },
      { key: "xAxisName", label: i18n.t("editor:basicCharts.label_X_轴名称_85"), type: "text", group: i18n.t("editor:basicCharts.group_坐标轴_285") },
      { key: "xAxisLabelRotate", label: i18n.t("editor:basicCharts.label_类目标签旋转_86"), type: "number", min: 0, max: 90, group: i18n.t("editor:basicCharts.group_坐标轴_286"), help: i18n.t("editor:basicCharts.help_类目太长时转_30_45_避免叠字_397") },
      { key: "yAxisType", label: i18n.t("editor:basicCharts.label_Y_轴类型_87"), type: "select", group: i18n.t("editor:basicCharts.group_坐标轴_287"),
        options: [{ label: i18n.t("editor:basicCharts.label_数值轴_88"), value: "value" }, { label: i18n.t("editor:basicCharts.label_对数轴_89"), value: "log" }] },
      { key: "yAxisName", label: i18n.t("editor:basicCharts.label_Y_轴名称_90"), type: "text", group: i18n.t("editor:basicCharts.group_坐标轴_288") },
      { key: "yAxisMin", label: i18n.t("editor:basicCharts.label_数值轴最小值_91"), type: "number", group: i18n.t("editor:basicCharts.group_坐标轴_289"), help: i18n.t("editor:basicCharts.help_留空_按数据自动定范围_想让线不贴底_398") },
      { key: "yAxisMax", label: i18n.t("editor:basicCharts.label_数值轴最大值_92"), type: "number", group: i18n.t("editor:basicCharts.group_坐标轴_290") },
      { key: "showXAxis", label: i18n.t("editor:basicCharts.label_显示_X_轴_93"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_291") },
      { key: "showYAxis", label: i18n.t("editor:basicCharts.label_显示_Y_轴_94"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_292") },
      { key: "catLabelColor", label: i18n.t("editor:basicCharts.label_类目轴标签颜色_95"), type: "color", group: i18n.t("editor:basicCharts.group_坐标轴_293") },
      { key: "valueLabelColor", label: i18n.t("editor:basicCharts.label_数值轴标签颜色_96"), type: "color", group: i18n.t("editor:basicCharts.group_坐标轴_294") },
      { key: "showSplitLine", label: i18n.t("editor:basicCharts.label_显示分隔线_数值轴网格_97"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_295") },
      // ─── 系列与对比：基础折线缺省不堆叠，需要看构成时才切堆叠 ───
      { key: "stack", label: i18n.t("editor:basicCharts.label_堆叠方式_98"), type: "select", group: i18n.t("editor:basicCharts.group_系列与对比_296"),
        options: [
          { label: i18n.t("editor:basicCharts.label_不堆叠_各自独立_读趋势_99"), value: "" },
          { label: i18n.t("editor:basicCharts.label_堆叠_多条线叠成一条_读总量_100"), value: "total" },
          { label: i18n.t("editor:basicCharts.label_百分比堆叠_总占比_100_101"), value: "percent" },
        ],
        help: i18n.t("editor:basicCharts.help_百分比堆叠只在画面上归一_不改你填的_399") },
      // ─── 视觉样式：线 ───
      { key: "smooth", label: i18n.t("editor:basicCharts.label_平滑曲线_102"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_297") },
      { key: "lineWidth", label: i18n.t("editor:basicCharts.label_线条宽度_103"), type: "number", min: 1, max: 10, group: i18n.t("editor:basicCharts.group_视觉样式_298") },
      { key: "lineType", label: i18n.t("editor:basicCharts.label_线条类型_104"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_299"),
        options: [{ label: i18n.t("editor:basicCharts.label_实线_105"), value: "solid" }, { label: i18n.t("editor:basicCharts.label_虚线_106"), value: "dashed" }, { label: i18n.t("editor:basicCharts.label_点线_107"), value: "dotted" }] },
      { key: "lineColor", label: i18n.t("editor:basicCharts.label_线条颜色_108"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_300"), help: i18n.t("editor:basicCharts.help_留空_按调色板逐系列配色_填了则覆盖_400") },
      // ─── 视觉样式：数据点 ───
      { key: "showSymbol", label: i18n.t("editor:basicCharts.label_显示数据点_109"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_301") },
      { key: "symbolType", label: i18n.t("editor:basicCharts.label_点形状_110"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_302"), hidden: (c) => c.showSymbol === false,
        options: [
          { label: i18n.t("editor:basicCharts.label_圆形_111"), value: "circle" }, { label: i18n.t("editor:basicCharts.label_矩形_112"), value: "rect" },
          { label: i18n.t("editor:basicCharts.label_三角形_113"), value: "triangle" }, { label: i18n.t("editor:basicCharts.label_菱形_114"), value: "diamond" },
          { label: i18n.t("editor:basicCharts.label_无_115"), value: "none" },
        ] },
      { key: "symbolSize", label: i18n.t("editor:basicCharts.label_点大小_116"), type: "number", min: 1, max: 20, group: i18n.t("editor:basicCharts.group_视觉样式_303"), hidden: (c) => c.showSymbol === false },
      // ─── 视觉样式：面积填充（本图与「堆叠折线图」的出厂差别就在这一项）───
      { key: "areaStyle", label: i18n.t("editor:basicCharts.label_面积填充_117"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_304"), help: i18n.t("editor:basicCharts.help_线下填色_读_量的大小_比读走势更直_401") },
      { key: "areaOpacity", label: i18n.t("editor:basicCharts.label_面积透明度_118"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:basicCharts.group_视觉样式_305"), hidden: (c) => c.areaStyle !== true, help: i18n.t("editor:basicCharts.help_0_全透明_1_实心_多条线叠着看时_402") },
      // ─── 视觉样式：折线读法两项（都按「不写 = 原行为」门控）───
      { key: "step", label: i18n.t("editor:basicCharts.label_阶梯线_119"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_306"),
        options: [
          { label: i18n.t("editor:basicCharts.label_不平阶_直连_120"), value: "" }, { label: i18n.t("editor:basicCharts.label_拐点前置_121"), value: "start" },
          { label: i18n.t("editor:basicCharts.label_拐点居中_122"), value: "middle" }, { label: i18n.t("editor:basicCharts.label_拐点后置_123"), value: "end" },
        ],
        help: i18n.t("editor:basicCharts.help_阶梯状变化_电价_汇率生效时刻_用平_403") },
      { key: "connectNulls", label: i18n.t("editor:basicCharts.label_空值连线_124"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_307"), help: i18n.t("editor:basicCharts.help_数据里有空洞时_默认断成两段_开启后_404") },
      // ─── 数值标签四项（折线数据项就是单个数值 → 内容确定，不给「标签内容」档）───
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point }),
      // ─── 辅助元素 / 主题与动效 / 高级：柱图同款通用组（唯一产出器，勿手抄）───
      ...chartCommonFields({ cartesian: true, tooltipPrimary: "axis", withTitle: true }),
    ],
  });

  // ─── 堆叠折线图 ───
  componentRegistry.register({
    type: "echart-line-stacked",
    name: i18n.t("editor:basicCharts.name_堆叠折线图_382"),
    icon: "stacked_line_chart",
    description: i18n.t("editor:basicCharts.description_多系列堆叠展示_371"),
    category: "ccat_chart",
    version: "3.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      smooth: true,
      areaStyle: true,
      areaOpacity: 0.25,
      stack: "total",
      showSymbol: false,
      lineWidth: 2,
      xAxisType: "category",
      yAxisType: "value",
      // 通用显示类开关默认全开（与柱状图定稿口径一致）：两端都是「显式 false 才关」，
      // 缺省不写 = 面板开关显示「关」而画面是开的（状态撒谎）→ 新实例预置为开，老实例零变化。
      ...CHART_CARTESIAN_DEFAULTS,
      ...CHART_COMMON_DEFAULTS,
      seriesNames: [i18n.t("editor:basicCharts.s_3"), i18n.t("editor:basicCharts.s_4"), i18n.t("editor:basicCharts.s_5"), i18n.t("editor:basicCharts.s_6"), i18n.t("editor:basicCharts.s_7")],
      seriesData: [
        [120, 132, 101, 134, 90, 230, 210],
        [220, 182, 191, 234, 290, 330, 310],
        [150, 232, 201, 154, 190, 330, 410],
        [320, 332, 301, 334, 390, 330, 320],
        [820, 932, 901, 934, 1290, 1330, 1320],
      ],
      xAxisData: [i18n.t("editor:basicCharts.s_8"), i18n.t("editor:basicCharts.s_9"), i18n.t("editor:basicCharts.s_10"), i18n.t("editor:basicCharts.s_11"), i18n.t("editor:basicCharts.s_12"), i18n.t("editor:basicCharts.s_13"), i18n.t("editor:basicCharts.s_14")],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_383") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_384") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      // 非开发者友好的「接口数据映射」：选了「接口读取」才出现。点「获取并预览」拉真实返回，
      // 自动识别字段并直接出图表预览，不懂接口也能点两下拉配好。与柱状图同源。
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_125"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_308"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_405"),
      },
      // ─── 数据：图表数据编辑器（X 轴类目 + 各系列 Y 轴数值），直接写回 xAxisData/seriesData/seriesNames ───
      // 2026-10-29 逐系列配色：colors 键接 seriesColors（与柱状图同款，编辑器声明才写回）；
      // defaultConfig 刻意不写该键 = 全部走调色板回退链（seriesColors[i] || lineColor || 默认调色板），老实例零变化。
      { key: "multiSeries", label: i18n.t("editor:basicCharts.label_图表数据_126"), type: "series-values", group: i18n.t("editor:basicCharts.group_数据_309"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames", colors: "seriesColors" },
        colorGlobalKey: "lineColor", colorFallbacks: LINE_SERIES_PALETTE,
        labelsLabel: i18n.t("editor:basicCharts.labelsLabel_X轴类目_横_421"), valuesLabel: i18n.t("editor:basicCharts.valuesLabel_Y轴数值_纵_425") },
      // ─── 坐标轴：X 轴=类目/横，Y 轴=数值/纵 ───
      { key: "xAxisType", label: i18n.t("editor:basicCharts.label_X_轴类型_127"), type: "select", group: i18n.t("editor:basicCharts.group_坐标轴_310"),
        options: [
          { label: i18n.t("editor:basicCharts.label_类目轴_128"), value: "category" }, { label: i18n.t("editor:basicCharts.label_时间轴_129"), value: "time" },
          { label: i18n.t("editor:basicCharts.label_数值轴_130"), value: "value" }, { label: i18n.t("editor:basicCharts.label_对数轴_131"), value: "log" },
        ] },
      { key: "xAxisName", label: i18n.t("editor:basicCharts.label_X_轴名称_132"), type: "text", group: i18n.t("editor:basicCharts.group_坐标轴_311") },
      { key: "xAxisLabelRotate", label: i18n.t("editor:basicCharts.label_类目标签旋转_133"), type: "number", min: 0, max: 90, group: i18n.t("editor:basicCharts.group_坐标轴_312") },
      { key: "yAxisType", label: i18n.t("editor:basicCharts.label_Y_轴类型_134"), type: "select", group: i18n.t("editor:basicCharts.group_坐标轴_313"),
        options: [{ label: i18n.t("editor:basicCharts.label_数值轴_135"), value: "value" }, { label: i18n.t("editor:basicCharts.label_对数轴_136"), value: "log" }] },
      { key: "yAxisName", label: i18n.t("editor:basicCharts.label_Y_轴名称_137"), type: "text", group: i18n.t("editor:basicCharts.group_坐标轴_314") },
      { key: "yAxisMin", label: i18n.t("editor:basicCharts.label_数值轴最小值_138"), type: "number", group: i18n.t("editor:basicCharts.group_坐标轴_315") },
      { key: "yAxisMax", label: i18n.t("editor:basicCharts.label_数值轴最大值_139"), type: "number", group: i18n.t("editor:basicCharts.group_坐标轴_316") },
      // ─── 轴显隐与标签色（2026-10-29 面板补齐，与柱状图同键同语义；缺省 = 原行为）───
      { key: "showXAxis", label: i18n.t("editor:basicCharts.label_显示_X_轴_140"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_317") },
      { key: "showYAxis", label: i18n.t("editor:basicCharts.label_显示_Y_轴_141"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_318") },
      { key: "catLabelColor", label: i18n.t("editor:basicCharts.label_类目轴标签颜色_142"), type: "color", group: i18n.t("editor:basicCharts.group_坐标轴_319") },
      { key: "valueLabelColor", label: i18n.t("editor:basicCharts.label_数值轴标签颜色_143"), type: "color", group: i18n.t("editor:basicCharts.group_坐标轴_320") },
      { key: "showSplitLine", label: i18n.t("editor:basicCharts.label_显示分隔线_数值轴网格_144"), type: "toggle", group: i18n.t("editor:basicCharts.group_坐标轴_321") },
      // ─── 系列与对比 ───
      // percent（2026-10-29）：百分比堆叠，渲染层按类目归一 100%（不改存值），与柱状图 barLayout=percent 同公式
      { key: "stack", label: i18n.t("editor:basicCharts.label_堆叠方式_145"), type: "select", group: i18n.t("editor:basicCharts.group_系列与对比_322"),
        options: [
          { label: i18n.t("editor:basicCharts.label_不堆叠_各自独立_146"), value: "" },
          { label: i18n.t("editor:basicCharts.label_堆叠_多系列叠成一条_147"), value: "total" },
          { label: i18n.t("editor:basicCharts.label_百分比堆叠_多条线总占比_100_148"), value: "percent" },
        ] },
      // ─── 视觉样式：线条与数据点 ───
      { key: "lineWidth", label: i18n.t("editor:basicCharts.label_线条宽度_149"), type: "number", min: 1, max: 10, group: i18n.t("editor:basicCharts.group_视觉样式_323") },
      { key: "lineType", label: i18n.t("editor:basicCharts.label_线条类型_150"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_324"),
        options: [{ label: i18n.t("editor:basicCharts.label_实线_151"), value: "solid" }, { label: i18n.t("editor:basicCharts.label_虚线_152"), value: "dashed" }, { label: i18n.t("editor:basicCharts.label_点线_153"), value: "dotted" }] },
      { key: "lineColor", label: i18n.t("editor:basicCharts.label_线条颜色_154"), type: "color", group: i18n.t("editor:basicCharts.group_视觉样式_325") , help: i18n.t("editor:basicCharts.help_留空_按调色板逐系列配色_填了则覆盖_406") },
      { key: "showSymbol", label: i18n.t("editor:basicCharts.label_显示数据点_155"), type: "toggle", group: i18n.t("editor:basicCharts.group_视觉样式_326") },
      { key: "symbolType", label: i18n.t("editor:basicCharts.label_点形状_156"), type: "select", group: i18n.t("editor:basicCharts.group_视觉样式_327"), hidden: (c) => c.showSymbol === false,
        options: [
          { label: i18n.t("editor:basicCharts.label_圆形_157"), value: "circle" }, { label: i18n.t("editor:basicCharts.label_矩形_158"), value: "rect" },
          { label: i18n.t("editor:basicCharts.label_三角形_159"), value: "triangle" }, { label: i18n.t("editor:basicCharts.label_菱形_160"), value: "diamond" },
          { label: i18n.t("editor:basicCharts.label_无_161"), value: "none" },
        ] },
      { key: "symbolSize", label: i18n.t("editor:basicCharts.label_点大小_162"), type: "number", min: 1, max: 20, group: i18n.t("editor:basicCharts.group_视觉样式_328"), hidden: (c) => c.showSymbol === false },
      // 数值标签四项（2026-10-30 按柱状图规格基座化）：折线图此前想在拐点显示数值只能写 JSON。
      // 位置只给折线点真正支持的五档；缺省 = 原画面（一个键都不写时两端都不动 series）。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point }),
      // ─── 辅助元素：标题 / 图例 / 提示 / 缩放 ───
      { key: "title", label: i18n.t("editor:basicCharts.label_标题_163"), type: "text", group: i18n.t("editor:basicCharts.group_辅助元素_329") },
      { key: "showTitle", label: i18n.t("editor:basicCharts.label_显示标题_164"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_330") },
      { key: "titlePosition", label: i18n.t("editor:basicCharts.label_标题位置_165"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_331"), hidden: (c) => c.showTitle === false,
        options: [
          { label: i18n.t("editor:basicCharts.label_顶部居中_166"), value: "top-center" }, { label: i18n.t("editor:basicCharts.label_顶部居左_167"), value: "top-left" }, { label: i18n.t("editor:basicCharts.label_顶部居右_168"), value: "top-right" },
          { label: i18n.t("editor:basicCharts.label_底部居中_169"), value: "bottom-center" }, { label: i18n.t("editor:basicCharts.label_底部居左_170"), value: "bottom-left" }, { label: i18n.t("editor:basicCharts.label_底部居右_171"), value: "bottom-right" },
        ] },
      { key: "titleColor", label: i18n.t("editor:basicCharts.label_标题颜色_172"), type: "color", group: i18n.t("editor:basicCharts.group_辅助元素_332"), hidden: (c) => c.showTitle === false },
      { key: "titleFontSize", label: i18n.t("editor:basicCharts.label_标题字号_173"), type: "number", min: 8, max: 40, group: i18n.t("editor:basicCharts.group_辅助元素_333"), hidden: (c) => c.showTitle === false },
      { key: "showLegend", label: i18n.t("editor:basicCharts.label_显示图例_174"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_334") },
      { key: "legendPosition", label: i18n.t("editor:basicCharts.label_图例位置_175"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_335"), hidden: (c) => c.showLegend !== true,
        options: [
          { label: i18n.t("editor:basicCharts.label_顶部居中_176"), value: "top-center" }, { label: i18n.t("editor:basicCharts.label_顶部居左_177"), value: "top-left" }, { label: i18n.t("editor:basicCharts.label_顶部居右_178"), value: "top-right" },
          { label: i18n.t("editor:basicCharts.label_底部居中_179"), value: "bottom-center" }, { label: i18n.t("editor:basicCharts.label_底部居左_180"), value: "bottom-left" }, { label: i18n.t("editor:basicCharts.label_底部居右_181"), value: "bottom-right" },
        ] },
      { key: "showTooltip", label: i18n.t("editor:basicCharts.label_显示提示框_182"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_336") },
      { key: "tooltipTrigger", label: i18n.t("editor:basicCharts.label_触发方式_183"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_337"), hidden: (c) => c.showTooltip !== true,
        options: [{ label: i18n.t("editor:basicCharts.label_坐标轴_184"), value: "axis" }, { label: i18n.t("editor:basicCharts.label_数据项_185"), value: "item" }] },
      // 图例样式（2026-10-30 由饼图定稿口径推广为全家族通用项）：非空才覆盖两端缺省值 → 老实例零变化。
      { key: "legendColor", label: i18n.t("editor:basicCharts.label_图例颜色_186"), type: "color", group: i18n.t("editor:basicCharts.group_辅助元素_338"), hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: i18n.t("editor:basicCharts.label_图例字号_187"), type: "number", min: 8, max: 40, group: i18n.t("editor:basicCharts.group_辅助元素_339"), hidden: (c) => c.showLegend !== true },
      { key: "showDataZoom", label: i18n.t("editor:basicCharts.label_数据缩放_188"), type: "toggle", group: i18n.t("editor:basicCharts.group_辅助元素_340") },
      { key: "dataZoomType", label: i18n.t("editor:basicCharts.label_缩放方式_189"), type: "select", group: i18n.t("editor:basicCharts.group_辅助元素_341"), hidden: (c) => c.showDataZoom !== true,
        options: [{ label: i18n.t("editor:basicCharts.label_滑块_190"), value: "slider" }, { label: i18n.t("editor:basicCharts.label_拖拽缩放_191"), value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: i18n.t("editor:basicCharts.label_主题_192"), type: "select", options: [{ label: i18n.t("editor:basicCharts.label_暗色_193"), value: "dark" }, { label: i18n.t("editor:basicCharts.label_亮色_194"), value: "light" }], group: i18n.t("editor:basicCharts.group_主题与动效_342") },
      // 背景色（2026-10-29 面板补齐）：发布端 applyCommonOptions 一直在认 cfg.backgroundColor，
      // 面板没这一项 = 能力藏在代码里；编辑区经 buildThemeMotionBlock 同款消费，两端同形。
      { key: "backgroundColor", label: i18n.t("editor:basicCharts.label_背景色_195"), type: "color", group: i18n.t("editor:basicCharts.group_主题与动效_343") },
      { key: "showAnimation", label: i18n.t("editor:basicCharts.label_开启动画_196"), type: "toggle", group: i18n.t("editor:basicCharts.group_主题与动效_344") },
      // 动画时长（2026-10-29 面板补齐）：非空生效；关动画时隐藏，与柱状图同款 hidden 条件
      { key: "animationDuration", label: i18n.t("editor:basicCharts.label_动画时长_ms_197"), type: "number", min: 0, max: 5000, step: 100, group: i18n.t("editor:basicCharts.group_主题与动效_345"), hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱，折叠收纳）───
      { key: "option", label: i18n.t("editor:basicCharts.label_自定义配置_198"), type: "json", group: i18n.t("editor:basicCharts.group_高级_346") },
    ],
  });

  // ─── 极坐标折线图 ───
  componentRegistry.register({
    type: "echart-line-polar",
    name: i18n.t("editor:basicCharts.name_极坐标折线图_385"),
    icon: "radar",
    description: i18n.t("editor:basicCharts.description_极坐标系双数值轴_372"),
    category: "ccat_chart",
    version: "3.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 400 },
    defaultConfig: {
      theme: "dark",
      smooth: true,
      areaStyle: false,
      showSymbol: true,
      symbolSize: 4,
      lineWidth: 2,
      polarEnable: true,
      // polarRadius 从默认值退役（2026-10-29 拆分口径，与饼图一致）：等价换算成两个数字键，
      // 新实例所见即所得；老实例仍带 polarRadius → 渲染层「旧键优先」，画面零变化。
      polarRadiusInner: 10,
      polarRadiusOuter: 75,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
      seriesNames: [i18n.t("editor:basicCharts.s_15")],
      seriesData: [[[0, 50], [30, 80], [60, 60], [90, 90], [120, 70], [150, 85], [180, 55], [210, 75], [240, 65], [270, 88], [300, 72], [330, 60]]],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_386") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_387") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_199"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_347"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_407"),
        // 形状随本图真实存储契约（chartMappingShapes.ts）：极坐标折线读 seriesData/seriesNames，
        // 角度轴是数值轴 → series-only（不问「横轴用哪一列」这种假问题）。
        mapShape: "series-only",
      },
      // 极坐标点集去 JSON 化（2026-10-29）：本图的点是「角度 + 半径」二维值，series-values
      // 那套「共享类目 × 一维数值」套不上它 → 用矩阵编辑器的 points 形态（一个系列一列点，
      // 每个点两个数）。写回仍是 seriesData: [[[角度,数值],…],…] + seriesNames: string[]。
      { key: "polarPoints", label: i18n.t("editor:basicCharts.label_角度与数值_200"), type: "matrix-values", group: i18n.t("editor:basicCharts.group_基础_348"),
        matrixKeys: { shape: "points", values: "seriesData", names: "seriesNames" },
        matrixColumns: [{ label: i18n.t("editor:basicCharts.label_角度_极坐标的角_201"), defaultValue: 0 }, { label: i18n.t("editor:basicCharts.label_数值_半径方向_202"), defaultValue: 0 }],
        help: i18n.t("editor:basicCharts.help_角度从_0_起算_一圈_360_同名_408") },
      { key: "smooth", label: i18n.t("editor:basicCharts.label_平滑曲线_203"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_349") },
      { key: "areaStyle", label: i18n.t("editor:basicCharts.label_面积填充_204"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_350") },

      { key: "lineWidth", label: i18n.t("editor:basicCharts.label_线条宽度_205"), type: "number", min: 1, max: 10, group: i18n.t("editor:basicCharts.group_线条样式_351") },
      { key: "lineColor", label: i18n.t("editor:basicCharts.label_线条颜色_206"), type: "color", group: i18n.t("editor:basicCharts.group_线条样式_352") , help: i18n.t("editor:basicCharts.help_留空_按家族色板逐系列配色_填了则线_409") },

      { key: "showSymbol", label: i18n.t("editor:basicCharts.label_显示数据点_207"), type: "toggle", group: i18n.t("editor:basicCharts.group_数据点_353") },
      { key: "symbolType", label: i18n.t("editor:basicCharts.label_点形状_208"), type: "select", group: i18n.t("editor:basicCharts.group_数据点_354"),
        options: [
          { label: i18n.t("editor:basicCharts.label_圆形_209"), value: "circle" }, { label: i18n.t("editor:basicCharts.label_矩形_210"), value: "rect" },
          { label: i18n.t("editor:basicCharts.label_三角形_211"), value: "triangle" }, { label: i18n.t("editor:basicCharts.label_菱形_212"), value: "diamond" },
          { label: i18n.t("editor:basicCharts.label_无_213"), value: "none" },
        ] },
      { key: "symbolSize", label: i18n.t("editor:basicCharts.label_点大小_214"), type: "number", min: 1, max: 20, group: i18n.t("editor:basicCharts.group_数据点_355") },

      // 极坐标半径环带去 JSON 化（2026-10-29）：两个数字框 = 内圈/外圈百分比（沿用饼图拆分口径）。
      // 历史 polarRadius 数组仍**优先**（老实例零变化），没写过才认这两个新键。
      { key: "polarRadiusInner", label: i18n.t("editor:basicCharts.label_内圈半径_215"), type: "number", min: 0, max: 100, group: i18n.t("editor:basicCharts.group_极坐标_356"), help: i18n.t("editor:basicCharts.help_0_从圆心开始画线_410") },
      { key: "polarRadiusOuter", label: i18n.t("editor:basicCharts.label_外圈半径_216"), type: "number", min: 1, max: 100, group: i18n.t("editor:basicCharts.group_极坐标_357") },

      // 数值标签（2026-10-30 第二批接入）：本图数据项是 [角度, 数值] 两元组，上一轮因「裸开标签
      // 会把整组值打出来」而有意不接 → 本轮配上「标签内容」档后接上。ECharts 出厂缺省打的是半径
      // 方向那个数（SSR 实测 [0,50] → 50）→ 内容档第一档 = 数值（半径方向），与只开开关的画面一致。
      // 位置给点位五档：极坐标的拐点与直角坐标折线同用 ECharts line 标签形态。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, contents: CHART_LABEL_CONTENTS.polarPoint }),

      // ─── 辅助元素 / 主题与动效 / 高级：柱状图同款通用组（title 也在此组，勿在「基础」重复声明）（chartCommonFields 唯一产出器）───
      // 极坐标没有 grid，数据缩放（xAxisIndex 语义）不适用 → cartesian:false 不产出该两项假控件。
      // 与发布端同判据：本分支已改走 applyCommonOptions，通用组每一项两端逐 key 同构。
      ...chartCommonFields({ cartesian: false, tooltipPrimary: "axis", withTitle: true }),
    ],
  });

  // ─── 数据集折线图 ───
  componentRegistry.register({
    type: "echart-line-dataset",
    name: i18n.t("editor:basicCharts.name_数据集折线图_388"),
    icon: "data_usage",
    description: i18n.t("editor:basicCharts.description_Dataset_Transform_373"),
    category: "ccat_chart",
    version: "3.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      smooth: true,
      areaStyle: false,
      datasetSource: [
        ["product", "2015", "2016", "2017"],
        ["Matcha Latte", 43.3, 85.8, 93.7],
        ["Milk Tea", 83.1, 73.4, 55.1],
        ["Cheese Cocoa", 86.4, 65.2, 82.5],
      ],
      // 轴显隐/网格默认开 = 两端当前渲染现状（缺省 = 原行为，写清只是让新实例所见即所得）
      ...CHART_CARTESIAN_DEFAULTS,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_389") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_390") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_217"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_358"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_411"),
        // 形状随本图真实存储契约：dataset 图只读 datasetSource（首行表头的二维表）→
        // dataset-table，装配产出一张带表头的二维表而不是 categories/values（后者本图没人读）。
        mapShape: "dataset-table",
      },
      { key: "smooth", label: i18n.t("editor:basicCharts.label_平滑曲线_218"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_359") },
      { key: "areaStyle", label: i18n.t("editor:basicCharts.label_面积填充_219"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_360") },

      { key: "lineWidth", label: i18n.t("editor:basicCharts.label_线条宽度_220"), type: "number", min: 1, max: 10, group: i18n.t("editor:basicCharts.group_线条样式_361") },
      { key: "lineColor", label: i18n.t("editor:basicCharts.label_线条颜色_221"), type: "color", group: i18n.t("editor:basicCharts.group_线条样式_362") , help: i18n.t("editor:basicCharts.help_留空_按家族色板逐系列配色_一条线_412") },

      // 数据表去 JSON 化（2026-10-29）：dataset.source 的原生形态就是「首行表头 + 每行一条记录」，
      // 所以列头可编辑、且**跟着数据一起写回**（不另立键 → 渲染层与发布端零改动）。
      // 首列是维度名（文本），其余列是数值 —— 与 ECharts dataset 的用法一致。
      { key: "datasetTable", label: i18n.t("editor:basicCharts.label_数据表_222"), type: "matrix-values", group: "Dataset",
        matrixKeys: { shape: "dataset", values: "datasetSource" },
        help: i18n.t("editor:basicCharts.help_首行是列名_第一列填产品_类目名_往_413") },
      // 数据转换去 JSON 化（2026-10-30 收尾，上一轮挂账的最后一箱）：实测 ECharts 6.1 的
      // dataset transform 注册档只有 filter / sort 两种（component/transform/install.js），
      // 两档都能被表单完整表达 → 做成结构化步骤编辑器（整套能力，不再是「只能覆盖一档」的半套）。
      // 写回仍是 ECharts 原生 [{type,config}] 形态；消费端为两端孪生 chartDatasetTransform，
      // 历史 JSON 里表达不了的条目原样保留并亮「透传」徽章（面板诚实性）。挪回 Dataset 组：
      // 它现在是常规入口，不再躲在「高级」里（组名已落面板 PRIORITY_GROUPS 白名单）。
      { key: "datasetTransform", label: i18n.t("editor:basicCharts.label_数据转换步骤_223"), type: "dataset-transform", group: "Dataset", help: i18n.t("editor:basicCharts.help_按顺序过滤_排序数据表的行_清空_不_414") },

      // 数值标签（2026-10-30 第二批接入）：本图一行含多列，裸开标签 ECharts 会把整行一起打出来
      //（SSR 实测 {c} → "A,43.3,85.8"）→ 必须配「标签内容」档。本图是一条线 = 表格的一列，
      // 所以「本列数值」按各系列自己的 encode.y 逐系列解析列号（两端同规则），不是写死第 1 列。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, contents: CHART_LABEL_CONTENTS.datasetColumn }),

      // 坐标系组补齐（2026-10-29 P3）：本图一直是 grid + 单类目 X 轴 + 单数值 Y 轴，
      // 但面板此前只有通用组 → 用户想让 Y 轴从 0 起、把密集体标签转 30°，只能去写「自定义配置」。
      // 十项与柱状图同键同名，两端由同一个 applyAxisCfg（cat-value）消费，缺省 = 原画面。
      ...chartAxisFields("cat-value"),

      // ─── 辅助元素 / 主题与动效 / 高级：柱状图同款通用组（title 也在此组，勿在「基础」重复声明） ───
      // dataset 走 grid + 类目 x 轴 → cartesian:true（数据缩放对它有真实语义）。
      // 面板早已有 showDataZoom，但被通用组接管后统一落「辅助元素」组、键名不变 → 老实例零变化。
      ...chartCommonFields({ cartesian: true, tooltipPrimary: "axis", withTitle: true }),
    ],
  });

  // ─── 迷你图矩阵 ───
  componentRegistry.register({
    type: "echart-line-sparkline",
    name: i18n.t("editor:basicCharts.name_迷你图矩阵_391"),
    icon: "grid_view",
    description: i18n.t("editor:basicCharts.description_多图矩阵布局_374"),
    category: "ccat_chart",
    version: "3.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      smooth: true,
      showSymbol: false,
      areaStyle: false,
      lineWidth: 1,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
      sparklineGrids: [
        { left: "5%", top: "10%", width: "40%", height: "30%" },
        { left: "55%", top: "10%", width: "40%", height: "30%" },
        { left: "5%", top: "55%", width: "40%", height: "30%" },
        { left: "55%", top: "55%", width: "40%", height: "30%" },
      ],
      seriesNames: [i18n.t("editor:basicCharts.s_16"), i18n.t("editor:basicCharts.s_17"), i18n.t("editor:basicCharts.s_18"), i18n.t("editor:basicCharts.s_19")],
      seriesData: [
        [22, 23, 24, 25, 26, 24, 23],
        [45, 50, 55, 60, 58, 52, 48],
        [101, 102, 103, 104, 105, 103, 102],
        [12, 15, 18, 20, 17, 14, 11],
      ],
      xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:basicCharts.name_点击_392") }],
    actions: [{ id: "updateData", name: i18n.t("editor:basicCharts.name_更新数据_393") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:basicCharts.label_接口数据映射_224"),
        type: "chart-api-mapper",
        group: i18n.t("editor:basicCharts.group_数据源_363"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:basicCharts.help_把后端任意返回的_JSON_对应到图_415"),
        // 形状随本图真实存储契约：迷你图矩阵读 xAxisData/seriesData/seriesNames（一个系列 = 一个子图），
        // 不是柱状图的 categories/values → series-cats。
        mapShape: "series-cats",
      },
      // 迷你图矩阵的数据 = 「共享 X 轴 + 每个子图一条线」，与堆叠折线同一种形状 →
      // 直接复用户状图定稿的 series-values 多系列编辑器（键不变：xAxisData / seriesData / seriesNames）。
      // 一个系列 = 画布上的一个子图，所以这里不给「逐系列配色」：迷你图两端都只认全局线色，
      // 给了就是改了不生效的假控件。
      { key: "sparkData", label: i18n.t("editor:basicCharts.label_图表数据_225"), type: "series-values", group: i18n.t("editor:basicCharts.group_基础_364"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames" },
        labelsLabel: i18n.t("editor:basicCharts.labelsLabel_X轴类目_横_422"), valuesLabel: i18n.t("editor:basicCharts.valuesLabel_Y轴数值_纵_426") },
      { key: "smooth", label: i18n.t("editor:basicCharts.label_平滑曲线_226"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_365") },
      { key: "areaStyle", label: i18n.t("editor:basicCharts.label_面积填充_227"), type: "toggle", group: i18n.t("editor:basicCharts.group_基础_366") },

      { key: "lineWidth", label: i18n.t("editor:basicCharts.label_线条宽度_228"), type: "number", min: 1, max: 10, group: i18n.t("editor:basicCharts.group_线条样式_367") },
      { key: "lineColor", label: i18n.t("editor:basicCharts.label_线条颜色_229"), type: "color", group: i18n.t("editor:basicCharts.group_线条样式_368") , help: i18n.t("editor:basicCharts.help_留空_每个子图各按家族色板取一色_填_416") },

      // 子图排布去 JSON 化（2026-10-29）：一条 = 画布上的一个小格子（位置 + 尺寸，支持 % 与像素）。
      // 存储仍是 [{left,top,width,height}] 对象数组（键与形态一字不变）；条目顺序 = 系列顺序。
      // ⚠ 刻意不给「子图标题」：两端都只读这四个键，加了就是个改了不画字的假控件。
      { key: "sparklineGrids", label: i18n.t("editor:basicCharts.label_多图布局_230"), type: "list-editor", group: "Sparkline", itemLabelKey: "left", itemSummaryKeys: ["top", "width", "height"], addItemLabel: i18n.t("editor:basicCharts.addItemLabel_添加子图_1"),
        itemFields: [
          { key: "left", label: i18n.t("editor:basicCharts.label_左边距_231"), type: "text", defaultValue: "5%", help: i18n.t("editor:basicCharts.help_如_5_或_20_417") },
          { key: "top", label: i18n.t("editor:basicCharts.label_上边距_232"), type: "text", defaultValue: "10%" },
          { key: "width", label: i18n.t("editor:basicCharts.label_宽度_233"), type: "text", defaultValue: "40%" },
          { key: "height", label: i18n.t("editor:basicCharts.label_高度_234"), type: "text", defaultValue: "30%" },
        ],
        help: i18n.t("editor:basicCharts.help_一条_一个子图_第_N_条放第_N_418") },

      // ─── 辅助元素 / 主题与动效 / 高级：柱状图同款通用组（title 也在此组，勿在「基础」重复声明） ───
      // 迷你图矩阵的多轴系结构下 dataZoom 无法对应单一 xAxisIndex → cartesian:false；
      // 标题/图例/提示/背景/动画由发布端 applyCommonOptions 与编辑区
      // buildSparklineModeConfig 的通用块同门控消费（此前两端皆无 → 面板无这些字段）。
      ...chartCommonFields({ cartesian: false, tooltipPrimary: "item", withTitle: true }),
    ],
  });
}
