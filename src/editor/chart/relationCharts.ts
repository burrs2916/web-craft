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
    name: "热力图",
    icon: "grid_on",
    description: "ECharts 热力图，数据密度与分布可视化",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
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
      { key: "heatGrid", label: "数值网格", type: "matrix-values", group: "数据",
        matrixKeys: { shape: "grid", cols: "xAxisData", rowLabels: "yAxisData", cells: "data" },
        matrixLabelHeader: "Y 类目 ＼ X 轴",
        help: "列头是 X 轴类目、行头是 Y 轴类目，格子里填数值；空着的格子不出现在图上" },
      // —— 热力图专属：色标尺（visualMap）是它的读数尺，min/max/色带/位置都归在「视觉样式」 ——
      { key: "min", label: "色标尺最小值", type: "number", group: "视觉样式" },
      { key: "max", label: "色标尺最大值", type: "number", group: "视觉样式" },
      { key: "showVisualMap", label: "显示色标尺", type: "toggle", group: "视觉样式" },
      { key: "visualMapOrient", label: "色标尺方向", type: "select", group: "视觉样式", hidden: (c) => c.showVisualMap === false,
        options: [{ label: "竖排（右侧）", value: "vertical" }, { label: "横排（底部）", value: "horizontal" }] },
      { key: "visualMapColors", label: "色标尺色带", type: "text", group: "视觉样式", placeholder: "#50a3ba,#eac736,#d94e5d", hidden: (c) => c.showVisualMap === false,
        help: "逗号分隔的颜色序列，从低值到高值渐变" },
      { key: "visualMapCalculable", label: "色标尺可拖选", type: "toggle", group: "视觉样式", hidden: (c) => c.showVisualMap === false },
      { key: "showValueLabel", label: "显示格内数值", type: "toggle", group: "视觉样式" },
      { key: "cellLabelColor", label: "格内数值颜色", type: "color", group: "视觉样式", hidden: (c) => c.showValueLabel !== true },
      { key: "cellLabelFontSize", label: "格内数值字号", type: "number", min: 8, max: 30, group: "视觉样式", hidden: (c) => c.showValueLabel !== true },
      { key: "showSplitArea", label: "显示斑马底纹", type: "toggle", group: "视觉样式" },
      { key: "cellBorderWidth", label: "单元格描边宽度", type: "number", min: 0, max: 10, group: "视觉样式" },
      { key: "cellBorderColor", label: "单元格描边色", type: "color", group: "视觉样式" },
      { key: "cellBorderRadius", label: "单元格圆角", type: "number", min: 0, max: 20, group: "视觉样式" },
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：热力图两轴都是类目轴 → dual-cat，
      // 不产出 min/max 与「数值轴标签色」这类对它无意义的假控件。
      ...chartAxisFields("dual-cat"),
      ...chartCommonFields({ cartesian: true })
    ],
  });

  // ─── 矩形树图 ───
  componentRegistry.register({
    type: "echart-treemap",
    name: "矩形树图",
    icon: "view_compact",
    description: "ECharts 矩形树图，层级数据占比可视化",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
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
      { key: "data", label: "层级数据", type: "tree-editor", group: "数据",
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true,
          addRootLabel: "添加分类", addChildLabel: "添加下级",
          nodeFields: [{ key: "value", label: "数值（决定块面积）", type: "number", min: 0, help: "有下级时留空 = 由下级求和" }],
        },
        help: "块面积按「数值」分配；父块的数值留空就按下级合计" },
      // —— 矩形树图专属：占比阅读依赖块间隙与描边，缩放/钻取是它的主要交互 ——
      { key: "breadcrumb", label: "面包屑导航", type: "toggle", group: "视觉样式" },
      { key: "gapWidth", label: "块间隙", type: "number", min: 0, max: 20, group: "视觉样式" },
      { key: "borderWidth", label: "块描边宽度", type: "number", min: 0, max: 10, group: "视觉样式" },
      { key: "treemapColor", label: "块底色（留空按色板）", type: "color", group: "视觉样式" },
      { key: "visibleMin", label: "最小可见值", type: "number", min: 0, group: "视觉样式", help: "小于该值的叶子不显示，防止碎块挤爆画面" },
      // 数值标签四项（2026-10-30 按柱状图规格基座化）：原面板只有「显隐 + 颜色」，字号只能写 JSON。
      // 键名沿用 showLabel/labelColor，新增 labelPosition/labelFontSize；本图标签默认显示 → defaultOn。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        toggleLabel: "显示块标签", colorLabel: "块标签颜色", fontSizeLabel: "块标签字号" }),
      { key: "roam", label: "允许缩放平移", type: "toggle", group: "交互" },
      { key: "nodeClick", label: "点击下钻", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false })
    ],
  });

  // ─── 旭日图 ───
  componentRegistry.register({
    type: "echart-sunburst",
    name: "旭日图",
    icon: "wb_sunny",
    description: "ECharts 旭日图，多层级数据径向可视化",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 hierarchy）：旭日图：同层级树契约，写回 data [{name,value,children}]
      { ...CHART_API_MAPPER_FIELD, mapShape: "hierarchy" },
      // 层级数据去 JSON 化（2026-10-29）：与矩形树图同一份 tree-editor 口径，存储形态不变。
      { key: "data", label: "层级数据", type: "tree-editor", group: "数据",
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true,
          addRootLabel: "添加内环项", addChildLabel: "添加外环项",
          nodeFields: [{ key: "value", label: "数值（决定扇形大小）", type: "number", min: 0, help: "有下级时留空 = 由下级求和" }],
        },
        help: "每一层子节点 = 往外一圈；旭日图按层数自动出环" },
      // —— 旭日图专属：环宽/圆心/最小扇角是径向可读性的关键 ——
      // 内外半径与圆心去 JSON 化（2026-10-29，沿用饼图已定稿的拆分与回落口径）：
      // 历史 radius / center 仍**优先**（老实例画面零变化），没写过才认这四个数字键。
      { key: "radiusInner", label: "内圈半径(%)", type: "number", min: 0, max: 100, group: "视觉样式", help: "0 = 实心从圆心开始" },
      { key: "radiusOuter", label: "外圈半径(%)", type: "number", min: 1, max: 100, group: "视觉样式" },
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "视觉样式" },
      { key: "sort", label: "排序", type: "select", options: [{ label: "降序", value: "desc" }, { label: "升序", value: "asc" }], group: "视觉样式" },
      { key: "minAngle", label: "最小扇形角", type: "number", min: 0, max: 90, group: "视觉样式", help: "值很小的项也能露出来，避免细到看不见" },
      // 层间描边两键（2026-10-30 按柱状图规格补齐，键名沿用饼图定稿口径）：旭日图出厂在内外两圈
      // 各写死一套描边（内圈 2×缩放 / 外圈 1×缩放，颜色还不一样），同层相邻扇形粘成一片时没法分开。
      // 一项管两圈（与热力图「一色管两轴」同一处置口径）：写了才覆盖，且只覆盖真有 itemStyle 的层。
      ...chartBorderFields({ widthLabel: "层间描边宽度", colorLabel: "层间描边颜色", help: "留空 = 出厂观感；填了 = 内外两圈同一套描边" }),
      // 数值标签（2026-10-30 按柱状图规格基座化）：旭日图此前**完全没有**标签项 —— 扇形里的
      // 层名想改个颜色/字号只能去写 JSON。本图文字沿扇形排布，位置档位不适用（不给假控件），
      // 改为给「文字走向」（径向 / 切向）这一形态专属项。
      ...chartLabelFields({ defaultOn: true, withRotate: true, toggleLabel: "显示层名", colorLabel: "层名颜色", fontSizeLabel: "层名字号" }),
      { key: "nodeClick", label: "点击下钻", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false })
    ],
  });

  // ─── 箱线图 ───
  componentRegistry.register({
    type: "echart-boxplot",
    name: "箱线图",
    icon: "candlestick_chart",
    description: "ECharts 箱线图，数据分布统计（五数概括法）",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 quantiles）：箱线图：一行一组五数（最小/下四分位/中位/上四分位/最大），写回 categories/data
      { ...CHART_API_MAPPER_FIELD, mapShape: "quantiles" },
      // 分类 × 五数概括去 JSON 化（2026-10-29）：一行 = 一个分类的 5 个数，列头直接写清是哪五个数。
      // 写回仍是 categories: string[] + data: [[min,Q1,中位,Q3,max],…]（键与形态一字不变）。
      { key: "boxTable", label: "分类与五数概括", type: "matrix-values", group: "数据",
        matrixKeys: { shape: "rows", labels: "categories", values: "data" },
        matrixLabelHeader: "分类",
        matrixColumns: [
          { label: "最小值", defaultValue: 0 },
          { label: "下四分位", defaultValue: 0 },
          { label: "中位数", defaultValue: 0 },
          { label: "上四分位", defaultValue: 0 },
          { label: "最大值", defaultValue: 0 },
        ],
        help: "一行一个分类，五个数依次是箱体的下须/下箱/中线/上箱/上须" },
      // 异常值同表逐条编辑：写回仍是原生 [[分类下标,值],…]（下标从 0 起，指向上面第几个分类）
      { key: "outliers", label: "异常值", type: "list-editor", group: "数据", itemLabelKey: "value", addItemLabel: "添加异常值",
        itemFields: [
          { key: "at", label: "属于第几个分类（从 0 起）", type: "number", min: 0, help: "0 = 上面第一行的分类" },
          { key: "value", label: "数值", type: "number", defaultValue: 100 },
        ],
        help: "画在箱体上下的离群点；编辑区与发布端同步绘制",
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r) => {
            const a = Array.isArray(r) ? (r as unknown[]) : [];
            return { at: Number(a[0] ?? 0) || 0, value: Number(a[1] ?? 0) || 0 };
          });
        },
        itemSerialize: (items) => items.map((it) => [Number(it.at) || 0, Number(it.value) || 0]) },
      // —— 箱线图专属：箱体与异常值是两层语义，分开配色才能读出「分布 vs 离群」 ——
      { key: "boxColor", label: "箱体填充色", type: "color", group: "视觉样式" },
      // ECharts 箱线语义：上半箱体用 color、下半箱体用 color0 —— 只给一个色读不出中位数两侧
      { key: "boxColor0", label: "下半箱体填充色", type: "color", group: "视觉样式", help: "留空 = 与上半同色；设了就按中位数分上下两色" },
      { key: "boxBorderColor", label: "箱体描边色", type: "color", group: "视觉样式" },
      { key: "boxBorderWidth", label: "箱体描边宽度", type: "number", min: 0, max: 10, group: "视觉样式" },
      { key: "boxWidth", label: "箱体宽度", type: "text", group: "视觉样式", placeholder: "40% 或 25", help: "留空 = 按类目带宽自适应；支持百分比与像素" },
      { key: "boxMaxWidth", label: "箱体最大宽度", type: "number", min: 0, max: 120, group: "视觉样式", help: "0 / 留空 = 不限制" },
      { key: "outlierColor", label: "异常值颜色", type: "color", group: "视觉样式" },
      { key: "outlierSize", label: "异常值大小", type: "number", min: 1, max: 30, group: "视觉样式" },
      { key: "outlierSymbol", label: "异常值形状", type: "select", group: "视觉样式",
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
          { label: "十字", value: "cross" },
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
      ...chartAnnotationFields({ dims: CHART_ANNOTATION_DIMS.box, toggleLabel: "显示数值标注", dimLabel: "标注哪个数" }),
      // 本图想读五个数也可以继续用提示框（tooltip 走 ECharts 原生，触发方式在通用组可配）。
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：类目轴 X + 数值轴 Y，与柱状图同十个键 ───
      ...chartAxisFields("cat-value"),
      ...chartCommonFields({ cartesian: true })
    ],
  });

  // ─── K线图 ───
  componentRegistry.register({
    type: "echart-candlestick",
    name: "K线图",
    icon: "trending_up",
    description: "ECharts K线图，股票/期货等金融数据",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 ohlc）：K 线图：一行一周期的开/收/低/高四列，写回 xAxisData/data（顺序与 ECharts 一致）
      { ...CHART_API_MAPPER_FIELD, mapShape: "ohlc" },
      // 日期 × 开收低高去 JSON 化（2026-10-29）：一行 = 一根 K 线，列头写清四价的次序
      //（ECharts 按 [开盘,收盘,最低,最高] 解析，任一顺序颠倒即涨跌反转，手写配置时须重点核对）。
      // 写回仍是 xAxisData: string[] + data: [[开,收,低,高],…]，两端零改动。
      { key: "candleTable", label: "日期与四价", type: "matrix-values", group: "数据",
        matrixKeys: { shape: "rows", labels: "xAxisData", values: "data" },
        matrixLabelHeader: "日期",
        matrixColumns: [
          { label: "开盘", defaultValue: 0 },
          { label: "收盘", defaultValue: 0 },
          { label: "最低", defaultValue: 0 },
          { label: "最高", defaultValue: 0 },
        ],
        help: "收盘 ≥ 开盘算涨（走上色），反之走跌色" },
      // —— K 线专属：涨/跌色是行情图的行业语言（国内默认红涨绿跌）——
      { key: "riseColor", label: "上涨色（收盘≥开盘）", type: "color", group: "视觉样式" },
      { key: "fallColor", label: "下跌色（收盘<开盘）", type: "color", group: "视觉样式" },
      { key: "barMaxWidth", label: "K 线最大宽度", type: "number", min: 0, max: 60, group: "视觉样式", help: "0 / 留空 = 按数据量自适应" },
      // 行情图的行业惯例：国内红涨绿跌「实心」，港美常「阳线空心」。此前两端都只能实心。
      { key: "hollowRise", label: "阳线空心（只描边不填充）", type: "toggle", group: "视觉样式" },
      // markLine type=average 是纯声明式能力（不依赖函数）→ 可以直接面板化，两端同构
      { key: "showAvgLine", label: "显示均价线", type: "toggle", group: "视觉样式", help: "收盘价的平均水平线（markLine average）" },
      { key: "avgLineColor", label: "均价线颜色", type: "color", group: "视觉样式", hidden: (c) => c.showAvgLine !== true },
      // ─── 数值标注（markPoint 体系，与箱线图同款五项）───
      // K 线没有原生 series.label（SSR 实测锁 echart-label-ssr C 条），逐根标读数只能走标注；
      // 第一档 = 收盘价 = 只开开关的画面（行情图最常读的那个数）。缺省关 = 老实例零变化。
      ...chartAnnotationFields({ dims: CHART_ANNOTATION_DIMS.candle, toggleLabel: "显示数值标注", dimLabel: "标注哪一价" }),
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
    name: "漏斗图",
    icon: "filter_alt",
    description: "ECharts 漏斗图，转化率/流程分析",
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
      categories: ["展现", "点击", "访问", "咨询", "成交"],
      values: [100, 80, 60, 40, 20],
      sort: "descending",
      orient: "vertical",
      funnelAlign: "center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/FunnelChartRenderer").then(m => ({ default: m.FunnelChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（饼图同款）：漏斗阶段 = 名称-数值对，产出直接进 categories/values
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：阶段名 + 数值 成对可视化编辑（每项一个阶段）───
      { key: "funnelData", label: "阶段数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values", colors: "itemColors" }, labelsLabel: "阶段名", valuesLabel: "数值", colorFallbacks: FALLBACK_PALETTE },
      // —— 漏斗图专属：阶段间距离与标签内容才是转化率读得出来的关键 ——
      { key: "sort", label: "排序", type: "select", options: [{ label: "降序（上宽下窄）", value: "descending" }, { label: "升序", value: "ascending" }, { label: "不排序（按录入顺序）", value: "none" }], group: "视觉样式" },
      { key: "orient", label: "方向", type: "select", options: [{ label: "垂直", value: "vertical" }, { label: "水平", value: "horizontal" }], group: "视觉样式" },
      { key: "funnelAlign", label: "对齐", type: "select", options: [{ label: "居中", value: "center" }, { label: "左", value: "left" }, { label: "右", value: "right" }], group: "视觉样式" },
      { key: "gap", label: "阶段间距", type: "number", min: 0, max: 40, group: "视觉样式" },
      { key: "minSize", label: "最窄边尺寸", type: "text", group: "视觉样式", placeholder: "10% 或 20" },
      { key: "maxSize", label: "最宽边尺寸", type: "text", group: "视觉样式", placeholder: "100%" },
      // 阶段描边两键（2026-10-30 按柱状图规格补齐，键名沿用饼图定稿口径）：阶段之间的分隔此前只能靠
      // 「阶段间距」拉开，描边颜色与宽度写死（暗色半透黑 2px / 亮色白）—— 深色底上想把分隔线调亮一档没入口。
      ...chartBorderFields({ widthLabel: "阶段描边宽度", colorLabel: "阶段描边颜色", help: "留空 = 出厂观感（暗色半透黑 / 亮色白）" }),
      // 数值标签四项（2026-10-30）：原面板有「显隐/位置/颜色」三项、字号只能写 JSON。
      // 位置档位沿用漏斗自己的六档（leftRight 是本图专属值），一项不减、只补字号。
      ...chartLabelFields({ defaultOn: true, toggleLabel: "显示阶段标签",
        positions: [{ label: "内部", value: "inside" }, { label: "左", value: "left" }, { label: "右", value: "right" }, { label: "上", value: "top" }, { label: "下", value: "bottom" }, { label: "左右两侧", value: "leftRight" }] }),
      ...chartCommonFields({ cartesian: false })
    ],
  });
}
