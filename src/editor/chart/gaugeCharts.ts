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
      key: "value", label: "当前值", type: "number", group: "数据",
      hidden: (c) => c.dataMode === "realtime",
      help: "静态与接口模式下的出厂读数（接口没回来时指针停在这里）",
    },
    { key: "min", label: "最小值", type: "number", group: "数据" },
    { key: "max", label: "最大值", type: "number", group: "数据" },
    {
      key: "unit", label: opts.unitLabel ?? "单位", type: "text", group: "数据",
      placeholder: opts.unitPlaceholder ?? "如: °C, %, m/s",
      help: "跟在读数后面的单位文字；选了「传感器预设」会被预设的单位覆盖",
    },
    { key: "gaugeName", label: "仪表名称", type: "text", group: "数据", help: "写在读数下方的名称，留空不显示" },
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
  const G = "视觉样式";
  const detailOff = (c: Record<string, unknown>) => c.showDetail === false;
  const nameOff = (c: Record<string, unknown>) => c.showGaugeName === false;
  return [
    // ─── 读数（detail）四项：显隐 / 纵向位置 / 颜色 / 字号 ───
    {
      key: "showDetail", label: "显示读数", type: "toggle", group: G, defaultValue: true,
      help: "表盘中央那个大数字；关掉后单位与数值都不再写出",
    },
    {
      key: "detailOffsetY", label: "读数纵向偏移(%)", type: "number", min: -100, max: 100, step: 5, group: G,
      hidden: detailOff, help: "相对半径的百分比：0 = 表心，正数往下。留空 = 按风格（工业 0% / 现代 50%）",
    },
    { key: "detailColor", label: "读数颜色", type: "color", group: G, hidden: detailOff, help: "留空 = 按主题（暗色白 / 亮色深灰）" },
    { key: "detailFontSize", label: "读数字号", type: "number", min: 8, max: 72, group: G, hidden: detailOff, help: "留空 = 按画布尺寸自动缩放" },
    // ─── 仪表名称（title）四项：与「数据 → 仪表名称」的文字配套，名称留空时这一组自然不出字 ───
    {
      key: "showGaugeName", label: "显示仪表名称", type: "toggle", group: G, defaultValue: true,
      help: "关掉后即使填了名称也不显示（不用清空文字）",
    },
    {
      key: "gaugeNameOffsetY", label: "名称纵向偏移(%)", type: "number", min: -100, max: 150, step: 5, group: G,
      hidden: nameOff, help: "相对半径的百分比。留空 = 按风格（工业 100% / 现代 80%）",
    },
    { key: "gaugeNameColor", label: "名称颜色", type: "color", group: G, hidden: nameOff, help: "留空 = 按主题" },
    { key: "gaugeNameFontSize", label: "名称字号", type: "number", min: 8, max: 40, group: G, hidden: nameOff, help: "留空 = 按画布尺寸自动缩放" },
    // ─── 刻度数字（axisLabel）：三档显隐 + 颜色 / 字号 / 距离 ───
    {
      key: "scaleLabelMode", label: "刻度数字", type: "select", group: G,
      options: [
        { label: "跟随风格（工业隐 / 现代显示）", value: "" },
        { label: "强制显示", value: "on" },
        { label: "强制隐藏", value: "off" },
      ],
      help: "工业分段色环出厂不写刻度数字、现代渐变环出厂写；选「跟随风格」就是各自出厂观感",
    },
    { key: "scaleLabelColor", label: "刻度数字颜色", type: "color", group: G, help: "留空 = 按主题（暗色半透白 / 亮色灰）" },
    { key: "scaleLabelFontSize", label: "刻度数字字号", type: "number", min: 8, max: 40, group: G, help: "留空 = 按画布尺寸自动缩放" },
    { key: "scaleLabelOffset", label: "刻度数字距环距离(px)", type: "number", min: 0, max: 60, group: G, help: "留空 = 按画布尺寸自动" },
    // ─── 刻度线两项：分段线（splitLine）/ 细分刻度（axisTick）───
    {
      key: "showScaleLine", label: "显示分段线", type: "toggle", group: G, defaultValue: true,
      help: "色环上按「分割段数」画出的长线；关掉后只剩色环本身",
    },
    {
      key: "showScaleTick", label: "显示细分刻度", type: "toggle", group: G, defaultValue: true,
      help: "两段之间的短刻度线；大屏字密集时关掉能让表盘更干净",
    },
  ];
}


export function registerGaugeCharts(): void {
  // ─── 仪表盘分组：5个独立组件 ───

  // 1. 基础仪表盘 — 通用数值展示
  componentRegistry.register({
    type: "echart-gauge-basic",
    name: "基础仪表盘",
    icon: "speed",
    description: "通用仪表盘，支持自定义范围、单位、颜色",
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
    events: [{ id: "click", name: "点击" }, { id: "valueChanged", name: "值变化" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: "数据源", type: "datasource", group: "数据源" },
      { key: "dataMode", label: "数据模式", type: "select", group: "数据源",
        help: "静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值",
        options: [
          { label: "静态数据", value: "static" },
          { label: "实时数据", value: "realtime" },
          { label: "API 动态数据", value: "api" },
        ] },
      { key: "dataField", label: "数据字段", type: "datafield", group: "数据源", hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: "静态数据", type: "json-data", group: "数据源", hidden: (c) => c.dataMode !== "static",
        help: "静态模式下用作图表数据集；留空沿用组件自带的静态字段" },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: "API 地址", type: "text", group: "数据源", placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: "接口路径", type: "text", group: "数据源", placeholder: "sensors/latest", help: "与全局 baseUrl 拼接；填写完整 API 地址时可留空", hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: "请求方式", type: "select", group: "数据源", options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: "请求头(JSON)", type: "text", group: "数据源", placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: "请求体(JSON)", type: "text", group: "数据源", placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: "轮询间隔(秒)", type: "number", group: "数据源", min: 0, defaultValue: 0, help: "0 = 仅首次拉取", hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: "数据路径", type: "text", group: "数据源", placeholder: "data.value", help: "从 JSON 响应取值的路径", hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：仪表盘：取最后一行读数当指针值，写回 value（可选带走 max/min 量程）
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields(),
      { key: "splitNumber", label: "分割段数", type: "number", min: 1, max: 20, group: "视觉样式" },
      { key: "showPointer", label: "显示指针", type: "toggle", group: "视觉样式" },
      { key: "showProgress", label: "显示进度条", type: "toggle", group: "视觉样式" },
      { key: "progressWidth", label: "进度条宽度", type: "number", min: 4, max: 40, group: "视觉样式" },
      { key: "pointerWidth", label: "指针宽度", type: "number", min: 1, max: 10, group: "视觉样式" },
      { key: "startAngle", label: "起始角度", type: "number", group: "视觉样式" },
      { key: "endAngle", label: "结束角度", type: "number", group: "视觉样式" },
      { key: "gaugeStyle", label: "风格", type: "select", group: "视觉样式",
        options: [{ label: "工业分段色环（绿→蓝→红）", value: "industrial" }, { label: "现代渐变进度环", value: "modern" }] },
      { key: "sensorPreset", label: "传感器预设", type: "select", group: "视觉样式", help: "选中后量程/单位/色段按工业现场参数覆盖手填值",
        options: [
          { label: "不用预设", value: "" },
          { label: "风速 0.4–15 m/s", value: "windSpeed" },
          { label: "风压 30–110 Pa", value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: "温度 0–100 °C", value: "temperature" },
          { label: "粉尘 0–10 mg/m³", value: "dust" },
          { label: "流量 0–100 m³/h", value: "flowRate" },
        ] },
      { key: "radius", label: "半径", type: "text", group: "视觉样式", placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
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
    name: "进度条仪表盘",
    icon: "data_usage",
    description: "现代风格仪表盘，渐变色进度条，适合百分比展示",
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
      gaugeName: "完成率",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: "数据源", type: "datasource", group: "数据源" },
      { key: "dataMode", label: "数据模式", type: "select", group: "数据源",
        help: "静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值",
        options: [
          { label: "静态数据", value: "static" },
          { label: "实时数据", value: "realtime" },
          { label: "API 动态数据", value: "api" },
        ] },
      { key: "dataField", label: "数据字段", type: "datafield", group: "数据源", hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: "静态数据", type: "json-data", group: "数据源", hidden: (c) => c.dataMode !== "static",
        help: "静态模式下用作图表数据集；留空沿用组件自带的静态字段" },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: "API 地址", type: "text", group: "数据源", placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: "接口路径", type: "text", group: "数据源", placeholder: "sensors/latest", help: "与全局 baseUrl 拼接；填写完整 API 地址时可留空", hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: "请求方式", type: "select", group: "数据源", options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: "请求头(JSON)", type: "text", group: "数据源", placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: "请求体(JSON)", type: "text", group: "数据源", placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: "轮询间隔(秒)", type: "number", group: "数据源", min: 0, defaultValue: 0, help: "0 = 仅首次拉取", hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: "数据路径", type: "text", group: "数据源", placeholder: "data.value", help: "从 JSON 响应取值的路径", hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：进度仪表盘：同上，单值读数写回 value
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields(),
      { key: "progressWidth", label: "进度条宽度", type: "number", min: 4, max: 40, group: "视觉样式" },
      { key: "showPointer", label: "显示指针", type: "toggle", group: "视觉样式" },
      { key: "splitNumber", label: "分割段数", type: "number", min: 1, max: 20, group: "视觉样式" },
      { key: "startAngle", label: "起始角度", type: "number", group: "视觉样式" },
      { key: "endAngle", label: "结束角度", type: "number", group: "视觉样式" },
      { key: "showProgress", label: "显示进度环", type: "toggle", group: "视觉样式" },
      { key: "pointerWidth", label: "指针宽度", type: "number", min: 1, max: 10, group: "视觉样式" },
      { key: "gaugeStyle", label: "风格", type: "select", group: "视觉样式",
        options: [{ label: "工业分段色环（绿→蓝→红）", value: "industrial" }, { label: "现代渐变进度环", value: "modern" }] },
      { key: "sensorPreset", label: "传感器预设", type: "select", group: "视觉样式", help: "选中后量程/单位/色段按工业现场参数覆盖手填值",
        options: [
          { label: "不用预设", value: "" },
          { label: "风速 0.4–15 m/s", value: "windSpeed" },
          { label: "风压 30–110 Pa", value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: "温度 0–100 °C", value: "temperature" },
          { label: "粉尘 0–10 mg/m³", value: "dust" },
          { label: "流量 0–100 m³/h", value: "flowRate" },
        ] },
      { key: "radius", label: "半径", type: "text", group: "视觉样式", placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      // 文字与刻度四组（2026-10-30 按柱状图「数值标签四项」同格补齐，三兄弟共用同一产出器）
      ...gaugeTextFields(),
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // 5. 百分比仪表盘 — 半圆，纯百分比展示
  componentRegistry.register({
    type: "echart-gauge-percent",
    name: "百分比仪表盘",
    icon: "percent",
    description: "半圆仪表盘，0-100% 百分比展示，简洁风格",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      { key: "dataSourceId", label: "数据源", type: "datasource", group: "数据源" },
      { key: "dataMode", label: "数据模式", type: "select", group: "数据源",
        help: "静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值",
        options: [
          { label: "静态数据", value: "static" },
          { label: "实时数据", value: "realtime" },
          { label: "API 动态数据", value: "api" },
        ] },
      { key: "dataField", label: "数据字段", type: "datafield", group: "数据源", hidden: (c) => c.dataMode !== "realtime" || !c.dataSourceId },
      { key: "staticData", label: "静态数据", type: "json-data", group: "数据源", hidden: (c) => c.dataMode !== "static",
        help: "静态模式下用作图表数据集；留空沿用组件自带的静态字段" },
      // —— API 模式字段（与统一取数骨架对齐）——
      { key: "apiUrl", label: "API 地址", type: "text", group: "数据源", placeholder: "https://…/api/value", hidden: (c) => c.dataMode !== "api" },
      { key: "apiPath", label: "接口路径", type: "text", group: "数据源", placeholder: "sensors/latest", help: "与全局 baseUrl 拼接；填写完整 API 地址时可留空", hidden: (c) => c.dataMode !== "api" },
      { key: "apiMethod", label: "请求方式", type: "select", group: "数据源", options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }], hidden: (c) => c.dataMode !== "api" },
      { key: "apiHeaders", label: "请求头(JSON)", type: "text", group: "数据源", placeholder: '{"X-Org":"demo"}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiBody", label: "请求体(JSON)", type: "text", group: "数据源", placeholder: '{"id":1}', hidden: (c) => c.dataMode !== "api" },
      { key: "apiInterval", label: "轮询间隔(秒)", type: "number", group: "数据源", min: 0, defaultValue: 0, help: "0 = 仅首次拉取", hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: "数据路径", type: "text", group: "数据源", placeholder: "data.value", help: "从 JSON 响应取值的路径", hidden: (c) => c.dataMode !== "api" },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // 接口数据映射（形状 scalar）：百分比仪表盘：同上，单值读数写回 value
      { ...CHART_API_MAPPER_FIELD, mapShape: "scalar" },
      ...gaugeValueFields({ unitLabel: "单位后缀", unitPlaceholder: "%" }),
      { key: "progressWidth", label: "进度条宽度", type: "number", min: 4, max: 40, group: "视觉样式" },
      { key: "showPointer", label: "显示指针", type: "toggle", group: "视觉样式" },
      { key: "pointerWidth", label: "指针宽度", type: "number", min: 1, max: 10, group: "视觉样式" },
      { key: "splitNumber", label: "分割段数", type: "number", min: 1, max: 20, group: "视觉样式" },
      { key: "startAngle", label: "起始角度", type: "number", group: "视觉样式" },
      { key: "endAngle", label: "结束角度", type: "number", group: "视觉样式" },
      { key: "showProgress", label: "显示进度环", type: "toggle", group: "视觉样式" },
      { key: "gaugeStyle", label: "风格", type: "select", group: "视觉样式",
        options: [{ label: "工业分段色环（绿→蓝→红）", value: "industrial" }, { label: "现代渐变进度环", value: "modern" }] },
      { key: "sensorPreset", label: "传感器预设", type: "select", group: "视觉样式", help: "选中后量程/单位/色段按工业现场参数覆盖手填值",
        options: [
          { label: "不用预设", value: "" },
          { label: "风速 0.4–15 m/s", value: "windSpeed" },
          { label: "风压 30–110 Pa", value: "windPressure" },
          { label: "CO 0–100 ppm", value: "co" },
          { label: "CH4 0–100 ppm", value: "ch4" },
          { label: "温度 0–100 °C", value: "temperature" },
          { label: "粉尘 0–10 mg/m³", value: "dust" },
          { label: "流量 0–100 m³/h", value: "flowRate" },
        ] },
      { key: "radius", label: "半径", type: "text", group: "视觉样式", placeholder: "68%" },
      // 圆心去 JSON 化（2026-10-29 P2，沿用饼图已定稿的拆分与回落口径）：两个百分比数字框
      // 替掉 ["50%","60%"] 手写数组。历史 center 仍**优先**（老实例零变化），没写过才认新键。
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      // 文字与刻度四组（2026-10-30 按柱状图「数值标签四项」同格补齐，三兄弟共用同一产出器）
      ...gaugeTextFields(),
      ...chartCommonFields({ cartesian: false }),
    ],
  });
}
