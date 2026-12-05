import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartAxisFields, chartCommonFields, chartLabelFields, CHART_LABEL_POSITIONS, CHART_LABEL_CONTENTS, CHART_COMMON_DEFAULTS, CHART_API_MAPPER_FIELD } from "./chartCommonFields";

export function registerGeoCharts(): void {
  // ─── 地图 ───
  componentRegistry.register({
    type: "echart-map",
    name: i18n.t("editor:geoCharts.name_地图_156"),
    icon: "public",
    description: i18n.t("editor:geoCharts.description_ECharts_地图_区域数据可视化_152"),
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
      categories: [i18n.t("editor:geoCharts.s_1"), i18n.t("editor:geoCharts.s_2"), i18n.t("editor:geoCharts.s_3"), i18n.t("editor:geoCharts.s_4"), i18n.t("editor:geoCharts.s_5")],
      values: [200, 180, 150, 120, 100],
      roam: true,
      visualMapMin: 0,
      visualMapMax: 200,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/MapChartRenderer").then(m => ({ default: m.MapChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:geoCharts.name_点击_157") }],
    actions: [{ id: "updateData", name: i18n.t("editor:geoCharts.name_更新数据_158") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（柱状图同款）：地图的区域数据 = 名称-数值对，applyChartMapping 产出直接进
      // categories/values（渲染层合成 {name,value}，与饼图同门控）。老实例无此键零变化。
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：区域名 + 数值 成对可视化编辑（name 必须与地图区域名一致，否则该区域不着色）───
      { key: "mapData", label: i18n.t("editor:geoCharts.label_区域数据_1"), type: "category-values", group: i18n.t("editor:geoCharts.group_数据_90"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: i18n.t("editor:geoCharts.labelsLabel_区域名_187"), valuesLabel: i18n.t("editor:geoCharts.valuesLabel_数值_190"), help: i18n.t("editor:geoCharts.help_区域名须与地图行政区划名一致_如_北_172") },
      { key: "mapName", label: i18n.t("editor:geoCharts.label_地图名_2"), type: "text", group: i18n.t("editor:geoCharts.group_数据_91"), placeholder: "china / 100000", help: i18n.t("editor:geoCharts.help_china_走_DataV_边界_G_173") },
      // —— 地图专属：色阶尺 + 区域底色是「哪里高哪里低」的唯一读数依据 ——
      { key: "visualMapMin", label: i18n.t("editor:geoCharts.label_色阶最小值_3"), type: "number", group: i18n.t("editor:geoCharts.group_视觉样式_92") },
      { key: "visualMapMax", label: i18n.t("editor:geoCharts.label_色阶最大值_4"), type: "number", group: i18n.t("editor:geoCharts.group_视觉样式_93") },
      { key: "visualMapShow", label: i18n.t("editor:geoCharts.label_显示色阶尺_5"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_94") },
      { key: "visualMapColors", label: i18n.t("editor:geoCharts.label_色阶色带_6"), type: "text", group: i18n.t("editor:geoCharts.group_视觉样式_95"), placeholder: "#50a3ba,#eac736,#d94e5d", hidden: (c) => c.visualMapShow === false, help: i18n.t("editor:geoCharts.help_逗号分隔_从低值到高值_174") },
      { key: "visualMapCalculable", label: i18n.t("editor:geoCharts.label_色阶尺可拖选_7"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_96"), hidden: (c) => c.visualMapShow === false },
      { key: "areaColor", label: i18n.t("editor:geoCharts.label_区域底色_8"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_97") },
      { key: "areaBorderColor", label: i18n.t("editor:geoCharts.label_区域描边色_9"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_98") },
      { key: "emphasisColor", label: i18n.t("editor:geoCharts.label_悬停高亮色_10"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_99") },
      // 数值标签（2026-10-30）：区域名此前只有开关，深色底上想把字调浅一档只能写 JSON。
      // 不给位置档位（区域标签由 ECharts 按几何中心落点）。键名 showLabel 不变 → 老实例零变化。
      // 标签内容档（同日第二批）：地图数据项 = {name,value}，ECharts 出厂缺省打区域名（SSR 实测）→
      // 第一档沿用区域名 = 原画面；「区域数值 / 区域名 + 数值」是把色阶读数直接写到位图上的常见需求。
      ...chartLabelFields({ toggleLabel: i18n.t("editor:geoCharts.toggleLabel_6"), contentLabel: i18n.t("editor:geoCharts.contentLabel_7"),
        contents: CHART_LABEL_CONTENTS.mapRegion,
        colorLabel: i18n.t("editor:geoCharts.colorLabel_8"), fontSizeLabel: i18n.t("editor:geoCharts.fontSizeLabel_9") }),
      { key: "roam", label: i18n.t("editor:geoCharts.label_可漫游_缩放平移_11"), type: "toggle", group: i18n.t("editor:geoCharts.group_交互_100") },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 线图(航线) ───
  componentRegistry.register({
    type: "echart-lines",
    name: i18n.t("editor:geoCharts.name_线图_159"),
    icon: "timeline",
    description: i18n.t("editor:geoCharts.description_ECharts_线图_航线图_地理轨_153"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 400 },
    defaultConfig: {
      theme: "dark",
      mapName: "china",
      linesData: [{ coords: [[116.46,39.92],[121.48,31.22]] },{ coords: [[116.46,39.92],[104.06,30.67]] },{ coords: [[121.48,31.22],[113.23,23.16]] }],
      pointsData: [{ name: i18n.t("editor:geoCharts.name_北京_160"), value: [116.46,39.92] },{ name: i18n.t("editor:geoCharts.name_上海_161"), value: [121.48,31.22] },{ name: i18n.t("editor:geoCharts.name_成都_162"), value: [104.06,30.67] },{ name: i18n.t("editor:geoCharts.name_广州_163"), value: [113.23,23.16] }],
      effectShow: true,
      // 节点名出厂就是显示的（两端都是「显式 false 才关」）→ 面板开关必须预置为开，
      // 否则「开关显示关、画布却有名字」= 状态撒谎。老实例没这个键，走原兜底 = 显示，零变化。
      showPointLabel: true,
      // 通用显示类开关默认全开（CHART_COMMON_DEFAULTS，与柱状图定稿口径一致）
      ...CHART_COMMON_DEFAULTS,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/LinesChartRenderer").then(m => ({ default: m.LinesChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:geoCharts.name_点击_164") }],
    actions: [{ id: "updateData", name: i18n.t("editor:geoCharts.name_更新数据_165") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（形状 geo-flow）：航线图：地点(名称/经纬度)与航线(起点/终点名)可来自两个数组，写回 pointsData/linesData
      { ...CHART_API_MAPPER_FIELD, mapShape: "geo-flow" },
      { key: "mapName", label: i18n.t("editor:geoCharts.label_地图名_12"), type: "text", group: i18n.t("editor:geoCharts.group_数据_101"), placeholder: "china" },
      // 节点/航线去 JSON 化（2026-10-29 按柱状图规格）：写回仍走 ECharts 原生形态
      //（{name,value:[经度,纬度]} / {coords:[[起点],[终点]]}）→ 渲染层与发布端零改动、
      // 历史实例零迁移。经纬度默认值 = 北京/上海实坐标，新增一条立刻能在画布上看得到线
      //（预填 0,0 会落在非洲外海，用户加了却什么都没看见）。
      { key: "pointsData", label: i18n.t("editor:geoCharts.label_节点数据_13"), type: "list-editor", group: i18n.t("editor:geoCharts.group_数据_102"), itemLabelKey: "name", itemSummaryKeys: ["lng", "lat"], addItemLabel: i18n.t("editor:geoCharts.addItemLabel_添加节点_1"),
        itemFields: [
          { key: "name", label: i18n.t("editor:geoCharts.label_节点名_14"), type: "text" },
          { key: "lng", label: i18n.t("editor:geoCharts.label_经度_15"), type: "number", defaultValue: 116.46 },
          { key: "lat", label: i18n.t("editor:geoCharts.label_纬度_16"), type: "number", defaultValue: 39.92 },
        ],
        help: i18n.t("editor:geoCharts.help_节点是航线的落点_也是图上那些带名字_175"),
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const v = Array.isArray(o.value) ? (o.value as unknown[]) : [];
            return { name: String(o.name ?? ""), lng: Number(v[0] ?? 0) || 0, lat: Number(v[1] ?? 0) || 0 };
          });
        },
        itemSerialize: (items) => items.map((it) => ({ name: String(it.name ?? ""), value: [Number(it.lng) || 0, Number(it.lat) || 0] })) },
      { key: "linesData", label: i18n.t("editor:geoCharts.label_航线_17"), type: "list-editor", group: i18n.t("editor:geoCharts.group_数据_103"), itemLabelKey: "name", itemSummaryKeys: ["fromLng", "toLng"], addItemLabel: i18n.t("editor:geoCharts.addItemLabel_添加航线_2"),
        itemFields: [
          { key: "name", label: i18n.t("editor:geoCharts.label_这条航线叫什么_提示框里显示_18"), type: "text" },
          { key: "fromLng", label: i18n.t("editor:geoCharts.label_起点经度_19"), type: "number", defaultValue: 116.46, group: i18n.t("editor:geoCharts.group_起点_104") },
          { key: "fromLat", label: i18n.t("editor:geoCharts.label_起点纬度_20"), type: "number", defaultValue: 39.92, group: i18n.t("editor:geoCharts.group_起点_105") },
          { key: "toLng", label: i18n.t("editor:geoCharts.label_终点经度_21"), type: "number", defaultValue: 121.48, group: i18n.t("editor:geoCharts.group_终点_106") },
          { key: "toLat", label: i18n.t("editor:geoCharts.label_终点纬度_22"), type: "number", defaultValue: 31.22, group: i18n.t("editor:geoCharts.group_终点_107") },
        ],
        help: i18n.t("editor:geoCharts.help_起终点经纬度决定这条线画在哪_两端对_176"),
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw : [];
          return arr.map((r, i) => {
            const o = (r ?? {}) as Record<string, unknown>;
            const cs = Array.isArray(o.coords) ? (o.coords as unknown[]) : [];
            const a = Array.isArray(cs[0]) ? (cs[0] as unknown[]) : [];
            const b = Array.isArray(cs[1]) ? (cs[1] as unknown[]) : [];
            return {
              name: String(o.name ?? i18n.t(`editor:geoCharts.t_10`, { p0: i + 1 })),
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
      { key: "effectShow", label: i18n.t("editor:geoCharts.label_流动效果_23"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_108") },
      { key: "effectPeriod", label: i18n.t("editor:geoCharts.label_流动周期_秒_24"), type: "number", min: 1, max: 20, group: i18n.t("editor:geoCharts.group_视觉样式_109"), hidden: (c) => c.effectShow === false },
      { key: "effectTrail", label: i18n.t("editor:geoCharts.label_拖尾长度_25"), type: "number", min: 0, max: 1, step: 0.1, group: i18n.t("editor:geoCharts.group_视觉样式_110"), hidden: (c) => c.effectShow === false },
      { key: "effectSymbol", label: i18n.t("editor:geoCharts.label_流动图形_26"), type: "select", group: i18n.t("editor:geoCharts.group_视觉样式_111"), hidden: (c) => c.effectShow === false,
        options: [{ label: i18n.t("editor:geoCharts.label_箭头_27"), value: "arrow" }, { label: i18n.t("editor:geoCharts.label_圆点_28"), value: "circle" }, { label: i18n.t("editor:geoCharts.label_矩形_29"), value: "rect" }, { label: i18n.t("editor:geoCharts.label_三角_30"), value: "triangle" }] },
      { key: "lineColor", label: i18n.t("editor:geoCharts.label_航线颜色_31"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_112"), help: i18n.t("editor:geoCharts.help_留空_主题主色_端点没单独选色时也用_177") },
      { key: "lineWidth", label: i18n.t("editor:geoCharts.label_线宽_32"), type: "number", min: 0, max: 10, step: 0.5, group: i18n.t("editor:geoCharts.group_视觉样式_113") },
      { key: "lineCurveness", label: i18n.t("editor:geoCharts.label_线曲率_33"), type: "number", min: 0, max: 1, step: 0.1, group: i18n.t("editor:geoCharts.group_视觉样式_114") },
      { key: "lineOpacity", label: i18n.t("editor:geoCharts.label_航线透明度_34"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:geoCharts.group_视觉样式_115"), help: i18n.t("editor:geoCharts.help_留空_按主题_暗_0_6_亮_0_5_178") },
      { key: "pointSymbolSize", label: i18n.t("editor:geoCharts.label_节点大小_35"), type: "number", min: 1, max: 40, group: i18n.t("editor:geoCharts.group_视觉样式_116") },
      // 端点形状与颜色（2026-10-30 按柱状图「视觉样式组齐全」补齐）：此前端点固定圆点 + 与航线同色，
      // 想把枢纽城市标成菱形/图钉只能去写「自定义配置」。形状档位取 ECharts scatter 原生符号集合。
      { key: "pointColor", label: i18n.t("editor:geoCharts.label_节点颜色_36"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_117"), help: i18n.t("editor:geoCharts.help_留空_用上面_航线颜色_同一个色_179") },
      { key: "pointSymbol", label: i18n.t("editor:geoCharts.label_节点形状_37"), type: "select", group: i18n.t("editor:geoCharts.group_视觉样式_118"),
        options: [{ label: i18n.t("editor:geoCharts.label_圆点_38"), value: "circle" }, { label: i18n.t("editor:geoCharts.label_方形_39"), value: "rect" }, { label: i18n.t("editor:geoCharts.label_圆角方_40"), value: "roundRect" }, { label: i18n.t("editor:geoCharts.label_三角_41"), value: "triangle" }, { label: i18n.t("editor:geoCharts.label_菱形_42"), value: "diamond" }, { label: i18n.t("editor:geoCharts.label_大头针_43"), value: "pin" }] },
      // 底图配色三项（2026-10-30）：本图的地图底子是 geo 组件，此前区域色/边界色/高亮色全部写死。
      // 键名沿用地图（echart-map）已定稿的三个键 —— 同一能力在家族里只有一个名字。
      { key: "areaColor", label: i18n.t("editor:geoCharts.label_底图区域色_44"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_119"), help: i18n.t("editor:geoCharts.help_留空_按主题_暗色半透青_亮色浅灰_180") },
      { key: "areaBorderColor", label: i18n.t("editor:geoCharts.label_底图边界色_45"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_120"), help: i18n.t("editor:geoCharts.help_留空_按主题_181") },
      { key: "emphasisColor", label: i18n.t("editor:geoCharts.label_底图高亮色_46"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_121"), help: i18n.t("editor:geoCharts.help_鼠标移到省份上时的填充色_留空_出厂_182") },
      // 节点标签四件套（2026-10-30 按柱状图规格补齐，与涟漪散点/主题河流同批口径）：此前只有开关，
      // 位置/颜色/字号在编辑区 LinesChartRenderer 与发布端 lines 分支都写死（right / 主题字色 / 缩放字号）。
      // 开关沿用历史键名 showPointLabel（两端「显式 false 才关」，老实例零变化）；子项键名沿用家族
      // 标准 labelPosition/labelColor/labelFontSize，两端由共享 applySeriesLabel 消费 —— 本图数据项
      // 只有名称可标（节点 = {name,value:[经,纬]}），刻意不给「标签内容」档，与散点「不给假控件」同一判据。
      { key: "showPointLabel", label: i18n.t("editor:geoCharts.label_显示节点名_47"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_122") },
      { key: "labelPosition", label: i18n.t("editor:geoCharts.label_标签位置_48"), type: "select", group: i18n.t("editor:geoCharts.group_视觉样式_123"), hidden: (c) => c.showPointLabel === false,
        options: [...CHART_LABEL_POSITIONS.point] },
      { key: "labelColor", label: i18n.t("editor:geoCharts.label_标签颜色_49"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_124"), hidden: (c) => c.showPointLabel === false },
      { key: "labelFontSize", label: i18n.t("editor:geoCharts.label_标签字号_50"), type: "number", min: 8, max: 40, group: i18n.t("editor:geoCharts.group_视觉样式_125"), hidden: (c) => c.showPointLabel === false },
      { key: "roam", label: i18n.t("editor:geoCharts.label_可漫游_缩放平移_51"), type: "toggle", group: i18n.t("editor:geoCharts.group_交互_126") },
      ...chartCommonFields({ cartesian: false }),
    ],
  });

  // ─── 涟漪散点图 ───
  componentRegistry.register({
    type: "echart-effectscatter",
    name: i18n.t("editor:geoCharts.name_涟漪散点图_166"),
    icon: "bubble_chart",
    description: i18n.t("editor:geoCharts.description_ECharts_涟漪散点图_突出关键_154"),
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
    events: [{ id: "click", name: i18n.t("editor:geoCharts.name_点击_167") }],
    actions: [{ id: "updateData", name: i18n.t("editor:geoCharts.name_更新数据_168") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（散点图同款）：X→categories、Y→values，两端合成 [x,y] 点
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：X / Y 成对可视化编辑（散点图同门控；历史 data [{name,value:[x,y,z]}] 兼容回落）───
      { key: "effectScatterData", label: i18n.t("editor:geoCharts.label_散点数据_52"), type: "category-values", group: i18n.t("editor:geoCharts.group_数据_127"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: i18n.t("editor:geoCharts.labelsLabel_X_坐标_188"), valuesLabel: i18n.t("editor:geoCharts.valuesLabel_Y_坐标_191") },
      { key: "seriesName", label: i18n.t("editor:geoCharts.label_系列名_53"), type: "text", group: i18n.t("editor:geoCharts.group_数据_128"), help: i18n.t("editor:geoCharts.help_图例与提示框里显示的点集名称_183") },
      // —— 涟漪散点专属：波纹三参数（幅度/周期/描边）就是「热点强度」的视觉语言 ——
      { key: "symbolSize", label: i18n.t("editor:geoCharts.label_点大小_54"), type: "number", min: 5, group: i18n.t("editor:geoCharts.group_视觉样式_129") },
      { key: "symbolType", label: i18n.t("editor:geoCharts.label_点形状_55"), type: "select", group: i18n.t("editor:geoCharts.group_视觉样式_130"),
        options: [{ label: i18n.t("editor:geoCharts.label_圆形_56"), value: "circle" }, { label: i18n.t("editor:geoCharts.label_矩形_57"), value: "rect" }, { label: i18n.t("editor:geoCharts.label_三角形_58"), value: "triangle" }, { label: i18n.t("editor:geoCharts.label_菱形_59"), value: "diamond" }] },
      { key: "itemColor", label: i18n.t("editor:geoCharts.label_点颜色_60"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_131") },
      { key: "showEffect", label: i18n.t("editor:geoCharts.label_涟漪效果_61"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_132") },
      { key: "rippleBrushType", label: i18n.t("editor:geoCharts.label_涟漪类型_62"), type: "select", options: [{ label: i18n.t("editor:geoCharts.label_描边_63"), value: "stroke" }, { label: i18n.t("editor:geoCharts.label_填充_64"), value: "fill" }], group: i18n.t("editor:geoCharts.group_视觉样式_133"), hidden: (c) => c.showEffect === false },
      { key: "rippleScale", label: i18n.t("editor:geoCharts.label_涟漪放大倍数_65"), type: "number", min: 1, max: 10, step: 0.5, group: i18n.t("editor:geoCharts.group_视觉样式_134"), hidden: (c) => c.showEffect === false },
      { key: "ripplePeriod", label: i18n.t("editor:geoCharts.label_涟漪周期_秒_66"), type: "number", min: 1, max: 20, group: i18n.t("editor:geoCharts.group_视觉样式_135"), hidden: (c) => c.showEffect === false },
      // 数值标签四项（2026-10-30）：原面板有显隐/颜色/字号、位置两端写死 right。
      // 键名一字不变，新增 labelPosition（点位五档）→ 老实例零变化。
      // 标签内容档（同日第二批）：本图出厂就在写**点名称**（两端写死 {b}）→ 内容档第一档沿用名称，
      // 用户只开开关时画面与原来一致；想改读坐标才往下选。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, defaultOn: true,
        contents: CHART_LABEL_CONTENTS.namedPoint,
        toggleLabel: i18n.t("editor:geoCharts.toggleLabel_11"), colorLabel: i18n.t("editor:geoCharts.colorLabel_12"), fontSizeLabel: i18n.t("editor:geoCharts.fontSizeLabel_13") }),
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：涟漪散点两轴都是数值轴 → dual-value，
      // 两轴各给量程与标签色（沿用散点图既有键名，两图同一能力同一键）。
      ...chartAxisFields("dual-value"),
      ...chartCommonFields({ cartesian: true }),
    ],
  });

  // ─── 象形柱图 ───
  componentRegistry.register({
    type: "echart-pictorialbar",
    name: i18n.t("editor:geoCharts.name_象形柱图_169"),
    icon: "view_week",
    description: i18n.t("editor:geoCharts.description_ECharts_象形柱图_使用图形符_155"),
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
      seriesName: i18n.t("editor:geoCharts.seriesName_数据_3"),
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
    events: [{ id: "click", name: i18n.t("editor:geoCharts.name_点击_170") }],
    actions: [{ id: "updateData", name: i18n.t("editor:geoCharts.name_更新数据_171") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // 接口数据映射（柱状图同款）：象形柱就是「用图形填充的柱」，直接吃同一份图表契约
      { ...CHART_API_MAPPER_FIELD },
      // ─── 数据：类目 + 数值 成对可视化编辑（原「分类/数值」两个 JSON 框退役，键不变零迁移）───
      { key: "pictorialData", label: i18n.t("editor:geoCharts.label_图表数据_67"), type: "category-values", group: i18n.t("editor:geoCharts.group_数据_136"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: i18n.t("editor:geoCharts.labelsLabel_类目_189"), valuesLabel: i18n.t("editor:geoCharts.valuesLabel_数值_192") },
      { key: "seriesName", label: i18n.t("editor:geoCharts.label_系列名_68"), type: "text", group: i18n.t("editor:geoCharts.group_数据_137"), help: i18n.t("editor:geoCharts.help_图例与提示框里显示的柱体系列名称_184") },
      { key: "max", label: i18n.t("editor:geoCharts.label_满值_量程顶_69"), type: "number", group: i18n.t("editor:geoCharts.group_视觉样式_138") },
      { key: "symbol", label: i18n.t("editor:geoCharts.label_图形_70"), type: "select", options: [{ label: i18n.t("editor:geoCharts.label_矩形_71"), value: "rect" }, { label: i18n.t("editor:geoCharts.label_圆形_72"), value: "circle" }, { label: i18n.t("editor:geoCharts.label_三角形_73"), value: "triangle" }, { label: i18n.t("editor:geoCharts.label_菱形_74"), value: "diamond" }], group: i18n.t("editor:geoCharts.group_视觉样式_139") },
      { key: "symbolRepeat", label: i18n.t("editor:geoCharts.label_重复填充_75"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_140") },
      // 图形尺寸去 JSON 化（2026-10-29）：原来只能写 [12,6] 数组，普通用户写不出来。
      // 两个数字键优先，历史 symbolSize（JSON 数组）仍作回落 → 老实例零变化。
      { key: "symbolSizeW", label: i18n.t("editor:geoCharts.label_图形宽度_76"), type: "number", min: 1, max: 100, group: i18n.t("editor:geoCharts.group_视觉样式_141"), help: i18n.t("editor:geoCharts.help_留空_沿用历史_图形尺寸_或默认_1_185") },
      { key: "symbolSizeH", label: i18n.t("editor:geoCharts.label_图形高度_77"), type: "number", min: 1, max: 100, group: i18n.t("editor:geoCharts.group_视觉样式_142"), help: i18n.t("editor:geoCharts.help_留空_沿用历史_图形尺寸_或默认_6_186") },
      { key: "symbolMargin", label: i18n.t("editor:geoCharts.label_图形间隙_78"), type: "number", min: 0, group: i18n.t("editor:geoCharts.group_视觉样式_143") },
      { key: "symbolClip", label: i18n.t("editor:geoCharts.label_按值裁切图形_79"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_144") },
      { key: "showBackground", label: i18n.t("editor:geoCharts.label_显示底槽背景条_80"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_145") },
      { key: "barBgColor", label: i18n.t("editor:geoCharts.label_底槽颜色_81"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_146"), hidden: (c) => c.showBackground === false },
      { key: "barColor", label: i18n.t("editor:geoCharts.label_柱体颜色_82"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_147") },
      { key: "showLabel", label: i18n.t("editor:geoCharts.label_显示数值标签_83"), type: "toggle", group: i18n.t("editor:geoCharts.group_视觉样式_148") },
      { key: "labelPosition", label: i18n.t("editor:geoCharts.label_标签位置_84"), type: "select", group: i18n.t("editor:geoCharts.group_视觉样式_149"), hidden: (c) => c.showLabel === false,
        options: [{ label: i18n.t("editor:geoCharts.label_上_85"), value: "top" }, { label: i18n.t("editor:geoCharts.label_内_86"), value: "inside" }, { label: i18n.t("editor:geoCharts.label_下_87"), value: "bottom" }] },
      { key: "labelColor", label: i18n.t("editor:geoCharts.label_标签颜色_88"), type: "color", group: i18n.t("editor:geoCharts.group_视觉样式_150"), hidden: (c) => c.showLabel === false },
      { key: "labelFontSize", label: i18n.t("editor:geoCharts.label_标签字号_89"), type: "number", min: 8, max: 40, group: i18n.t("editor:geoCharts.group_视觉样式_151"), hidden: (c) => c.showLabel === false },
      // ─── 坐标系（2026-10-29 柱状图规格基座化）：类目轴 X + 数值轴 Y，与柱状图同十个键 ───
      ...chartAxisFields("cat-value"),
      ...chartCommonFields({ cartesian: true }),
    ],
  });
}
