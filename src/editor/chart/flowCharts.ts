import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartCommonFields, chartLabelFields, chartLinkFields, CHART_LINK_COLOR_MODES, CHART_LABEL_POSITIONS, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";

export function registerFlowCharts(): void {
  // ─── 桑基图 ───
  componentRegistry.register({
    type: "echart-sankey",
    name: "桑基图",
    icon: "account_tree",
    description: "ECharts 桑基图，能量/物料/资金流动分析",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      nodes: [{ name: "a" },{ name: "b" },{ name: "c" },{ name: "d" },{ name: "e" }],
      links: [{ source: "a", target: "b", value: 5 },{ source: "a", target: "c", value: 3 },{ source: "b", target: "d", value: 4 },{ source: "c", target: "d", value: 2 },{ source: "c", target: "e", value: 1 },{ source: "b", target: "e", value: 1 }],
      orient: "horizontal",
      draggable: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致：两端「显式 false 才关」，
      // 缺省不写 = 面板开关状态与画面相反）。老实例没这些键，走原兜底 = 显示，画面零变化。
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/SankeyChartRenderer").then(m => ({ default: m.SankeyChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 node-link）：桑基图：一行一条流量（起点/终点/流量），节点自动去重后写回 nodes/links
      { ...CHART_API_MAPPER_FIELD, mapShape: "node-link" },
      // 节点/链接去 JSON 化（2026-10-29 按柱状图规格）：存储仍是 [{name}] / [{source,target,value}]
      // 对象数组 → 渲染层与发布端零改动、老实例零变化，只是把「手写 JSON」换成逐条可视化编辑。
      { key: "nodes", label: "节点", type: "list-editor", group: "数据", itemLabelKey: "name", addItemLabel: "添加节点",
        itemFields: [
          { key: "name", label: "节点名", type: "text" },
          { key: "value", label: "节点数值（可选）", type: "number", help: "留空 = 由流入/流出量自动求和" },
        ], help: "节点之间的流量在下方「链接」里逐条填" },
      { key: "links", label: "链接", type: "list-editor", group: "数据", itemLabelKey: "source", itemSummaryKeys: ["target", "value"], addItemLabel: "添加链接",
        itemFields: [
          { key: "source", label: "起点节点", type: "text" },
          { key: "target", label: "终点节点", type: "text" },
          { key: "value", label: "流量（决定流带粗细）", type: "number", defaultValue: 1 },
        ], help: "起点/终点必须与上方节点名逐字一致，否则这条流不会出现在图上" },
      // —— 桑基图专属：节点宽度/间隙/连线曲率决定「流量读不读得准」 ——
      { key: "orient", label: "方向", type: "select", options: [{ label: "水平", value: "horizontal" }, { label: "垂直", value: "vertical" }], group: "视觉样式" },
      { key: "nodeWidth", label: "节点宽度", type: "number", min: 1, max: 60, group: "视觉样式", help: "留空 = ECharts 默认 20" },
      { key: "nodeGap", label: "节点间隙", type: "number", min: 0, max: 60, group: "视觉样式", help: "留空 = ECharts 默认 8" },
      { key: "nodeAlign", label: "节点对齐", type: "select", group: "视觉样式",
        options: [{ label: "两端对齐", value: "justify" }, { label: "靠左", value: "left" }, { label: "靠右", value: "right" }, { label: "内侧", value: "inner" }] },
      { key: "layoutIterations", label: "布局迭代次数", type: "number", min: 0, max: 200, group: "视觉样式", help: "0 = 按录入顺序；越大排布越省交叉" },
      { key: "lineCurveness", label: "连线曲率", type: "number", min: 0, max: 1, step: 0.1, group: "视觉样式" },
      // 连线配色三项（2026-10-30 按柱状图「视觉样式组齐全」补齐）：此前流带颜色与透明度整个写死
      // （渐变 + 暗 0.4 / 亮 0.3），深色大屏上想把流带压暗一档只能去写「自定义配置」。
      // 不给「连线粗细」：桑基的流带宽度就是流量本身（由 links.value 决定），给了就是和数据抢方向盘。
      ...chartLinkFields({ modes: CHART_LINK_COLOR_MODES.sankey, modeKey: "linkColorMode", modeLabel: "连线配色", opacity: true }),
      // 数值标签四项（2026-10-30）：原面板只有颜色一项，开关与字号都只能写 JSON；
      // 位置只给桑基真正存在的左/右两档。键名 labelColor 不变 → 老实例零变化。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.sankey, defaultOn: true,
        toggleLabel: "显示节点名", colorLabel: "节点标签颜色", fontSizeLabel: "节点标签字号" }),
      { key: "draggable", label: "可拖拽节点", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 关系图 ───
  componentRegistry.register({
    type: "echart-graph",
    name: "关系图",
    icon: "hub",
    description: "ECharts 关系图，节点与边的网络拓扑",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 350 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      nodes: [
        { name: "Node 1", symbolSize: 40, category: 0 },
        { name: "Node 2", symbolSize: 30, category: 1 },
        { name: "Node 3", symbolSize: 30, category: 1 },
        { name: "Node 4", symbolSize: 25, category: 2 },
        { name: "Node 5", symbolSize: 25, category: 2 },
      ],
      links: [
        { source: "Node 1", target: "Node 2" }, { source: "Node 1", target: "Node 3" },
        { source: "Node 2", target: "Node 4" }, { source: "Node 3", target: "Node 5" },
        { source: "Node 4", target: "Node 5" },
      ],
      categories: [{ name: "核心" },{ name: "一级" },{ name: "二级" }],
      layout: "force",
      roam: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/GraphChartRenderer").then(m => ({ default: m.GraphChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 node-graph）：关系图：连线 + 可选节点清单（大小/分类），写回 nodes/links/categories
      { ...CHART_API_MAPPER_FIELD, mapShape: "node-graph" },
      // 节点/边/分类去 JSON 化（2026-10-29）：存储结构不变（对象数组），只换编辑 UI。
      { key: "nodes", label: "节点", type: "list-editor", group: "数据", itemLabelKey: "name", itemSummaryKeys: ["symbolSize", "category"], addItemLabel: "添加节点",
        itemFields: [
          { key: "name", label: "节点名", type: "text" },
          { key: "symbolSize", label: "节点大小", type: "number", defaultValue: 30 },
          { key: "category", label: "所属分类下标", type: "number", help: "从 0 起，指向下方「分类」里的第几项（决定配色与图例）" },
        ] },
      { key: "links", label: "边", type: "list-editor", group: "数据", itemLabelKey: "source", itemSummaryKeys: ["target", "value"], addItemLabel: "添加边",
        itemFields: [
          { key: "source", label: "起点节点名", type: "text" },
          { key: "target", label: "终点节点名", type: "text" },
          { key: "value", label: "权重（可选）", type: "number", help: "留空 = 等宽；力导向可据此调连线松紧" },
        ], help: "起点/终点写的是节点名，须与上方节点逐字一致" },
      { key: "categories", label: "分类", type: "list-editor", group: "数据", itemLabelKey: "name", addItemLabel: "添加分类",
        itemFields: [{ key: "name", label: "分类名", type: "text" }],
        help: "图例项来自这里；节点的「所属分类下标」按顺序指向它" },
      // —— 关系图专属：力导向三参数（斥力/边长/引力）就是「团得紧不紧」的旋钮，仅力导向布局生效 ——
      { key: "layout", label: "布局", type: "select", options: [{ label: "力导向", value: "force" }, { label: "环形", value: "circular" }, { label: "无（按坐标）", value: "none" }], group: "视觉样式" },
      { key: "forceRepulsion", label: "节点斥力", type: "number", min: 1, max: 1000, group: "视觉样式", hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "forceEdgeLength", label: "连线理想长度", type: "number", min: 1, max: 600, group: "视觉样式", hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "forceGravity", label: "向心力", type: "number", min: 0, max: 1, step: 0.05, group: "视觉样式", hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "lineCurveness", label: "连线曲率", type: "number", min: 0, max: 1, step: 0.1, group: "视觉样式" },
      // 连线配色四项（2026-10-30 同柱状图规格）：此前连线固定「取起点节点色」，宽度与透明度不可调。
      // 档位只给 ECharts 关系图真认的 source/target（桑基的 gradient 档本图没有 → 不给假选项）。
      // 不给「节点颜色」：本图节点色由「分类」下标查色板决定（图例色与之同源），给一个全局色会把
      // 分类配色与图例拆成两套 = 面板承诺了、画面只改一半。
      ...chartLinkFields({ modes: CHART_LINK_COLOR_MODES.graph, modeKey: "edgeColorMode", modeLabel: "连线取色", width: true, opacity: true }),
      // 数值标签四项（2026-10-30）：原面板有显隐 + 位置、颜色和字号只能写 JSON。
      // 位置沿用节点四向 + 点内（比原四档多一个「下」，ECharts 节点标签本就支持）。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        toggleLabel: "显示节点名", colorLabel: "节点文字颜色", fontSizeLabel: "节点文字字号" }),
      { key: "roam", label: "可漫游（缩放平移）", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 树图 ───
  componentRegistry.register({
    type: "echart-tree",
    name: "树图",
    icon: "device_hub",
    description: "ECharts 树图，层级结构可视化",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 350 },
    defaultConfig: {
      theme: "dark",
      // 本图的数据标签出厂就是显示的（改动前无键也显示）→ 面板开关必须预置为开，
      // 否则会出现「开关显示关、画布却有标签」的状态撒谎。老实例没这个键，
      // 两端都按「未写 = 沿用本图缺省显示」处理 → 画面零变化。
      showLabel: true,
      data: { name: "根", children: [{ name: "A", children: [{ name: "A1" },{ name: "A2" }] },{ name: "B", children: [{ name: "B1" },{ name: "B2" }] }] },
      orient: "LR",
      edgeShape: "curve",
      expandAndCollapse: true,
      initialTreeDepth: 2,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/TreeChartRenderer").then(m => ({ default: m.TreeChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 hierarchy）：树图：扁平行 + 父节点列自动拼层级，写回 data（单根也是数组，两端同形）
      { ...CHART_API_MAPPER_FIELD, mapShape: "hierarchy" },
      // 层级数据去 JSON 化（2026-10-29）：tree-editor 逐节点编辑。与其它两图不同，本图表的
      // data 存的是**单个根对象**（两端都按「对象 → [对象]」消费）→ singleRoot 负责读写互转，
      // 存储形态一字不变；老配置写成数组（多根）时仍按数组写回，不会吃掉用户的其它根。
      { key: "data", label: "层级结构", type: "tree-editor", group: "数据",
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true, singleRoot: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          nodeFields: [{ key: "value", label: "数值（可选）", type: "number", help: "留空 = 节点只表示层级，不参与尺寸计算" }],
        },
        help: "本图只有一个根节点，从它往下加子节点就是各层分支" },
      // —— 树图专属：展开深度 + 分叉点 + 方向是「层级看不读得清」的关键 ——
      { key: "orient", label: "方向", type: "select", options: [{ label: "从左到右", value: "LR" }, { label: "从右到左", value: "RL" }, { label: "从上到下", value: "TB" }, { label: "从下到上", value: "BT" }], group: "视觉样式" },
      { key: "edgeShape", label: "边形状", type: "select", options: [{ label: "曲线", value: "curve" }, { label: "折线", value: "polyline" }], group: "视觉样式" },
      { key: "edgeForkPosition", label: "折线分叉位置", type: "text", group: "视觉样式", placeholder: "63%", hidden: (c) => (c.edgeShape ?? "curve") !== "polyline" },
      { key: "symbolSize", label: "节点大小", type: "number", min: 0, max: 40, group: "视觉样式" },
      // 连线与节点配色（2026-10-30 同柱状图规格）：枝干此前固定「暗色半透青 / 亮色灰」+ 1.5px×缩放，
      // 节点固定主题主色 —— 浅色背景的报表页里枝干几乎看不见，却没有任何入口能改。
      // 弯曲度只在「曲线」边形状下真的生效（折线档 ECharts 不吃 curveness）→ 按 edgeShape 收起。
      ...chartLinkFields({
        width: true, curveness: true, nodeColor: true,
        colorLabel: "连线颜色", colorHelp: "填了 = 所有枝干一个色；留空 = 按主题（暗色半透青 / 亮色灰）",
        nodeColorHelp: "留空 = 主题主色（同时作用于节点描边）",
        curvenessHidden: (c) => (c.edgeShape ?? "curve") !== "curve",
      }),
      // 数值标签（2026-10-30）：**不给位置档位** —— 树图节点标签的落点由生长方向（orient）决定，
      // 让用户手动改 position 会把叶子标签怼到连线里 = 假控件。这里给显隐 + 颜色 + 字号，
      // 且同时作用于叶子层（leaves.label），改一处全树一致。
      ...chartLabelFields({ defaultOn: true, toggleLabel: "显示节点名", colorLabel: "节点文字颜色", fontSizeLabel: "节点文字字号" }),
      { key: "expandAndCollapse", label: "可折叠", type: "toggle", group: "交互" },
      { key: "initialTreeDepth", label: "初始展开深度", type: "number", min: -1, group: "交互", help: "-1 = 全部展开" },
      { key: "roam", label: "可漫游（缩放平移）", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 主题河流图 ───
  componentRegistry.register({
    type: "echart-themeriver",
    name: "主题河流图",
    icon: "waves",
    description: "ECharts 主题河流图，时序多主题演变可视化",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 300 },
    defaultConfig: {
      theme: "dark",
      data: [
        ["2024-01",10,"A"],["2024-01",15,"B"],["2024-01",8,"C"],
        ["2024-02",12,"A"],["2024-02",18,"B"],["2024-02",10,"C"],
        ["2024-03",15,"A"],["2024-03",12,"B"],["2024-03",14,"C"],
        ["2024-04",18,"A"],["2024-04",8,"B"],["2024-04",16,"C"],
        ["2024-05",14,"A"],["2024-05",20,"B"],["2024-05",12,"C"],
      ],
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/ThemeRiverChartRenderer").then(m => ({ default: m.ThemeRiverChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 triple）：主题河流：时间/数值/主题三元组长表，写回 data [[时间,值,主题]]
      { ...CHART_API_MAPPER_FIELD, mapShape: "triple" },
      // 主题河流数据去 JSON 化（2026-10-29）：存储仍是 ECharts 原生三元组 [[时间,值,主题名],...]，
      // 面板按「时间 / 数值 / 主题名」三列逐行编辑 —— 写回经 itemSerialize 还原成数组，
      // 因此渲染层与发布端一行代码都不用改，历史实例（含手写 JSON 的）零变化。
      { key: "data", label: "主题数据", type: "list-editor", group: "数据", itemLabelKey: "name", itemSummaryKeys: ["date", "value"], addItemLabel: "添加数据点",
        itemFields: [
          { key: "date", label: "时间", type: "text", help: "时间轴刻度，如 2024-01" },
          { key: "value", label: "数值", type: "number", defaultValue: 1 },
          { key: "name", label: "主题名", type: "text", help: "同名的数据点会堆成同一条河" },
        ],
        itemNormalize: (raw): Record<string, unknown>[] => {
          if (!Array.isArray(raw)) return [];
          return raw.map((r) => {
            if (Array.isArray(r)) return { date: String(r[0] ?? ""), value: Number(r[1] ?? 0), name: String(r[2] ?? "") };
            const o = (r ?? {}) as Record<string, unknown>;
            return { date: String(o.date ?? ""), value: Number(o.value ?? 0), name: String(o.name ?? "") };
          });
        },
        itemSerialize: (items) => items.map((it) => [it.date, Number(it.value) || 0, it.name]) },
      // —— 主题河流专属：时间轴类型决定刻度是等距还是真实时间间隔 ——
      { key: "singleAxisType", label: "时间轴类型", type: "select", group: "视觉样式",
        options: [{ label: "时间轴（真实间隔）", value: "time" }, { label: "类目轴（等距）", value: "category" }] },
      { key: "xAxisLabelRotate", label: "时间轴标签旋转", type: "number", min: 0, max: 90, group: "视觉样式" },
      { key: "boundaryGap", label: "两端留白", type: "toggle", group: "视觉样式" },
      // 数值标签四项（2026-10-30）：河流带上的主题名此前只有开关，颜色/字号只能写 JSON。
      // 位置由河流布局自己定 → 不给档位。
      ...chartLabelFields({ toggleLabel: "显示主题标签", colorLabel: "主题名颜色", fontSizeLabel: "主题名字号" }),
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 平行坐标图 ───
  componentRegistry.register({
    type: "echart-parallel",
    name: "平行坐标图",
    icon: "vertical_align_center",
    description: "ECharts 平行坐标图，多维数据对比分析",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 300 },
    defaultConfig: {
      theme: "dark",
      parallelAxis: [
        { dim: 0, name: "Price" }, { dim: 1, name: "Net Weight" },
        { dim: 2, name: "Amount" }, { dim: 3, name: "Score", min: 0, max: 100 },
      ],
      data: [[12.99,100,82,77],[9.99,80,77,69],[20,120,60,85],[15,110,71,72],[30,150,90,88]],
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/ParallelChartRenderer").then(m => ({ default: m.ParallelChartRenderer }))),
    events: [{ id: "click", name: "点击" }, { id: "brushSelected", name: "框选" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 dim-rows）：平行坐标：多选列各成一根轴，量程按数据自动算，写回 parallelAxis/data
      { ...CHART_API_MAPPER_FIELD, mapShape: "dim-rows" },
      // 维度定义去 JSON 化（2026-10-29）：dim 由条目顺序现算（写回时按 index 落回原生 dim 字段），
      // 用户只管「这一维叫什么、量程多少」；存储仍是 [{dim,name,min,max}] → 渲染层与发布端零改动。
      { key: "parallelAxis", label: "维度定义", type: "list-editor", group: "数据", itemLabelKey: "name", itemSummaryKeys: ["min", "max"], addItemLabel: "添加维度",
        itemFields: [
          { key: "name", label: "维度名称", type: "text" },
          { key: "min", label: "量程下限（可选）", type: "number", help: "留空 = 按这一列数据自动定" },
          { key: "max", label: "量程上限（可选）", type: "number", help: "留空 = 按这一列数据自动定" },
        ],
        help: "一条 = 一根平行的坐标轴，顺序就是从左到右的排法；留空量程则按数据自动定",
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r, i) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const out: Record<string, unknown> = { name: String(o.name ?? `维度${i + 1}`) };
            if (o.min != null && o.min !== "") out.min = Number(o.min);
            if (o.max != null && o.max !== "") out.max = Number(o.max);
            return out;
          });
        },
        itemSerialize: (items) => items.map((it, i) => {
          const out: Record<string, unknown> = { dim: i, name: String(it.name ?? `维度${i + 1}`) };
          if (it.min != null && String(it.min) !== "") out.min = Number(it.min);
          if (it.max != null && String(it.max) !== "") out.max = Number(it.max);
          return out;
        }) },
      // 多维数据去 JSON 化（2026-10-29）：列头 = 上面「维度定义」的名称（columnsFrom 动态取，
      // 改维度不用回来改列头），一条记录一行。存储仍是 [[v1,v2,…],…]，两端零改动。
      { key: "parallelData", label: "多维数据", type: "matrix-values", group: "数据",
        matrixKeys: { shape: "rows", values: "data", columnsFrom: "parallelAxis" },
        matrixLabelHeader: "记录",
        help: "一行 = 一条记录，每列对应上面同序的维度" },
      // —— 平行坐标专属：线宽/透明度/平滑决定几百条线叠在一起时还能不能分辨 ——
      { key: "lineColor", label: "线颜色", type: "color", group: "视觉样式" },
      { key: "lineWidth", label: "线宽", type: "number", min: 0, max: 10, step: 0.5, group: "视觉样式" },
      { key: "lineOpacity", label: "线透明度", type: "number", min: 0, max: 1, step: 0.05, group: "视觉样式" },
      { key: "smooth", label: "平滑曲线", type: "toggle", group: "视觉样式" },
      // 维度轴样式三项（2026-10-30 同柱状图规格）：平行坐标的轴不是直角坐标系的 xAxis/yAxis，
      // 而是 parallelAxisDefault（每根维度轴共用一套样式）→ 不吃「坐标系」组那十项，另给三项。
      // 缺省 = 原行为：三键都没写时两端都保持按主题分叉的写死色（含暗色半透明白字）。
      { key: "axisLineColor", label: "维度轴线颜色", type: "color", group: "视觉样式", help: "留空 = 按主题；作用于一根 = 作用于全部维度轴" },
      { key: "axisLabelColor", label: "刻度标签颜色", type: "color", group: "视觉样式", help: "留空 = 按主题" },
      { key: "axisNameColor", label: "维度名称颜色", type: "color", group: "视觉样式", help: "留空 = 按主题（就是轴顶上那个维度名）" },
      // 数值标签**接不了**（2026-10-30 实测结案）：parallel 系列在 ECharts 6.1 里没有 label 实现
      //（SSR 真渲染 label:{show:true} 与 {@[n]} 都打不出任何标签文字）。本图每条记录是一行多维值，
      // 即便渲染层将来支持，逐点打全部维度也只会糊成一片 —— 读数请用提示框。
      // 回归锁见 echart-label-ssr.test.ts；箱线图 / K 线图同一事实同一处置。
      ...chartCommonFields({ cartesian: false }),
    ],
  });
}
