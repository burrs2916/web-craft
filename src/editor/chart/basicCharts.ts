import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";
import { chartAxisFields, chartCommonFields, chartLabelFields, CHART_LABEL_POSITIONS, CHART_LABEL_CONTENTS, CHART_CARTESIAN_DEFAULTS, CHART_COMMON_DEFAULTS } from "./chartCommonFields";
import { SERIES_PALETTE, LINE_SERIES_PALETTE } from "./chartPalettes";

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
      // colorGlobalKey/colorFallbacks（2026-10-30）：色块缺省值必须等于两端真正生效的回落
      //（本图 = barColor 全局柱体色 → 工业五色循环），源见 chartPalettes，一致性由 echart-series-colors 锁核对。
      { key: "multiSeries", label: "图表数据", type: "series-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" }, colorGlobalKey: "barColor", colorFallbacks: SERIES_PALETTE, labelsLabel: "X轴类目(横)", valuesLabel: "Y轴数值(纵)" },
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
      // 图例样式（2026-10-30 由饼图定稿口径推广为全家族通用项）：非空才覆盖两端缺省值 → 老实例零变化。
      { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend !== true },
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
    name: "基础折线图",
    icon: "show_chart",
    description: "多系列趋势折线，支持平滑、数据点、面积填充、阶梯线与堆叠",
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
      seriesNames: ["今年", "去年"],
      seriesData: [
        [120, 200, 150, 80, 170, 230, 190],
        [90, 140, 110, 130, 160, 150, 170],
      ],
      xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LineChartRenderer").then(m => ({ default: m.LineChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // ─── 数据源（共享字段组 + 接口映射）───
      ...dataSourceSchemaFieldsNoStatic,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
        // 形状随本图真实存储契约：本图读 xAxisData / seriesData / seriesNames（不是柱图的
        // categories/values）→ series-cats，装配直接写回这三个键，两端零新增消费代码。
        mapShape: "series-cats",
      },
      // ─── 数据：X 轴类目 + 每条线一行的 Y 轴数值（柱图定稿的多系列可视化编辑器）───
      // 逐系列配色接 seriesColors：非空项覆盖该系列线/点/面积色，空项回退全局线色 → 调色板。
      // defaultConfig 刻意不写该键 = 走回退链，与既有折线族兄弟同口径。
      { key: "multiSeries", label: "图表数据", type: "series-values", group: "数据",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames", colors: "seriesColors" },
        colorGlobalKey: "lineColor", colorFallbacks: LINE_SERIES_PALETTE,
        labelsLabel: "X轴类目(横)", valuesLabel: "Y轴数值(纵)" },
      // ─── 坐标轴：X = 类目/横，Y = 数值/纵（堆叠折线同款十二项，两端逐键手写消费）───
      { key: "xAxisType", label: "X 轴类型", type: "select", group: "坐标轴",
        options: [
          { label: "类目轴", value: "category" }, { label: "时间轴", value: "time" },
          { label: "数值轴", value: "value" }, { label: "对数轴", value: "log" },
        ],
        help: "横轴是「周一/周二」这种格子就选类目；是真实时间点就选时间轴" },
      { key: "xAxisName", label: "X 轴名称", type: "text", group: "坐标轴" },
      { key: "xAxisLabelRotate", label: "类目标签旋转", type: "number", min: 0, max: 90, group: "坐标轴", help: "类目太长时转 30°~45° 避免叠字" },
      { key: "yAxisType", label: "Y 轴类型", type: "select", group: "坐标轴",
        options: [{ label: "数值轴", value: "value" }, { label: "对数轴", value: "log" }] },
      { key: "yAxisName", label: "Y 轴名称", type: "text", group: "坐标轴" },
      { key: "yAxisMin", label: "数值轴最小值", type: "number", group: "坐标轴", help: "留空 = 按数据自动定范围；想让线不贴底就填 0" },
      { key: "yAxisMax", label: "数值轴最大值", type: "number", group: "坐标轴" },
      { key: "showXAxis", label: "显示 X 轴", type: "toggle", group: "坐标轴" },
      { key: "showYAxis", label: "显示 Y 轴", type: "toggle", group: "坐标轴" },
      { key: "catLabelColor", label: "类目轴标签颜色", type: "color", group: "坐标轴" },
      { key: "valueLabelColor", label: "数值轴标签颜色", type: "color", group: "坐标轴" },
      { key: "showSplitLine", label: "显示分隔线（数值轴网格）", type: "toggle", group: "坐标轴" },
      // ─── 系列与对比：基础折线缺省不堆叠，需要看构成时才切堆叠 ───
      { key: "stack", label: "堆叠方式", type: "select", group: "系列与对比",
        options: [
          { label: "不堆叠（各自独立，读趋势）", value: "" },
          { label: "堆叠（多条线叠成一条，读总量）", value: "total" },
          { label: "百分比堆叠（总占比 100%）", value: "percent" },
        ],
        help: "百分比堆叠只在画面上归一，不改你填的数据" },
      // ─── 视觉样式：线 ───
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "视觉样式" },
      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "视觉样式" },
      { key: "lineType", label: "线条类型", type: "select", group: "视觉样式",
        options: [{ label: "实线", value: "solid" }, { label: "虚线", value: "dashed" }, { label: "点线", value: "dotted" }] },
      { key: "lineColor", label: "线条颜色", type: "color", group: "视觉样式", help: "留空 = 按调色板逐系列配色；填了则覆盖所有没单独配色的线" },
      // ─── 视觉样式：数据点 ───
      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "视觉样式" },
      { key: "symbolType", label: "点形状", type: "select", group: "视觉样式", hidden: (c) => c.showSymbol === false,
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 20, group: "视觉样式", hidden: (c) => c.showSymbol === false },
      // ─── 视觉样式：面积填充（本图与「堆叠折线图」的出厂差别就在这一项）───
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "视觉样式", help: "线下填色：读「量的大小」比读走势更直观" },
      { key: "areaOpacity", label: "面积透明度", type: "number", min: 0, max: 1, step: 0.05, group: "视觉样式", hidden: (c) => c.areaStyle !== true, help: "0 = 全透明，1 = 实心；多条线叠着看时调低一点才看得清" },
      // ─── 视觉样式：折线读法两项（都按「不写 = 原行为」门控）───
      { key: "step", label: "阶梯线", type: "select", group: "视觉样式",
        options: [
          { label: "不平阶（直连）", value: "" }, { label: "拐点前置", value: "start" },
          { label: "拐点居中", value: "middle" }, { label: "拐点后置", value: "end" },
        ],
        help: "阶梯状变化（电价、汇率生效时刻）用平阶线才不会读出中间值" },
      { key: "connectNulls", label: "空值连线", type: "toggle", group: "视觉样式", help: "数据里有空洞时，默认断成两段；开启后跨过空洞连一条线" },
      // ─── 数值标签四项（折线数据项就是单个数值 → 内容确定，不给「标签内容」档）───
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point }),
      // ─── 辅助元素 / 主题与动效 / 高级：柱图同款通用组（唯一产出器，勿手抄）───
      ...chartCommonFields({ cartesian: true, tooltipPrimary: "axis", withTitle: true }),
    ],
  });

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
      // 通用显示类开关默认全开（与柱状图定稿口径一致）：两端都是「显式 false 才关」，
      // 缺省不写 = 面板开关显示「关」而画面是开的（状态撒谎）→ 新实例预置为开，老实例零变化。
      ...CHART_CARTESIAN_DEFAULTS,
      ...CHART_COMMON_DEFAULTS,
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
        colorGlobalKey: "lineColor", colorFallbacks: LINE_SERIES_PALETTE,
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
      { key: "lineColor", label: "线条颜色", type: "color", group: "视觉样式" , help: "留空 = 按调色板逐系列配色；填了则覆盖所有没单独配色的线，线/数据点/面积同色" },
      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "视觉样式" },
      { key: "symbolType", label: "点形状", type: "select", group: "视觉样式", hidden: (c) => c.showSymbol === false,
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 20, group: "视觉样式", hidden: (c) => c.showSymbol === false },
      // 数值标签四项（2026-10-30 按柱状图规格基座化）：折线图此前想在拐点显示数值只能写 JSON。
      // 位置只给折线点真正支持的五档；缺省 = 原画面（一个键都不写时两端都不动 series）。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point }),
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
      // 图例样式（2026-10-30 由饼图定稿口径推广为全家族通用项）：非空才覆盖两端缺省值 → 老实例零变化。
      { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend !== true },
      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "辅助元素" },
      { key: "dataZoomType", label: "缩放方式", type: "select", group: "辅助元素", hidden: (c) => c.showDataZoom !== true,
        options: [{ label: "滑块", value: "slider" }, { label: "拖拽缩放", value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      // 背景色（2026-10-29 面板补齐）：发布端 applyCommonOptions 一直在认 cfg.backgroundColor，
      // 面板没这一项 = 能力藏在代码里；编辑区经 buildThemeMotionBlock 同款消费，两端同形。
      { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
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
      // polarRadius 从默认值退役（2026-10-29 拆分口径，与饼图一致）：等价换算成两个数字键，
      // 新实例所见即所得；老实例仍带 polarRadius → 渲染层「旧键优先」，画面零变化。
      polarRadiusInner: 10,
      polarRadiusOuter: 75,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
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
        // 形状随本图真实存储契约（chartMappingShapes.ts）：极坐标折线读 seriesData/seriesNames，
        // 角度轴是数值轴 → series-only（不问「横轴用哪一列」这种假问题）。
        mapShape: "series-only",
      },
      // 极坐标点集去 JSON 化（2026-10-29）：本图的点是「角度 + 半径」二维值，series-values
      // 那套「共享类目 × 一维数值」套不上它 → 用矩阵编辑器的 points 形态（一个系列一列点，
      // 每个点两个数）。写回仍是 seriesData: [[[角度,数值],…],…] + seriesNames: string[]。
      { key: "polarPoints", label: "角度与数值", type: "matrix-values", group: "基础",
        matrixKeys: { shape: "points", values: "seriesData", names: "seriesNames" },
        matrixColumns: [{ label: "角度（极坐标的角）", defaultValue: 0 }, { label: "数值（半径方向）", defaultValue: 0 }],
        help: "角度从 0° 起算，一圈 360°；同名的点连成一条螺旋线" },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" , help: "留空 = 按家族色板逐系列配色；填了则线、数据点、面积填充一起改成这个色" },

      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "数据点" },
      { key: "symbolType", label: "点形状", type: "select", group: "数据点",
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 20, group: "数据点" },

      // 极坐标半径环带去 JSON 化（2026-10-29）：两个数字框 = 内圈/外圈百分比（沿用饼图拆分口径）。
      // 历史 polarRadius 数组仍**优先**（老实例零变化），没写过才认这两个新键。
      { key: "polarRadiusInner", label: "内圈半径(%)", type: "number", min: 0, max: 100, group: "极坐标", help: "0 = 从圆心开始画线" },
      { key: "polarRadiusOuter", label: "外圈半径(%)", type: "number", min: 1, max: 100, group: "极坐标" },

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
      // 轴显隐/网格默认开 = 两端当前渲染现状（缺省 = 原行为，写清只是让新实例所见即所得）
      ...CHART_CARTESIAN_DEFAULTS,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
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
        // 形状随本图真实存储契约：dataset 图只读 datasetSource（首行表头的二维表）→
        // dataset-table，装配产出一张带表头的二维表而不是 categories/values（后者本图没人读）。
        mapShape: "dataset-table",
      },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" , help: "留空 = 按家族色板逐系列配色（一条线 = 一个数值列）；填了则所有线、数据点、面积一起改" },

      // 数据表去 JSON 化（2026-10-29）：dataset.source 的原生形态就是「首行表头 + 每行一条记录」，
      // 所以列头可编辑、且**跟着数据一起写回**（不另立键 → 渲染层与发布端零改动）。
      // 首列是维度名（文本），其余列是数值 —— 与 ECharts dataset 的用法一致。
      { key: "datasetTable", label: "数据表", type: "matrix-values", group: "Dataset",
        matrixKeys: { shape: "dataset", values: "datasetSource" },
        help: "首行是列名（第一列填产品/类目名），往右加列就是往右加一条线" },
      // 数据转换去 JSON 化（2026-10-30 收尾，上一轮挂账的最后一箱）：实测 ECharts 6.1 的
      // dataset transform 注册档只有 filter / sort 两种（component/transform/install.js），
      // 两档都能被表单完整表达 → 做成结构化步骤编辑器（整套能力，不再是「只能覆盖一档」的半套）。
      // 写回仍是 ECharts 原生 [{type,config}] 形态；消费端为两端孪生 chartDatasetTransform，
      // 历史 JSON 里表达不了的条目原样保留并亮「透传」徽章（面板诚实性）。挪回 Dataset 组：
      // 它现在是常规入口，不再躲在「高级」里（组名已落面板 PRIORITY_GROUPS 白名单）。
      { key: "datasetTransform", label: "数据转换步骤", type: "dataset-transform", group: "Dataset", help: "按顺序过滤 / 排序数据表的行；清空 = 不转换" },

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
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 2026-10-29 两端同形修复后，编辑区与发布端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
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
        // 形状随本图真实存储契约：迷你图矩阵读 xAxisData/seriesData/seriesNames（一个系列 = 一个子图），
        // 不是柱状图的 categories/values → series-cats。
        mapShape: "series-cats",
      },
      // 迷你图矩阵的数据 = 「共享 X 轴 + 每个子图一条线」，与堆叠折线同一种形状 →
      // 直接复用户状图定稿的 series-values 多系列编辑器（键不变：xAxisData / seriesData / seriesNames）。
      // 一个系列 = 画布上的一个子图，所以这里不给「逐系列配色」：迷你图两端都只认全局线色，
      // 给了就是改了不生效的假控件。
      { key: "sparkData", label: "图表数据", type: "series-values", group: "基础",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static",
        seriesKeys: { categories: "xAxisData", values: "seriesData", names: "seriesNames" },
        labelsLabel: "X轴类目(横)", valuesLabel: "Y轴数值(纵)" },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "基础" },
      { key: "areaStyle", label: "面积填充", type: "toggle", group: "基础" },

      { key: "lineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "线条样式" },
      { key: "lineColor", label: "线条颜色", type: "color", group: "线条样式" , help: "留空 = 每个子图各按家族色板取一色；填了则所有子图同色（本图不画数据点）" },

      // 子图排布去 JSON 化（2026-10-29）：一条 = 画布上的一个小格子（位置 + 尺寸，支持 % 与像素）。
      // 存储仍是 [{left,top,width,height}] 对象数组（键与形态一字不变）；条目顺序 = 系列顺序。
      // ⚠ 刻意不给「子图标题」：两端都只读这四个键，加了就是个改了不画字的假控件。
      { key: "sparklineGrids", label: "多图布局", type: "list-editor", group: "Sparkline", itemLabelKey: "left", itemSummaryKeys: ["top", "width", "height"], addItemLabel: "添加子图",
        itemFields: [
          { key: "left", label: "左边距", type: "text", defaultValue: "5%", help: "如 5% 或 20" },
          { key: "top", label: "上边距", type: "text", defaultValue: "10%" },
          { key: "width", label: "宽度", type: "text", defaultValue: "40%" },
          { key: "height", label: "高度", type: "text", defaultValue: "30%" },
        ],
        help: "一条 = 一个子图，第 N 条放第 N 个系列；条目数少于系列数时多出的线没地方画" },

      // ─── 辅助元素 / 主题与动效 / 高级：柱状图同款通用组（title 也在此组，勿在「基础」重复声明） ───
      // 迷你图矩阵的多轴系结构下 dataZoom 无法对应单一 xAxisIndex → cartesian:false；
      // 标题/图例/提示/背景/动画由发布端 applyCommonOptions 与编辑区
      // buildSparklineModeConfig 的通用块同门控消费（此前两端皆无 → 面板无这些字段）。
      ...chartCommonFields({ cartesian: false, tooltipPrimary: "item", withTitle: true }),
    ],
  });
}
