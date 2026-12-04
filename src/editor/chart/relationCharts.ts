import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartAnnotationFields, chartAxisFields, chartBorderFields, chartCommonFields, chartLabelFields, CHART_ANNOTATION_DIMS, CHART_LABEL_POSITIONS, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";
import { FALLBACK_PALETTE } from "./chartPalettes";

export function registerRelationCharts(): void {
  // ─── 工业监控分组 ───

  // 1. 状态指示灯

  // 2b. 场景统计聚合卡片（从 deviceStore 聚合实时数据，替代硬编码假数据的 industrial-data-card）

  // 2c. 粉尘浓度趋势图（从 deviceStore 订阅粉尘传感器实时值）

  // 2c-2. 煤机位置趋势曲线（综采工作面，复用 DustTrend 的 deviceStore 实时 + GreptimeDB 历史模式）
  // 数据来源：edge-conductor 把 0x061e 的 coalMachine.coalPosition 落库到 sensor_samples(sensor_type="coalMachine.coalPosition")。

  // 2c-3. 综采工作面支架状态表（对标 sprayv2/showzc 的"工作面状态" + "支架状态表"）
  // 数据来源：综采工作面集控器 0x061e alarmSensors 位域（割煤机位置/移架/落架/放顶煤）
  //   + 该集控器子树下的各报警传感器设备（-Alarm-*）触发/电池状态；复用 deviceStatus.parseAlarmBitField。
  // 设备发现：动态绑定（selectedDeviceIds 留空），自动发现带 coalMachine.coalPosition 的综采集控器。

  // 2d. 粉尘浓度预警报警面板（从 deviceStore 订阅粉尘传感器实时值，三级预警/报警）

  // 4. 滚动状态表格
  // 专门针对边缘计算（http 类型数据源）做的适配：属性栏
  //   数据源  → 只列 http 类型数据源
  //   设备勾选 → 调 GET /api/devices/ 拿到全量设备 + 产品元数据，用户手勾选
  //   列字段映射 → 键(表头) + 值(设备字段) 的键值对，自由组合
  // 渲染器：直接消费 deviceStore 里的设备实时状态，不再依赖 dataField

  // 5. 喷雾控制工具栏

  // 6. 视频播放器

  // 7. 定时列表卡片

  // 9. 传感器网格

  // 10. 传感器实时监控面板
  // 与 industrial-sensor-grid 区别：
  //   - sensor-grid 依赖 DataOrchestrator API 拉取（config.dataSourceId），非实时
  //   - sensor-monitor 直接订阅 deviceStore（WebSocket 推送），实时刷新
  //   - 通过 selectedDeviceIds 绑定集控器，自动发现下属传感器

  // ─── 热力图 ───
  componentRegistry.register({
    type: "echart-heatmap",
    name: i18n.t("editor:relationCharts.name_热力图_155"),
    icon: "grid_on",
    description: i18n.t("editor:relationCharts.description_ECharts_热力图_数据密度与分_149"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      yAxisData: ["Morn", "Noon", "Eve", "Night"],
      data: [[0,0,50],[0,1,30],[0,2,70],[0,3,20],[1,0,60],[1,1,40],[1,2,80],[1,3,30],[2,0,55],[2,1,35],[2,2,65],[2,3,25],[3,0,45],[3,1,25],[3,2,75],[3,3,35],[4,0,50],[4,1,30],[4,2,60],[4,3,20],[5,0,70],[5,1,50],[5,2,85],[5,3,40],[6,0,40],[6,1,20],[6,2,55],[6,3,15]],
      min: 0,
      max: 100,
      // 轴显隐默认开 = 当前两端渲染现状（新实例所见即所得）；分隔线刻意不写默认值 ——
      // 类目轴 splitLine 的 ECharts 默认就是不画，写 true 反而会把新实例默认画面改掉。
      showXAxis: true,
      showYAxis: true,
      showSplitArea: true,
      showVisualMap: true,
      visualMapCalculable: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致：两端「显式 false 才关」，
      // 缺省不写 = 面板开关状态与画面相反）。轴显隐已在上方按两端现状写开；showSplitLine 仍刻意不写。
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/HeatmapChartRenderer").then(m => ({ default: m.HeatmapChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_156") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_157") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 grid-matrix）：热力图：长表(行类目/列类目/数值)自动转坐标下标，写回 xAxisData/yAxisData/data
      { ...CHART_API_MAPPER_FIELD, mapShape: "grid-matrix" },
      // 数值网格去 JSON 化（2026-10-29 按柱状图规格）：热力图的数据本是「X类目 × Y类目」的格子，
      // 原来却要用户手写 28 个 [下标,下标,值] 三元组 —— 下标从 0 起、还得自己数，是最容易填错的一类。
      // 现在列头/行头就是两个类目键、格子就是数值，写回仍是原生 [[xIndex,yIndex,值],…]，两端零改动。
      // 留空的格子**不写入**数据（而不是当成 0）：0 会被色标尺着成最低色，等于凭空多出几块蓝格。
      { key: "heatGrid", label: i18n.t("editor:relationCharts.label_数值网格_1"), type: "matrix-values", group: i18n.t("editor:relationCharts.group_数据_94"),
        matrixKeys: { shape: "grid", cols: "xAxisData", rowLabels: "yAxisData", cells: "data" },
        matrixLabelHeader: i18n.t("editor:relationCharts.matrixLabelHeader_Y_类目_X_轴_2"),
        help: i18n.t("editor:relationCharts.help_列头是_X_轴类目_行头是_Y_轴类_173") },
      // —— 热力图专属：色标尺（visualMap）是它的读数尺，min/max/色带/位置都归在「视觉样式」 ——
      { key: "min", label: i18n.t("editor:relationCharts.label_色标尺最小值_2"), type: "number", group: i18n.t("editor:relationCharts.group_视觉样式_95") },
      { key: "max", label: i18n.t("editor:relationCharts.label_色标尺最大值_3"), type: "number", group: i18n.t("editor:relationCharts.group_视觉样式_96") },
      { key: "showVisualMap", label: i18n.t("editor:relationCharts.label_显示色标尺_4"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_97") },
      { key: "visualMapOrient", label: i18n.t("editor:relationCharts.label_色标尺方向_5"), type: "select", group: i18n.t("editor:relationCharts.group_视觉样式_98"), hidden: (c) => c.showVisualMap === false,
        options: [{ label: i18n.t("editor:relationCharts.label_竖排_右侧_6"), value: "vertical" }, { label: i18n.t("editor:relationCharts.label_横排_底部_7"), value: "horizontal" }] },
      { key: "visualMapColors", label: i18n.t("editor:relationCharts.label_色标尺色带_8"), type: "text", group: i18n.t("editor:relationCharts.group_视觉样式_99"), placeholder: "#50a3ba,#eac736,#d94e5d", hidden: (c) => c.showVisualMap === false,
        help: i18n.t("editor:relationCharts.help_逗号分隔的颜色序列_从低值到高值渐变_174") },
      { key: "visualMapCalculable", label: i18n.t("editor:relationCharts.label_色标尺可拖选_9"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_100"), hidden: (c) => c.showVisualMap === false },
      { key: "showValueLabel", label: i18n.t("editor:relationCharts.label_显示格内数值_10"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_101") },
      { key: "cellLabelColor", label: i18n.t("editor:relationCharts.label_格内数值颜色_11"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_102"), hidden: (c) => c.showValueLabel !== true },
      { key: "cellLabelFontSize", label: i18n.t("editor:relationCharts.label_格内数值字号_12"), type: "number", min: 8, max: 30, group: i18n.t("editor:relationCharts.group_视觉样式_103"), hidden: (c) => c.showValueLabel !== true },
      { key: "showSplitArea", label: i18n.t("editor:relationCharts.label_显示斑马底纹_13"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_104") },
      { key: "cellBorderWidth", label: i18n.t("editor:relationCharts.label_单元格描边宽度_14"), type: "number", min: 0, max: 10, group: i18n.t("editor:relationCharts.group_视觉样式_105") },
      { key: "cellBorderColor", label: i18n.t("editor:relationCharts.label_单元格描边色_15"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_106") },
      { key: "cellBorderRadius", label: i18n.t("editor:relationCharts.label_单元格圆角_16"), type: "number", min: 0, max: 20, group: i18n.t("editor:relationCharts.group_视觉样式_107") },
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：热力图两轴都是类目轴 → dual-cat，
      // 不产出 min/max 与「数值轴标签色」这类对它无意义的假控件。
      ...chartAxisFields("dual-cat"),
      ...chartCommonFields({ cartesian: true })
    ],
  });

  // ─── 矩形树图 ───
  componentRegistry.register({
    type: "echart-treemap",
    name: i18n.t("editor:relationCharts.name_矩形树图_158"),
    icon: "view_compact",
    description: i18n.t("editor:relationCharts.description_ECharts_矩形树图_层级数据占_150"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      data: [
        { name: "A", value: 40, children: [{ name: "A1", value: 20 }, { name: "A2", value: 20 }] },
        { name: "B", value: 30, children: [{ name: "B1", value: 15 }, { name: "B2", value: 15 }] },
        { name: "C", value: 20 },
        { name: "D", value: 10 },
      ],
      breadcrumb: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致：两端「显式 false 才关」，
      // 缺省不写 = 面板开关状态与画面相反）。老实例没这些键，走原兜底 = 显示，画面零变化。
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/TreemapChartRenderer").then(m => ({ default: m.TreemapChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_159") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_160") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 hierarchy）：矩形树图：扁平行 + 父节点列自动拼层级，写回 data [{name,value,children}]
      { ...CHART_API_MAPPER_FIELD, mapShape: "hierarchy" },
      // 层级数据去 JSON 化（2026-10-29 按柱状图规格）：存储仍是 ECharts 原生的
      // [{name,value,children:[…]}]（emitParsed 写回**真数组**，与 defaultConfig 同形态 →
      // 渲染层 TreemapChartRenderer 与发布端 toArr(cfg.data) 一行都不用改、老实例零变化）。
      // 为什么不能用 list-editor：它是扁平对象数组，子层级还得手填 = 把问题往下推一层。
      { key: "data", label: i18n.t("editor:relationCharts.label_层级数据_17"), type: "tree-editor", group: i18n.t("editor:relationCharts.group_数据_108"),
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true,
          addRootLabel: i18n.t("editor:relationCharts.addRootLabel_1"), addChildLabel: i18n.t("editor:relationCharts.addChildLabel_2"),
          nodeFields: [{ key: "value", label: i18n.t("editor:relationCharts.label_数值_决定块面积_18"), type: "number", min: 0, help: i18n.t("editor:relationCharts.help_有下级时留空_由下级求和_175") }],
        },
        help: i18n.t("editor:relationCharts.help_块面积按_数值_分配_父块的数值留空_176") },
      // —— 矩形树图专属：占比阅读依赖块间隙与描边，缩放/钻取是它的主要交互 ——
      { key: "breadcrumb", label: i18n.t("editor:relationCharts.label_面包屑导航_19"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_109") },
      { key: "gapWidth", label: i18n.t("editor:relationCharts.label_块间隙_20"), type: "number", min: 0, max: 20, group: i18n.t("editor:relationCharts.group_视觉样式_110") },
      { key: "borderWidth", label: i18n.t("editor:relationCharts.label_块描边宽度_21"), type: "number", min: 0, max: 10, group: i18n.t("editor:relationCharts.group_视觉样式_111") },
      { key: "treemapColor", label: i18n.t("editor:relationCharts.label_块底色_留空按色板_22"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_112") },
      { key: "visibleMin", label: i18n.t("editor:relationCharts.label_最小可见值_23"), type: "number", min: 0, group: i18n.t("editor:relationCharts.group_视觉样式_113"), help: i18n.t("editor:relationCharts.help_小于该值的叶子不显示_防止碎块挤爆画_177") },
      // 数值标签四项（2026-10-30 按柱状图规格基座化）：原面板只有「显隐 + 颜色」，字号只能写 JSON。
      // 键名沿用 showLabel/labelColor，新增 labelPosition/labelFontSize；本图标签默认显示 → defaultOn。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        toggleLabel: i18n.t("editor:relationCharts.toggleLabel_3"), colorLabel: i18n.t("editor:relationCharts.colorLabel_4"), fontSizeLabel: i18n.t("editor:relationCharts.fontSizeLabel_5") }),
      { key: "roam", label: i18n.t("editor:relationCharts.label_允许缩放平移_24"), type: "toggle", group: i18n.t("editor:relationCharts.group_交互_114") },
      { key: "nodeClick", label: i18n.t("editor:relationCharts.label_点击下钻_25"), type: "toggle", group: i18n.t("editor:relationCharts.group_交互_115") },
      ...chartCommonFields({ cartesian: false })
    ],
  });

  // ─── 旭日图 ───
  componentRegistry.register({
    type: "echart-sunburst",
    name: i18n.t("editor:relationCharts.name_旭日图_161"),
    icon: "wb_sunny",
    description: i18n.t("editor:relationCharts.description_ECharts_旭日图_多层级数据径_151"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 350, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      data: [
        { name: "A", value: 40, children: [{ name: "A1", value: 20 }, { name: "A2", value: 20 }] },
        { name: "B", value: 30, children: [{ name: "B1", value: 15 }, { name: "B2", value: 15 }] },
        { name: "C", value: 30, children: [{ name: "C1", value: 10 }, { name: "C2", value: 20 }] },
      ],
      // 2026-10-29 拆分口径与回落（沿用饼图定稿）：radius / center 从默认值退役，新实例走四个
      // 数字键（等价换算自老数组，画面零变化）；老实例仍带 radius / center → 渲染层「旧键优先」。
      radiusInner: 10,
      radiusOuter: 85,
      centerX: 50,
      centerY: 50,
      sort: "desc",
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致：两端「显式 false 才关」）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/SunburstChartRenderer").then(m => ({ default: m.SunburstChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_162") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_163") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 hierarchy）：旭日图：同层级树契约，写回 data [{name,value,children}]
      { ...CHART_API_MAPPER_FIELD, mapShape: "hierarchy" },
      // 层级数据去 JSON 化（2026-10-29）：与矩形树图同一份 tree-editor 口径，存储形态不变。
      { key: "data", label: i18n.t("editor:relationCharts.label_层级数据_26"), type: "tree-editor", group: i18n.t("editor:relationCharts.group_数据_116"),
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true,
          addRootLabel: i18n.t("editor:relationCharts.addRootLabel_6"), addChildLabel: i18n.t("editor:relationCharts.addChildLabel_7"),
          nodeFields: [{ key: "value", label: i18n.t("editor:relationCharts.label_数值_决定扇形大小_27"), type: "number", min: 0, help: i18n.t("editor:relationCharts.help_有下级时留空_由下级求和_178") }],
        },
        help: i18n.t("editor:relationCharts.help_每一层子节点_往外一圈_旭日图按层数_179") },
      // —— 旭日图专属：环宽/圆心/最小扇角是径向可读性的关键 ——
      // 内外半径与圆心去 JSON 化（2026-10-29，沿用饼图已定稿的拆分与回落口径）：
      // 历史 radius / center 仍**优先**（老实例画面零变化），没写过才认这四个数字键。
      { key: "radiusInner", label: i18n.t("editor:relationCharts.label_内圈半径_28"), type: "number", min: 0, max: 100, group: i18n.t("editor:relationCharts.group_视觉样式_117"), help: i18n.t("editor:relationCharts.help_0_实心从圆心开始_180") },
      { key: "radiusOuter", label: i18n.t("editor:relationCharts.label_外圈半径_29"), type: "number", min: 1, max: 100, group: i18n.t("editor:relationCharts.group_视觉样式_118") },
      { key: "centerX", label: i18n.t("editor:relationCharts.label_圆心横向_30"), type: "number", min: 0, max: 100, group: i18n.t("editor:relationCharts.group_视觉样式_119") },
      { key: "centerY", label: i18n.t("editor:relationCharts.label_圆心纵向_31"), type: "number", min: 0, max: 100, group: i18n.t("editor:relationCharts.group_视觉样式_120") },
      { key: "sort", label: i18n.t("editor:relationCharts.label_排序_32"), type: "select", options: [{ label: i18n.t("editor:relationCharts.label_降序_33"), value: "desc" }, { label: i18n.t("editor:relationCharts.label_升序_34"), value: "asc" }], group: i18n.t("editor:relationCharts.group_视觉样式_121") },
      { key: "minAngle", label: i18n.t("editor:relationCharts.label_最小扇形角_35"), type: "number", min: 0, max: 90, group: i18n.t("editor:relationCharts.group_视觉样式_122"), help: i18n.t("editor:relationCharts.help_值很小的项也能露出来_避免细到看不见_181") },
      // 层间描边两键（2026-10-30 按柱状图规格补齐，键名沿用饼图定稿口径）：旭日图出厂在内外两圈
      // 各写死一套描边（内圈 2×缩放 / 外圈 1×缩放，颜色还不一样），同层相邻扇形粘成一片时没法分开。
      // 一项管两圈（与热力图「一色管两轴」同一处置口径）：写了才覆盖，且只覆盖真有 itemStyle 的层。
      ...chartBorderFields({ widthLabel: i18n.t("editor:relationCharts.widthLabel_8"), colorLabel: i18n.t("editor:relationCharts.colorLabel_9"), help: i18n.t("editor:relationCharts.help_留空_出厂观感_填了_内外两圈同一套_182") }),
      // 数值标签（2026-10-30 按柱状图规格基座化）：旭日图此前**完全没有**标签项 —— 扇形里的
      // 层名想改个颜色/字号只能去写 JSON。本图文字沿扇形排布，位置档位不适用（不给假控件），
      // 改为给「文字走向」（径向 / 切向）这一形态专属项。
      ...chartLabelFields({ defaultOn: true, withRotate: true, toggleLabel: i18n.t("editor:relationCharts.toggleLabel_10"), colorLabel: i18n.t("editor:relationCharts.colorLabel_11"), fontSizeLabel: i18n.t("editor:relationCharts.fontSizeLabel_12") }),
      { key: "nodeClick", label: i18n.t("editor:relationCharts.label_点击下钻_36"), type: "toggle", group: i18n.t("editor:relationCharts.group_交互_123") },
      ...chartCommonFields({ cartesian: false })
    ],
  });

  // ─── 箱线图 ───
  componentRegistry.register({
    type: "echart-boxplot",
    name: i18n.t("editor:relationCharts.name_箱线图_164"),
    icon: "candlestick_chart",
    description: i18n.t("editor:relationCharts.description_ECharts_箱线图_数据分布统计_152"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      categories: ["A", "B", "C", "D", "E"],
      data: [[655,850,940,980,1070],[760,800,845,885,960],[620,750,810,870,950],[670,780,830,910,990],[730,850,920,960,1020]],
      outliers: [],
      // 轴显隐/网格默认开 = 当前两端渲染现状（缺省 = 原行为，写清只是让新实例所见即所得）
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/BoxplotChartRenderer").then(m => ({ default: m.BoxplotChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_165") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_166") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 quantiles）：箱线图：一行一组五数（最小/下四分位/中位/上四分位/最大），写回 categories/data
      { ...CHART_API_MAPPER_FIELD, mapShape: "quantiles" },
      // 分类 × 五数概括去 JSON 化（2026-10-29）：一行 = 一个分类的 5 个数，列头直接写清是哪五个数。
      // 写回仍是 categories: string[] + data: [[min,Q1,中位,Q3,max],…]（键与形态一字不变）。
      { key: "boxTable", label: i18n.t("editor:relationCharts.label_分类与五数概括_37"), type: "matrix-values", group: i18n.t("editor:relationCharts.group_数据_124"),
        matrixKeys: { shape: "rows", labels: "categories", values: "data" },
        matrixLabelHeader: i18n.t("editor:relationCharts.matrixLabelHeader_分类_3"),
        matrixColumns: [
          { label: i18n.t("editor:relationCharts.label_最小值_38"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_下四分位_39"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_中位数_40"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_上四分位_41"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_最大值_42"), defaultValue: 0 },
        ],
        help: i18n.t("editor:relationCharts.help_一行一个分类_五个数依次是箱体的下须_183") },
      // 异常值同表逐条编辑：写回仍是原生 [[分类下标,值],…]（下标从 0 起，指向上面第几个分类）
      { key: "outliers", label: i18n.t("editor:relationCharts.label_异常值_43"), type: "list-editor", group: i18n.t("editor:relationCharts.group_数据_125"), itemLabelKey: "value", addItemLabel: i18n.t("editor:relationCharts.addItemLabel_添加异常值_1"),
        itemFields: [
          { key: "at", label: i18n.t("editor:relationCharts.label_属于第几个分类_从_0_起_44"), type: "number", min: 0, help: i18n.t("editor:relationCharts.help_0_上面第一行的分类_184") },
          { key: "value", label: i18n.t("editor:relationCharts.label_数值_45"), type: "number", defaultValue: 100 },
        ],
        help: i18n.t("editor:relationCharts.help_画在箱体上下的离群点_编辑区与发布端_185"),
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r) => {
            const a = Array.isArray(r) ? (r as unknown[]) : [];
            return { at: Number(a[0] ?? 0) || 0, value: Number(a[1] ?? 0) || 0 };
          });
        },
        itemSerialize: (items) => items.map((it) => [Number(it.at) || 0, Number(it.value) || 0]) },
      // —— 箱线图专属：箱体与异常值是两层语义，分开配色才能读出「分布 vs 离群」 ——
      { key: "boxColor", label: i18n.t("editor:relationCharts.label_箱体填充色_46"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_126") },
      // ECharts 箱线语义：上半箱体用 color、下半箱体用 color0 —— 只给一个色读不出中位数两侧
      { key: "boxColor0", label: i18n.t("editor:relationCharts.label_下半箱体填充色_47"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_127"), help: i18n.t("editor:relationCharts.help_留空_与上半同色_设了就按中位数分上_186") },
      { key: "boxBorderColor", label: i18n.t("editor:relationCharts.label_箱体描边色_48"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_128") },
      { key: "boxBorderWidth", label: i18n.t("editor:relationCharts.label_箱体描边宽度_49"), type: "number", min: 0, max: 10, group: i18n.t("editor:relationCharts.group_视觉样式_129") },
      { key: "boxWidth", label: i18n.t("editor:relationCharts.label_箱体宽度_50"), type: "text", group: i18n.t("editor:relationCharts.group_视觉样式_130"), placeholder: i18n.t("editor:relationCharts.placeholder_40_或_25_92"), help: i18n.t("editor:relationCharts.help_留空_按类目带宽自适应_支持百分比与_187") },
      { key: "boxMaxWidth", label: i18n.t("editor:relationCharts.label_箱体最大宽度_51"), type: "number", min: 0, max: 120, group: i18n.t("editor:relationCharts.group_视觉样式_131"), help: i18n.t("editor:relationCharts.help_0_留空_不限制_188") },
      { key: "outlierColor", label: i18n.t("editor:relationCharts.label_异常值颜色_52"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_132") },
      { key: "outlierSize", label: i18n.t("editor:relationCharts.label_异常值大小_53"), type: "number", min: 1, max: 30, group: i18n.t("editor:relationCharts.group_视觉样式_133") },
      { key: "outlierSymbol", label: i18n.t("editor:relationCharts.label_异常值形状_54"), type: "select", group: i18n.t("editor:relationCharts.group_视觉样式_134"),
        options: [
          { label: i18n.t("editor:relationCharts.label_圆形_55"), value: "circle" }, { label: i18n.t("editor:relationCharts.label_矩形_56"), value: "rect" },
          { label: i18n.t("editor:relationCharts.label_三角形_57"), value: "triangle" }, { label: i18n.t("editor:relationCharts.label_菱形_58"), value: "diamond" },
          { label: i18n.t("editor:relationCharts.label_十字_59"), value: "cross" },
        ] },
      // 数值标签**接不了**（2026-10-30 实测结案，不再是「待做」）：ECharts 6.1 的 boxplot 与
      // candlestick 两个 chart 模块里根本没有 label 实现 —— lib/chart/boxplot/*.js 与
      // lib/chart/candlestick/*.js 全文 "label" 零命中，SSR 真渲染 label:{show:true}（含函数 formatter）
      // 画面上一个字的标签都没有。这不是「内容不确定」，是渲染层没这段代码：
      // 面板给一个开关 / 一档内容 = 100% 假控件。回归锁见 echart-label-ssr.test.ts（把这条事实钉住，
      // 换 ECharts 版本后若真的支持了，锁会红着提醒我们重新评估）。
      // 同一轮结案给出的唯一可行路径 —— markPoint 标注体系 —— 已在当天落地：下面五项。
      // 标注 ≠ 标签：series.label 一个键都不碰，缺省关 = 画面与产物字节零变化。
      // ─── 数值标注（五数概括读数：不悬停也能读出箱体上的数）───
      ...chartAnnotationFields({ dims: CHART_ANNOTATION_DIMS.box, toggleLabel: i18n.t("editor:relationCharts.toggleLabel_13"), dimLabel: i18n.t("editor:relationCharts.dimLabel_14") }),
      // 本图想读五个数也可以继续用提示框（tooltip 走 ECharts 原生，触发方式在通用组可配）。
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：类目轴 X + 数值轴 Y，与柱状图同十个键 ───
      ...chartAxisFields("cat-value"),
      ...chartCommonFields({ cartesian: true })
    ],
  });

  // ─── K线图 ───
  componentRegistry.register({
    type: "echart-candlestick",
    name: i18n.t("editor:relationCharts.name_K线图_167"),
    icon: "trending_up",
    description: i18n.t("editor:relationCharts.description_ECharts_K线图_股票_期货等_153"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 350 },
    defaultConfig: {
      theme: "dark",
      xAxisData: ["2024-01","2024-02","2024-03","2024-04","2024-05","2024-06","2024-07"],
      data: [[2320,2420,2280,2385],[2385,2450,2320,2400],[2400,2480,2350,2420],[2420,2460,2380,2405],[2405,2490,2390,2470],[2470,2520,2440,2490],[2490,2550,2460,2510]],
      showDataZoom: true,
      dataZoomType: "both",
      // 轴显隐/网格默认开 = 原行为；hollowRise/showAvgLine 默认关 = 原画面零变化
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
      hollowRise: false,
      showAvgLine: false,
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/CandlestickChartRenderer").then(m => ({ default: m.CandlestickChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_168") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_169") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 ohlc）：K 线图：一行一周期的开/收/低/高四列，写回 xAxisData/data（顺序与 ECharts 一致）
      { ...CHART_API_MAPPER_FIELD, mapShape: "ohlc" },
      // 日期 × 开收低高去 JSON 化（2026-10-29）：一行 = 一根 K 线，列头写清四价的次序
      //（ECharts 按 [开盘,收盘,最低,最高] 解析，任一顺序颠倒即涨跌反转，手写配置时须重点核对）。
      // 写回仍是 xAxisData: string[] + data: [[开,收,低,高],…]，两端零改动。
      { key: "candleTable", label: i18n.t("editor:relationCharts.label_日期与四价_60"), type: "matrix-values", group: i18n.t("editor:relationCharts.group_数据_135"),
        matrixKeys: { shape: "rows", labels: "xAxisData", values: "data" },
        matrixLabelHeader: i18n.t("editor:relationCharts.matrixLabelHeader_日期_4"),
        matrixColumns: [
          { label: i18n.t("editor:relationCharts.label_开盘_61"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_收盘_62"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_最低_63"), defaultValue: 0 },
          { label: i18n.t("editor:relationCharts.label_最高_64"), defaultValue: 0 },
        ],
        help: i18n.t("editor:relationCharts.help_收盘_开盘算涨_走上色_反之走跌色_189") },
      // —— K 线专属：涨/跌色是行情图的行业语言（国内默认红涨绿跌）——
      { key: "riseColor", label: i18n.t("editor:relationCharts.label_上涨色_收盘_开盘_65"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_136") },
      { key: "fallColor", label: i18n.t("editor:relationCharts.label_下跌色_收盘_开盘_66"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_137") },
      { key: "barMaxWidth", label: i18n.t("editor:relationCharts.label_K_线最大宽度_67"), type: "number", min: 0, max: 60, group: i18n.t("editor:relationCharts.group_视觉样式_138"), help: i18n.t("editor:relationCharts.help_0_留空_按数据量自适应_190") },
      // 行情图的行业惯例：国内红涨绿跌「实心」，港美常「阳线空心」。此前两端都只能实心。
      { key: "hollowRise", label: i18n.t("editor:relationCharts.label_阳线空心_只描边不填充_68"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_139") },
      // markLine type=average 是纯声明式能力（不依赖函数）→ 可以直接面板化，两端同构
      { key: "showAvgLine", label: i18n.t("editor:relationCharts.label_显示均价线_69"), type: "toggle", group: i18n.t("editor:relationCharts.group_视觉样式_140"), help: i18n.t("editor:relationCharts.help_收盘价的平均水平线_markLine_191") },
      { key: "avgLineColor", label: i18n.t("editor:relationCharts.label_均价线颜色_70"), type: "color", group: i18n.t("editor:relationCharts.group_视觉样式_141"), hidden: (c) => c.showAvgLine !== true },
      // ─── 数值标注（markPoint 体系，与箱线图同款五项）───
      // K 线没有原生 series.label（SSR 实测锁 echart-label-ssr C 条），逐根标读数只能走标注；
      // 第一档 = 收盘价 = 只开开关的画面（行情图最常读的那个数）。缺省关 = 老实例零变化。
      ...chartAnnotationFields({ dims: CHART_ANNOTATION_DIMS.candle, toggleLabel: i18n.t("editor:relationCharts.toggleLabel_15"), dimLabel: i18n.t("editor:relationCharts.dimLabel_16") }),
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：类目轴 X + 数值轴 Y，与柱状图同十个键 ───
      ...chartAxisFields("cat-value"),
      // 数据缩放/触发方式由通用组统一产出（此前本组件在「交互」组自带一个同名 showDataZoom
      // 开关，与通用组重复 → 面板出现两个改了同一个键的滑块，现收敛为通用组那一项）。
      ...chartCommonFields({ cartesian: true, tooltipPrimary: "axis" })
    ],
  });

  // ─── 漏斗图 ───
  componentRegistry.register({
    type: "echart-funnel",
    name: i18n.t("editor:relationCharts.name_漏斗图_170"),
    icon: "filter_alt",
    description: i18n.t("editor:relationCharts.description_ECharts_漏斗图_转化率_流程_154"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 350, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）
      ...CHART_COMMON_DEFAULTS,
      // 2026-10-29 数据契约收敛：阶段数据改由「阶段名/数值」成对编辑器承接（categories/values），
      // 与饼图同一份图表契约；历史 data [{name,value}] 渲染层仍优先回落，老实例零变化。
      categories: [i18n.t("editor:relationCharts.s_17"), i18n.t("editor:relationCharts.s_18"), i18n.t("editor:relationCharts.s_19"), i18n.t("editor:relationCharts.s_20"), i18n.t("editor:relationCharts.s_21")],
      values: [100, 80, 60, 40, 20],
      sort: "descending",
      orient: "vertical",
      funnelAlign: "center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/FunnelChartRenderer").then(m => ({ default: m.FunnelChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:relationCharts.name_点击_171") }],
    actions: [{ id: "updateData", name: i18n.t("editor:relationCharts.name_更新数据_172") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（饼图同款）：漏斗阶段 = 名称-数值对，产出直接进 categories/values
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：阶段名 + 数值 成对可视化编辑（每项一个阶段）───
      { key: "funnelData", label: i18n.t("editor:relationCharts.label_阶段数据_71"), type: "category-values", group: i18n.t("editor:relationCharts.group_数据_142"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values", colors: "itemColors" }, labelsLabel: i18n.t("editor:relationCharts.labelsLabel_阶段名_193"), valuesLabel: i18n.t("editor:relationCharts.valuesLabel_数值_194"), colorFallbacks: FALLBACK_PALETTE },
      // —— 漏斗图专属：阶段间距离与标签内容才是转化率读得出来的关键 ——
      { key: "sort", label: i18n.t("editor:relationCharts.label_排序_72"), type: "select", options: [{ label: i18n.t("editor:relationCharts.label_降序_上宽下窄_73"), value: "descending" }, { label: i18n.t("editor:relationCharts.label_升序_74"), value: "ascending" }, { label: i18n.t("editor:relationCharts.label_不排序_按录入顺序_75"), value: "none" }], group: i18n.t("editor:relationCharts.group_视觉样式_143") },
      { key: "orient", label: i18n.t("editor:relationCharts.label_方向_76"), type: "select", options: [{ label: i18n.t("editor:relationCharts.label_垂直_77"), value: "vertical" }, { label: i18n.t("editor:relationCharts.label_水平_78"), value: "horizontal" }], group: i18n.t("editor:relationCharts.group_视觉样式_144") },
      { key: "funnelAlign", label: i18n.t("editor:relationCharts.label_对齐_79"), type: "select", options: [{ label: i18n.t("editor:relationCharts.label_居中_80"), value: "center" }, { label: i18n.t("editor:relationCharts.label_左_81"), value: "left" }, { label: i18n.t("editor:relationCharts.label_右_82"), value: "right" }], group: i18n.t("editor:relationCharts.group_视觉样式_145") },
      { key: "gap", label: i18n.t("editor:relationCharts.label_阶段间距_83"), type: "number", min: 0, max: 40, group: i18n.t("editor:relationCharts.group_视觉样式_146") },
      { key: "minSize", label: i18n.t("editor:relationCharts.label_最窄边尺寸_84"), type: "text", group: i18n.t("editor:relationCharts.group_视觉样式_147"), placeholder: i18n.t("editor:relationCharts.placeholder_10_或_20_93") },
      { key: "maxSize", label: i18n.t("editor:relationCharts.label_最宽边尺寸_85"), type: "text", group: i18n.t("editor:relationCharts.group_视觉样式_148"), placeholder: "100%" },
      // 阶段描边两键（2026-10-30 按柱状图规格补齐，键名沿用饼图定稿口径）：阶段之间的分隔此前只能靠
      // 「阶段间距」拉开，描边颜色与宽度写死（暗色半透黑 2px / 亮色白）—— 深色底上想把分隔线调亮一档没入口。
      ...chartBorderFields({ widthLabel: i18n.t("editor:relationCharts.widthLabel_22"), colorLabel: i18n.t("editor:relationCharts.colorLabel_23"), help: i18n.t("editor:relationCharts.help_留空_出厂观感_暗色半透黑_亮色白_192") }),
      // 数值标签四项（2026-10-30）：原面板有「显隐/位置/颜色」三项、字号只能写 JSON。
      // 位置档位沿用漏斗自己的六档（leftRight 是本图专属值），一项不减、只补字号。
      ...chartLabelFields({ defaultOn: true, toggleLabel: i18n.t("editor:relationCharts.toggleLabel_24"),
        positions: [{ label: i18n.t("editor:relationCharts.label_内部_86"), value: "inside" }, { label: i18n.t("editor:relationCharts.label_左_87"), value: "left" }, { label: i18n.t("editor:relationCharts.label_右_88"), value: "right" }, { label: i18n.t("editor:relationCharts.label_上_89"), value: "top" }, { label: i18n.t("editor:relationCharts.label_下_90"), value: "bottom" }, { label: i18n.t("editor:relationCharts.label_左右两侧_91"), value: "leftRight" }] }),
      ...chartCommonFields({ cartesian: false })
    ],
  });
}
