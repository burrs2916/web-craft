import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartAxisFields, chartCommonFields, chartLabelFields, CHART_LABEL_POSITIONS, CHART_LABEL_CONTENTS, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";

export function registerGeoCharts(): void {
  // ─── 地图 ───
  componentRegistry.register({
    type: "echart-map",
    name: "地图",
    icon: "public",
    description: "ECharts 地图，区域数据可视化",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 400 },
    defaultConfig: {
      theme: "dark",
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）：
      // 两端都是「显式 false 才关」，默认值写清 = 新实例所见即所得。
      ...CHART_COMMON_DEFAULTS,
      categories: ["北京", "上海", "广东", "四川", "浙江"],
      values: [200, 180, 150, 120, 100],
      roam: true,
      visualMapMin: 0,
      visualMapMax: 200,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/MapChartRenderer").then(m => ({ default: m.MapChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（柱状图同款）：地图的区域数据 = 名称-数值对，applyChartMapping 产出直接进
      // categories/values（渲染层合成 {name,value}，与饼图同门控）。老实例无此键零变化。
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：区域名 + 数值 成对可视化编辑（name 必须与地图区域名一致，否则该区域不着色）───
      { key: "mapData", label: "区域数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: "区域名", valuesLabel: "数值", help: "区域名须与地图行政区划名一致（如「北京」），否则该区域不着色" },
      { key: "mapName", label: "地图名", type: "text", group: "数据", placeholder: "china / 100000", help: "china 走 DataV 边界 GeoJSON，也可直接填行政区划代码" },
      // —— 地图专属：色阶尺 + 区域底色是「哪里高哪里低」的唯一读数依据 ——
      { key: "visualMapMin", label: "色阶最小值", type: "number", group: "视觉样式" },
      { key: "visualMapMax", label: "色阶最大值", type: "number", group: "视觉样式" },
      { key: "visualMapShow", label: "显示色阶尺", type: "toggle", group: "视觉样式" },
      { key: "visualMapColors", label: "色阶色带", type: "text", group: "视觉样式", placeholder: "#50a3ba,#eac736,#d94e5d", hidden: (c) => c.visualMapShow === false, help: "逗号分隔，从低值到高值" },
      { key: "visualMapCalculable", label: "色阶尺可拖选", type: "toggle", group: "视觉样式", hidden: (c) => c.visualMapShow === false },
      { key: "areaColor", label: "区域底色", type: "color", group: "视觉样式" },
      { key: "areaBorderColor", label: "区域描边色", type: "color", group: "视觉样式" },
      { key: "emphasisColor", label: "悬停高亮色", type: "color", group: "视觉样式" },
      // 数值标签（2026-10-30）：区域名此前只有开关，深色底上想把字调浅一档只能写 JSON。
      // 不给位置档位（区域标签由 ECharts 按几何中心落点）。键名 showLabel 不变 → 老实例零变化。
      // 标签内容档（同日第二批）：地图数据项 = {name,value}，ECharts 出厂缺省打区域名（SSR 实测）→
      // 第一档沿用区域名 = 原画面；「区域数值 / 区域名 + 数值」是把色阶读数直接写到位图上的常见需求。
      ...chartLabelFields({ toggleLabel: "常显区域标签", contentLabel: "区域标签内容",
        contents: CHART_LABEL_CONTENTS.mapRegion,
        colorLabel: "标签颜色", fontSizeLabel: "标签字号" }),
      { key: "roam", label: "可漫游（缩放平移）", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 线图(航线) ───
  componentRegistry.register({
    type: "echart-lines",
    name: "线图",
    icon: "timeline",
    description: "ECharts 线图/航线图，地理轨迹与流动效果",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 400 },
    defaultConfig: {
      theme: "dark",
      mapName: "china",
      linesData: [{ coords: [[116.46,39.92],[121.48,31.22]] },{ coords: [[116.46,39.92],[104.06,30.67]] },{ coords: [[121.48,31.22],[113.23,23.16]] }],
      pointsData: [{ name: "北京", value: [116.46,39.92] },{ name: "上海", value: [121.48,31.22] },{ name: "成都", value: [104.06,30.67] },{ name: "广州", value: [113.23,23.16] }],
      effectShow: true,
      // 节点名出厂就是显示的（两端都是「显式 false 才关」）→ 面板开关必须预置为开，
      // 否则「开关显示关、画布却有名字」= 状态撒谎。老实例没这个键，走原兜底 = 显示，零变化。
      showPointLabel: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LinesChartRenderer").then(m => ({ default: m.LinesChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 geo-flow）：航线图：地点(名称/经纬度)与航线(起点/终点名)可来自两个数组，写回 pointsData/linesData
      { ...CHART_API_MAPPER_FIELD, mapShape: "geo-flow" },
      { key: "mapName", label: "地图名", type: "text", group: "数据", placeholder: "china" },
      // 节点/航线去 JSON 化（2026-10-29 按柱状图规格）：写回仍走 ECharts 原生形态
      //（{name,value:[经度,纬度]} / {coords:[[起点],[终点]]}）→ 渲染层与发布端零改动、
      // 历史实例零迁移。经纬度默认值 = 北京/上海实坐标，新增一条立刻能在画布上看得到线
      //（预填 0,0 会落在非洲外海，用户加了却什么都没看见）。
      { key: "pointsData", label: "节点数据", type: "list-editor", group: "数据", itemLabelKey: "name", itemSummaryKeys: ["lng", "lat"], addItemLabel: "添加节点",
        itemFields: [
          { key: "name", label: "节点名", type: "text" },
          { key: "lng", label: "经度", type: "number", defaultValue: 116.46 },
          { key: "lat", label: "纬度", type: "number", defaultValue: 39.92 },
        ],
        help: "节点是航线的落点，也是图上那些带名字的圆点",
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const v = Array.isArray(o.value) ? (o.value as unknown[]) : [];
            return { name: String(o.name ?? ""), lng: Number(v[0] ?? 0) || 0, lat: Number(v[1] ?? 0) || 0 };
          });
        },
        itemSerialize: (items) => items.map((it) => ({ name: String(it.name ?? ""), value: [Number(it.lng) || 0, Number(it.lat) || 0] })) },
      { key: "linesData", label: "航线", type: "list-editor", group: "数据", itemLabelKey: "name", itemSummaryKeys: ["fromLng", "toLng"], addItemLabel: "添加航线",
        itemFields: [
          { key: "name", label: "这条航线叫什么（提示框里显示）", type: "text" },
          { key: "fromLng", label: "起点经度", type: "number", defaultValue: 116.46, group: "起点" },
          { key: "fromLat", label: "起点纬度", type: "number", defaultValue: 39.92, group: "起点" },
          { key: "toLng", label: "终点经度", type: "number", defaultValue: 121.48, group: "终点" },
          { key: "toLat", label: "终点纬度", type: "number", defaultValue: 31.22, group: "终点" },
        ],
        help: "起终点经纬度决定这条线画在哪；两端对上「节点数据」里的坐标才会落在圆点上",
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r, i) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const cs = Array.isArray(o.coords) ? (o.coords as unknown[]) : [];
            const a = Array.isArray(cs[0]) ? (cs[0] as unknown[]) : [];
            const b = Array.isArray(cs[1]) ? (cs[1] as unknown[]) : [];
            return {
              name: String(o.name ?? `航线${i + 1}`),
              fromLng: Number(a[0] ?? 0) || 0, fromLat: Number(a[1] ?? 0) || 0,
              toLng: Number(b[0] ?? 0) || 0, toLat: Number(b[1] ?? 0) || 0,
            };
          });
        },
        // 写回仍是 ECharts 原生 {name, coords}：name 是系列数据项的原生字段（提示框直接用它），
        // 非本仓库注入的私有键不做处理，渲染层与发布端无需任何适配。
        itemSerialize: (items) => items.map((it) => ({
          name: String(it.name ?? ""),
          coords: [[Number(it.fromLng) || 0, Number(it.fromLat) || 0], [Number(it.toLng) || 0, Number(it.toLat) || 0]],
        })) },
      // —— 航线图专属：流动动画与线宽/曲率决定「流向看不看得出来」 ——
      { key: "effectShow", label: "流动效果", type: "toggle", group: "视觉样式" },
      { key: "effectPeriod", label: "流动周期(秒)", type: "number", min: 1, max: 20, group: "视觉样式", hidden: (c) => c.effectShow === false },
      { key: "effectTrail", label: "拖尾长度", type: "number", min: 0, max: 1, step: 0.1, group: "视觉样式", hidden: (c) => c.effectShow === false },
      { key: "effectSymbol", label: "流动图形", type: "select", group: "视觉样式", hidden: (c) => c.effectShow === false,
        options: [{ label: "箭头", value: "arrow" }, { label: "圆点", value: "circle" }, { label: "矩形", value: "rect" }, { label: "三角", value: "triangle" }] },
      { key: "lineColor", label: "航线颜色", type: "color", group: "视觉样式", help: "留空 = 主题主色；端点没单独选色时也用它" },
      { key: "lineWidth", label: "线宽", type: "number", min: 0, max: 10, step: 0.5, group: "视觉样式" },
      { key: "lineCurveness", label: "线曲率", type: "number", min: 0, max: 1, step: 0.1, group: "视觉样式" },
      { key: "lineOpacity", label: "航线透明度", type: "number", min: 0, max: 1, step: 0.05, group: "视觉样式", help: "留空 = 按主题（暗 0.6 / 亮 0.5）" },
      { key: "pointSymbolSize", label: "节点大小", type: "number", min: 1, max: 40, group: "视觉样式" },
      // 端点形状与颜色（2026-10-30 按柱状图「视觉样式组齐全」补齐）：此前端点固定圆点 + 与航线同色，
      // 想把枢纽城市标成菱形/图钉只能去写「自定义配置」。形状档位取 ECharts scatter 原生符号集合。
      { key: "pointColor", label: "节点颜色", type: "color", group: "视觉样式", help: "留空 = 用上面「航线颜色」同一个色" },
      { key: "pointSymbol", label: "节点形状", type: "select", group: "视觉样式",
        options: [{ label: "圆点", value: "circle" }, { label: "方形", value: "rect" }, { label: "圆角方", value: "roundRect" }, { label: "三角", value: "triangle" }, { label: "菱形", value: "diamond" }, { label: "大头针", value: "pin" }] },
      // 底图配色三项（2026-10-30）：本图的地图底子是 geo 组件，此前区域色/边界色/高亮色全部写死。
      // 键名沿用地图（echart-map）已定稿的三个键 —— 同一能力在家族里只有一个名字。
      { key: "areaColor", label: "底图区域色", type: "color", group: "视觉样式", help: "留空 = 按主题（暗色半透青 / 亮色浅灰）" },
      { key: "areaBorderColor", label: "底图边界色", type: "color", group: "视觉样式", help: "留空 = 按主题" },
      { key: "emphasisColor", label: "底图高亮色", type: "color", group: "视觉样式", help: "鼠标移到省份上时的填充色；留空 = 出厂观感" },
      // 节点标签四件套（2026-10-30 按柱状图规格补齐，与涟漪散点/主题河流同批口径）：此前只有开关，
      // 位置/颜色/字号在编辑区 LinesChartRenderer 与发布端 lines 分支都写死（right / 主题字色 / 缩放字号）。
      // 开关沿用历史键名 showPointLabel（两端「显式 false 才关」，老实例零变化）；子项键名沿用家族
      // 标准 labelPosition/labelColor/labelFontSize，两端由共享 applySeriesLabel 消费 —— 本图数据项
      // 只有名称可标（节点 = {name,value:[经,纬]}），刻意不给「标签内容」档，与散点「不给假控件」同一判据。
      { key: "showPointLabel", label: "显示节点名", type: "toggle", group: "视觉样式" },
      { key: "labelPosition", label: "标签位置", type: "select", group: "视觉样式", hidden: (c) => c.showPointLabel === false,
        options: [...CHART_LABEL_POSITIONS.point] },
      { key: "labelColor", label: "标签颜色", type: "color", group: "视觉样式", hidden: (c) => c.showPointLabel === false },
      { key: "labelFontSize", label: "标签字号", type: "number", min: 8, max: 40, group: "视觉样式", hidden: (c) => c.showPointLabel === false },
      { key: "roam", label: "可漫游（缩放平移）", type: "toggle", group: "交互" },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 涟漪散点图 ───
  componentRegistry.register({
    type: "echart-effectscatter",
    name: "涟漪散点图",
    icon: "bubble_chart",
    description: "ECharts 涟漪散点图，突出关键数据点",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）
      ...CHART_COMMON_DEFAULTS,
      // 2026-10-29 数据契约收敛：默认值改由「X/Y 坐标」成对编辑器承接，等价换算自历史
      // data [{name,value:[x,y,z]}]（前两位 = X/Y 对；第 3 位 z 只进提示/气泡，历史实例仍走旧键回落）。
      categories: [10, 30, 50, 70],
      values: [20, 40, 60, 30],
      symbolSize: 15,
      showEffect: true,
      rippleBrushType: "stroke",
      // 轴显隐/网格/标签默认与两端现状一致（缺省 = 原行为，写清 = 新实例所见即所得）
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
      showLabel: true,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/EffectScatterChartRenderer").then(m => ({ default: m.EffectScatterChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（散点图同款）：X→categories、Y→values，两端合成 [x,y] 点
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：X / Y 成对可视化编辑（散点图同门控；历史 data [{name,value:[x,y,z]}] 兼容回落）───
      { key: "effectScatterData", label: "散点数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: "X 坐标", valuesLabel: "Y 坐标" },
      { key: "seriesName", label: "系列名", type: "text", group: "数据", help: "图例与提示框里显示的点集名称" },
      // —— 涟漪散点专属：波纹三参数（幅度/周期/描边）就是「热点强度」的视觉语言 ——
      { key: "symbolSize", label: "点大小", type: "number", min: 5, group: "视觉样式" },
      { key: "symbolType", label: "点形状", type: "select", group: "视觉样式",
        options: [{ label: "圆形", value: "circle" }, { label: "矩形", value: "rect" }, { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" }] },
      { key: "itemColor", label: "点颜色", type: "color", group: "视觉样式" },
      { key: "showEffect", label: "涟漪效果", type: "toggle", group: "视觉样式" },
      { key: "rippleBrushType", label: "涟漪类型", type: "select", options: [{ label: "描边", value: "stroke" }, { label: "填充", value: "fill" }], group: "视觉样式", hidden: (c) => c.showEffect === false },
      { key: "rippleScale", label: "涟漪放大倍数", type: "number", min: 1, max: 10, step: 0.5, group: "视觉样式", hidden: (c) => c.showEffect === false },
      { key: "ripplePeriod", label: "涟漪周期(秒)", type: "number", min: 1, max: 20, group: "视觉样式", hidden: (c) => c.showEffect === false },
      // 数值标签四项（2026-10-30）：原面板有显隐/颜色/字号、位置两端写死 right。
      // 键名一字不变，新增 labelPosition（点位五档）→ 老实例零变化。
      // 标签内容档（同日第二批）：本图出厂就在写**点名称**（两端写死 {b}）→ 内容档第一档沿用名称，
      // 用户只开开关时画面与原来一致；想改读坐标才往下选。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        contents: CHART_LABEL_CONTENTS.namedPoint,
        toggleLabel: "显示点标签", colorLabel: "标签颜色", fontSizeLabel: "标签字号" }),
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：涟漪散点两轴都是数值轴 → dual-value，
      // 两轴各给量程与标签色（沿用散点图既有键名，两图同一能力同一键）。
      ...chartAxisFields("dual-value"),
      ...chartCommonFields({ cartesian: true }),
    ],
  });

  // ─── 象形柱图 ───
  componentRegistry.register({
    type: "echart-pictorialbar",
    name: "象形柱图",
    icon: "view_week",
    description: "ECharts 象形柱图，使用图形符号填充柱体",
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    defaultConfig: {
      theme: "dark",
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）
      ...CHART_COMMON_DEFAULTS,
      categories: ["A", "B", "C", "D", "E"],
      values: [60, 80, 45, 90, 70],
      seriesName: "数据",
      max: 100,
      symbol: "rect",
      symbolRepeat: true,
      symbolSize: [12, 6],
      // 图形宽/高两键（2026-10-29 去 JSON 化）：默认值 === 历史 symbolSize [12,6] →
      // 新实例面板直接可见可改；老实例无此两键仍读 symbolSize，画面零变化。
      symbolSizeW: 12,
      symbolSizeH: 6,
      symbolMargin: 2,
      showBackground: true,
      symbolClip: true,
      showLabel: true,
      labelPosition: "top",
      // 轴显隐/网格默认开 = 两端当前渲染现状（缺省 = 原行为）
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/PictorialBarChartRenderer").then(m => ({ default: m.PictorialBarChartRenderer }))),
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（柱状图同款）：象形柱就是「用图形填充的柱」，直接吃同一份图表契约
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：类目 + 数值 成对可视化编辑（原「分类/数值」两个 JSON 框退役，键不变零迁移）───
      { key: "pictorialData", label: "图表数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: "类目", valuesLabel: "数值" },
      { key: "seriesName", label: "系列名", type: "text", group: "数据", help: "图例与提示框里显示的柱体系列名称" },
      { key: "max", label: "满值（量程顶）", type: "number", group: "视觉样式" },
      { key: "symbol", label: "图形", type: "select", options: [{ label: "矩形", value: "rect" }, { label: "圆形", value: "circle" }, { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" }], group: "视觉样式" },
      { key: "symbolRepeat", label: "重复填充", type: "toggle", group: "视觉样式" },
      // 图形尺寸去 JSON 化（2026-10-29）：原来只能写 [12,6] 数组，普通用户写不出来。
      // 两个数字键优先，历史 symbolSize（JSON 数组）仍作回落 → 老实例零变化。
      { key: "symbolSizeW", label: "图形宽度", type: "number", min: 1, max: 100, group: "视觉样式", help: "留空 = 沿用历史「图形尺寸」或默认 12" },
      { key: "symbolSizeH", label: "图形高度", type: "number", min: 1, max: 100, group: "视觉样式", help: "留空 = 沿用历史「图形尺寸」或默认 6" },
      { key: "symbolMargin", label: "图形间隙", type: "number", min: 0, group: "视觉样式" },
      { key: "symbolClip", label: "按值裁切图形", type: "toggle", group: "视觉样式" },
      { key: "showBackground", label: "显示底槽背景条", type: "toggle", group: "视觉样式" },
      { key: "barBgColor", label: "底槽颜色", type: "color", group: "视觉样式", hidden: (c) => c.showBackground === false },
      { key: "barColor", label: "柱体颜色", type: "color", group: "视觉样式" },
      { key: "showLabel", label: "显示数值标签", type: "toggle", group: "视觉样式" },
      { key: "labelPosition", label: "标签位置", type: "select", group: "视觉样式", hidden: (c) => c.showLabel === false,
        options: [{ label: "上", value: "top" }, { label: "内", value: "inside" }, { label: "下", value: "bottom" }] },
      { key: "labelColor", label: "标签颜色", type: "color", group: "视觉样式", hidden: (c) => c.showLabel === false },
      { key: "labelFontSize", label: "标签字号", type: "number", min: 8, max: 40, group: "视觉样式", hidden: (c) => c.showLabel === false },
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：类目轴 X + 数值轴 Y，与柱状图同十个键 ───
      ...chartAxisFields("cat-value"),
      ...chartCommonFields({ cartesian: true }),
    ],
  });
}
