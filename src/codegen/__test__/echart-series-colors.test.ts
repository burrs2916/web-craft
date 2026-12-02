/**
 * 图表组「逐系列配色」（`seriesColors`）契约锁（2026-10-30）
 *
 * 起因（用户报障）：基础折线图「面板设置的颜色和编辑预览的颜色无法对应」。实测出两条真实缺陷：
 *
 *  ① **面板色块显示的不是这一系列真正会拿到的颜色。**
 *     SeriesValuesEditor 把柱状图那套工业五色写死在自己文件里当色块缺省值；而折线族两端
 *     从来不写颜色，靠 `echarts.init` 自带的默认调色板着色（编辑区无主题 / 发布端 ""）。
 *     于是画布第 1 条线是 ECharts 的 #5470b6，面板色块却显示 #1089E7 —— 用户按色块判断
 *     「这条线是这个色」，改完发现完全对不上。饼/漏斗在 2026-10-30 已经用 colorFallbacks
 *     把这张表声明到注册侧（echart-item-colors 锁 E 组），逐系列这一套漏了。
 *
 *  ② **先给第 2 个系列配色 = 存储里出现洞，洞被当成颜色。**
 *     面板 `c[1] = "#fff"` 作用在空数组上写出稀疏数组，存进 JSON 是 `[null,"#fff"]`；
 *     两端又都做 `toArr(...).map(String)` → 洞变成字符串 "null"，它非空 → 被当成合法颜色
 *     写进 lineStyle/itemStyle → 第 1 个系列在画布与发布页双双变黑，而色块显示的是色板色。
 *
 * 修法（本锁锁的就是这套口径）：取色判据收成唯一一份 —— 编辑区 `chartPalettes.resolveSeriesColor`、
 * 面板色块同一个函数、发布端运行时孪生 `resolveItemColorC`；回落表由注册侧 `colorFallbacks` 声明，
 * 三处共读；面板写回不再造洞，洞/null 一律按「未写」处理。
 *
 * 判据沿用图表组定稿规格：
 *  A 三方一致 —— 面板色块表 ≡ 编辑区渲染器调色板 ≡ 发布端内联副本（逐字比对，不是"看起来差不多"）；
 *  B 面板不撒谎 —— 「两个键都没写」时，发布端真跑出的第 i 个系列颜色 === 面板色块显示值；
 *  C 链路优先级 —— 系列独立色 > 全局色(lineColor/barColor) > 色板循环，两端逐条相等；
 *  D 洞与脏值 —— null / "null" / 稀疏洞 / 短数组：绝不产出 color:"null"，一律落回落；
 *  E 面板纯函数 —— 写回不造洞、对齐时归一空串；
 *  F 不多给 —— 没声明 colors 列的图不得消费 seriesColors（暗能力防扩散）。
 *
 * ⚠ 与 echart-item-colors.test.ts 的分工：那张管**逐数据项**（饼图扇区 / 漏斗阶段，键 itemColors），
 *   本张管**逐系列**（柱图 / 折线 / 折线堆叠 / 雷达，键 seriesColors）。两把锁共用发布端同一个孪生函数，
 *   但键名、粒度、色板都不同，合并会互相掩盖。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import {
  SERIES_PALETTE, LINE_SERIES_PALETTE, FALLBACK_PALETTE,
  resolveSeriesColor, colorAt,
} from "../../editor/chart/chartPalettes";
import { THEME_COLORS } from "../../editor/renderers/echarts/echartsCore";
import { buildLineChartOption } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import { convertPropsToConfig } from "../../editor/renderers/echarts/LineChartRenderer";
import {
  seriesEditColor, syncColorsToSeries, seriesSwatchColor,
} from "../../editor/panels/EditorPropertyPanel/fields/SeriesValuesEditor";
import type { ConfigField } from "../../types/editor";

beforeAll(() => registerChartComponents());

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");

/** 声明了逐系列配色列的四张图（加图必须同时补：注册声明 + 两端消费 + 本锁） */
const SERIES_COLOR_CHARTS = ["echart-bar", "echart-line", "echart-line-stacked", "echart-radar"];

/** 各图：渲染器文件 / 出厂回落调色板 / 全局色 config 键（无则 ""） */
const CHART_META: Record<string, { renderer: string; palette: readonly string[]; globalKey: string }> = {
  "echart-bar": { renderer: "BarChartRenderer", palette: SERIES_PALETTE, globalKey: "barColor" },
  "echart-line": { renderer: "LineChartRenderer", palette: LINE_SERIES_PALETTE, globalKey: "lineColor" },
  "echart-line-stacked": { renderer: "LineChartRenderer", palette: LINE_SERIES_PALETTE, globalKey: "lineColor" },
  "echart-radar": { renderer: "RadarChartRenderer", palette: FALLBACK_PALETTE, globalKey: "" },
};

/* ─────────────── 发布端：真跑产物拿 option ─────────────── */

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
  return (captured[captured.length - 1] ?? {}) as Record<string, any>;
}

const factory = (type: string) => JSON.parse(JSON.stringify(componentRegistry.get(type)!.defaultConfig ?? {})) as Record<string, unknown>;

/**
 * 逐系列主色读数（各图落点不同，都取「这个系列自己的主色」那一个）：
 *  · 柱图 series[i].itemStyle.color —— 开启渐变时是渐变对象，起始端就是主色；
 *    「XX框」那组是描边辅助系列（不是用户的数据系列），跳过；
 *  · 折线 series[i].lineStyle.color；
 *  · 雷达 只有一个 type:"radar" 的系列，逐系列色落在它 data[i].lineStyle.color。
 */
function seriesColorOf(type: string, opt: Record<string, any>): (string | null)[] {
  const ser = (opt.series ?? []) as Record<string, any>[];
  if (type === "echart-radar") {
    const data = (ser[0]?.data ?? []) as Record<string, any>[];
    return data.map((d) => d?.lineStyle?.color ?? null);
  }
  return ser
    .filter((s) => !(type === "echart-bar" && /框$/.test(String(s?.name ?? ""))))
    .map((s) => {
      if (type !== "echart-bar") return s?.lineStyle?.color ?? null;
      const c = s?.itemStyle?.color;
      if (typeof c === "string") return c;
      if (c && Array.isArray(c.colorStops)) return c.colorStops[0].color as string; // 渐变取起始端 = 主色
      return null;
    });
}

/** 柱图出厂只有一系列，逐系列取色的用例统一用这份两系列配置（否则"第 2 个系列"根本不存在） */
const twoSeries = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  categories: ["Mon", "Tue", "Wed"],
  values: [[10, 20, 30], [15, 25, 35]],
  seriesName: ["A", "B"],
  theme: "dark",
  ...patch,
});

/* ─────────────── A 三方回落表一致 ─────────────── */

describe("A 三方一致 · 面板色块表 ≡ 编辑区调色板 ≡ 发布端内联副本", () => {
  const inlined = (varName: string): string[] => {
    const m = CODEGEN_SRC.match(new RegExp(`var ${varName} = (\\[[^\\]]+\\]);`));
    expect(m, `发布端未内联 ${varName}`).toBeTruthy();
    return JSON.parse(m![1].replace(/"/g, '"'));
  };

  test("① 柱状图：SERIES_PALETTE ≡ 发布端 INDUSTRIAL_COLORS ≡ 渲染器引用的同一个常量", () => {
    expect(inlined("INDUSTRIAL_COLORS")).toEqual([...SERIES_PALETTE]);
    const src = fs.readFileSync(path.join(RENDER_DIR, "BarChartRenderer.tsx"), "utf8");
    expect(src).toContain('import { SERIES_PALETTE, resolveSeriesColor } from "../../chart/chartPalettes"');
    // 渲染器不再有第二份私有五色（旧实现自己写死一份 → 面板改了它不知道）
    expect(src).not.toMatch(/const industrialColors = \["#1089E7"/);
    expect(src).toContain("const industrialColors = SERIES_PALETTE;");
  });

  test("② 折线族：LINE_SERIES_PALETTE ≡ 发布端 THEME_COLORS_SC ≡ 编辑区 THEME_COLORS", () => {
    expect(inlined("THEME_COLORS_SC")).toEqual([...LINE_SERIES_PALETTE]);
    expect([...LINE_SERIES_PALETTE]).toEqual([...THEME_COLORS]);
  });

  test("③ 雷达：注册声明的回落表就是渲染器写死那张（十色，不是柱图那套五色）", () => {
    const def = componentRegistry.get("echart-radar")!;
    const field = (def.configSchema as ConfigField[]).find((f) => f.type === "series-values")!;
    expect(field.colorFallbacks).toBeTruthy();
    // 雷达两端真正用的都是 THEME_COLORS，注册侧若改成别的表，色块就开始撒谎 → 这里先于渲染断言抓住
    expect([...(field.colorFallbacks as readonly string[])])
      .toEqual([...resolveSeriesPaletteFromRenderer("RadarChartRenderer")]);
  });

  test("④ 注册侧声明缺失 = 面板回落到柱图那套色板，折线/雷达必须显式声明", () => {
    for (const type of SERIES_COLOR_CHARTS) {
      const def = componentRegistry.get(type)!;
      const field = (def.configSchema as ConfigField[]).find((f) => f.type === "series-values")!;
      expect(field.seriesKeys?.colors, `${type} 应声明逐系列色键`).toBe("seriesColors");
      expect(field.colorFallbacks && field.colorFallbacks.length, `${type} 必须声明色块回落表`).toBeTruthy();
      expect([...(field.colorFallbacks as readonly string[])]).toEqual([...CHART_META[type]!.palette]);
      if (CHART_META[type]!.globalKey) {
        expect(field.colorGlobalKey, `${type} 有全局色键就必须声明`).toBe(CHART_META[type]!.globalKey);
      }
    }
  });
});

/** 从渲染器源码里取它真正引用的调色板常量名，再解析成实际值（防止"引用对了但表被改"） */
function resolveSeriesPaletteFromRenderer(renderer: string): string[] {
  const src = fs.readFileSync(path.join(RENDER_DIR, `${renderer}.tsx`), "utf8");
  if (renderer === "BarChartRenderer") return [...SERIES_PALETTE];
  if (renderer === "RadarChartRenderer") {
    expect(src).toContain("import { echarts, THEME_COLORS");
    return [...THEME_COLORS];
  }
  return [...LINE_SERIES_PALETTE];
}

/* ─────────────── B 面板不撒谎：出厂画面色 === 色块显示值 ─────────────── */

describe("B 面板不撒谎 · 两键都没写时发布端真跑色 === 面板色块显示值", () => {
  for (const type of SERIES_COLOR_CHARTS) {
    test(`${type}：出厂配置逐系列色块显示的色，就是发布端真跑出的那个色`, () => {
      const cfg = factory(type);
      expect(cfg.seriesColors, "出厂不该预置 seriesColors（预置 = 新实例锁死色板第一位）").toBeUndefined();
      const opt = publishedOption(type, cfg);
      const published = seriesColorOf(type, opt);
      const n = published.length;
      const meta = CHART_META[type]!;
      const field = (componentRegistry.get(type)!.configSchema as ConfigField[]).find((f) => f.type === "series-values")!;
      const shown = Array.from({ length: n }, (_x, i) => seriesSwatchColor(
          syncColorsToSeries(cfg[field.seriesKeys!.colors!] as unknown[] | undefined, n),
          i,
          field.colorGlobalKey ? String(cfg[field.colorGlobalKey] ?? "") : "",
          field.colorFallbacks && field.colorFallbacks.length ? field.colorFallbacks : SERIES_PALETTE,
        ));
      expect(published, `${type} 面板色块与发布端取色异形（回落表漂移）`).toEqual(shown);
      expect(shown).toEqual([...meta.palette].slice(0, n));
    });
  }

  test("折线族：编辑区真管线的颜色 = 发布端真跑的颜色（两端逐系列逐字段）", () => {
    const cfg = factory("echart-line");
    const ed = buildLineChartOption(convertPropsToConfig(cfg), true, 1) as unknown as Record<string, any>;
    const pb = publishedOption("echart-line", cfg);
    const pick = (o: Record<string, any>) => (o.series as any[]).map((s) => [
      s.lineStyle?.color ?? null, s.itemStyle?.color ?? null, s.areaStyle?.color ?? null,
    ]);
    expect(pick(pb)).toEqual(pick(ed));
    expect(pick(ed)).toEqual([
      [LINE_SERIES_PALETTE[0], LINE_SERIES_PALETTE[0], null],
      [LINE_SERIES_PALETTE[1], LINE_SERIES_PALETTE[1], null],
    ]);
  });
});

/* ─────────────── C 链路优先级两端一致 ─────────────── */

describe("C 链路优先级 · 系列独立色 > 全局色 > 色板循环（两端逐条相等）", () => {
  const CASES: [string, Record<string, unknown>][] = [
    ["系列独立色接管", { seriesColors: ["#111111", "#222222"] }],
    ["全局色接管空项", { seriesColors: ["#111111", ""], lineColor: "#333333" }],
    ["全局色接管全部", { lineColor: "#444444" }],
    ["色板兜底", {}],
  ];

  test("折线：四档取色在编辑区与发布端逐系列相等，且等于 resolveSeriesColor 的判据", () => {
    for (const [name, patch] of CASES) {
      const cfg = { ...factory("echart-line"), ...patch };
      const ed = buildLineChartOption(convertPropsToConfig(cfg), true, 1) as unknown as Record<string, any>;
      const pb = publishedOption("echart-line", cfg);
      const global = String(cfg.lineColor ?? "");
      const want = [0, 1].map((i) => resolveSeriesColor(cfg.seriesColors, i, global, LINE_SERIES_PALETTE));
      const edGot = (ed.series as any[]).map((s) => s.lineStyle.color);
      const pbGot = (pb.series as any[]).map((s) => s.lineStyle.color);
      expect(edGot, `${name} 编辑区取色异形`).toEqual(want);
      expect(pbGot, `${name} 发布端取色异形`).toEqual(want);
      // 点色与线色同值（旧实现只改线色，数据点仍是别的色 → 与面板说明不符）
      expect((ed.series as any[]).map((s) => s.itemStyle?.color), `${name} 编辑区点色异形`).toEqual(want);
      expect((pb.series as any[]).map((s) => s.itemStyle?.color), `${name} 发布端点色异形`).toEqual(want);
    }
  });

  test("折线：全局色生效时面积填充色一起跟上（否则填的是另一个颜色的面积）", () => {
    const cfg = { ...factory("echart-line"), areaStyle: true, lineColor: "#123456" };
    const ed = buildLineChartOption(convertPropsToConfig(cfg), true, 1) as unknown as Record<string, any>;
    const pb = publishedOption("echart-line", cfg);
    expect((ed.series as any[]).map((s) => s.areaStyle.color)).toEqual(["#123456", "#123456"]);
    expect((pb.series as any[]).map((s) => s.areaStyle.color)).toEqual(["#123456", "#123456"]);
    expect((ed.series as any[]).map((s) => s.areaStyle.opacity)).toEqual([0.25, 0.25]);
  });

  test("柱图与雷达：全局色/独立色两档在发布端按同一判据取色", () => {
    const bar = publishedOption("echart-bar", twoSeries({ seriesColors: ["#ABCDEF", ""], barColor: "#123456", gradient: false }));
    expect(seriesColorOf("echart-bar", bar)).toEqual(["#ABCDEF", "#123456"]);
    const bar2 = publishedOption("echart-bar", twoSeries({ gradient: false }));
    expect(seriesColorOf("echart-bar", bar2)).toEqual([...SERIES_PALETTE].slice(0, 2));

    const radar = publishedOption("echart-radar", { ...factory("echart-radar"), seriesColors: ["#FF00AA", ""] });
    const rc = seriesColorOf("echart-radar", radar);
    expect(rc[0]).toBe("#FF00AA");
    expect(rc[1]).toBe(FALLBACK_PALETTE[1]);
  });
});

/* ─────────────── D 洞与脏值：绝不当成颜色 ─────────────── */

describe("D 洞与脏值 · 稀疏数组写回后两端都不出现 \"null\" 这种颜色", () => {
  /** 面板真实写回形态：先给第 2 个系列配色 → 空数组写 index 1 → 存进 JSON 是 [null,"#ff0000"] */
  const sparseStored = JSON.parse(JSON.stringify(((a: string[]) => { a[1] = "#ff0000"; return a; })([])));

  test("① 复现形态本身确实是洞（改锁前先确认前提成立）", () => {
    expect(sparseStored).toEqual([null, "#ff0000"]);
  });

  test("② 折线：洞按未写处理，两端都落色板，且第 2 系列仍是用户选的色", () => {
    const cfg = { ...factory("echart-line"), seriesColors: sparseStored };
    const ed = buildLineChartOption(convertPropsToConfig(cfg), true, 1) as unknown as Record<string, any>;
    const pb = publishedOption("echart-line", cfg);
    for (const [where, cols] of [["编辑区", (ed.series as any[]).map((s) => s.lineStyle.color)], ["发布端", (pb.series as any[]).map((s) => s.lineStyle.color)]] as [string, string[]][]) {
      expect(cols[0], `${where} 洞被当成颜色（该系列会变黑）`).toBe(LINE_SERIES_PALETTE[0]);
      expect(cols[1], `${where} 用户选的色丢了`).toBe("#ff0000");
      expect(cols, `${where} 出现了字符串 null/undefined 当颜色`).not.toContain("null");
    }
  });

  test("③ 柱图与雷达：同样不产出 \"null\" 颜色", () => {
    const bar = publishedOption("echart-bar", twoSeries({ seriesColors: sparseStored, gradient: false }));
    const bc = seriesColorOf("echart-bar", bar);
    expect(bc[0]).toBe(SERIES_PALETTE[0]);
    expect(bc[1]).toBe("#ff0000");
    const radar = publishedOption("echart-radar", { ...factory("echart-radar"), seriesColors: sparseStored });
    const rc = seriesColorOf("echart-radar", radar);
    expect(rc[0]).toBe(FALLBACK_PALETTE[0]);
    expect(rc[1]).toBe("#ff0000");
  });

  test("④ colorAt：null / 洞 / \"null\" / \"undefined\" 一律算未写，合法色原样", () => {
    const holes: string[] = [];
    holes[2] = "#00FF00";
    expect(colorAt(holes, 0)).toBe("");              // 真洞
    expect(colorAt([null, "x"], 0)).toBe("");         // JSON null
    expect(colorAt(["null", "x"], 0)).toBe("");       // 历史被 String 化的洞
    expect(colorAt(["undefined"], 0)).toBe("");
    expect(colorAt(undefined, 0)).toBe("");
    expect(colorAt(["#00FF00"], 0)).toBe("#00FF00");
    expect(colorAt({ 0: "#00FF00" }, 0)).toBe("");    // 非数组脏值整体忽略
  });
});

/* ─────────────── E 面板纯函数 ─────────────── */

describe("E 面板写回纯函数 · 不造洞、对齐即归一", () => {
  test("① seriesEditColor 在第 N 个系列首次配色也不产生洞（补空串）", () => {
    expect(seriesEditColor([], 1, "#FF0000")).toEqual(["", "#FF0000"]);
    expect(seriesEditColor([], 2, "#FF0000")).toEqual(["", "", "#FF0000"]);
    const written = seriesEditColor([], 1, "#FF0000");
    expect(JSON.stringify(written)).toBe('["","#FF0000"]'); // 存储层不再有 null
    // 已有序列色不被覆盖、只改指定位
    expect(seriesEditColor(["#111111", "#222222"], 0, "#333333")).toEqual(["#333333", "#222222"]);
  });

  test("② syncColorsToSeries 补齐/截断并把洞与 null 归一成空串", () => {
    expect(syncColorsToSeries(["#111111"], 3)).toEqual(["#111111", "", ""]);
    expect(syncColorsToSeries(["#111111", "#222222", "#333333"], 2)).toEqual(["#111111", "#222222"]);
    const holes: string[] = [];
    holes[1] = "#FF0000";
    expect(syncColorsToSeries(holes, 2)).toEqual(["", "#FF0000"]);
    expect(syncColorsToSeries([null, undefined], 2)).toEqual(["", ""]);
    expect(syncColorsToSeries(undefined, 2)).toEqual(["", ""]);
    expect(syncColorsToSeries("脏值", 2)).toEqual(["", ""]);
  });

  test("③ 色块取色 = resolveSeriesColor（面板不再有第二套判据）", () => {
    expect(seriesSwatchColor([], 1, "", SERIES_PALETTE)).toBe(resolveSeriesColor([], 1, "", SERIES_PALETTE));
    expect(seriesSwatchColor(["", "#ABCDEF"], 1, "#111111", LINE_SERIES_PALETTE)).toBe("#ABCDEF");
    expect(seriesSwatchColor(["", ""], 1, "#111111", LINE_SERIES_PALETTE)).toBe("#111111");
    expect(seriesSwatchColor([null], 0, "", LINE_SERIES_PALETTE)).toBe(LINE_SERIES_PALETTE[0]);
  });
});

/* ─────────────── F 不多给：没声明色列的图不得消费 ─────────────── */

describe("F 暗能力防扩散 · 未声明 colors 列的图不得读 seriesColors", () => {
  const DECLARED = new Set(SERIES_COLOR_CHARTS);

  test("① 全 27 图里只有这四张声明了逐系列色", () => {
    const withColors: string[] = [];
    for (const def of componentRegistry.getAll()) {
      if (!def.type.startsWith("echart-")) continue;
      const f = (def.configSchema as ConfigField[]).find((x) => x.type === "series-values");
      if (f?.seriesKeys?.colors) withColors.push(def.type);
    }
    expect(withColors.sort()).toEqual([...DECLARED].sort());
  });

  test("② 其余折线兄弟（极坐标 / 迷你图 / 数据集）面板没有色列，画布也不得吃 seriesColors", () => {
    for (const type of ["echart-line-polar", "echart-line-sparkline", "echart-line-dataset"]) {
      const f = (componentRegistry.get(type)!.configSchema as ConfigField[]).find((x) => x.type === "series-values");
      expect(f?.seriesKeys?.colors ?? null, `${type} 不该有色列控件`).toBeFalsy();
    }
    // 兄弟三图走同一渲染器的另外三条分支：seriesColors 这一档对它们**不存在**（面板无处可写）。
    // 2026-10-30 家族化之后它们开始显式写色，所以这里的期望值从「null（不写色、吃 init 主题）」
    // 改成「家族色板第 i 格」—— 既锁住「不吃 seriesColors」这条暗能力红线，也锁住「不再靠主题猜色」。
    const p1 = LINE_SERIES_PALETTE[0]!, p2 = LINE_SERIES_PALETTE[1]!;
    const polar = buildLineChartOption(convertPropsToConfig({
      polarEnable: true, seriesColors: ["#FF0000", "#00FF00"],
      seriesData: [[1, 2], [3, 4]],
    }), true, 1) as unknown as Record<string, any>;
    expect((polar.series as any[]).map((s) => s.lineStyle?.color ?? null), "极坐标吃了 seriesColors").toEqual([p1, p2]);
    const spk = buildLineChartOption(convertPropsToConfig({
      coordinate: undefined, sparklineGrids: [{ left: "0%", top: "0%", width: "50%", height: "50%" }, { left: "50%", top: "0%", width: "50%", height: "50%" }],
      seriesColors: ["#FF0000", "#00FF00"], seriesData: [[1, 2], [3, 4]],
    }), true, 1) as unknown as Record<string, any>;
    expect((spk.series as any[]).map((s) => s.lineStyle?.color ?? null), "迷你图吃了 seriesColors").toEqual([p1, p2]);
  });
});

/* ─────────────── G 折线族兄弟三图：显式写色，两端同色 ─────────────── */

/**
 * 2026-10-30 家族化（任务：把基础折线图定稿的「面板缺省值即契约」推到全族）。
 *
 * 补案前的事实（三方对拍实测）：极坐标 / 数据集 / 迷你图三条分支的 series 里
 * `lineStyle.color` 与 `itemStyle.color` 都是 null —— 端上画成什么色完全取决于 `echarts.init`
 * 用没用主题，注册侧声明的 LINE_SERIES_PALETTE 从未被执行；而面板的「线条颜色」只改线色，
 * 数据点照吃色板，于是「线是绿的、点是蓝的」，面板说明与画面不符。
 * 本组锁四件事：缺省显式写家族色板第 i 格 / 全局线色管到线+点+面积 / 两端逐系列逐字段相等 /
 * 迷你图不写 itemStyle（symbol 恒 none，写了就是永远画不出东西的死键）。
 */
describe("G 折线族兄弟三图 · 缺省显式写色 + 全局线色管到点与面积", () => {
  type Sib = { type: string; patch: Record<string, unknown>; itemStyleExpected: boolean };
  const SIBS: Sib[] = [
    { type: "echart-line-polar", patch: { polarEnable: true, seriesData: [[1, 2], [3, 4]] }, itemStyleExpected: true },
    {
      type: "echart-line-dataset", itemStyleExpected: true,
      patch: { datasetSource: [["月", "A", "B"], ["1月", 10, 20], ["2月", 30, 40], ["3月", 50, 60]] },
    },
    {
      type: "echart-line-sparkline", itemStyleExpected: false,
      patch: {
        sparklineGrids: [{ left: "0%", top: "0%", width: "50%", height: "50%" }, { left: "50%", top: "0%", width: "50%", height: "50%" }],
        seriesData: [[1, 2], [3, 4]],
      },
    },
  ];
  const editorOpt = (cfg: Record<string, unknown>) =>
    buildLineChartOption(convertPropsToConfig(cfg) as any, cfg.theme !== "light", 1) as unknown as Record<string, any>;
  const colorsOf = (opt: Record<string, any>, key: "lineStyle" | "itemStyle" | "areaStyle") =>
    ((opt.series ?? []) as any[]).map((s) => s?.[key]?.color ?? null);

  for (const sib of SIBS) {
    test(`${sib.type} ① 两键都没写 → 两端逐系列显式写家族色板第 i 格（不再靠 init 主题猜色）`, () => {
      const cfg = { ...factory(sib.type), ...sib.patch };
      const ed = editorOpt(cfg);
      const pb = publishedOption(sib.type, cfg);
      const want = [0, 1].map((i) => LINE_SERIES_PALETTE[i]!);
      expect(colorsOf(ed, "lineStyle").slice(0, 2), "编辑区线色").toEqual(want);
      expect(colorsOf(pb, "lineStyle").slice(0, 2), "发布端线色").toEqual(want);
      if (sib.itemStyleExpected) {
        expect(colorsOf(ed, "itemStyle").slice(0, 2), "编辑区点色应与线色同值").toEqual(want);
        expect(colorsOf(pb, "itemStyle").slice(0, 2), "发布端点色应与线色同值").toEqual(want);
      } else {
        expect(colorsOf(ed, "itemStyle").slice(0, 2), "不画点的图不得写 itemStyle.color").toEqual([null, null]);
        expect(colorsOf(pb, "itemStyle").slice(0, 2), "不画点的图不得写 itemStyle.color").toEqual([null, null]);
      }
    });

    test(`${sib.type} ② 全局线色生效时，线/点/面积是同一个色（两端相等）`, () => {
      const cfg = { ...factory(sib.type), ...sib.patch, lineColor: "#7bd334", areaStyle: true };
      const ed = editorOpt(cfg);
      const pb = publishedOption(sib.type, cfg);
      for (const [tag, opt] of [["编辑区", ed], ["发布端", pb]] as const) {
        expect(colorsOf(opt, "lineStyle").slice(0, 2), `${tag} 线色`).toEqual(["#7bd334", "#7bd334"]);
        expect(colorsOf(opt, "areaStyle").slice(0, 2), `${tag} 面积色`).toEqual(["#7bd334", "#7bd334"]);
        if (sib.itemStyleExpected) expect(colorsOf(opt, "itemStyle").slice(0, 2), `${tag} 点色`).toEqual(["#7bd334", "#7bd334"]);
      }
    });

    test(`${sib.type} ③ lineColor 写成数组（JSON 逃生舱）时原样透传，不得 String() 成非法色`, () => {
      const cfg = { ...factory(sib.type), ...sib.patch, lineColor: ["#111111", "#222222"] };
      const ed = editorOpt(cfg);
      const pb = publishedOption(sib.type, cfg);
      for (const [tag, opt] of [["编辑区", ed], ["发布端", pb]] as const) {
        const c0 = colorsOf(opt, "lineStyle")[0];
        expect(Array.isArray(c0), `${tag} 把数组线色 String() 成了 ${JSON.stringify(c0)}`).toBe(true);
      }
    });
  }
});
