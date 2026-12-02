/**
 * 雷达图「填充透明度」生效范围契约锁（2026-10-30，假控件修复防回流）
 *
 * 修掉的真实缺陷：`areaOpacity` 原先只在**该系列配过自定义颜色**（override）时才参与着色，
 * 没配色时两端都把 alpha 写死成 "20"/"15" → 出厂状态下面板有这根滑块、拖动画面无任何反应
 * （运行时差分实测：areaOpacity 0.1 与 0.9 产出的 option 一字不差）。
 * 面板无条件承诺「填充透明度」却只对少数系列兑现 = 本项目最忌讳的假控件。
 *
 * 现在的口径（本文件四条锁一一钉住）：
 *  A 缺省 = 原行为：未写该键时产物与修复前逐字同形（未配色系列走写死 "20"/"15"，
 *    配色系列走 isDark?0.125:0.09 换算）→ 老实例画面与发布产物零变化；
 *  B 写过即对所有系列生效（含没配色的系列）；
 *  C 两端同判据：编辑区渲染器与发布端运行时用同一个「写过 or 覆盖色」判据（源码锁）；
 *  D 面板诚实：未写过时滑块显示值 = 实际生效值（defaultValue），不再显示 0 骗人。
 */
import { describe, test, expect } from "vitest";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

registerChartComponents();

const RADAR_RENDERER_SRC = fs.readFileSync(
  path.resolve(__dirname, "../../editor/renderers/echarts/RadarChartRenderer.tsx"), "utf8");

/** 跑真发布端 runtime，返回产出的最终 option */
function publishedOption(config: Record<string, unknown>): Record<string, any> {
  const comp: SceneComponent = {
    id: "c1", type: "echart-radar", name: "雷达图",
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
      addEventListener() {},
      head: { appendChild() {} },
    },
    window: { echarts: stub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(), setInterval: () => 0,
    fetch: () => new Promise(() => {}), console,
  }));
  expect(captured.length, "发布端 runtime 未产出 option").toBeGreaterThan(0);
  return captured[captured.length - 1] as Record<string, any>;
}

/** 出厂配置（theme: dark）；areaStyle 落在 series[0].data[i] 上（雷达是单 series 多 data） */
function radarData(config: Record<string, unknown> = {}): Array<Record<string, any>> {
  const def = componentRegistry.getAll().find((d) => d.type === "echart-radar")!;
  const cfg = { ...((def.defaultConfig ?? {}) as Record<string, unknown>), ...config };
  const opt = publishedOption(cfg);
  const series = ([] as Array<Record<string, any>>).concat(opt.series ?? []);
  const radar = series.find((s) => s.type === "radar") ?? series[0] ?? {};
  return ([] as Array<Record<string, any>>).concat(radar.data ?? []);
}
const alphaOf = (item: Record<string, any>): string => String((item.areaStyle ?? {}).color ?? "").slice(-2);

describe("雷达图 areaOpacity", () => {
  test("A 缺省 = 原行为：未写该键时暗色未配色系列仍是写死的 20", () => {
    const d = radarData();
    expect(d.length).toBeGreaterThan(1);
    for (const item of d) expect(alphaOf(item), "出厂暗色未配色 alpha").toBe("20");
  });

  test("A2 缺省 = 原行为：亮色未配色系列仍是写死的 15", () => {
    for (const item of radarData({ theme: "light" })) expect(alphaOf(item)).toBe("15");
  });

  test("A3 缺省 = 原行为：配了色但没调过透明度 → 暗 20 / 亮 17（原换算值，一字未改）", () => {
    const colors = ["#ff0000", "#00ff00"];
    for (const item of radarData({ seriesColors: colors })) expect(alphaOf(item)).toBe("20");
    for (const item of radarData({ theme: "light", seriesColors: colors })) expect(alphaOf(item)).toBe("17");
  });

  test("B 写过该键 → 对所有系列生效（含没配色的系列），且不再是原写死值", () => {
    const d = radarData({ areaOpacity: 0.9 });
    expect(d.length).toBeGreaterThan(1);
    for (const item of d) expect(alphaOf(item), "0.9×255=229.5 → round 230 → e6").toBe("e6");
    const l = radarData({ theme: "light", areaOpacity: 0.9 });
    for (const item of l) expect(alphaOf(item)).toBe("e6");
  });

  test("B2 写过 0（完全透明）也要真落地，不许被「空值」判据吞掉", () => {
    for (const item of radarData({ areaOpacity: 0 })) expect(alphaOf(item), "0 → 00").toBe("00");
  });

  test("C 两端同判据：编辑区与发布端都按「写过 or 覆盖色」选择 alpha", () => {
    expect(RADAR_RENDERER_SRC).toContain("areaOpacitySet || override");
    const codegen = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
    expect(codegen).toContain("(areaOpSetR || ovR)");
    // 且发布端不得再有「只有覆盖色才用 areaOpacity」的旧判据
    expect(codegen).not.toMatch(/ovR \? alphaHex\(areaOpR\)/);
  });

  test("D 面板诚实：滑块未写过时的显示值 = 实际生效值", () => {
    const def = componentRegistry.getAll().find((d) => d.type === "echart-radar")!;
    const f = (def.configSchema ?? []).find((x) => x.key === "areaOpacity")!;
    expect(f.defaultValue, "暗色主题实际缺省 0.125 → 面板不许显示 0").toBe(0.125);
    const scatter = componentRegistry.getAll().find((d) => d.type === "echart-scatter")!;
    const io = (scatter.configSchema ?? []).find((x) => x.key === "itemOpacity")!;
    expect(io.defaultValue, "未写该键时两端都不产 opacity = 全不透明").toBe(1);
  });
});
