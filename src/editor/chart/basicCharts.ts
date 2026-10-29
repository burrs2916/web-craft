import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";

export function registerBasicCharts(): void {
  // ─── 柱状图 ───
  componentRegistry.register({
    type: "echart-bar",
    name: "柱状图",
    icon: "bar_chart",
    description: "ECharts 柱状图，支持纵向/横向、渐变、圆角等配置",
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
      seriesName: "数据",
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
    events: [{ id: "click", name: "点击" }, { id: "dataChanged", name: "数据更新" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      // 非开发者友好的「接口数据映射」：选了「接口读取」才出现。点「获取并预览」拉真实返回，
      // 自动识别字段并直接出图表预览，不懂接口也能点两下拉配好。它把 chartMap* 三键写回 config，
      // 后续由 useChartData + 发布端 applyChartMapping（两端同构）收敛成图表契约。老实例无此键零变化。
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      // ─── 数据：坐标系的内容（横轴类目 + 各系列纵轴数值）───
      // 多系列编辑器：categories = 共享 X 轴类目（横）；values = number[][] 每系列在各类目的数值（纵）；
      // seriesName / seriesColors 可选。旧单系列经编辑器归一为 [[...]]，渲染逐字节一致，零回归。
      { key: "multiSeries", label: "图表数据", type: "series-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" }, labelsLabel: "X轴类目(横)", valuesLabel: "Y轴数值(纵)" },
      // ─── 坐标系：图表的骨架（X 轴=类目/横，Y 轴=数值/纵）───
      // orientation 决定类目轴落在哪个槽位（纵向默认 X=类目、Y=数值）。标签颜色/旋转作用于类目轴（默认即 X 轴）。
      { key: "orientation", label: "方向", type: "select", options: [{ label: "纵向", value: "vertical" }, { label: "横向", value: "horizontal" }], group: "坐标系" },
      { key: "showXAxis", label: "显示 X 轴", type: "toggle", group: "坐标系" },
      { key: "xAxisName", label: "X 轴名称", type: "text", group: "坐标系" },
      // 数据属性（类目轴）：随 orientation 换槽（纵向=X 槽、横向=Y 槽），键不变、面板子节动态归属
      { key: "axisLabelRotate", label: "类目标签旋转", type: "number", min: 0, max: 90, group: "坐标系" },
      { key: "catLabelColor", label: "类目轴标签颜色", type: "color", group: "坐标系" },
      { key: "showYAxis", label: "显示 Y 轴", type: "toggle", group: "坐标系" },
      { key: "yAxisName", label: "Y 轴名称", type: "text", group: "坐标系" },
      // 数据属性（数值轴）：键名 yAxis* 为历史遗留（两端渲染层认旧键，零回归）；面板标签已诚实化为「数值轴」
      { key: "yAxisMin", label: "数值轴最小值", type: "number", group: "坐标系" },
      { key: "yAxisMax", label: "数值轴最大值", type: "number", group: "坐标系" },
      { key: "showSplitLine", label: "显示分隔线（数值轴网格）", type: "toggle", group: "坐标系" },
      { key: "valueLabelColor", label: "数值轴标签颜色", type: "color", group: "坐标系" },
      // ─── 系列与对比：多维度关系（取代原隐藏的「堆叠标识」自由文本）───
      // barLayout 显式驱动渲染端/发布端 stack 语义：分组并排 = 不堆叠；堆叠/百分比堆叠 = 全部同栈。
      // 缺省 undefined = 分组并排（与旧无 stack 行为一致，老实例零回归）。百分比堆叠在渲染层按类目
      // 归一为 100%（不改存值），两端同源。
      { key: "barLayout", label: "布局方式", type: "select", group: "系列与对比",
        options: [
          { label: "分组并排（几组柱子并排比）", value: "grouped" },
          { label: "堆叠（几组叠成一根柱）", value: "stacked" },
          { label: "百分比堆叠（每根柱总占比 100%）", value: "percent" },
        ] },
      // ─── 视觉样式：柱体外观 ───
      { key: "barWidth", label: "柱宽", type: "text", group: "视觉样式" },
      { key: "barGap", label: "柱间距", type: "text", group: "视觉样式", placeholder: "30%" },
      { key: "barCategoryGap", label: "类目间距", type: "text", group: "视觉样式", placeholder: "20%" },
      { key: "borderRadius", label: "圆角", type: "number", min: 0, group: "视觉样式" },
      { key: "gradient", label: "渐变色", type: "toggle", group: "视觉样式" },
      { key: "barColor", label: "默认柱体颜色", type: "color", group: "视觉样式" },
      { key: "showBackground", label: "显示背景条", type: "toggle", group: "视觉样式" },
      { key: "barBgColor", label: "背景条颜色", type: "color", group: "视觉样式", hidden: (c) => c.showBackground !== true },
      // 外框描边三件套（2026-10-27 接入面板）：编辑区 BarChartRenderer 与发布端 codegen
      // 一直都在消费这三个 key，此前只藏在代码里、面板完全看不到 → 用户报「属性栏功能太少」。
      // 判据与两端严格同口径：showBorder === true 才启用；宽度/颜色子项按仓库既有范式
      // （表格 borderEnabled 同款 hidden 条件显隐）仅在开启描边时出现，避免无关项占面板。
      { key: "showBorder", label: "外框描边", type: "toggle", group: "视觉样式" },
      { key: "borderWidth", label: "边框宽度", type: "number", min: 1, max: 30, group: "视觉样式", hidden: (c) => c.showBorder !== true },
      { key: "borderColor", label: "边框颜色", type: "color", group: "视觉样式", hidden: (c) => c.showBorder !== true },
      // ─── 视觉样式：数据标签 ───
      { key: "showLabel", label: "显示标签", type: "toggle", group: "视觉样式" },
      { key: "labelPosition", label: "标签位置", type: "select", group: "视觉样式", hidden: (c) => c.showLabel !== true,
        options: [{ label: "上", value: "top" }, { label: "下", value: "bottom" }, { label: "左", value: "left" }, { label: "右", value: "right" }, { label: "内部", value: "inside" }, { label: "内部上", value: "insideTop" }, { label: "内部下", value: "insideBottom" }] },
      { key: "labelColor", label: "标签颜色", type: "color", group: "视觉样式", hidden: (c) => c.showLabel !== true },
      { key: "labelFontSize", label: "标签字号", type: "number", min: 8, max: 40, group: "视觉样式", hidden: (c) => c.showLabel !== true },
      // ─── 辅助元素：标题 / 图例 / 提示 / 缩放 ───
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素",
        options: [
          { label: "顶部居中", value: "top-center" },
          { label: "顶部居左", value: "top-left" },
          { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" },
          { label: "底部居左", value: "bottom-left" },
          { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素" },
      { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
      { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", hidden: (c) => c.showLegend !== true,
        options: [
          { label: "顶部居中", value: "top-center" },
          { label: "顶部居左", value: "top-left" },
          { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" },
          { label: "底部居左", value: "bottom-left" },
          { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
      { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", hidden: (c) => c.showTooltip !== true,
        options: [{ label: "数据项", value: "item" }, { label: "坐标轴", value: "axis" }] },
      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "辅助元素" },
      { key: "dataZoomType", label: "缩放方式", type: "select", group: "辅助元素", hidden: (c) => c.showDataZoom !== true,
        options: [{ label: "滑块", value: "slider" }, { label: "拖拽缩放", value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
      { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
      { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱，折叠收纳；markPoint/rich/formatter 等结构性配置走这里）───
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ═══════════════════════════════════════════════════════════════
  // 折线图分组 — 5 个独立组件，各自有专属属性面板
  // ═══════════════════════════════════════════════════════════════

  // ─── 堆叠折线图 ───
  componentRegistry.register({
    type: "echart-line-stacked",
    name: "堆叠折线图",
    icon: "stacked_line_chart",
    description: "多系列堆叠展示",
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
      seriesNames: ["邮件营销", "联盟广告", "视频广告", "直接访问", "搜索引擎"],
      seriesData: [
        [120, 132, 101, 134, 90, 230, 210],
        [220, 182, 191, 234, 290, 330, 310],
        [150, 232, 201, 154, 190, 330, 410],
        [320, 332, 301, 334, 390, 330, 320],
        [820, 932, 901, 934, 1290, 1330, 1320],
      ],
      xAxisData: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      // 非开发者友好的「接口数据映射」：选了「接口读取」才出现。点「获取并预览」拉真实返回，
      // 自动识别字段并直接出图表预览，不懂接口也能点两下拉配好。与柱状图同源。
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      // ─── 数据：图表数据编辑器（X 轴类目 + 各系列 Y 轴数值），直接写回 xAxisData/seriesData/seriesNames ───
      // 2026-10-29 逐系列配色：colors 键接 seriesColors（与柱状图同款，编辑器声明才写回）；
      // defaultConfig 刻意不写该键 = 全部走调色板回退链（seriesColors[i] || lineColor || 默认调色板），老实例零变化。
      { key: "multiSeries", label: "图表数据", type: "series-values", group: "数据",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames", colors: "seriesColors" },
        labelsLabel: "X轴类目(横)", valuesLabel: "Y轴数值(纵)" },
      // ─── 坐标轴：X 轴=类目/横，Y 轴=数值/纵 ───
      { key: "xAxisType", label: "X 轴类型", type: "select", group: "坐标轴",
        options: [
          { label: "类目轴", value: "category" }, { label: "时间轴", value: "time" },
          { label: "数值轴", value: "value" }, { label: "对数轴", value: "log" },
        ] },
      { key: "xAxisName", label: "X 轴名称", type: "text", group: "坐标轴" },
      { key: "xAxisLabelRotate", label: "类目标签旋转", type: "number", min: 0, max: 90, group: "坐标轴" },
      { key: "yAxisType", label: "Y 轴类型", type: "select", group: "坐标轴",
        options: [{ label: "数值轴", value: "value" }, { label: "对数轴", value: "log" }] },
      { key: "yAxisName", label: "Y 轴名称", type: "text", group: "坐标轴" },
      { key: "yAxisMin", label: "数值轴最小值", type: "number", group: "坐标轴" },
      { key: "yAxisMax", label: "数值轴最大值", type: "number", group: "坐标轴" },
      // ─── 轴显隐与标签色（2026-10-29 面板补齐，与柱状图同键同语义；缺省 = 原行为）───
      { key: "showXAxis", label: "显示 X 轴", type: "toggle", group: "坐标轴" },
      { key: "showYAxis", label: "显示 Y 轴", type: "toggle", group: "坐标轴" },
      { key: "catLabelColor", label: "类目轴标签颜色", type: "color", group: "坐标轴" },
      { key: "valueLabelColor", label: "数值轴标签颜色", type: "color", group: "坐标轴" },
      { key: "showSplitLine", label: "显示分隔线（数值轴网格）", type: "toggle", group: "坐标轴" },
      // ─── 系列与对比 ───
      // percent（2026-10-29）：百分比堆叠，渲染层按类目归一 100%（不改存值），与柱状图 barLayout=percent 同公式
      { key: "stack", label: "堆叠方式", type: "select", group: "系列与对比",
        options: [
          { label: "不堆叠（各自独立）", value: "" },
          { label: "堆叠（多系列叠成一条）", value: "total" },
          { label: "百分比堆叠（多条线总占比 100%）", value: "percent" },
        ] },
      // ─── 视觉样式：线条与数据点 ───
      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "视觉样式" },
      { key: "lineType", label: "线条类型", type: "select", group: "视觉样式",
        options: [{ label: "实线", value: "solid" }, { label: "虚线", value: "dashed" }, { label: "点线", value: "dotted" }] },
      { key: "lineColor", label: "线条颜色", type: "color", group: "视觉样式" },
      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "视觉样式" },
      { key: "symbolType", label: "点形状", type: "select", group: "视觉样式", hidden: (c) => c.showSymbol === false,
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 20, group: "视觉样式", hidden: (c) => c.showSymbol === false },
      // ─── 辅助元素：标题 / 图例 / 提示 / 缩放 ───
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素", hidden: (c) => c.showTitle === false,
        options: [
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素", hidden: (c) => c.showTitle === false },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showTitle === false },
      { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
      { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", hidden: (c) => c.showLegend !== true,
        options: [
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
      { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", hidden: (c) => c.showTooltip !== true,
        options: [{ label: "坐标轴", value: "axis" }, { label: "数据项", value: "item" }] },
      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "辅助元素" },
      { key: "dataZoomType", label: "缩放方式", type: "select", group: "辅助元素", hidden: (c) => c.showDataZoom !== true,
        options: [{ label: "滑块", value: "slider" }, { label: "拖拽缩放", value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
      // 动画时长（2026-10-29 面板补齐）：非空生效；关动画时隐藏，与柱状图同款 hidden 条件
      { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱，折叠收纳）───
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ─── 极坐标折线图 ───
  componentRegistry.register({
    type: "echart-line-polar",
    name: "极坐标折线图",
    icon: "radar",
    description: "极坐标系双数值轴",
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
      polarRadius: ["10%", "75%"],
      seriesNames: ["极坐标数据"],
      seriesData: [[[0, 50], [30, 80], [60, 60], [90, 90], [120, 70], [150, 85], [180, 55], [210, 75], [240, 65], [270, 88], [300, 72], [330, 60]]],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      { key: "title", label: "标题", type: "text", group: "基础" },
      { key: "seriesData", label: "系列数据", type: "json", group: "基础", placeholder: "[[[0,50],[30,80]]]" },
      { key: "seriesNames", label: "系列名称", type: "json", group: "基础", placeholder: '["系列1"]' },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" },

      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "数据点" },
      { key: "symbolType", label: "点形状", type: "select", group: "数据点",
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 20, group: "数据点" },

      { key: "polarRadius", label: "极坐标半径", type: "json", group: "极坐标", placeholder: '["0%","75%"]' },

      { key: "theme", label: "主题", type: "select", group: "主题",
        options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }] },
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ─── 数据集折线图 ───
  componentRegistry.register({
    type: "echart-line-dataset",
    name: "数据集折线图",
    icon: "data_usage",
    description: "Dataset + Transform 数据驱动",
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
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      { key: "title", label: "标题", type: "text", group: "基础" },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" },

      { key: "datasetSource", label: "数据源", type: "json", group: "Dataset", placeholder: '[["product","2015"],["A",100]]' },
      { key: "datasetTransform", label: "数据转换", type: "json", group: "Dataset", placeholder: '[{"type":"filter","config":{"dimension":1,"value":"A"}}]' },

      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "交互" },

      { key: "theme", label: "主题", type: "select", group: "主题",
        options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }] },
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ─── 迷你图矩阵 ───
  componentRegistry.register({
    type: "echart-line-sparkline",
    name: "迷你图矩阵",
    icon: "grid_view",
    description: "多图矩阵布局",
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
      sparklineGrids: [
        { left: "5%", top: "10%", width: "40%", height: "30%" },
        { left: "55%", top: "10%", width: "40%", height: "30%" },
        { left: "5%", top: "55%", width: "40%", height: "30%" },
        { left: "55%", top: "55%", width: "40%", height: "30%" },
      ],
      seriesNames: ["温度", "湿度", "压力", "流量"],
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      { key: "title", label: "标题", type: "text", group: "基础" },
      { key: "xAxisData", label: "X轴数据", type: "json", group: "基础", placeholder: '["Mon","Tue","Wed"]' },
      { key: "seriesData", label: "系列数据", type: "json", group: "基础", placeholder: "[[100,200,300]]" },
      { key: "seriesNames", label: "系列名称", type: "json", group: "基础", placeholder: '["系列1","系列2"]' },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" },

      { key: "sparklineGrids", label: "多图布局", type: "json", group: "Sparkline", placeholder: '[{"left":"5%","top":"5%","width":"40%","height":"30%"}]' },

      { key: "theme", label: "主题", type: "select", group: "主题",
        options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }] },
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });
}
