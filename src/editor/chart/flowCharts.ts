import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartCommonFields, chartLabelFields, chartLinkFields, CHART_LINK_COLOR_MODES, CHART_LABEL_POSITIONS, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";

export function registerFlowCharts(): void {
  // ─── 桑基图 ───
  componentRegistry.register({
    type: "echart-sankey",
    name: i18n.t("editor:flowCharts.name_桑基图_120"),
    icon: "account_tree",
    description: i18n.t("editor:flowCharts.description_ECharts_桑基图_能量_物料_115"),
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
    events: [{ id: "click", name: i18n.t("editor:flowCharts.name_点击_121") }],
    actions: [{ id: "updateData", name: i18n.t("editor:flowCharts.name_更新数据_122") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 node-link）：桑基图：一行一条流量（起点/终点/流量），节点自动去重后写回 nodes/links
      { ...CHART_API_MAPPER_FIELD, mapShape: "node-link" },
      // 节点/链接去 JSON 化（2026-10-29 按柱状图规格）：存储仍是 [{name}] / [{source,target,value}]
      // 对象数组 → 渲染层与发布端零改动、老实例零变化，只是把「手写 JSON」换成逐条可视化编辑。
      { key: "nodes", label: i18n.t("editor:flowCharts.label_节点_1"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_76"), itemLabelKey: "name", addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加节点_1"),
        itemFields: [
          { key: "name", label: i18n.t("editor:flowCharts.label_节点名_2"), type: "text" },
          { key: "value", label: i18n.t("editor:flowCharts.label_节点数值_可选_3"), type: "number", help: i18n.t("editor:flowCharts.help_留空_由流入_流出量自动求和_140") },
        ], help: i18n.t("editor:flowCharts.help_节点之间的流量在下方_链接_里逐条填_141") },
      { key: "links", label: i18n.t("editor:flowCharts.label_链接_4"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_77"), itemLabelKey: "source", itemSummaryKeys: ["target", "value"], addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加链接_2"),
        itemFields: [
          { key: "source", label: i18n.t("editor:flowCharts.label_起点节点_5"), type: "text" },
          { key: "target", label: i18n.t("editor:flowCharts.label_终点节点_6"), type: "text" },
          { key: "value", label: i18n.t("editor:flowCharts.label_流量_决定流带粗细_7"), type: "number", defaultValue: 1 },
        ], help: i18n.t("editor:flowCharts.help_起点_终点必须与上方节点名逐字一致_142") },
      // —— 桑基图专属：节点宽度/间隙/连线曲率决定「流量读不读得准」 ——
      { key: "orient", label: i18n.t("editor:flowCharts.label_方向_8"), type: "select", options: [{ label: i18n.t("editor:flowCharts.label_水平_9"), value: "horizontal" }, { label: i18n.t("editor:flowCharts.label_垂直_10"), value: "vertical" }], group: i18n.t("editor:flowCharts.group_视觉样式_78") },
      { key: "nodeWidth", label: i18n.t("editor:flowCharts.label_节点宽度_11"), type: "number", min: 1, max: 60, group: i18n.t("editor:flowCharts.group_视觉样式_79"), help: i18n.t("editor:flowCharts.help_留空_ECharts_默认_20_143") },
      { key: "nodeGap", label: i18n.t("editor:flowCharts.label_节点间隙_12"), type: "number", min: 0, max: 60, group: i18n.t("editor:flowCharts.group_视觉样式_80"), help: i18n.t("editor:flowCharts.help_留空_ECharts_默认_8_144") },
      { key: "nodeAlign", label: i18n.t("editor:flowCharts.label_节点对齐_13"), type: "select", group: i18n.t("editor:flowCharts.group_视觉样式_81"),
        options: [{ label: i18n.t("editor:flowCharts.label_两端对齐_14"), value: "justify" }, { label: i18n.t("editor:flowCharts.label_靠左_15"), value: "left" }, { label: i18n.t("editor:flowCharts.label_靠右_16"), value: "right" }, { label: i18n.t("editor:flowCharts.label_内侧_17"), value: "inner" }] },
      { key: "layoutIterations", label: i18n.t("editor:flowCharts.label_布局迭代次数_18"), type: "number", min: 0, max: 200, group: i18n.t("editor:flowCharts.group_视觉样式_82"), help: i18n.t("editor:flowCharts.help_0_按录入顺序_越大排布越省交叉_145") },
      { key: "lineCurveness", label: i18n.t("editor:flowCharts.label_连线曲率_19"), type: "number", min: 0, max: 1, step: 0.1, group: i18n.t("editor:flowCharts.group_视觉样式_83") },
      // 连线配色三项（2026-10-30 按柱状图「视觉样式组齐全」补齐）：此前流带颜色与透明度整个写死
      // （渐变 + 暗 0.4 / 亮 0.3），深色大屏上想把流带压暗一档只能去写「自定义配置」。
      // 不给「连线粗细」：桑基的流带宽度就是流量本身（由 links.value 决定），给了就是和数据抢方向盘。
      ...chartLinkFields({ modes: CHART_LINK_COLOR_MODES.sankey, modeKey: "linkColorMode", modeLabel: i18n.t("editor:flowCharts.modeLabel_1"), opacity: true }),
      // 数值标签四项（2026-10-30）：原面板只有颜色一项，开关与字号都只能写 JSON；
      // 位置只给桑基真正存在的左/右两档。键名 labelColor 不变 → 老实例零变化。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.sankey, defaultOn: true,
        toggleLabel: i18n.t("editor:flowCharts.toggleLabel_2"), colorLabel: i18n.t("editor:flowCharts.colorLabel_3"), fontSizeLabel: i18n.t("editor:flowCharts.fontSizeLabel_4") }),
      { key: "draggable", label: i18n.t("editor:flowCharts.label_可拖拽节点_20"), type: "toggle", group: i18n.t("editor:flowCharts.group_交互_84") },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 关系图 ───
  componentRegistry.register({
    type: "echart-graph",
    name: i18n.t("editor:flowCharts.name_关系图_123"),
    icon: "hub",
    description: i18n.t("editor:flowCharts.description_ECharts_关系图_节点与边的网_116"),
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
      categories: [{ name: i18n.t("editor:flowCharts.name_核心_124") },{ name: i18n.t("editor:flowCharts.name_一级_125") },{ name: i18n.t("editor:flowCharts.name_二级_126") }],
      layout: "force",
      roam: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/GraphChartRenderer").then(m => ({ default: m.GraphChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:flowCharts.name_点击_127") }],
    actions: [{ id: "updateData", name: i18n.t("editor:flowCharts.name_更新数据_128") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 node-graph）：关系图：连线 + 可选节点清单（大小/分类），写回 nodes/links/categories
      { ...CHART_API_MAPPER_FIELD, mapShape: "node-graph" },
      // 节点/边/分类去 JSON 化（2026-10-29）：存储结构不变（对象数组），只换编辑 UI。
      { key: "nodes", label: i18n.t("editor:flowCharts.label_节点_21"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_85"), itemLabelKey: "name", itemSummaryKeys: ["symbolSize", "category"], addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加节点_3"),
        itemFields: [
          { key: "name", label: i18n.t("editor:flowCharts.label_节点名_22"), type: "text" },
          { key: "symbolSize", label: i18n.t("editor:flowCharts.label_节点大小_23"), type: "number", defaultValue: 30 },
          { key: "category", label: i18n.t("editor:flowCharts.label_所属分类下标_24"), type: "number", help: i18n.t("editor:flowCharts.help_从_0_起_指向下方_分类_里的第几_146") },
        ] },
      { key: "links", label: i18n.t("editor:flowCharts.label_边_25"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_86"), itemLabelKey: "source", itemSummaryKeys: ["target", "value"], addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加边_4"),
        itemFields: [
          { key: "source", label: i18n.t("editor:flowCharts.label_起点节点名_26"), type: "text" },
          { key: "target", label: i18n.t("editor:flowCharts.label_终点节点名_27"), type: "text" },
          { key: "value", label: i18n.t("editor:flowCharts.label_权重_可选_28"), type: "number", help: i18n.t("editor:flowCharts.help_留空_等宽_力导向可据此调连线松紧_147") },
        ], help: i18n.t("editor:flowCharts.help_起点_终点写的是节点名_须与上方节点_148") },
      { key: "categories", label: i18n.t("editor:flowCharts.label_分类_29"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_87"), itemLabelKey: "name", addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加分类_5"),
        itemFields: [{ key: "name", label: i18n.t("editor:flowCharts.label_分类名_30"), type: "text" }],
        help: i18n.t("editor:flowCharts.help_图例项来自这里_节点的_所属分类下标_149") },
      // —— 关系图专属：力导向三参数（斥力/边长/引力）就是「团得紧不紧」的旋钮，仅力导向布局生效 ——
      { key: "layout", label: i18n.t("editor:flowCharts.label_布局_31"), type: "select", options: [{ label: i18n.t("editor:flowCharts.label_力导向_32"), value: "force" }, { label: i18n.t("editor:flowCharts.label_环形_33"), value: "circular" }, { label: i18n.t("editor:flowCharts.label_无_按坐标_34"), value: "none" }], group: i18n.t("editor:flowCharts.group_视觉样式_88") },
      { key: "forceRepulsion", label: i18n.t("editor:flowCharts.label_节点斥力_35"), type: "number", min: 1, max: 1000, group: i18n.t("editor:flowCharts.group_视觉样式_89"), hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "forceEdgeLength", label: i18n.t("editor:flowCharts.label_连线理想长度_36"), type: "number", min: 1, max: 600, group: i18n.t("editor:flowCharts.group_视觉样式_90"), hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "forceGravity", label: i18n.t("editor:flowCharts.label_向心力_37"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:flowCharts.group_视觉样式_91"), hidden: (c) => (c.layout ?? "force") !== "force" },
      { key: "lineCurveness", label: i18n.t("editor:flowCharts.label_连线曲率_38"), type: "number", min: 0, max: 1, step: 0.1, group: i18n.t("editor:flowCharts.group_视觉样式_92") },
      // 连线配色四项（2026-10-30 同柱状图规格）：此前连线固定「取起点节点色」，宽度与透明度不可调。
      // 档位只给 ECharts 关系图真认的 source/target（桑基的 gradient 档本图没有 → 不给假选项）。
      // 不给「节点颜色」：本图节点色由「分类」下标查色板决定（图例色与之同源），给一个全局色会把
      // 分类配色与图例拆成两套 = 面板承诺了、画面只改一半。
      ...chartLinkFields({ modes: CHART_LINK_COLOR_MODES.graph, modeKey: "edgeColorMode", modeLabel: i18n.t("editor:flowCharts.modeLabel_5"), width: true, opacity: true }),
      // 数值标签四项（2026-10-30）：原面板有显隐 + 位置、颜色和字号只能写 JSON。
      // 位置沿用节点四向 + 点内（比原四档多一个「下」，ECharts 节点标签本就支持）。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        toggleLabel: i18n.t("editor:flowCharts.toggleLabel_6"), colorLabel: i18n.t("editor:flowCharts.colorLabel_7"), fontSizeLabel: i18n.t("editor:flowCharts.fontSizeLabel_8") }),
      { key: "roam", label: i18n.t("editor:flowCharts.label_可漫游_缩放平移_39"), type: "toggle", group: i18n.t("editor:flowCharts.group_交互_93") },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 树图 ───
  componentRegistry.register({
    type: "echart-tree",
    name: i18n.t("editor:flowCharts.name_树图_129"),
    icon: "device_hub",
    description: i18n.t("editor:flowCharts.description_ECharts_树图_层级结构可视化_117"),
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
      data: { name: i18n.t("editor:flowCharts.name_根_130"), children: [{ name: "A", children: [{ name: "A1" },{ name: "A2" }] },{ name: "B", children: [{ name: "B1" },{ name: "B2" }] }] },
      orient: "LR",
      edgeShape: "curve",
      expandAndCollapse: true,
      initialTreeDepth: 2,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致；同桑基图说明）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/TreeChartRenderer").then(m => ({ default: m.TreeChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:flowCharts.name_点击_131") }],
    actions: [{ id: "updateData", name: i18n.t("editor:flowCharts.name_更新数据_132") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 hierarchy）：树图：扁平行 + 父节点列自动拼层级，写回 data（单根也是数组，两端同形）
      { ...CHART_API_MAPPER_FIELD, mapShape: "hierarchy" },
      // 层级数据去 JSON 化（2026-10-29）：tree-editor 逐节点编辑。与其它两图不同，本图表的
      // data 存的是**单个根对象**（两端都按「对象 → [对象]」消费）→ singleRoot 负责读写互转，
      // 存储形态一字不变；老配置写成数组（多根）时仍按数组写回，不会吃掉用户的其它根。
      { key: "data", label: i18n.t("editor:flowCharts.label_层级结构_40"), type: "tree-editor", group: i18n.t("editor:flowCharts.group_数据_94"),
        treeConfig: {
          labelKey: "name", childrenKey: "children", emitParsed: true, singleRoot: true,
          addRootLabel: i18n.t("editor:flowCharts.addRootLabel_9"), addChildLabel: i18n.t("editor:flowCharts.addChildLabel_10"),
          nodeFields: [{ key: "value", label: i18n.t("editor:flowCharts.label_数值_可选_41"), type: "number", help: i18n.t("editor:flowCharts.help_留空_节点只表示层级_不参与尺寸计算_150") }],
        },
        help: i18n.t("editor:flowCharts.help_本图只有一个根节点_从它往下加子节点_151") },
      // —— 树图专属：展开深度 + 分叉点 + 方向是「层级看不读得清」的关键 ——
      { key: "orient", label: i18n.t("editor:flowCharts.label_方向_42"), type: "select", options: [{ label: i18n.t("editor:flowCharts.label_从左到右_43"), value: "LR" }, { label: i18n.t("editor:flowCharts.label_从右到左_44"), value: "RL" }, { label: i18n.t("editor:flowCharts.label_从上到下_45"), value: "TB" }, { label: i18n.t("editor:flowCharts.label_从下到上_46"), value: "BT" }], group: i18n.t("editor:flowCharts.group_视觉样式_95") },
      { key: "edgeShape", label: i18n.t("editor:flowCharts.label_边形状_47"), type: "select", options: [{ label: i18n.t("editor:flowCharts.label_曲线_48"), value: "curve" }, { label: i18n.t("editor:flowCharts.label_折线_49"), value: "polyline" }], group: i18n.t("editor:flowCharts.group_视觉样式_96") },
      { key: "edgeForkPosition", label: i18n.t("editor:flowCharts.label_折线分叉位置_50"), type: "text", group: i18n.t("editor:flowCharts.group_视觉样式_97"), placeholder: "63%", hidden: (c) => (c.edgeShape ?? "curve") !== "polyline" },
      { key: "symbolSize", label: i18n.t("editor:flowCharts.label_节点大小_51"), type: "number", min: 0, max: 40, group: i18n.t("editor:flowCharts.group_视觉样式_98") },
      // 连线与节点配色（2026-10-30 同柱状图规格）：枝干此前固定「暗色半透青 / 亮色灰」+ 1.5px×缩放，
      // 节点固定主题主色 —— 浅色背景的报表页里枝干几乎看不见，却没有任何入口能改。
      // 弯曲度只在「曲线」边形状下真的生效（折线档 ECharts 不吃 curveness）→ 按 edgeShape 收起。
      ...chartLinkFields({
        width: true, curveness: true, nodeColor: true,
        colorLabel: i18n.t("editor:flowCharts.colorLabel_11"), colorHelp: i18n.t("editor:flowCharts.colorHelp_12"),
        nodeColorHelp: i18n.t("editor:flowCharts.nodeColorHelp_13"),
        curvenessHidden: (c) => (c.edgeShape ?? "curve") !== "curve",
      }),
      // 数值标签（2026-10-30）：**不给位置档位** —— 树图节点标签的落点由生长方向（orient）决定，
      // 让用户手动改 position 会把叶子标签怼到连线里 = 假控件。这里给显隐 + 颜色 + 字号，
      // 且同时作用于叶子层（leaves.label），改一处全树一致。
      ...chartLabelFields({ defaultOn: true, toggleLabel: i18n.t("editor:flowCharts.toggleLabel_14"), colorLabel: i18n.t("editor:flowCharts.colorLabel_15"), fontSizeLabel: i18n.t("editor:flowCharts.fontSizeLabel_16") }),
      { key: "expandAndCollapse", label: i18n.t("editor:flowCharts.label_可折叠_52"), type: "toggle", group: i18n.t("editor:flowCharts.group_交互_99") },
      { key: "initialTreeDepth", label: i18n.t("editor:flowCharts.label_初始展开深度_53"), type: "number", min: -1, group: i18n.t("editor:flowCharts.group_交互_100"), help: i18n.t("editor:flowCharts.help_1_全部展开_152") },
      { key: "roam", label: i18n.t("editor:flowCharts.label_可漫游_缩放平移_54"), type: "toggle", group: i18n.t("editor:flowCharts.group_交互_101") },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 主题河流图 ───
  componentRegistry.register({
    type: "echart-themeriver",
    name: i18n.t("editor:flowCharts.name_主题河流图_133"),
    icon: "waves",
    description: i18n.t("editor:flowCharts.description_ECharts_主题河流图_时序多主_118"),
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
    events: [{ id: "click", name: i18n.t("editor:flowCharts.name_点击_134") }],
    actions: [{ id: "updateData", name: i18n.t("editor:flowCharts.name_更新数据_135") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 triple）：主题河流：时间/数值/主题三元组长表，写回 data [[时间,值,主题]]
      { ...CHART_API_MAPPER_FIELD, mapShape: "triple" },
      // 主题河流数据去 JSON 化（2026-10-29）：存储仍是 ECharts 原生三元组 [[时间,值,主题名],...]，
      // 面板按「时间 / 数值 / 主题名」三列逐行编辑 —— 写回经 itemSerialize 还原成数组，
      // 因此渲染层与发布端一行代码都不用改，历史实例（含手写 JSON 的）零变化。
      { key: "data", label: i18n.t("editor:flowCharts.label_主题数据_55"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_102"), itemLabelKey: "name", itemSummaryKeys: ["date", "value"], addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加数据点_6"),
        itemFields: [
          { key: "date", label: i18n.t("editor:flowCharts.label_时间_56"), type: "text", help: i18n.t("editor:flowCharts.help_时间轴刻度_如_2024_01_153") },
          { key: "value", label: i18n.t("editor:flowCharts.label_数值_57"), type: "number", defaultValue: 1 },
          { key: "name", label: i18n.t("editor:flowCharts.label_主题名_58"), type: "text", help: i18n.t("editor:flowCharts.help_同名的数据点会堆成同一条河_154") },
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
      { key: "singleAxisType", label: i18n.t("editor:flowCharts.label_时间轴类型_59"), type: "select", group: i18n.t("editor:flowCharts.group_视觉样式_103"),
        options: [{ label: i18n.t("editor:flowCharts.label_时间轴_真实间隔_60"), value: "time" }, { label: i18n.t("editor:flowCharts.label_类目轴_等距_61"), value: "category" }] },
      { key: "xAxisLabelRotate", label: i18n.t("editor:flowCharts.label_时间轴标签旋转_62"), type: "number", min: 0, max: 90, group: i18n.t("editor:flowCharts.group_视觉样式_104") },
      { key: "boundaryGap", label: i18n.t("editor:flowCharts.label_两端留白_63"), type: "toggle", group: i18n.t("editor:flowCharts.group_视觉样式_105") },
      // 数值标签四项（2026-10-30）：河流带上的主题名此前只有开关，颜色/字号只能写 JSON。
      // 位置由河流布局自己定 → 不给档位。
      ...chartLabelFields({ toggleLabel: i18n.t("editor:flowCharts.toggleLabel_17"), colorLabel: i18n.t("editor:flowCharts.colorLabel_18"), fontSizeLabel: i18n.t("editor:flowCharts.fontSizeLabel_19") }),
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 平行坐标图 ───
  componentRegistry.register({
    type: "echart-parallel",
    name: i18n.t("editor:flowCharts.name_平行坐标图_136"),
    icon: "vertical_align_center",
    description: i18n.t("editor:flowCharts.description_ECharts_平行坐标图_多维数据_119"),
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
    events: [{ id: "click", name: i18n.t("editor:flowCharts.name_点击_137") }, { id: "brushSelected", name: i18n.t("editor:flowCharts.name_框选_138") }],
    actions: [{ id: "updateData", name: i18n.t("editor:flowCharts.name_更新数据_139") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 dim-rows）：平行坐标：多选列各成一根轴，量程按数据自动算，写回 parallelAxis/data
      { ...CHART_API_MAPPER_FIELD, mapShape: "dim-rows" },
      // 维度定义去 JSON 化（2026-10-29）：dim 由条目顺序现算（写回时按 index 落回原生 dim 字段），
      // 用户只管「这一维叫什么、量程多少」；存储仍是 [{dim,name,min,max}] → 渲染层与发布端零改动。
      { key: "parallelAxis", label: i18n.t("editor:flowCharts.label_维度定义_64"), type: "list-editor", group: i18n.t("editor:flowCharts.group_数据_106"), itemLabelKey: "name", itemSummaryKeys: ["min", "max"], addItemLabel: i18n.t("editor:flowCharts.addItemLabel_添加维度_7"),
        itemFields: [
          { key: "name", label: i18n.t("editor:flowCharts.label_维度名称_65"), type: "text" },
          { key: "min", label: i18n.t("editor:flowCharts.label_量程下限_可选_66"), type: "number", help: i18n.t("editor:flowCharts.help_留空_按这一列数据自动定_155") },
          { key: "max", label: i18n.t("editor:flowCharts.label_量程上限_可选_67"), type: "number", help: i18n.t("editor:flowCharts.help_留空_按这一列数据自动定_156") },
        ],
        help: i18n.t("editor:flowCharts.help_一条_一根平行的坐标轴_顺序就是从左_157"),
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r, i) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const out: Record<string, unknown> = { name: String(o.name ?? i18n.t(`editor:flowCharts.t_20`, { p0: i + 1 })) };
            if (o.min != null && o.min !== "") out.min = Number(o.min);
            if (o.max != null && o.max !== "") out.max = Number(o.max);
            return out;
          });
        },
        itemSerialize: (items) => items.map((it, i) => {
          const out: Record<string, unknown> = { dim: i, name: String(it.name ?? i18n.t(`editor:flowCharts.t_21`, { p0: i + 1 })) };
          if (it.min != null && String(it.min) !== "") out.min = Number(it.min);
          if (it.max != null && String(it.max) !== "") out.max = Number(it.max);
          return out;
        }) },
      // 多维数据去 JSON 化（2026-10-29）：列头 = 上面「维度定义」的名称（columnsFrom 动态取，
      // 改维度不用回来改列头），一条记录一行。存储仍是 [[v1,v2,…],…]，两端零改动。
      { key: "parallelData", label: i18n.t("editor:flowCharts.label_多维数据_68"), type: "matrix-values", group: i18n.t("editor:flowCharts.group_数据_107"),
        matrixKeys: { shape: "rows", values: "data", columnsFrom: "parallelAxis" },
        matrixLabelHeader: i18n.t("editor:flowCharts.matrixLabelHeader_记录_8"),
        help: i18n.t("editor:flowCharts.help_一行_一条记录_每列对应上面同序的维_158") },
      // —— 平行坐标专属：线宽/透明度/平滑决定几百条线叠在一起时还能不能分辨 ——
      { key: "lineColor", label: i18n.t("editor:flowCharts.label_线颜色_69"), type: "color", group: i18n.t("editor:flowCharts.group_视觉样式_108") },
      { key: "lineWidth", label: i18n.t("editor:flowCharts.label_线宽_70"), type: "number", min: 0, max: 10, step: 0.5, group: i18n.t("editor:flowCharts.group_视觉样式_109") },
      { key: "lineOpacity", label: i18n.t("editor:flowCharts.label_线透明度_71"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:flowCharts.group_视觉样式_110") },
      { key: "smooth", label: i18n.t("editor:flowCharts.label_平滑曲线_72"), type: "toggle", group: i18n.t("editor:flowCharts.group_视觉样式_111") },
      // 维度轴样式三项（2026-10-30 同柱状图规格）：平行坐标的轴不是直角坐标系的 xAxis/yAxis，
      // 而是 parallelAxisDefault（每根维度轴共用一套样式）→ 不吃「坐标系」组那十项，另给三项。
      // 缺省 = 原行为：三键都没写时两端都保持按主题分叉的写死色（含暗色半透明白字）。
      { key: "axisLineColor", label: i18n.t("editor:flowCharts.label_维度轴线颜色_73"), type: "color", group: i18n.t("editor:flowCharts.group_视觉样式_112"), help: i18n.t("editor:flowCharts.help_留空_按主题_作用于一根_作用于全部_159") },
      { key: "axisLabelColor", label: i18n.t("editor:flowCharts.label_刻度标签颜色_74"), type: "color", group: i18n.t("editor:flowCharts.group_视觉样式_113"), help: i18n.t("editor:flowCharts.help_留空_按主题_160") },
      { key: "axisNameColor", label: i18n.t("editor:flowCharts.label_维度名称颜色_75"), type: "color", group: i18n.t("editor:flowCharts.group_视觉样式_114"), help: i18n.t("editor:flowCharts.help_留空_按主题_就是轴顶上那个维度名_161") },
      // 数值标签**接不了**（2026-10-30 实测结案）：parallel 系列在 ECharts 6.1 里没有 label 实现
      //（SSR 真渲染 label:{show:true} 与 {@[n]} 都打不出任何标签文字）。本图每条记录是一行多维值，
      // 即便渲染层将来支持，逐点打全部维度也只会糊成一片 —— 读数请用提示框。
      // 回归锁见 echart-label-ssr.test.ts；箱线图 / K 线图同一事实同一处置。
      ...chartCommonFields({ cartesian: false }),
    ],
  });
}
