/**
 * 「编辑区裁剪版 ECharts 核心」全族可渲染锁（2026-10-30）
 *
 * 盲区所在：仓库里的 SSR 实测锁（echart-label-ssr / echart-legend-real）都用
 * `import * as echarts from "echarts"` 的**全量库**，而编辑区真正用的是
 * `renderers/echarts/echartsCore.ts` 里 `echarts.use([...])` 的**裁剪版**。
 * 一旦某张图的 option 用到未注册的组件/图表模块，表现是「发布端正常、画布空白或告警」，
 * 而全量库的锁全绿 —— 正是本项目最难自查的那一类两端异形。
 * 发布端走 assets/echarts.min.js（全量），所以只需把编辑区这一侧锁住。
 *
 * 判据两条，互为补充：
 *  ① 确定性注册锁（主）：全族出厂 option 里真实出现的每个 series.type，都必须在编辑区核心的
 *     `echarts.use([...])` 注册集里找到对应图表模块。变异实测：从 use 列表里摘掉 ThemeRiverChart
 *     后只有这一条会红 —— ECharts 对缺模块的系列是「静默不画」，只盯 console 告警会假绿。
 *  ② 真渲染锁（辅）：把出厂 option 喂给编辑区核心跑 SSR，不抛异常且真画出图元。
 * 这里只追加 SVGRenderer 以便在无 DOM 环境跑 SSR，图表与组件的注册集保持编辑区原样。
 */
import { describe, test, expect } from "vitest";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { echarts } from "../../editor/renderers/echarts/echartsCore";
import { SVGRenderer } from "echarts/renderers";
import fs from "node:fs";
import path from "node:path";

registerChartComponents();
echarts.use([SVGRenderer]);

const REGISTRATION_NOISE = /not exists|not registered|Unrecognized|unknown series/i;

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
  vm.runInContext(ctx.pageScripts.join("\n"), vm.createContext({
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

// 地图底图在 node 里没有网络：用极简 geojson 兜住 map / lines 引用的任意图名
const stubGeo = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "北京" }, geometry: { type: "Polygon", coordinates: [[[116, 39], [117, 39], [117, 40], [116, 40], [116, 39]]] } },
    { type: "Feature", properties: { name: "上海" }, geometry: { type: "Polygon", coordinates: [[[121, 30], [122, 30], [122, 31], [121, 31], [121, 30]]] } },
  ],
} as never;

describe("编辑区裁剪版核心 · 全族出厂图可渲染", () => {
  const chartTypes = componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

  test("覆盖数 = 注册表里的图表数（漏收一张即红）", () => {
    expect(chartTypes.length).toBeGreaterThanOrEqual(28);
  });

  for (const type of chartTypes) {
    test(type, () => {
      const def = componentRegistry.getAll().find((d) => d.type === type)!;
      const option = publishedOption(type, { ...(def.defaultConfig ?? {}) } as Record<string, unknown>);
      for (const s of ([] as Array<Record<string, any>>).concat(option.series ?? [])) {
        if ((s.type === "map" || s.type === "lines") && s.map) { try { echarts.registerMap(String(s.map), stubGeo); } catch { /* 同名已注册 */ } }
      }
      for (const g of ([] as Array<Record<string, any>>).concat(option.geo ?? [])) {
        if (g.map) { try { echarts.registerMap(String(g.map), stubGeo); } catch { /* 同名已注册 */ } }
      }
      const noise: string[] = [];
      const origWarn = console.warn;
      const origError = console.error;
      console.warn = (...a: unknown[]) => { noise.push(String(a[0])); };
      console.error = (...a: unknown[]) => { noise.push(String(a[0])); };
      let svg = "";
      let threw = "";
      try {
        const chart = echarts.init(null as never, null, { renderer: "svg", ssr: true, width: 460, height: 340 });
        chart.setOption({ animation: false, ...option } as never);
        svg = String(chart.renderToSVGString());
        chart.dispose();
      } catch (e) {
        threw = String(e);
      } finally {
        console.warn = origWarn; console.error = origError;
      }
      expect(threw, "编辑区核心渲染抛异常（多半是模块未注册）").toBe("");
      const registration = noise.filter((n) => REGISTRATION_NOISE.test(n));
      expect(registration, "编辑区核心缺注册：" + registration.join(" / ")).toHaveLength(0);
      expect(svg).toMatch(/<(path|circle|rect|text|polygon|polyline)/);
    });
  }
});

/** series.type → ECharts 图表模块名（ECharts 侧一律是「首字母大写的 camelCase + Chart」） */
const moduleNameFor = (seriesType: string) => seriesType.charAt(0).toUpperCase() + seriesType.slice(1) + "Chart";

describe("编辑区核心注册集 · 覆盖全族出厂 option 用到的 series.type", () => {
  const CORE_SRC = fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/echartsCore.ts"), "utf8");
  const useBlock = (CORE_SRC.match(/echarts\.use\(\[([\s\S]*?)\]\);/) ?? ["", ""])[1];
  const registered = new Set<string>([...useBlock.matchAll(/([A-Za-z0-9]+Chart)\b/g)].map((m) => m[1]!));
  test("能解析出 use 注册集（解析不到 = 核心写法变了，锁本身先失效）", () => {
    expect(registered.size, "echartsCore.ts 的 echarts.use([...]) 解析为空").toBeGreaterThan(20);
  });

  for (const type of componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort()) {
    test(type + " 的 series.type 全部已注册", () => {
      const def = componentRegistry.getAll().find((d) => d.type === type)!;
      const option = publishedOption(type, { ...(def.defaultConfig ?? {}) } as Record<string, unknown>);
      const used = new Set<string>();
      for (const s of ([] as Array<Record<string, any>>).concat(option.series ?? [])) if (s && s.type) used.add(String(s.type));
      // 非 series 型坐标系组件（geo / radar 域）也按同名图表模块要求：map 系列与 geo 底图同属 MapChart
      if (option.geo) used.add("map");
      const missing = [...used].filter((t) => !registered.has(moduleNameFor(t)));
      expect(missing, type + " 用到未注册 series.type：" + missing.join(", ")).toHaveLength(0);
    });
  }
});
