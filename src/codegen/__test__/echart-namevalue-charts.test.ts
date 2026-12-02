import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { echartsCodegen } from "../components/echarts";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import { CHART_API_DATA_KEYS } from "../../editor/chart/chartApiState";
import { chartCommonFields } from "../../editor/chart/chartCommonFields";
import {
  CHART_MAP_SHAPES,
  CHART_SHAPE_OF_TYPE,
  type ChartMapShape,
} from "../../editor/chart/applyChartMapping";
import { registerGeoCharts } from "../../editor/chart/geoCharts";
import { registerRelationCharts } from "../../editor/chart/relationCharts";
import { registerFlowCharts } from "../../editor/chart/flowCharts";
import { registerGaugeCharts } from "../../editor/chart/gaugeCharts";
import { registerCustomCharts } from "../../editor/chart/customCharts";
import { componentRegistry } from "../../editor/registryCore";
import type { ConfigField } from "../../types/editor";

/**
 * 名称-数值 / 类目-数值契约四组件 —— 柱状图技术规格推广契约锁（2026-10-29）。
 *
 * 覆盖：漏斗图（阶段名/数值）、地图（区域名/数值）、涟漪散点图（X/Y 坐标对）、象形柱图（类目/数值）。
 * 这四个组件的数据形态能无损收敛进 applyChartMapping 的产出契约（categories/values[/seriesName]），
 * 因此按柱状图规格补齐两件事：
 *   ① 数据去 JSON 化 —— category-values 成对可视化编辑器（用户不再手写 [{"name":…,"value":…}]）；
 *   ② 接口数据映射 —— chartApiMapper 字段 + applyChartMapping 双端注入。
 * 结构型数据图表（桑基/关系/树/矩形树/旭日/热力/箱线/K线/平行坐标/主题河流/航线/仪表盘）
 * 的存储契约与 categories/values 不同形，2026-10-30 起改由「形状层」按各图自己的存储键装配
 * （见 chartMappingShapes.ts 与本文件 ⑦）；echart-custom 的本体就是 option 逃生舱，不给映射入口。
 */

registerGeoCharts();
registerRelationCharts();
registerFlowCharts();
registerGaugeCharts();
registerCustomCharts();

const mkCtx = (type: string, config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config,
    children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  return {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
};

const runtimeOf = (type: string, config: Record<string, unknown>): string => {
  const ctx = mkCtx(type, config);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

/** 切出目标 case 分支（runtime 是 27 分支共用大函数，负向断言必须先切片） */
const branchOf = (rt: string, from: string, to: string): string => {
  const a = rt.indexOf(from);
  const b = rt.indexOf(to, a);
  expect(a, `分支 ${from} 不在 runtime 中`).toBeGreaterThan(-1);
  expect(b, `分支终点 ${to} 不在 runtime 中`).toBeGreaterThan(a);
  return rt.slice(a, b);
};

const FUNNEL = 'case "echart-funnel"';
const SANKEY = 'case "echart-sankey"';
const MAP = 'case "echart-map"';
const LINES = 'case "echart-lines"';
const EFFECT = 'case "echart-effectscatter"';
const PICTORIAL = 'case "echart-pictorialbar"';
const CUSTOM = 'case "echart-custom"';

const FOUR: Array<[string, string, string]> = [
  ["echart-funnel", FUNNEL, SANKEY],
  ["echart-map", MAP, LINES],
  ["echart-effectscatter", EFFECT, PICTORIAL],
  ["echart-pictorialbar", PICTORIAL, CUSTOM],
];

/* ═══════════ ① 基础：产物可解析（含默认值与 api+映射）═══════════ */
describe("① 四组件 runtime 语法合法（new Function 仅解析）", () => {
  const cases: Array<[string, Record<string, unknown>]> = [];
  for (const [type] of FOUR) {
    cases.push([type, {}]);
    cases.push([type, componentRegistry.get(type)!.defaultConfig as Record<string, unknown>]);
    cases.push([type, { dataMode: "api", apiUrl: "/api/x", chartMapCategories: "list[].n", chartMapValues: "list[].v" }]);
  }
  for (const [type, config] of cases) {
    test(`${type} ${JSON.stringify(config).slice(0, 42)}`, () => {
      expect(() => new Function(runtimeOf(type, config))).not.toThrow();
    });
  }
});

/* ═══════════ ② 面板诚实性（图表版）═══════════ */
/**
 * 通用层（applyCommonOptions）消费的键 —— 直接取自通用产出器，不再手抄名单。
 * 2026-10-30 通用组补「图例颜色 / 图例字号」时，本文件与 echart-pie-scatter-radar 的手抄名单
 * 同时漏更，靠报红才发现：手抄名单 = 每扩一次通用组就要踩一遍的漂移源。与面板 PRIORITY_GROUPS
 * 同款处置 —— 口径只留一个真源，共享层再怎么扩都不会和锁脱节。
 * （theme 亦在产出器内：它由 runtime 顶部 `var dark = cfg.theme !== "light"` 全局消费。）
 */
const COMMON_KEYS = new Set<string>(chartCommonFields({ cartesian: true }).map((f) => String(f.key)));
/**
 * 坐标系组（2026-10-29 规格基座化）：由运行时共享函数 applyAxisCfg 统一消费，
 * 不出现在各分支内部 —— 与 COMMON_KEYS（applyCommonOptions）同一类"通用层"。
 * 真调用与否不靠本条放行，另有 echart-family-spec 的 F 条逐图锁。
 */
const AXIS_KEYS = new Set([
  "showXAxis", "showYAxis", "xAxisName", "yAxisName", "axisLabelRotate", "catLabelColor", "valueLabelColor",
  "yAxisMin", "yAxisMax", "xAxisMin", "xAxisMax", "xAxisLabelColor", "yAxisLabelColor", "showSplitLine",
]);
/**
 * 数值标签组（2026-10-30 规格基座化）：与 AXIS_KEYS 同一类「通用层」—— 由运行时共享函数
 * applySeriesLabel 统一消费，因此不出现在各分支内部。真调用与否不靠本条放行，
 * 另有 echart-label-family B 条逐图锁（编辑区渲染器 + 该图发布端分支各一道）。
 */
const LABEL_KEYS = new Set(["showLabel", "labelPosition", "labelColor", "labelFontSize", "labelRotate", "labelContent"]);
/**
 * 连线与节点配色组（2026-10-30 规格基座化）：与 AXIS_KEYS / LABEL_KEYS 同一类「通用层」——
 * 由运行时共享函数 applyLinkStyleCfg / applyBorderStyleCfg / applyAxisStyleColorsCfg 统一消费，
 * 因此不出现在各分支内部。真调用与否不靠本条放行，另有 chart-link-style.test.ts 的 C 条逐图锁
 *（编辑区渲染器 + 该图发布端分支各一道，且档位值必须以 cfg.<键> 字面量传参）。
 */
const LINK_STYLE_KEYS = new Set<string>([
  "lineColor", "lineWidth", "lineOpacity", "lineCurveness", "nodeColor",
  "linkColorMode", "edgeColorMode", "borderWidth", "borderColor",
  "axisLineColor", "axisLabelColor", "axisNameColor",
]);
const COMPOSITE_KEYS = new Set(["chartApiMapper", "multiSeries", "pieData", "scatterData", "funnelData", "mapData", "effectScatterData", "pictorialData"]);

function effectiveKeys(schema: ConfigField[]): string[] {
  const out: string[] = [];
  for (const f of schema) {
    const type = String(f.type ?? "text");
    if (type === "chart-api-mapper") continue;
    if (type === "series-values" || type === "category-values") {
      const keys = { ...(f.seriesKeys as object), ...(f.pairKeys as object) } as Record<string, string>;
      for (const k of Object.values(keys)) out.push(k);
      continue;
    }
    out.push(String(f.key));
  }
  return out;
}

describe("② 面板每个可配键发布端分支真消费", () => {
  for (const [type, from, to] of FOUR) {
    test(`${type}：面板键 ∈ 分支消费 ∪ 通用层 ∪ 复合编辑器`, () => {
      const def = componentRegistry.get(type);
      expect(def, `${type} 未注册`).toBeTruthy();
      const branch = branchOf(runtimeOf(type, {}), from, to);
      const missing: string[] = [];
      for (const key of effectiveKeys(def!.configSchema ?? [])) {
        if (COMMON_KEYS.has(key) || COMPOSITE_KEYS.has(key)) continue;
        if (/^(dataSourceId|dataMode|staticData|apiUrl|apiPath|apiMethod|apiHeaders|apiBody|apiInterval|apiDataPath|authEnabled|chartMap)/.test(key)) continue;
        if (branch.includes("applyAxisCfg(") && AXIS_KEYS.has(key)) continue;
        if (branch.includes("applySeriesLabel(") && LABEL_KEYS.has(key)) continue;
        if (LINK_STYLE_KEYS.has(key)
          && (branch.includes("applyLinkStyleCfg(") || branch.includes("applyBorderStyleCfg(") || branch.includes("applyAxisStyleColorsCfg("))) continue;
        if (!branch.includes(`cfg.${key}`)) missing.push(key);
      }
      expect(missing, `${type} 面板键未被发布端消费：${missing.join(", ")}`).toEqual([]);
    });
  }
});

/* ═══════════ ③ 数据契约：成对编辑器/接口映射合成 + 历史回落 ═══════════ */
async function publishedOption(type: string, config: Record<string, unknown>): Promise<Record<string, any>> {
  const rt = runtimeOf(type, config);
  const vm = await import("node:vm");
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "",
    style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {},
    querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const echartsStub = {
    registerTheme() {},
    registerMap() {},
    getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} }),
  };
  const sandbox: Record<string, unknown> = {
    echarts: echartsStub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {},
      head: { appendChild() {} },
    },
    window: { echarts: echartsStub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(),
    setInterval: () => 0,
    fetch: () => new Promise(() => {}),
    console,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(rt, ctx);
  expect(captured.length, "发布端 runtime 未产出 option").toBeGreaterThan(0);
  return captured[captured.length - 1]!;
}

describe("③ 发布端产物执行：数据优先级（契约键 > 历史键 > 示例）", () => {
  test("漏斗：categories/values 合成阶段数据（name/value）", async () => {
    const opt = await publishedOption("echart-funnel", { categories: ["曝光", "成交"], values: [90, 30] });
    const s = opt.series[0];
    expect(s.data.map((d: { name: string }) => d.name)).toEqual(["曝光", "成交"]);
    expect(s.data[1].value).toBe(30);
  });

  test("漏斗：老实例（只有 data）零回归；显式清空不回落示例", async () => {
    const legacy = await publishedOption("echart-funnel", { data: [{ name: "旧阶段", value: 7 }] });
    expect(legacy.series[0].data[0].name).toBe("旧阶段");
    const cleared = await publishedOption("echart-funnel", { categories: [], values: [] });
    expect(cleared.series[0].data).toEqual([]);
    const sample = await publishedOption("echart-funnel", {});
    expect(sample.series[0].data.length).toBe(5);
  });

  test("地图：区域名/数值合成 {name,value}；老实例零回归", async () => {
    const opt = await publishedOption("echart-map", { categories: ["北京", "西藏"], values: [99, 1] });
    expect(opt.series[0].data.map((d: { name: string; value: number }) => [d.name, d.value])).toEqual([["北京", 99], ["西藏", 1]]);
    const legacy = await publishedOption("echart-map", { data: [{ name: "旧区", value: 3 }] });
    expect(legacy.series[0].data[0].name).toBe("旧区");
    const cleared = await publishedOption("echart-map", { categories: [], values: [] });
    expect(cleared.series[0].data).toEqual([]);
  });

  test("涟漪散点：X/Y 数值优先合成 [x,y]；legacy 对象透传；seriesName 生效", async () => {
    const opt = await publishedOption("echart-effectscatter", { categories: [10, "30"], values: [20, "40"], seriesName: ["热点"] });
    expect(opt.series[0].data).toEqual([[10, 20], [30, 40]]);
    expect(opt.series[0].name).toBe("热点");
    const legacy = await publishedOption("echart-effectscatter", { data: [{ name: "A", value: [1, 2, 3] }] });
    expect(legacy.series[0].data).toEqual([{ name: "A", value: [1, 2, 3] }]);
    expect(legacy.series[0].name, "缺省不设 name = 原行为").toBeUndefined();
  });

  test("象形柱：键缺位→内置示例（与编辑区 || 兜底同口径）；清空→真空；seriesName 数组取首项", async () => {
    const sample = await publishedOption("echart-pictorialbar", {});
    expect(sample.xAxis.data).toEqual(["A", "B", "C", "D", "E"]);
    expect(sample.series[1].data).toEqual([60, 80, 45, 90, 70]);
    expect(sample.series[1].name).toBe("数据");
    const cleared = await publishedOption("echart-pictorialbar", { categories: [], values: [] });
    expect(cleared.xAxis.data).toEqual([]);
    const named = await publishedOption("echart-pictorialbar", { seriesName: ["销量"] });
    expect(named.series[1].name).toBe("销量");
    expect(cleared.series[1].data).toEqual([]);
  });
});

/* ═══════════ ④ 接口数据映射：四类型运行时注入 ═══════════ */
describe("④ chartApiMapper 两端接线", () => {
  for (const [type] of FOUR) {
    test(`${type}：配置映射 → 注入 applyChartMapping + CHART_MAP；未配置 → 零注入`, () => {
      const on = runtimeOf(type, { dataMode: "api", apiUrl: "/api/x", chartMapValues: "data.list[].v" });
      expect(on).toContain("function applyChartMapping(raw, map)");
      expect(on).toContain("var CHART_MAP =");
      expect(on).toContain("applyChartMapping(data, CHART_MAP)");
      const off = runtimeOf(type, { dataMode: "api", apiUrl: "/api/x" });
      expect(off).not.toContain("CHART_MAP");
    });
    test(`${type}：面板带接口数据映射字段（选「接口读取」才出现）`, () => {
      const f = (componentRegistry.get(type)!.configSchema ?? []).find((x) => x.key === "chartApiMapper");
      expect(f, `${type} 缺 chartApiMapper 字段`).toBeTruthy();
      expect(f!.type).toBe("chart-api-mapper");
    });
  }
});

/* ═══════════ ⑤ API 空态压制覆盖新数据键（两端同一张表）═══════════ */
describe("⑤ 空态压制数据键表扩批", () => {
  test("四组件的 categories/values 都在清空表内", () => {
    for (const [type] of FOUR) {
      const keys = CHART_API_DATA_KEYS[type] ?? [];
      expect(keys, `${type} 缺 categories`).toContain("categories");
      expect(keys, `${type} 缺 values`).toContain("values");
    }
  });
  test("发布端 runtime 的清空键来自同一张表", () => {
    const rt = runtimeOf("echart-map", { dataMode: "api", apiUrl: "/api/m" });
    expect(rt).toContain('var ekD = ["data","categories","values"]');
  });
});

/* ═══════════ ⑥ 编辑区渲染器消费同一契约（源码锁）═══════════ */
describe("⑥ 编辑区渲染器两端同构", () => {
  const read = (f: string) => readFileSync(new URL(`../../editor/renderers/echarts/${f}`, import.meta.url), "utf8");

  test("漏斗/地图：categories+values 优先 > 历史 data > 示例，与发布端同判据", () => {
    for (const file of ["FunnelChartRenderer.tsx", "MapChartRenderer.tsx"]) {
      const src = read(file);
      expect(src, file).toContain("cats.length > 0");
      expect(src, file).toContain("legacyData && legacyData.length > 0");
      expect(src, file).toContain("config.data != null || config.categories != null");
    }
  });

  test("涟漪散点：复用散点图 scatterNumOrText 数值优先规则", () => {
    const src = read("EffectScatterChartRenderer.tsx");
    expect(src).toContain("scatterNumOrText");
    expect(src).toContain("config.data != null || config.categories != null");
    const rt = branchOf(runtimeOf("echart-effectscatter", {}), EFFECT, PICTORIAL);
    expect(rt).toContain("scatterNumText(catsEs[esi])");
  });

  test("象形柱：seriesName 两端都进系列名，缺省 = 原「数据」", () => {
    const src = read("PictorialBarChartRenderer.tsx");
    expect(src).toContain("seriesName");
    const rt = branchOf(runtimeOf("echart-pictorialbar", {}), PICTORIAL, CUSTOM);
    expect(rt).toContain('namePb = "数据"');
    expect(rt).toContain("name: namePb");
  });

  test("四组件面板的数据编辑字段都是 category-values（不再有手写 JSON 入口）", () => {
    const pairs: Array<[string, string]> = [
      ["echart-funnel", "funnelData"],
      ["echart-map", "mapData"],
      ["echart-effectscatter", "effectScatterData"],
      ["echart-pictorialbar", "pictorialData"],
    ];
    for (const [type, key] of pairs) {
      const fields = (componentRegistry.get(type)!.configSchema ?? []).filter((f) => f.key === key);
      expect(fields, `${type}.${key} 必须声明且仅一次`).toHaveLength(1);
      expect(fields[0]!.type, `${type}.${key} 应为成对编辑器`).toBe("category-values");
      // 历史 JSON 数据入口必须退役（面板诚实性：一份数据只留一个可视化入口）
      const legacyJson = (componentRegistry.get(type)!.configSchema ?? []).filter(
        (f) => (f.key === "data" || f.key === "categories" || f.key === "values") && f.type === "json",
      );
      expect(legacyJson, `${type} 不应再有数据 JSON 框`).toEqual([]);
    }
  });
});

/* ════════════ ⑦ 规格边界：映射入口与「形状注册表」一一对应（防假控件）════════════ */
/**
 * 契约变更（2026-10-30）：原断言是「结构型图表**不得**产出 chartApiMapper」，因为那时
 * applyChartMapping 只会收敛成 { categories, values, seriesName }，结构型图表拿到它等于拿到空数据。
 * 形状层（chartMappingShapes.ts）把「契约不同形」改成「分形装配」：每种形状声明自己要哪几列，
 * 装配成**该图渲染器与发布端本来就在读的那组存储键**，接映射不需要给任何一张图新增消费代码。
 *
 * 所以这里不是放松，而是把「不给」换成「给了就必须给对」，三条判据都比原来强：
 *   · 入口必须存在且唯一（原来只锁「不存在」）；
 *   · 声明的形状必须在注册表里真实存在（写错字 = 装配器找不到分支 = 静默空图）；
 *   · 非 name-value 形状**必须显式写 mapShape**，不许靠默认值蒙混：注册表日后改口而面板忘改时，
 *     省略会悄悄回落 name-value → 装配出 categories/values → 结构图没人读 → 发布一张空图。
 * 「装配产出的存储键被该图两端真读」由 chart-shape-mapping.test.ts C 条逐形状逐图真跑把关（不在此重复）。
 */
describe("⑦ 映射入口与形状注册表一一对应（不给假入口，也不给错形状）", () => {
  /** 本文件注册的 15 个组件（关系/流量/地理/仪表/自定义）—— 缺席即说明测试覆盖面缩水，直接失败 */
  const LOCAL_TYPES = [
    "echart-sankey", "echart-graph", "echart-tree", "echart-treemap", "echart-sunburst",
    "echart-heatmap", "echart-boxplot", "echart-candlestick", "echart-themeriver",
    "echart-parallel", "echart-lines", "echart-custom",
    "echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent",
  ];

  test("结构型图表各有且仅有一个映射入口；echart-custom 仍然不挂（本体即逃生舱）", () => {
    const problems: string[] = [];
    for (const type of LOCAL_TYPES) {
      const def = componentRegistry.get(type);
      expect(def, `${type} 未注册（覆盖面缩水）`).toBeTruthy();
      const fields = (def!.configSchema ?? []).filter((f) => f.type === "chart-api-mapper");
      if (type === "echart-custom") {
        if (fields.length !== 0) problems.push(`${type} 不应挂映射入口`);
        continue;
      }
      if (fields.length !== 1) problems.push(`${type} 映射入口数 = ${fields.length}（应为 1）`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("声明的形状真实存在于注册表，且非 name-value 一律显式声明（不许靠默认值）", () => {
    const problems: string[] = [];
    for (const type of LOCAL_TYPES) {
      if (type === "echart-custom") continue;
      const field = (componentRegistry.get(type)!.configSchema ?? []).find((f) => f.type === "chart-api-mapper");
      if (!field) { problems.push(`${type} 没有映射入口`); continue; }
      const registryShape = CHART_SHAPE_OF_TYPE[type];
      expect(registryShape, `${type} 在形状注册表里没有归属`).toBeTruthy();
      const declared = String(field.mapShape ?? "name-value");
      if (!CHART_MAP_SHAPES[declared as ChartMapShape]) problems.push(`${type} 声明了不存在的形状「${declared}」`);
      if (declared !== registryShape) problems.push(`${type} 声明 ${declared} ≠ 注册表 ${registryShape}`);
      if (registryShape !== "name-value" && field.mapShape == null) {
        problems.push(`${type} 形状为 ${registryShape} 却没显式写 mapShape（默认值会回落 name-value → 空图）`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
