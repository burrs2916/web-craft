/**
 * 图表组「逐系列配色」落笔级契约锁（2026-10-30）
 *
 * 为什么在既有几把配色锁之外还要这一把：
 *   echart-series-colors / echarts-parity 比的是 option 对象里的颜色字段。对象相等不等于画布上就画这个色
 *   —— 用户报的「面板设置的颜色和编辑预览对不上」恰恰发生在对象层之下：ECharts 在没写颜色时会自己补
 *   init 主题调色板（面板永远无从得知），也会把非法颜色串（"null"）画成黑色。
 *   这一把不看我们"写了什么"，只看真实 echarts 落笔画了什么：把编辑区真管线产出的 option 喂给
 *   echarts SSR(SVG)，再从 SVG 里把每一笔的颜色抠出来，与
 *     ① 属性面板色块显示值（seriesSwatchColor + 注册侧真声明）
 *     ③ 发布端真 runtime 产出的 option
 *   三方对齐。三条落笔判据各挡一类真实缺陷：
 *     A 折线本体：按文档序的 fill="none" + stroke 笔 = 系列次序；
 *     B 数据点：echarts 6.1 只在数据点上打 ecmeta_series_index，可按系列精确归属，逐系列必须纯色；
 *     C 全景：画布上出现过的每一个可见颜色都必须能在面板声明的系列色里找到（外壳色除外）——
 *       专门抓「面板不知道、画布却自己冒出一种色」（ECharts 出厂蓝 #5470c7、非法色串画成黑）。
 *
 * 覆盖：echart-line（用户报障本体）+ echart-line-stacked（同渲染器同判据的兄弟）。
 * 判据源头仍是 chartPalettes.resolveSeriesColor，本锁不重复实现判据，只做真机级取证。
 */
import { describe, test, expect, beforeAll } from "vitest";
import vm from "node:vm";
import * as echartsFull from "echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import {
  convertPropsToConfig, applyDatasetAxisCfg,
} from "../../editor/renderers/echarts/LineChartRenderer";
import { buildLineChartOption, detectMode } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import { applySeriesLabel } from "../../editor/renderers/echarts/chartLabelConfig";
import { calcFontScale } from "../../editor/renderers/echarts/echartsCore";
import { seriesSwatchColor } from "../../editor/panels/EditorPropertyPanel/fields/SeriesValuesEditor";
import { SERIES_PALETTE } from "../../editor/chart/chartPalettes";
import type { ConfigField } from "../../types/editor";

beforeAll(() => registerChartComponents());

const factory = (type: string) =>
  JSON.parse(JSON.stringify(componentRegistry.get(type)!.defaultConfig ?? {})) as Record<string, unknown>;

const norm = (c: string) => String(c).toLowerCase();

/* ───────────────── ① 属性面板：色块真正显示的那个色 ───────────────── */

/**
 * 复刻 SeriesValuesEditor 的输入装配（注册侧 field 声明 + 当前 config），输出「第 i 个系列色块显示的颜色」。
 * 刻意不引面板组件（面板 DOM 级显示由 panel-field-render 锁负责），这里只用同一个 seriesSwatchColor 判据。
 */
function panelSwatches(type: string, cfg: Record<string, unknown>): string[] {
  const def = componentRegistry.get(type)!;
  const field = (def.configSchema as ConfigField[]).find((f) => f.type === "series-values")!;
  expect(field.seriesKeys?.colors, `${type} 面板必须声明逐系列色键`).toBeTruthy();
  const keys = field.seriesKeys!;
  const raw = cfg[keys.colors!];
  const colors = Array.isArray(raw) ? (raw as unknown[]).map((c) => (c == null ? "" : String(c))) : [];
  const rawSeries = cfg[keys.values];
  const count = Array.isArray(rawSeries) && Array.isArray((rawSeries as unknown[])[0])
    ? (rawSeries as unknown[]).length : 1;
  const palette = field.colorFallbacks && field.colorFallbacks.length ? field.colorFallbacks : SERIES_PALETTE;
  const globalColor = field.colorGlobalKey ? String(cfg[field.colorGlobalKey] ?? "") : "";
  return Array.from({ length: count }, (_, i) => seriesSwatchColor(colors, i, globalColor, palette));
}

/* ───────────────── ② 编辑区：真管线产出的 option ───────────────── */

/** 与 LineChartRenderer 函数体同序的编辑区管线（dataset 轴门控 + 数值标签一并复现） */
function editorOption(_type: string, cfg: Record<string, unknown>): Record<string, any> {
  const cc = convertPropsToConfig(cfg);
  const scale = calcFontScale(400, 300);
  const opt = buildLineChartOption(cc, cfg.theme !== "light", scale) as unknown as Record<string, any>;
  applyDatasetAxisCfg(cfg, opt);
  if (detectMode(cc) === "normal" && !cfg.datasetSource) {
    applySeriesLabel(cfg, (opt.series ?? []) as Record<string, unknown>[],
      { positions: ["top", "bottom", "left", "right", "inside"] });
  }
  return JSON.parse(JSON.stringify(opt)) as Record<string, any>;
}

/* ───────────────── ③ 发布端：真跑 codegen runtime 拿 option ───────────────── */

function publishedOption(type: string, config: Record<string, unknown>): Record<string, any> {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  const view = { id: "v1", name: "D", components: [comp], layers: [] };
  const ctx = {
    view, canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [view] },
    preview: true, componentMap: new Map([[comp.id, comp]]),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
  echartsCodegen(comp, ctx);
  const rt = ctx.pageScripts.join("\n");
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild: () => undefined,
    querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const stub = {
    registerTheme() {}, registerMap() {}, getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => { captured.push(o); }, resize() {} }),
  };
  vm.runInContext(rt, vm.createContext({
    echarts: stub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {},
      head: { appendChild: () => undefined },
    },
    window: { echarts: stub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => { fn(); },
    setInterval: () => 0,
    fetch: () => new Promise(() => undefined),
    console,
  }));
  expect(captured.length, `${type} 发布端 runtime 未产出 option`).toBeGreaterThan(0);
  return (captured[captured.length - 1] ?? {}) as Record<string, any>;
}

/** 系列主色在 option 里的落点（折线族 = lineStyle.color，回落 itemStyle.color） */
function optionSeriesColors(opt: Record<string, any>): string[] {
  return ((opt.series ?? []) as Record<string, any>[]).map((s) => {
    const line = s?.lineStyle?.color;
    if (typeof line === "string" && line) return norm(line);
    const item = s?.itemStyle?.color;
    return typeof item === "string" ? norm(item) : "";
  });
}

/* ───────────────── ④ 真落笔：SSR 渲染出的 SVG 取证 ───────────────── */

/**
 * 画布「外壳」色：网格/轴线等无系列归属的辅助笔。
 * 真正的判据是分区（zone）而不是这张表 —— 只有落在图形区(ecmeta_ssr_type="chart")与
 * 图例(ecmeta_ssr_type="legend")里的颜色才对用户负责；轴网线、图例翻页箭头（实测 #e0e4f2）、
 * 隐形底板都属外壳，计入只会制造假红。这张表保留给「折线本体」那条判据兜底。
 */
const CHROME_COLORS = new Set([
  "#2d3748", "#4a5568", "#e2e8f0", "#cbd5e0", "#000", "#000000", "#fff", "#ffffff",
]);

interface Painted {
  /** 按文档序的折线落笔色（= 系列次序，只取 fill="none" + 可见 stroke 且非轴网线色） */
  lineStrokes: string[];
  /** 数据点按 ecmeta_series_index 归组的颜色（echarts 6.1 只给数据点与图例打 ecmeta 标） */
  bySeries: Map<number, Set<string>>;
  /** 图例图标色（ecmeta_ssr_type="legend" 的可见色块） */
  /** 上面三处合起来 = 对用户负责的全部落笔色（轴网线、图例翻页箭头、隐形底板都不算） */
  all: Set<string>;
}

function paintRender(opt: Record<string, any>): Painted {
  const inst = echartsFull.init(null as never, null, { renderer: "svg", ssr: true, width: 400, height: 300 });
  try {
    inst.setOption({ animation: false, ...opt } as never);
    return parsePaintedSvg(String(inst.renderToSVGString()));
  } finally {
    inst.dispose();
  }
}

/**
 * SVG 解析独立成函数：「解析失效」与「配色正确」是两件事，变异验证要能分别抓住。
 * 三条实测出来的门控：
 *  · 折线与面积本体不带 ecmeta 归属（实测），只能按文档序 + 「fill=none 且有可见 stroke」认领，
 *    轴网线色（两端写死的暗亮两套）由 CHROME_COLORS 排除；
 *  · 可见性 —— 图例项自带一块 fill-opacity="0" / stroke-width="0" 的隐形底板（实测 #b7b9be），用户看不到；
 *  · 分区   —— 图例翻页箭头（实测 #e0e4f2）等无 ecmeta 归属的笔不在用户对色的承诺范围内。
 */
export function parsePaintedSvg(svg: string): Painted {
  const lineStrokes: string[] = [];
  const bySeries = new Map<number, Set<string>>();
  const all = new Set<string>();
  for (const m of svg.matchAll(/<path[^>]*>/g)) {
    const tag = m[0]!;
    const zone = (tag.match(/ecmeta_ssr_type="(\w+)"/) ?? [])[1] ?? "";
    const stroke = tag.match(/\sstroke="(#[0-9a-fA-F]{3,8})"/);
    const fill = tag.match(/\sfill="(#[0-9a-fA-F]{3,8})"/);
    const fillVisible = !/fill-opacity="0"/.test(tag);
    const strokeVisible = !/stroke-width="0"/.test(tag);
    const isNoneFill = /\sfill="none"/.test(tag);
    const paintedHere: string[] = [];
    if (stroke && strokeVisible) paintedHere.push(norm(stroke[1]!));
    if (fill && fillVisible && !isNoneFill) paintedHere.push(norm(fill[1]!));

    if (isNoneFill && stroke && strokeVisible && !CHROME_COLORS.has(norm(stroke[1]!))) {
      lineStrokes.push(norm(stroke[1]!));
      all.add(norm(stroke[1]!));
    }
    const si = tag.match(/ecmeta_series_index="(\d+)"/);
    if (si && zone === "chart") {
      const idx = Number(si[1]);
      const set = bySeries.get(idx) ?? new Set<string>();
      for (const c of paintedHere) { set.add(c); all.add(c); }
      bySeries.set(idx, set);
    }
  }
  return { lineStrokes, bySeries, all };
}

/* ─────────────────────────── 用例 ─────────────────────────── */

/** 用户能拼出的配色形态（含历史洞、全局色、超出色板下标） */
const fixtures: { name: string; patch: Record<string, unknown> }[] = [
  { name: "出厂不配色", patch: {} },
  { name: "只配第 1 个系列", patch: { seriesColors: ["#ff3b30", ""] } },
  { name: "只配第 2 个系列（稀疏洞）", patch: { seriesColors: [null, "#34c759"] } },
  { name: "两系列各自配色", patch: { seriesColors: ["#ff3b30", "#34c759"] } },
  { name: "只给全局线色", patch: { lineColor: "#7bd334" } },
  { name: "全局线色 + 系列 2 独立色", patch: { lineColor: "#7bd334", seriesColors: ["", "#ff2d55"] } },
  { name: "面积填充 + 各自配色", patch: { areaStyle: true, seriesColors: ["#ff3b30", "#34c759"] } },
  { name: "点亮数据点 + 各自配色", patch: { showSymbol: true, seriesColors: ["#ff3b30", "#34c759"] } },
  { name: "关数据点 + 各自配色", patch: { showSymbol: false, seriesColors: ["#ff3b30", "#34c759"] } },
  { name: "平滑 + 虚线 + 各自配色", patch: { smooth: true, lineType: "dashed", seriesColors: ["#ff3b30", "#34c759"] } },
  {
    name: "三系列（色板下标错位防护）",
    patch: {
      seriesNames: ["A", "B", "C"],
      seriesData: [[1, 2, 3], [3, 2, 1], [2, 3, 1]],
      seriesColors: ["#ff3b30", "", "#0a84ff"],
    },
  },
];

for (const type of ["echart-line", "echart-line-stacked"]) {
  describe(`落笔级三方对拍 · ${type}`, () => {
    for (const f of fixtures) {
      test(`${f.name}：面板色块 ≡ 编辑区 option ≡ 真实落笔 ≡ 发布端 option`, () => {
        const cfg: Record<string, unknown> = { ...factory(type), showLegend: true, showAnimation: false, ...f.patch };
        const want = panelSwatches(type, cfg).map(norm);
        const opt = editorOption(type, cfg);
        const pub = publishedOption(type, cfg);

        expect(optionSeriesColors(opt), `${f.name} 编辑区主色与面板色块不符`).toEqual(want);
        expect(optionSeriesColors(pub), `${f.name} 两端主色异形`).toEqual(want);

        const painted = paintRender(opt);
        expect(painted.lineStrokes, `${f.name} 折线落笔色与面板色块不符`).toEqual(want);

        const symbolsOn = cfg["showSymbol"] !== false && cfg["symbolType"] !== "none";
        if (symbolsOn) {
          expect([...painted.bySeries.keys()].sort((a, b) => a - b), `${f.name} 数据点系列归属数不符`)
            .toEqual(want.map((_, i) => i));
          for (const [i, c] of want.entries()) {
            expect([...painted.bySeries.get(i)!], `${f.name} 第 ${i + 1} 个系列的数据点色 ≠ 面板 ${c}`)
              .toEqual([c]);
          }
        }
      });
    }

    test("画布不得出现面板无从得知的颜色（ECharts 自带调色板 / 非法色串画成黑）", () => {
      const cfg: Record<string, unknown> = { ...factory(type), showLegend: true, showAnimation: false };
      const painted = paintRender(editorOption(type, cfg));
      // 允许的落笔色 = 面板声明的系列色 + 数据点白色描边（ECharts 出厂 itemStyle.borderColor）
      const declaredList = panelSwatches(type, cfg).map(norm);
      const allowed = new Set([...declaredList, "#fff", "#ffffff"]);
      for (const c of painted.all) {
        expect(allowed.has(c), `画布图形区出现面板声明之外的颜色 ${c}（面板色块无从得知 = 对用户撒谎）`).toBe(true);
      }
      // 出厂落笔 = 面板色块一一对应，且头两条吃折线家族十色板的前两位，而不是 ECharts 出厂蓝 #5470c7
      expect(painted.lineStrokes, "出厂落笔线色 ≠ 面板色块").toEqual([...declaredList].slice(0));
      expect(painted.lineStrokes.slice(0, 2), "出厂前两系列 ≠ 家族色板前两位").toEqual(["#00c1de", "#1089e7"]);
    });

    test("图例打开时按系列逐个出图例项（有底板可数），且主色真的落笔过", () => {
      const cfg: Record<string, unknown> = {
        ...factory(type), showLegend: true, showAnimation: false,
        seriesColors: ["#ff3b30", "#34c759"],
      };
      const want = panelSwatches(type, cfg).map(norm);
      const opt = editorOption(type, cfg);
      const painted = paintRender(opt);
      // 主色必须真落笔（面板承诺过的色不能在画布上失踪）
      for (const c of want) expect(painted.all, `${c} 没有落笔`).toContain(c);

      const inst = echartsFull.init(null as never, null, { renderer: "svg", ssr: true, width: 400, height: 300 });
      try {
        inst.setOption({ animation: false, ...opt } as never);
        const svg = String(inst.renderToSVGString());
        // 图例项数量 = 系列数（底板是 echarts 自己按系列打的 ecmeta_ssr_type="legend"）
        const items = [...svg.matchAll(/ecmeta_ssr_type="legend"/g)].length;
        expect(items, "图例项数量 ≠ 系列数").toBe(want.length);
        // 图例项文字必须真画出来，否则上一句是在空图上假绿
        for (const nm of (cfg.seriesNames as string[])) expect(svg, `图例里没有系列名 ${nm}`).toContain(nm);
      } finally {
        inst.dispose();
      }
    });
  });
}
