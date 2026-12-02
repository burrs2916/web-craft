/**
 * 折线族五图「编辑区真管线 option ≡ 发布端真 runtime option」逐叶子常驻锁（2026-10-30）
 *
 * 起因（真机像素比对的结案锁）：历轮「两端同形」都停在函数级同配置比对，从未在真实浏览器里
 * 把两条路径真渲染出来对过像素。本轮用真 Chrome + 真 echarts@6 对五张折线图做像素直方图比对，
 * 当场抓出三批真异形（全部已修，本锁逐图逐键锁死防回流）：
 *  ① init 主题分裂：INDUSTRIAL/line 分流只认 line/line-stacked 两型，极坐标/数据集/迷你图
 *     暗色实例发布端吃内置 dark 主题（坐标文字 rgba(255,255,255,.45) 系 vs 编辑区 #a0aec0 系、
 *     未配色系列整套换色板）→ LINE_THEMELESS_TYPES 白名单修复（由 echart-line-basic B 组另锁）。
 *  ② dataset 分支用 mkGrid()/mkValueAxis()（百分比网格 + containLabel + rgba 标签），与编辑区
 *     dataset 分支的 30/10/45/25 像素网格 + #2d3748 分隔线 + #a0aec0 标签整套分裂。
 *  ③ 缺省字段门控不齐：symbolSize（画布 6 / 发布 4）、areaStyle 缺省透明度（0.25 vs 0.2/0.15）、
 *     tooltip「真值才开 vs 显式 false 才关」、sparkline 多写 grid.right、dataset 系列少写 step/stack。
 *
 * 判据：编辑区侧走 LineChartRenderer 函数体同序管线（convertPropsToConfig → buildLineChartOption
 * → applyDatasetAxisCfg → applySeriesLabel），发布端侧真跑 codegen runtime（vm 喂 document/echarts
 * 桩抓 setOption 产出）。两侧 JSON 归一后逐叶子比对；「一侧空值、另一侧缺键」视为相等（ECharts 语义），
 * 除此之外一个键都不许多、不许少。出厂 + 改值两批配置各自全绿。
 *
 * ⚠ datasetTransform「进阶透传档」（组合条件/parser/lookup）的两端系列推断差异是有意保留的
 * 逃生舱边界（面板挂徽章说明），不在本锁零差面内 —— 用例刻意不喂透传档。
 */
import { describe, test, expect, beforeAll } from "vitest";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { convertPropsToConfig, applyDatasetAxisCfg } from "../../editor/renderers/echarts/LineChartRenderer";
import { buildLineChartOption, detectMode } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import { applySeriesLabel } from "../../editor/renderers/echarts/chartLabelConfig";
import { calcFontScale } from "../../editor/renderers/echarts/echartsCore";

beforeAll(() => registerChartComponents());

const LINE_ALL = ["echart-line", "echart-line-stacked", "echart-line-polar", "echart-line-dataset", "echart-line-sparkline"];

/* ─────────────── 发布端：真 codegen + 真 runtime（vm 抓 setOption） ─────────────── */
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
    window: { echarts: stub, addEventListener: () => {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(), setInterval: () => 0,
    fetch: () => new Promise(() => {}), console,
  }));
  // JSON 归一：runtime 对象里「键在值 undefined」= 未写，与编辑区 JSON 归一同判据
  return JSON.parse(JSON.stringify(captured[captured.length - 1] ?? {})) as Record<string, any>;
}

/* ─────────────── 编辑区：LineChartRenderer 函数体同序管线 ─────────────── */
function editorOption(cfg: Record<string, unknown>): Record<string, any> {
  const cc = convertPropsToConfig(cfg);
  const isDark = cfg.theme !== "light";
  const scale = calcFontScale(400, 300);
  const opt = buildLineChartOption(cc, isDark, scale) as unknown as Record<string, any>;
  applyDatasetAxisCfg(cfg, opt);
  const mode = detectMode(cc);
  if (mode === "normal" && !cfg.datasetSource) {
    applySeriesLabel(cfg, (opt.series ?? []) as Record<string, unknown>[], { positions: ["top", "bottom", "left", "right", "inside"] });
  }
  return JSON.parse(JSON.stringify(opt));
}

/* ─────────────── 逐叶子比对（空值等价规则显式声明，不许悄悄扩大） ─────────────── */
function isEmpty(v: unknown): boolean {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as object).length === 0;
  return false;
}
function ser(v: unknown): string {
  try { return JSON.stringify(v) ?? "undefined"; } catch { return "unserializable"; }
}
function diffLeaves(a: unknown, b: unknown, path: string, out: string[]): void {
  if (isEmpty(a) && isEmpty(b)) return;
  const ta = Array.isArray(a) ? "arr" : typeof a;
  const tb = Array.isArray(b) ? "arr" : typeof b;
  if (ta !== tb || ta === "string" || ta === "number" || ta === "boolean" || ta === "undefined") {
    if (ser(a) !== ser(b)) out.push(`${path}: 编辑=${ser(a)} 发布=${ser(b)}`);
    return;
  }
  if (ta === "arr") {
    const n = Math.max((a as unknown[]).length, (b as unknown[]).length);
    for (let i = 0; i < n; i++) diffLeaves((a as unknown[])[i], (b as unknown[])[i], `${path}[${i}]`, out);
    return;
  }
  const keys = new Set([...Object.keys((a ?? {}) as object), ...Object.keys((b ?? {}) as object)]);
  for (const k of keys) diffLeaves((a as any)?.[k], (b as any)?.[k], `${path}.${k}`, out);
}

const factoryOf = (t: string): Record<string, unknown> =>
  JSON.parse(JSON.stringify(componentRegistry.get(t)!.defaultConfig ?? {}));

describe("折线族五图 · 出厂配置两端 option 逐叶子零漂移", () => {
  for (const t of LINE_ALL) {
    test(`${t} 出厂配置逐叶子一致`, () => {
      const cfg = factoryOf(t);
      const out: string[] = [];
      diffLeaves(editorOption(cfg), publishedOption(t, cfg), "", out);
      expect(out, `两端差异：\n${out.join("\n")}`).toEqual([]);
    });
  }
});

describe("折线族五图 · 改值配置两端 option 逐叶子零漂移", () => {
  // 每项 = [名称, patch, 适用类型（空 = 全部）]。「缩放」只给真提供该控件的图：
  // chartCommonFields({cartesian:false}) 对极坐标/迷你图不产出数据缩放两项（面板没有的键不进零差面）。
  const PATCHES: [string, Record<string, unknown>, string[]?][] = [
    ["独立色+全局色", { seriesColors: ["#FF3B30", ""], lineColor: "#0A0A0A" }],
    ["面积开启", { areaStyle: true }],
    ["面积+透明度", { areaStyle: true, areaOpacity: 0.6 }],
    ["显示数据点+形状大小", { showSymbol: true, symbolType: "diamond", symbolSize: 10 }],
    ["提示框显式关", { showTooltip: false }],
    ["图例+位置", { showLegend: true, legendPosition: "bottom-right" }],
    ["缩放开启", { showDataZoom: true, dataZoomType: "inside" }, ["echart-line", "echart-line-stacked", "echart-line-dataset"]],
    ["背景色+动画时长", { backgroundColor: "#101020", animationDuration: 800 }],
  ];
  for (const t of LINE_ALL) {
    for (const [name, patch, only] of PATCHES) {
      if (only && !only.includes(t)) continue;
      test(`${t} · ${name}`, () => {
        const cfg = { ...factoryOf(t), ...patch };
        const out: string[] = [];
        diffLeaves(editorOption(cfg), publishedOption(t, cfg), "", out);
        expect(out, `两端差异：\n${out.join("\n")}`).toEqual([]);
      });
    }
  }
});
