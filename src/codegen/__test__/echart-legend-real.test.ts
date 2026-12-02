/**
 * 图例真实性实测锁（2026-10-30，全 27 图）
 *
 * 已有的 chart-legend-style 锁验的是「图例样式两项在两端真读、真生效」，判据止步于
 * `expect(opt.legend).toBeTruthy()` —— 也就是**只验了 option 里有 legend 这个对象**。
 * 但 ECharts 的图例项来自 series.name / 数据项名：一张图的系列没有名字时，legend 对象照样存在、
 * 画面上却一个图例项都没有。这时面板的「显示图例」就是本项目最忌讳的那类假控件
 *（面板拨了、画面不动），而且单看代码两端都「正确」。
 *
 * 本锁用出厂 defaultConfig（= 用户新拖一张图拿到的配置，最真实的形态）跑真发布端 runtime，
 * 把产出的 option 交给 ECharts 6.1 SSR(SVG) 真渲染，然后按「打开开关 vs 关掉开关」的文本多集差
 * 判定：图例项必须真的出现、关掉必须真的消失、项文字不许是空。
 */
import { describe, test, expect } from "vitest";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import * as echarts from "echarts";
import { componentRegistry } from "../../editor/registryCore";
import { nameSeriesForLegend, LEGEND_NAME_BY_SERIES } from "../../editor/renderers/echarts/useEchartOptions";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

// 注册必须在 describe 收集之前完成：本文件的逐图 test 是 describe 体里循环生成的，
// 放 beforeAll 会让 chartTypes() 在收集期为空 → 一条图例锁都不生成（假绿）。
registerChartComponents();

/* ─────────── 发布端 runtime harness（与 chart-legend-style 同一做法） ─────────── */
function publishedOption(type: string, config: Record<string, unknown>): Record<string, any> {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  const ctx = {
    view: { id: "v1", name: "D", components: [comp], layers: [] },
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [{ id: "v1", name: "D", components: [comp], layers: [] }] },
    preview: true,
    componentMap: new Map([[comp.id, comp]]),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
  echartsCodegen(comp, ctx);
  const rt = ctx.pageScripts.join("\n");
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {}, querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const stub = {
    registerTheme() {}, registerMap() {}, getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} }),
  };
  vm.runInContext(rt, vm.createContext({
    echarts: stub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {}, head: { appendChild() {} },
    },
    window: { echarts: stub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(), setInterval: () => 0,
    fetch: () => new Promise(() => {}), console,
  }));
  expect(captured.length, `${type} 发布端 runtime 未产出 option`).toBeGreaterThan(0);
  return captured[captured.length - 1] as Record<string, any>;
}

/* ─────────── SSR 真渲染：取全部文本 ─────────── */
const stubGeo = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "北京" }, geometry: { type: "Polygon", coordinates: [[[116, 39], [117, 39], [117, 40], [116, 40], [116, 39]]] } },
    { type: "Feature", properties: { name: "上海" }, geometry: { type: "Polygon", coordinates: [[[121, 30], [122, 30], [122, 31], [121, 31], [121, 30]]] } },
  ],
} as never;
["china", "world", "tj", ""].forEach((n) => { try { echarts.registerMap(n, stubGeo); } catch { /* 同名已注册 */ } });

function svgTexts(option: Record<string, any>): string[] {
  const opt = JSON.parse(JSON.stringify({ animation: false, ...option })) as Record<string, any>;
  // 地图底图在 SSR 里没有网络：用同一份极简 geojson 兜住 map/geo 引用的任意图名
  for (const s of ([] as Record<string, any>[]).concat(opt.series ?? [])) {
    if ((s.type === "map" || s.type === "lines") && s.map) { try { echarts.registerMap(String(s.map), stubGeo); } catch { /* 忽略 */ } }
  }
  for (const g of ([] as Record<string, any>[]).concat(opt.geo ?? [])) {
    if (g.map) { try { echarts.registerMap(String(g.map), stubGeo); } catch { /* 忽略 */ } }
  }
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 460, height: 340 });
  try {
    chart.setOption(opt as never);
    const svg = String(chart.renderToSVGString());
    return [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
  } finally {
    chart.dispose();
  }
}

/** 图例文本 = 开图例的 SVG 文本 − 关图例的 SVG 文本（多集差：轴/标题/标签文字自动抵消） */
function legendTexts(type: string, base: Record<string, unknown>): { on: string[]; off: string[] } {
  const off = svgTexts(publishedOption(type, { ...base, showLegend: false, title: "", showTitle: false }));
  const on = svgTexts(publishedOption(type, { ...base, showLegend: true, title: "", showTitle: false }));
  const rest = [...off];
  const delta: string[] = [];
  for (const t of on) {
    const i = rest.indexOf(t);
    if (i >= 0) rest.splice(i, 1);
    else delta.push(t);
  }
  // 关掉图例后仍残留的图例项 = 图例没真的关
  const restOn = [...on];
  const leftover: string[] = [];
  for (const t of off) {
    const i = restOn.indexOf(t);
    if (i >= 0) restOn.splice(i, 1);
    else leftover.push(t);
  }
  return { on: delta, off: leftover };
}

const chartTypes = () =>
  componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

/**
 * 逃生舱图：echart-custom 的整份 option 由用户手写，图例项要什么名字由用户自己给；
 * 它的出厂 custom series 没有 render 函数，SSR 直接抛「series.render is required」，
 * 在 node 里根本渲染不出来 —— 列明豁免，不靠放宽断言蒙过去（其余 27 张图一个都不许漏）。
 */
const SSR_EXEMPT = ["echart-custom"];

describe("图例真实性：出厂配置下「显示图例」开关两端都得真的动画面", () => {
  const problems: string[] = [];
  const detail: string[] = [];

  test("28 图全量在册（豁免表只允许逃生舱一张）", () => {
    expect(chartTypes().length).toBe(28);
    expect(SSR_EXEMPT).toEqual(["echart-custom"]);
  });

  for (const type of chartTypes()) {
    if (SSR_EXEMPT.includes(type)) continue;
    test(`${type}：开 → 图例项出现且项文字非空；关 → 图例项消失`, () => {
      const def = componentRegistry.get(type)!;
      const base = { ...((def.defaultConfig ?? {}) as Record<string, unknown>) };
      const { on, off } = legendTexts(type, base);
      // ① 打开必须有图例项文字（空 = legend 对象在、项却画不出来 = 假控件）
      expect(on.length,
        `${type} 打开「显示图例」后画面没有任何图例项文字 —— 面板这项在这张图上是假控件`
        + `（多半是 series 没有 name / legend.data 为空）。系列现状：${JSON.stringify(seriesShape(publishedOption(type, base)))}`,
      ).toBeGreaterThan(0);
      for (const t of on) expect(t.trim(), `${type} 图例项文字是空的`).not.toBe("");
      // ② 关掉不得残留（残留 = 关不掉）
      expect(off, `${type} 关掉「显示图例」后画面仍有图例项`).toEqual([]);
      detail.push(`${type} → ${JSON.stringify(on)}`);
    });
  }

  test("汇总（本轮实测的 27 图图例项，便于回归对比）", () => {
    expect(problems).toEqual([]);
    expect(detail.length).toBeGreaterThan(0);
  });
});

/** 出错信息用的系列摘要（不改变任何行为） */
function seriesShape(opt: Record<string, any>): Array<Record<string, unknown>> {
  const s = opt.series;
  const list = (Array.isArray(s) ? s : [s]) as Record<string, any>[];
  return list.filter(Boolean).map((x) => ({ type: x.type, name: x.name ?? null, dataLen: Array.isArray(x.data) ? x.data.length : 0 }));
}

describe("补名能力的两端同构（缺省 = 原行为 / 镜像表 / 逐图等价）", () => {
  const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");

  test("编辑区 LEGEND_NAME_BY_SERIES ↔ 发布端 LEGEND_NAME_TPL_C 逐键相等", () => {
    const at = CODEGEN_SRC.indexOf("var LEGEND_NAME_TPL_C = {");
    expect(at, "发布端镜像表不见了").toBeGreaterThan(-1);
    const body = CODEGEN_SRC.slice(at, CODEGEN_SRC.indexOf("};", at));
    const mirror: Record<string, string> = {};
    for (const m of body.matchAll(/(\w+):\s*"([^"]*)"/g)) mirror[m[1]!] = m[2]!;
    expect(Object.keys(mirror).sort()).toEqual(Object.keys(LEGEND_NAME_BY_SERIES).sort());
    for (const k of Object.keys(LEGEND_NAME_BY_SERIES)) {
      expect(mirror[k], `${k} 两端图例名称不同 = 画布一个样、发布另一个样`).toBe(LEGEND_NAME_BY_SERIES[k]);
    }
  });

  test("发布端分支真的调用了补名函数（不是只加了张表）", () => {
    expect(CODEGEN_SRC).toContain("nameSeriesForLegendC(opt)");
    expect(CODEGEN_SRC.indexOf("nameSeriesForLegendC(opt)")).toBeLessThan(CODEGEN_SRC.indexOf("if (cfg2.showDataZoom === true"));
  });

  test("图例关着 / 本图自定图例项 / 系列已有名：三种情况一个键都不加", () => {
    // ⚠ 三条门控的样本系列类型**必须都在补名表里**（map / treemap）：用 pie、bar 这种表外类型
    // 做样本，门控删掉也照样测不出差别（变异验证实测过这个盲区，别再犯）。
    const bare: Record<string, any> = { series: [{ type: "map", data: [] }] };
    nameSeriesForLegend(bare);
    expect(bare.series[0].name, "没有 legend 却补了名 = 老实例产物字节变了").toBeUndefined();
    const off: Record<string, any> = { legend: { show: false, textStyle: {} }, series: [{ type: "map" }] };
    nameSeriesForLegend(off);
    expect(off.series[0].name, "图例关掉仍补名 = 关不掉的副作用").toBeUndefined();
    // 饼 / 雷达 / 关系 / 漏斗 / 主题河流这类自定 legend.data 的图：图例项由本图决定
    const own: Record<string, any> = { legend: { data: ["甲", "乙"] }, series: [{ type: "map" }] };
    nameSeriesForLegend(own);
    expect(own.series[0].name, "本图已自己指定图例项，外部不许插手").toBeUndefined();
    // 用户/分支已有名字 → 不覆盖
    const named: Record<string, any> = { legend: {}, series: [{ type: "map", name: "销售额" }] };
    nameSeriesForLegend(named);
    expect(named.series[0].name, "已有 name 被覆盖 = 把分支与用户自己的命名改了").toBe("销售额");
    // 表内类型 + 图例开着 → 必须补出名（证明上面三条不是「函数根本不干活」）
    const fill: Record<string, any> = { legend: {}, series: [{ type: "map" }, { type: "treemap" }, { type: "nope" }] };
    nameSeriesForLegend(fill);
    expect(fill.series.map((s: Record<string, any>) => s.name)).toEqual([LEGEND_NAME_BY_SERIES.map, LEGEND_NAME_BY_SERIES.treemap, undefined]);
  });

  test("出厂没开图例的单系列图：发布端 series 不许出现补名（缺省 = 原行为的产物级证明）", () => {
    for (const type of ["echart-map", "echart-heatmap", "echart-gauge-basic", "echart-treemap", "echart-candlestick"]) {
      const base = { ...((componentRegistry.get(type)!.defaultConfig ?? {}) as Record<string, unknown>) };
      for (const cfg of [base, { ...base, showLegend: false }]) {
        const s0 = seriesShape(publishedOption(type, cfg))[0] as Record<string, unknown>;
        expect(Object.values(LEGEND_NAME_BY_SERIES).includes(s0.name as string),
          `${type} 图例没打开却补了名（${JSON.stringify(s0)}）→ 老实例发布产物变了`).toBe(false);
      }
    }
  });

  for (const type of ["echart-map", "echart-heatmap", "echart-sankey", "echart-treemap", "echart-candlestick", "echart-effectscatter"]) {
    test(`${type}：把发布端补好的名字剥掉，喂编辑区孪生函数 → 逐系列同名`, () => {
      const base = { ...((componentRegistry.get(type)!.defaultConfig ?? {}) as Record<string, unknown>), showLegend: true };
      const pub = publishedOption(type, base);
      const theirs = seriesShape(pub).map((s) => s.name);
      const mine = JSON.parse(JSON.stringify(pub)) as Record<string, any>;
      (Array.isArray(mine.series) ? mine.series : [mine.series]).forEach((s: Record<string, any>) => { delete s.name; });
      nameSeriesForLegend(mine);
      expect(seriesShape(mine).map((s) => s.name), `${type} 两端补出来的图例名不同`).toEqual(theirs);
    });
  }
});
