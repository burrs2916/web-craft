import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { authEnabledField } from "../data/authMode";
import { chartCommonFields, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";
import type { ConfigField } from "../../types/editor";

/**
 * 仪表盘族「读数与量程」组 —— 三兄弟共用的唯一产出器（2026-10-30 修「能力齐、入口死」）。
 *
 * 为什么原来看不见：这五个键过去挂在 group「数据源」。属性栏对「数据源」组的判据是
 * **整组过滤**（`ComponentConfigPanel.isVisibleSchemaField`：group==='数据源' 且
 * type!=='list-editor' 一律不渲染 —— 产品决策：数据接入统一走 API 面板），而 API 面板只
 * 认领 dataMode / dataSourceId / api* / chartApiMapper 这几类取数键。于是
 * value(当前值) / min / max / unit(单位) / gaugeName(仪表名称) **既不在属性栏、也不在 API 面板**
 * —— 用户把仪表盘拖上画布后，全仓没有任何地方能改它的读数。这不是缺功能，是**入口死**：
 * 渲染器（GaugeChartRenderer 44-48 行）与发布端（codegen gauge 分支 cfg.min/max/unit/value）
 * 两端都在真读这五个键，唯独没人给控件。
 *
 * 判据（与柱状图定稿规格同源）：
 *  · 「数据源」组装的是**数据从哪来**；这五个装的是**组件自己的内容**，属「数据」组；
 *  · 组名「数据」已在面板 PRIORITY_GROUPS 白名单内 → 默认可见，不会折叠藏起来；
 *  · 键名与 hidden 判据一字未改 → 老实例配置零迁移、画面与产物字节零变化。
 *
 * @param opts.unitLabel 单位项文案（百分比仪表写作「单位后缀」，沿用其历史措辞）
 * @param opts.unitPlaceholder 单位占位符
 */
function gaugeValueFields(opts: { unitLabel?: string; unitPlaceholder?: string } = {}): ConfigField[] {
  return [
    {
      key: "value", label: i18n.t("editor:gaugeCharts.label_当前值_1"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据_124"),
      hidden: (c) => c.dataMode === "realtime",
      help: i18n.t("editor:gaugeCharts.help_静态与接口模式下的出厂读数_接口没回_211"),
    },
    { key: "min", label: i18n.t("editor:gaugeCharts.label_最小值_2"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据_125") },
    { key: "max", label: i18n.t("editor:gaugeCharts.label_最大值_3"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据_126") },
    {
      key: "unit", label: opts.unitLabel ?? i18n.t("editor:gaugeCharts.s_1"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据_127"),
      placeholder: opts.unitPlaceholder ?? i18n.t("editor:gaugeCharts.s_2"),
      help: i18n.t("editor:gaugeCharts.help_跟在读数后面的单位文字_选了_传感器_212"),
    },
    { key: "gaugeName", label: i18n.t("editor:gaugeCharts.label_仪表名称_4"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据_128"), help: i18n.t("editor:gaugeCharts.help_写在读数下方的名称_留空不显示_213") },
  ];
}

/**
 * 仪表盘族「文字与刻度」组 —— 三兄弟共用的唯一产出器（2026-10-30 按柱状图「数值标签四项」同格补齐）。
 *
 * 补的是哪一格：仪表盘是全家唯一**文字全部写死**的一组。大读数（ECharts gauge 的 detail）的颜色与
 * 字号、仪表名称（title）的颜色与字号、刻度数字（axisLabel）在工业风下根本不显示且打不开、分段线与
 * 细分刻度没有显隐开关 —— 想改只能去写「自定义配置」JSON。而柱状图 2026-10-27 就把「显隐 / 位置 /
 * 颜色 / 字号」四项接成了真能力，本组就是同一格能力在本图上的落地。
 *
 * 为什么按本图特征拆成四组、而不是照搬 chartLabelFields 那五项：仪表盘的「数据标签」不是 series.label，
 * 而是 detail（读数）+ title（名称）+ axisLabel（刻度数字）三个互不相干的文字对象，
 * 套 series.label 那套键 = 面板给了、ECharts 根本不看 = 假控件。消费端见
 * `renderers/echarts/chartGaugeTextConfig.applyGaugeText` 与发布端运行时 `applyGaugeTextCfg`。
 *
 * 三条口径与柱状图定稿规格同源：
 *  · 缺省 = 原行为：这些键一律**不进 defaultConfig**（画面与产物零变化）；显示类开关用面板
 *    `defaultValue` 兜出「出厂是开的」这个真实状态，避免开关显示「关」而画面是开的；
 *  · 刻度数字是**三档**不是开关：工业风出厂不显示、现代风出厂显示，一个布尔必然对其中一档撒谎，
 *    因此给「跟随风格 / 强制显示 / 强制隐藏」，第一档 = 出厂画面；
 *  · 组名「视觉样式」已在面板 PRIORITY_GROUPS 白名单内 → 默认可见。
 */
function gaugeTextFields(): ConfigField[] {
  const G = i18n.t("editor:gaugeCharts.s_3");
  const detailOff = (c: Record<string, unknown>) => c.showDetail === false;
  const nameOff = (c: Record<string, unknown>) => c.showGaugeName === false;
  return [
    // ─── 读数（detail）四项：显隐 / 纵向位置 / 颜色 / 字号 ───
    {
      key: "showDetail", label: i18n.t("editor:gaugeCharts.label_显示读数_5"), type: "toggle", group: G, defaultValue: true,
      help: i18n.t("editor:gaugeCharts.help_表盘中央那个大数字_关掉后单位与数值_214"),
    },
    {
      key: "detailOffsetY", label: i18n.t("editor:gaugeCharts.label_读数纵向偏移_6"), type: "number", min: -100, max: 100, step: 5, group: G,
      hidden: detailOff, help: i18n.t("editor:gaugeCharts.help_相对半径的百分比_0_表心_正数往下_215"),
    },
    { key: "detailColor", label: i18n.t("editor:gaugeCharts.label_读数颜色_7"), type: "color", group: G, hidden: detailOff, help: i18n.t("editor:gaugeCharts.help_留空_按主题_暗色白_亮色深灰_216") },
    { key: "detailFontSize", label: i18n.t("editor:gaugeCharts.label_读数字号_8"), type: "number", min: 8, max: 72, group: G, hidden: detailOff, help: i18n.t("editor:gaugeCharts.help_留空_按画布尺寸自动缩放_217") },
    // ─── 仪表名称（title）四项：与「数据 → 仪表名称」的文字配套，名称留空时这一组自然不出字 ───
    {
      key: "showGaugeName", label: i18n.t("editor:gaugeCharts.label_显示仪表名称_9"), type: "toggle", group: G, defaultValue: true,
      help: i18n.t("editor:gaugeCharts.help_关掉后即使填了名称也不显示_不用清空_218"),
    },
    {
      key: "gaugeNameOffsetY", label: i18n.t("editor:gaugeCharts.label_名称纵向偏移_10"), type: "number", min: -100, max: 150, step: 5, group: G,
      hidden: nameOff, help: i18n.t("editor:gaugeCharts.help_相对半径的百分比_留空_按风格_工业_219"),
    },
    { key: "gaugeNameColor", label: i18n.t("editor:gaugeCharts.label_名称颜色_11"), type: "color", group: G, hidden: nameOff, help: i18n.t("editor:gaugeCharts.help_留空_按主题_220") },
    { key: "gaugeNameFontSize", label: i18n.t("editor:gaugeCharts.label_名称字号_12"), type: "number", min: 8, max: 40, group: G, hidden: nameOff, help: i18n.t("editor:gaugeCharts.help_留空_按画布尺寸自动缩放_221") },
    // ─── 刻度数字（axisLabel）：三档显隐 + 颜色 / 字号 / 距离 ───
    {
      key: "scaleLabelMode", label: i18n.t("editor:gaugeCharts.label_刻度数字_13"), type: "select", group: G,
      options: [
        { label: i18n.t("editor:gaugeCharts.label_跟随风格_工业隐_现代显示_14"), value: "" },
        { label: i18n.t("editor:gaugeCharts.label_强制显示_15"), value: "on" },
        { label: i18n.t("editor:gaugeCharts.label_强制隐藏_16"), value: "off" },
      ],
      help: i18n.t("editor:gaugeCharts.help_工业分段色环出厂不写刻度数字_现代渐_222"),
    },
    { key: "scaleLabelColor", label: i18n.t("editor:gaugeCharts.label_刻度数字颜色_17"), type: "color", group: G, help: i18n.t("editor:gaugeCharts.help_留空_按主题_暗色半透白_亮色灰_223") },
    { key: "scaleLabelFontSize", label: i18n.t("editor:gaugeCharts.label_刻度数字字号_18"), type: "number", min: 8, max: 40, group: G, help: i18n.t("editor:gaugeCharts.help_留空_按画布尺寸自动缩放_224") },
    { key: "scaleLabelOffset", label: i18n.t("editor:gaugeCharts.label_刻度数字距环距离_px_19"), type: "number", min: 0, max: 60, group: G, help: i18n.t("editor:gaugeCharts.help_留空_按画布尺寸自动_225") },
    // ─── 刻度线两项：分段线（splitLine）/ 细分刻度（axisTick）───
    {
      key: "showScaleLine", label: i18n.t("editor:gaugeCharts.label_显示分段线_20"), type: "toggle", group: G, defaultValue: true,
      help: i18n.t("editor:gaugeCharts.help_色环上按_分割段数_画出的长线_关掉_226"),
    },
    {
      key: "showScaleTick", label: i18n.t("editor:gaugeCharts.label_显示细分刻度_21"), type: "toggle", group: G, defaultValue: true,
      help: i18n.t("editor:gaugeCharts.help_两段之间的短刻度线_大屏字密集时关掉_227"),
    },
  ];
}


export function registerGaugeCharts(): void {
  // ─── 仪表盘分组：5个独立组件 ───

  // 1. 基础仪表盘 — 通用数值展示
  componentRegistry.register({
    type: "echart-gauge-basic",
    name: i18n.t("editor:gaugeCharts.name_基础仪表盘_201"),
    icon: "speed",
    description: i18n.t("editor:gaugeCharts.description_通用仪表盘_支持自定义范围_单位_颜_198"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 250, height: 220 },
    defaultConfig: {
      theme: "dark",
      gaugeStyle: "modern",
      value: 68,
      min: 0,
      max: 100,
      unit: "",
      gaugeName: "",
      splitNumber: 10,
      showPointer: true,
      showProgress: true,
      progressWidth: 18,
      pointerWidth: 4,
      startAngle: 220,
      endAngle: -40,
      dataSourceId: "",
      dataMode: "static",
      dataField: "",
      /* 静态数据（json-data）：本组件自持数据分组，此前靠注册表的通用 DataConfigMixin
         自动补上；改为显式声明后由此处提供，能力与历史逐字一致。 */
      staticData: "",
      // 圆心写进默认值 = 两端代码里的兜底值（横向 50% / 纵向 60%）：新实例面板所见即所得，
      // 且不改任何既有实例画面（老实例没有这两个键 → 走原兜底 / 原 center）。
      centerX: 50,
      centerY: 60,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：仪表盘走
      // applyCommonOptions/useEchartOptions 通用组，两端都是「显式 false 才关」→ 画面零变化。
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/GaugeChartRenderer").then(m => ({ default: m.GaugeChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:gaugeCharts.name_点击_202") }, { id: "valueChanged", name: i18n.t("editor:gaugeCharts.name_值变化_203") }],
    actions: [{ id: "updateData", name: i18n.t("editor:gaugeCharts.name_更新数据_204") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: i18n.t("editor:gaugeCharts.label_数据源_22"), type: "datasource", group: i18n.t("editor:gaugeCharts.group_数据源_129") },
      { key: "dataMode", label: i18n.t("editor:gaugeCharts.label_数据模式_23"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_130"),
        help: i18n.t("editor:gaugeCharts.help_静态_固定值_实时_绑定数据源设备字_228"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_静态数据_24"), value: "static" },
          { label: i18n.t("editor:gaugeCharts.label_实时数据_25"), value: "realtime" },
          { label: i18n.t("editor:gaugeCharts.label_API_动态数据_26"), value: "api" },
        ] },
      { key: "dataField", label: i18n.t("editor:gaugeCharts.label_数据字段_27"), type: "datafield", group: i18n.t("editor:gaugeCharts.group_数据源_131"), hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: i18n.t("editor:gaugeCharts.label_静态数据_28"), type: "json-data", group: i18n.t("editor:gaugeCharts.group_数据源_132"), hidden: (c) => c.dataMode !== "static",
        help: i18n.t("editor:gaugeCharts.help_静态模式下用作图表数据集_留空沿用组_229") },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: i18n.t("editor:gaugeCharts.label_API_地址_29"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_133"), placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: i18n.t("editor:gaugeCharts.label_接口路径_30"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_134"), placeholder: "sensors/latest", help: i18n.t("editor:gaugeCharts.help_与全局_baseUrl_拼接_填写完_230"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: i18n.t("editor:gaugeCharts.label_请求方式_31"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_135"), options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: i18n.t("editor:gaugeCharts.label_请求头_JSON_32"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_136"), placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: i18n.t("editor:gaugeCharts.label_请求体_JSON_33"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_137"), placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: i18n.t("editor:gaugeCharts.label_轮询间隔_秒_34"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据源_138"), min: 0, defaultValue: 0, help: i18n.t("editor:gaugeCharts.help_0_仅首次拉取_231"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: i18n.t("editor:gaugeCharts.label_数据路径_35"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_139"), placeholder: "data.value", help: i18n.t("editor:gaugeCharts.help_从_JSON_响应取值的路径_232"), hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：仪表盘：取最后一行读数当指针值，写回 value（可选带走 max/min 量程）
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields(),
      { key: "splitNumber", label: i18n.t("editor:gaugeCharts.label_分割段数_36"), type: "number", min: 1, max: 20, group: i18n.t("editor:gaugeCharts.group_视觉样式_140") },
      { key: "showPointer", label: i18n.t("editor:gaugeCharts.label_显示指针_37"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_141") },
      { key: "showProgress", label: i18n.t("editor:gaugeCharts.label_显示进度条_38"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_142") },
      { key: "progressWidth", label: i18n.t("editor:gaugeCharts.label_进度条宽度_39"), type: "number", min: 4, max: 40, group: i18n.t("editor:gaugeCharts.group_视觉样式_143") },
      { key: "pointerWidth", label: i18n.t("editor:gaugeCharts.label_指针宽度_40"), type: "number", min: 1, max: 10, group: i18n.t("editor:gaugeCharts.group_视觉样式_144") },
      { key: "startAngle", label: i18n.t("editor:gaugeCharts.label_起始角度_41"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_145") },
      { key: "endAngle", label: i18n.t("editor:gaugeCharts.label_结束角度_42"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_146") },
      { key: "gaugeStyle", label: i18n.t("editor:gaugeCharts.label_风格_43"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_147"),
        options: [{ label: i18n.t("editor:gaugeCharts.label_工业分段色环_绿_蓝_红_44"), value: "industrial" }, { label: i18n.t("editor:gaugeCharts.label_现代渐变进度环_45"), value: "modern" }] },
      { key: "sensorPreset", label: i18n.t("editor:gaugeCharts.label_传感器预设_46"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_148"), help: i18n.t("editor:gaugeCharts.help_选中后量程_单位_色段按工业现场参数_233"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_不用预设_47"), value: "" },
          { label: i18n.t("editor:gaugeCharts.label_风速_0_4_15_m_s_48"), value: "windSpeed" },
          { label: i18n.t("editor:gaugeCharts.label_风压_30_110_Pa_49"), value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: i18n.t("editor:gaugeCharts.label_温度_0_100_C_50"), value: "temperature" },
          { label: i18n.t("editor:gaugeCharts.label_粉尘_0_10_mg_m_51"), value: "dust" },
          { label: i18n.t("editor:gaugeCharts.label_流量_0_100_m_h_52"), value: "flowRate" },
        ] },
      { key: "radius", label: i18n.t("editor:gaugeCharts.label_半径_53"), type: "text", group: i18n.t("editor:gaugeCharts.group_视觉样式_149"), placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: i18n.t("editor:gaugeCharts.label_圆心横向_54"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_150") },
      { key: "centerY", label: i18n.t("editor:gaugeCharts.label_圆心纵向_55"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_151") },
      // 文字与刻度四组（2026-10-30 按柱状图「数值标签四项」同格补齐，三兄弟共用同一产出器）
      ...gaugeTextFields(),
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // 2. 三色分段仪表盘 — 工业风格（绿→蓝→红）

  // 3. 传感器仪表盘 — 预设传感器参数

  // 4. 进度条仪表盘 — 现代风格，渐变进度
  componentRegistry.register({
    type: "echart-gauge-progress",
    name: i18n.t("editor:gaugeCharts.name_进度条仪表盘_205"),
    icon: "data_usage",
    description: i18n.t("editor:gaugeCharts.description_现代风格仪表盘_渐变色进度条_适合百_199"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 250, height: 250 },
    defaultConfig: {
      theme: "dark",
      gaugeStyle: "modern",
      value: 75,
      min: 0,
      max: 100,
      unit: "%",
      gaugeName: i18n.t("editor:gaugeCharts.gaugeName_4"),
      showPointer: false,
      showProgress: true,
      progressWidth: 20,
      splitNumber: 10,
      startAngle: 220,
      endAngle: -40,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与基础仪表盘同款说明）
      ...CHART_COMMON_DEFAULTS,
      dataSourceId: "",
      dataMode: "static",
      dataField: "",
      /* 静态数据（json-data）：本组件自持数据分组，此前靠注册表的通用 DataConfigMixin
         自动补上；改为显式声明后由此处提供，能力与历史逐字一致。 */
      staticData: "",
      // 圆心写进默认值 = 两端代码里的兜底值（横向 50% / 纵向 60%）：新实例面板所见即所得，
      // 且不改任何既有实例画面（老实例没有这两个键 → 走原兜底 / 原 center）。
      centerX: 50,
      centerY: 60,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/GaugeChartRenderer").then(m => ({ default: m.GaugeChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:gaugeCharts.name_点击_206") }],
    actions: [{ id: "updateData", name: i18n.t("editor:gaugeCharts.name_更新数据_207") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: i18n.t("editor:gaugeCharts.label_数据源_56"), type: "datasource", group: i18n.t("editor:gaugeCharts.group_数据源_152") },
      { key: "dataMode", label: i18n.t("editor:gaugeCharts.label_数据模式_57"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_153"),
        help: i18n.t("editor:gaugeCharts.help_静态_固定值_实时_绑定数据源设备字_234"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_静态数据_58"), value: "static" },
          { label: i18n.t("editor:gaugeCharts.label_实时数据_59"), value: "realtime" },
          { label: i18n.t("editor:gaugeCharts.label_API_动态数据_60"), value: "api" },
        ] },
      { key: "dataField", label: i18n.t("editor:gaugeCharts.label_数据字段_61"), type: "datafield", group: i18n.t("editor:gaugeCharts.group_数据源_154"), hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: i18n.t("editor:gaugeCharts.label_静态数据_62"), type: "json-data", group: i18n.t("editor:gaugeCharts.group_数据源_155"), hidden: (c) => c.dataMode !== "static",
        help: i18n.t("editor:gaugeCharts.help_静态模式下用作图表数据集_留空沿用组_235") },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: i18n.t("editor:gaugeCharts.label_API_地址_63"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_156"), placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: i18n.t("editor:gaugeCharts.label_接口路径_64"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_157"), placeholder: "sensors/latest", help: i18n.t("editor:gaugeCharts.help_与全局_baseUrl_拼接_填写完_236"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: i18n.t("editor:gaugeCharts.label_请求方式_65"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_158"), options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: i18n.t("editor:gaugeCharts.label_请求头_JSON_66"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_159"), placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: i18n.t("editor:gaugeCharts.label_请求体_JSON_67"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_160"), placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: i18n.t("editor:gaugeCharts.label_轮询间隔_秒_68"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据源_161"), min: 0, defaultValue: 0, help: i18n.t("editor:gaugeCharts.help_0_仅首次拉取_237"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: i18n.t("editor:gaugeCharts.label_数据路径_69"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_162"), placeholder: "data.value", help: i18n.t("editor:gaugeCharts.help_从_JSON_响应取值的路径_238"), hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：进度仪表盘：同上，单值读数写回 value
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields(),
      { key: "progressWidth", label: i18n.t("editor:gaugeCharts.label_进度条宽度_70"), type: "number", min: 4, max: 40, group: i18n.t("editor:gaugeCharts.group_视觉样式_163") },
      { key: "showPointer", label: i18n.t("editor:gaugeCharts.label_显示指针_71"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_164") },
      { key: "splitNumber", label: i18n.t("editor:gaugeCharts.label_分割段数_72"), type: "number", min: 1, max: 20, group: i18n.t("editor:gaugeCharts.group_视觉样式_165") },
      { key: "startAngle", label: i18n.t("editor:gaugeCharts.label_起始角度_73"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_166") },
      { key: "endAngle", label: i18n.t("editor:gaugeCharts.label_结束角度_74"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_167") },
      { key: "showProgress", label: i18n.t("editor:gaugeCharts.label_显示进度环_75"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_168") },
      { key: "pointerWidth", label: i18n.t("editor:gaugeCharts.label_指针宽度_76"), type: "number", min: 1, max: 10, group: i18n.t("editor:gaugeCharts.group_视觉样式_169") },
      { key: "gaugeStyle", label: i18n.t("editor:gaugeCharts.label_风格_77"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_170"),
        options: [{ label: i18n.t("editor:gaugeCharts.label_工业分段色环_绿_蓝_红_78"), value: "industrial" }, { label: i18n.t("editor:gaugeCharts.label_现代渐变进度环_79"), value: "modern" }] },
      { key: "sensorPreset", label: i18n.t("editor:gaugeCharts.label_传感器预设_80"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_171"), help: i18n.t("editor:gaugeCharts.help_选中后量程_单位_色段按工业现场参数_239"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_不用预设_81"), value: "" },
          { label: i18n.t("editor:gaugeCharts.label_风速_0_4_15_m_s_82"), value: "windSpeed" },
          { label: i18n.t("editor:gaugeCharts.label_风压_30_110_Pa_83"), value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: i18n.t("editor:gaugeCharts.label_温度_0_100_C_84"), value: "temperature" },
          { label: i18n.t("editor:gaugeCharts.label_粉尘_0_10_mg_m_85"), value: "dust" },
          { label: i18n.t("editor:gaugeCharts.label_流量_0_100_m_h_86"), value: "flowRate" },
        ] },
      { key: "radius", label: i18n.t("editor:gaugeCharts.label_半径_87"), type: "text", group: i18n.t("editor:gaugeCharts.group_视觉样式_172"), placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: i18n.t("editor:gaugeCharts.label_圆心横向_88"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_173") },
      { key: "centerY", label: i18n.t("editor:gaugeCharts.label_圆心纵向_89"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_174") },
      // 文字与刻度四组（2026-10-30 按柱状图「数值标签四项」同格补齐，三兄弟共用同一产出器）
      ...gaugeTextFields(),
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // 5. 百分比仪表盘 — 半圆，纯百分比展示
  componentRegistry.register({
    type: "echart-gauge-percent",
    name: i18n.t("editor:gaugeCharts.name_百分比仪表盘_208"),
    icon: "percent",
    description: i18n.t("editor:gaugeCharts.description_半圆仪表盘_0_100_百分比展示_200"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 140 },
    defaultConfig: {
      theme: "dark",
      gaugeStyle: "modern",
      value: 60,
      min: 0,
      max: 100,
      unit: "%",
      gaugeName: "",
      showPointer: true,
      showProgress: true,
      progressWidth: 15,
      pointerWidth: 3,
      splitNumber: 5,
      startAngle: 180,
      endAngle: 0,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与基础仪表盘同款说明）
      ...CHART_COMMON_DEFAULTS,
      dataSourceId: "",
      dataMode: "static",
      dataField: "",
      /* 静态数据（json-data）：本组件自持数据分组，此前靠注册表的通用 DataConfigMixin
         自动补上；改为显式声明后由此处提供，能力与历史逐字一致。 */
      staticData: "",
      // 圆心写进默认值 = 两端代码里的兜底值（横向 50% / 纵向 60%）：新实例面板所见即所得，
      // 且不改任何既有实例画面（老实例没有这两个键 → 走原兜底 / 原 center）。
      centerX: 50,
      centerY: 60,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/GaugeChartRenderer").then(m => ({ default: m.GaugeChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:gaugeCharts.name_点击_209") }],
    actions: [{ id: "updateData", name: i18n.t("editor:gaugeCharts.name_更新数据_210") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: i18n.t("editor:gaugeCharts.label_数据源_90"), type: "datasource", group: i18n.t("editor:gaugeCharts.group_数据源_175") },
      { key: "dataMode", label: i18n.t("editor:gaugeCharts.label_数据模式_91"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_176"),
        help: i18n.t("editor:gaugeCharts.help_静态_固定值_实时_绑定数据源设备字_240"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_静态数据_92"), value: "static" },
          { label: i18n.t("editor:gaugeCharts.label_实时数据_93"), value: "realtime" },
          { label: i18n.t("editor:gaugeCharts.label_API_动态数据_94"), value: "api" },
        ] },
      { key: "dataField", label: i18n.t("editor:gaugeCharts.label_数据字段_95"), type: "datafield", group: i18n.t("editor:gaugeCharts.group_数据源_177"), hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: i18n.t("editor:gaugeCharts.label_静态数据_96"), type: "json-data", group: i18n.t("editor:gaugeCharts.group_数据源_178"), hidden: (c) => c.dataMode !== "static",
        help: i18n.t("editor:gaugeCharts.help_静态模式下用作图表数据集_留空沿用组_241") },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: i18n.t("editor:gaugeCharts.label_API_地址_97"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_179"), placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: i18n.t("editor:gaugeCharts.label_接口路径_98"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_180"), placeholder: "sensors/latest", help: i18n.t("editor:gaugeCharts.help_与全局_baseUrl_拼接_填写完_242"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: i18n.t("editor:gaugeCharts.label_请求方式_99"), type: "select", group: i18n.t("editor:gaugeCharts.group_数据源_181"), options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: i18n.t("editor:gaugeCharts.label_请求头_JSON_100"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_182"), placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: i18n.t("editor:gaugeCharts.label_请求体_JSON_101"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_183"), placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: i18n.t("editor:gaugeCharts.label_轮询间隔_秒_102"), type: "number", group: i18n.t("editor:gaugeCharts.group_数据源_184"), min: 0, defaultValue: 0, help: i18n.t("editor:gaugeCharts.help_0_仅首次拉取_243"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: i18n.t("editor:gaugeCharts.label_数据路径_103"), type: "text", group: i18n.t("editor:gaugeCharts.group_数据源_185"), placeholder: "data.value", help: i18n.t("editor:gaugeCharts.help_从_JSON_响应取值的路径_244"), hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：百分比仪表盘：同上，单值读数写回 value
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields({ unitLabel: i18n.t("editor:gaugeCharts.unitLabel_5"), unitPlaceholder: "%" }),
      { key: "progressWidth", label: i18n.t("editor:gaugeCharts.label_进度条宽度_104"), type: "number", min: 4, max: 40, group: i18n.t("editor:gaugeCharts.group_视觉样式_186") },
      { key: "showPointer", label: i18n.t("editor:gaugeCharts.label_显示指针_105"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_187") },
      { key: "pointerWidth", label: i18n.t("editor:gaugeCharts.label_指针宽度_106"), type: "number", min: 1, max: 10, group: i18n.t("editor:gaugeCharts.group_视觉样式_188") },
      { key: "splitNumber", label: i18n.t("editor:gaugeCharts.label_分割段数_107"), type: "number", min: 1, max: 20, group: i18n.t("editor:gaugeCharts.group_视觉样式_189") },
      { key: "startAngle", label: i18n.t("editor:gaugeCharts.label_起始角度_108"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_190") },
      { key: "endAngle", label: i18n.t("editor:gaugeCharts.label_结束角度_109"), type: "number", group: i18n.t("editor:gaugeCharts.group_视觉样式_191") },
      { key: "showProgress", label: i18n.t("editor:gaugeCharts.label_显示进度环_110"), type: "toggle", group: i18n.t("editor:gaugeCharts.group_视觉样式_192") },
      { key: "gaugeStyle", label: i18n.t("editor:gaugeCharts.label_风格_111"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_193"),
        options: [{ label: i18n.t("editor:gaugeCharts.label_工业分段色环_绿_蓝_红_112"), value: "industrial" }, { label: i18n.t("editor:gaugeCharts.label_现代渐变进度环_113"), value: "modern" }] },
      { key: "sensorPreset", label: i18n.t("editor:gaugeCharts.label_传感器预设_114"), type: "select", group: i18n.t("editor:gaugeCharts.group_视觉样式_194"), help: i18n.t("editor:gaugeCharts.help_选中后量程_单位_色段按工业现场参数_245"),
        options: [
          { label: i18n.t("editor:gaugeCharts.label_不用预设_115"), value: "" },
          { label: i18n.t("editor:gaugeCharts.label_风速_0_4_15_m_s_116"), value: "windSpeed" },
          { label: i18n.t("editor:gaugeCharts.label_风压_30_110_Pa_117"), value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: i18n.t("editor:gaugeCharts.label_温度_0_100_C_118"), value: "temperature" },
          { label: i18n.t("editor:gaugeCharts.label_粉尘_0_10_mg_m_119"), value: "dust" },
          { label: i18n.t("editor:gaugeCharts.label_流量_0_100_m_h_120"), value: "flowRate" },
        ] },
      { key: "radius", label: i18n.t("editor:gaugeCharts.label_半径_121"), type: "text", group: i18n.t("editor:gaugeCharts.group_视觉样式_195"), placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: i18n.t("editor:gaugeCharts.label_圆心横向_122"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_196") },
      { key: "centerY", label: i18n.t("editor:gaugeCharts.label_圆心纵向_123"), type: "number", min: 0, max: 100, group: i18n.t("editor:gaugeCharts.group_视觉样式_197") },
      // 文字与刻度四组（2026-10-30 按柱状图「数值标签四项」同格补齐，三兄弟共用同一产出器）
      ...gaugeTextFields(),
      ...chartCommonFields({ cartesian: false }),
    ],
  });
}
