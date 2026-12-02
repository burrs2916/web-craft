/**
 * 「数值标注」契约锁（2026-10-30，箱线图 / K 线图 —— 柱状图规格家族化的最后一块）
 *
 * 背景：这两张图的 series.label 在 ECharts 6.1 里**没有渲染通路**（写死 formatter 也画不出
 * 一个字，SSR 实测锁 echart-label-ssr.test.ts C 条把这条事实钉死，并禁止面板给它们 label* 五键）。
 * 上一轮结案写明唯一可行路径是 markPoint 标注体系，本轮落地：面板 chartAnnotationFields 产出五项，
 * 编辑区 chartAnnotationConfig.applySeriesAnnotation 与发布端运行时孪 applySeriesAnnotation
 * 消费。本锁按 label-family 的口径钉六条：
 *
 *  A. 面板诚实性：五项只在箱线 / K 线上出现，别图一个都不许有；annotationDim 的选项值
 *     必须与 ANNOTATION_DIM_INDEX 档位表逐键相等，**第一档 = defaultDim**（只开开关的画面）；
 *     子项未开开关不占面板；标注五键与 label 五键互不重叠。
 *  B. 两端真接线：两张图的渲染器与发布端分支都真调 applySeriesAnnotation，
 *     且发布端分支传入的 dims 字面量表与 ANNOTATION_DIM_INDEX 逐键相等（三方对齐）。
 *  C. 缺省 = 原行为：showAnnotation 没写 / 为 false 时，两端对 series **一个键都不加**。
 *  D. 两端同构：同一 cfg 喂编辑区函数与发布端真 runtime → markPoint 逐字段相等
 *     （含档位回落、位置回落、脏值、非数组数据项）。
 *  E. SSR 真渲染：标注文字真的出现在 SVG 里（多集差判据），关掉标注 = 零差。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import * as echarts from "echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { applySeriesAnnotation, ANNOTATION_DIM_INDEX } from "../../editor/renderers/echarts/chartAnnotationConfig";
import { CHART_ANNOTATION_DIMS, CHART_ANNOTATION_POSITIONS } from "../../editor/chart/chartCommonFields";
import { calcFontScale, chartFontSizes } from "../../editor/renderers/echarts/echartsCore";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");
const CHART_DIR = path.resolve(__dirname, "../../editor/chart");

beforeAll(() => registerChartComponents());

const ANNOT_TYPES = ["echart-boxplot", "echart-candlestick"] as const;
const ANNOT_KEYS = ["showAnnotation", "annotationDim", "annotationPosition", "annotationColor", "annotationFontSize"];
const LABEL_KEYS = ["showLabel", "labelPosition", "labelColor", "labelFontSize", "labelRotate", "labelContent"];

const schemaOf = (type: string) => componentRegistry.get(type)!.configSchema ?? [];
const chartTypes = () => componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-"));

/** type → 渲染器源码（注册表里的 lazy import 路径 → 文件） */
function rendererSrcOf(type: string): string {
  for (const f of fs.readdirSync(CHART_DIR)) {
    if (!f.endsWith(".ts")) continue;
    const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
    const starts = [...src.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
    for (let i = 0; i < starts.length; i++) {
      if (starts[i][1] !== type) continue;
      const from = starts[i].index!;
      const to = i + 1 < starts.length ? starts[i + 1].index! : src.length;
      const rm = src.slice(from, to).match(/renderers\/echarts\/(\w+)/);
      if (rm) return fs.readFileSync(path.join(RENDER_DIR, `${rm[1]}.tsx`), "utf8");
    }
  }
  throw new Error(`${type} 找不到渲染器源码`);
}

function branchOf(type: string): string {
  const from = CODEGEN_SRC.indexOf(`case "${type}"`);
  expect(from, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
  const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
  return CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
}

/* ─────────────── 发布端 runtime harness（与 echart-label-family 同款） ─────────────── */
function runtimeOf(type: string, config: Record<string, unknown>): string {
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
  return ctx.pageScripts.join("\n");
}

function publishedSeries0(type: string, config: Record<string, unknown>): Record<string, any> {
  const rt = runtimeOf(type, config);
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {}, querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const echartsStub = {
    registerTheme() {}, registerMap() {}, getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} }),
  };
  const sandbox: Record<string, unknown> = {
    echarts: echartsStub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {}, head: { appendChild() {} },
    },
    window: { echarts: echartsStub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(), setInterval: () => 0,
    fetch: () => new Promise(() => {}), console,
  };
  vm.runInContext(rt, vm.createContext(sandbox));
  expect(captured.length, `${type} 发布端 runtime 未产出 option`).toBeGreaterThan(0);
  const opt = captured[captured.length - 1] as Record<string, any>;
  return (opt.series as Record<string, any>[])[0];
}

/* ─────────────── 编辑区侧孪生调用（与渲染器逐参同口径） ─────────────── */
const DIMS_TIER: Record<string, "box" | "candle"> = { "echart-boxplot": "box", "echart-candlestick": "candle" };
const DEFAULT_DIM: Record<string, string> = { "echart-boxplot": "median", "echart-candlestick": "close" };

function editorSeries0(type: string, cfg: Record<string, unknown>): Record<string, unknown> {
  const tier = DIMS_TIER[type]!;
  const s: Record<string, unknown> = { type: tier === "box" ? "boxplot" : "candlestick", data: (cfg.data as unknown[]) ?? [] };
  applySeriesAnnotation(cfg, s, {
    dims: ANNOTATION_DIM_INDEX[tier]!,
    defaultDim: DEFAULT_DIM[type]!,
    defaultColor: cfg.theme !== "light" ? "rgba(255,255,255,0.85)" : "#333",
    defaultFontSize: chartFontSizes(calcFontScale(400, 300)).label,
  });
  return s;
}

/** 发布端与编辑区在缺省字号上必须同源（chartFonts/chartFontSizes 既有孪生锁兜底，这里只锁 label 档） */

describe("A. 面板诚实性：五项只在箱线 / K 线，档位与消费端逐键同源", () => {
  for (const t of ANNOT_TYPES) {
    test(`${t}：标注五项齐全`, () => {
      const keys = schemaOf(t).map((f) => String(f.key));
      const missing = ANNOT_KEYS.filter((k) => !keys.includes(k));
      expect(missing, `${t} 缺 ${missing.join("/")}`).toEqual([]);
    });
    test(`${t}：annotationDim 选项 = ANNOTATION_DIM_INDEX 档位键集，第一档 = defaultDim`, () => {
      const f = schemaOf(t).find((x) => String(x.key) === "annotationDim")!;
      const opts = (f.options ?? []).map((o) => String(o.value));
      const tier = DIMS_TIER[t]!;
      expect([...opts].sort(), `${t} 档位值与 ANNOTATION_DIM_INDEX.${tier} 不一致`).toEqual(Object.keys(ANNOTATION_DIM_INDEX[tier]!).sort());
      expect(opts[0], `${t} 面板第一档必须是只开开关时真落的那档`).toBe(DEFAULT_DIM[t]);
      // 注册面板与档位表同源（不是两份手抄）
      const preset = t === "echart-boxplot" ? CHART_ANNOTATION_DIMS.box : CHART_ANNOTATION_DIMS.candle;
      expect(opts, `${t} 面板选项与 CHART_ANNOTATION_DIMS 预设漂移（顺序即下拉顺序）`).toEqual(preset.map((o) => String(o.value)));
    });
    test(`${t}：子项在开关没打开时不占面板`, () => {
      const sub = schemaOf(t).filter((f) => ANNOT_KEYS.includes(String(f.key)) && String(f.key) !== "showAnnotation");
      expect(sub.length).toBeGreaterThan(0);
      for (const f of sub) {
        const hidden = f.hidden as ((c: Record<string, unknown>) => boolean) | undefined;
        expect(typeof hidden, `${t}.${f.key} 子项必须带 hidden 判据`).toBe("function");
        expect(hidden!({}), `${t}.${f.key} 开关没开却占面板`).toBe(true);
        expect(hidden!({ showAnnotation: false }), `${t}.${f.key} 开关关了却占面板`).toBe(true);
        expect(hidden!({ showAnnotation: true }), `${t}.${f.key} 开关开了却不出现`).toBe(false);
      }
    });
  }

  test("其它 echart-* 一个标注键都不许有（档位表只覆盖这两种数据形态）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      if (ANNOT_TYPES.includes(t as (typeof ANNOT_TYPES)[number])) continue;
      const keys = schemaOf(t).map((f) => String(f.key));
      for (const k of ANNOT_KEYS) if (keys.includes(k)) problems.push(`${t} 声明了 ${k}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("标注 ≠ 标签：两组键互不重叠，箱线 / K 线依旧没有 label 五键（SSR C 条的边界）", () => {
    expect(ANNOT_KEYS.filter((k) => LABEL_KEYS.includes(k))).toEqual([]);
    for (const t of ANNOT_TYPES) {
      const keys = schemaOf(t).map((f) => String(f.key));
      for (const k of LABEL_KEYS) expect(keys, `${t} 不许出现 ${k}（ECharts 该形态无 label 通路）`).not.toContain(k);
    }
  });
});

describe("B. 两端真接线 + 三方档位对齐", () => {
  test("两张图的渲染器都真调 applySeriesAnnotation，并引用本图档位表与 defaultDim", () => {
    for (const t of ANNOT_TYPES) {
      const src = rendererSrcOf(t);
      expect(src.includes("applySeriesAnnotation("), `${t} 渲染器没调 applySeriesAnnotation`).toBe(true);
      const tier = DIMS_TIER[t]!;
      expect(src.includes(`ANNOTATION_DIM_INDEX.${tier}`), `${t} 渲染器没引用 ANNOTATION_DIM_INDEX.${tier}`).toBe(true);
      expect(src.includes(`"${DEFAULT_DIM[t]}"`), `${t} 渲染器 defaultDim 不再是 ${DEFAULT_DIM[t]}`).toBe(true);
    }
  });

  test("发布端两分支真调用，且分支字面量 dims 表与 ANNOTATION_DIM_INDEX 逐键相等", () => {
    const re = /applySeriesAnnotation\(([^,]+),\s*\{([^}]*)\},\s*"(\w+)"/;
    for (const t of ANNOT_TYPES) {
      const branch = branchOf(t);
      const m = branch.match(re);
      expect(m, `${t} 分支没按「series, dims 表, defaultDim」调用 applySeriesAnnotation`).toBeTruthy();
      const dims: Record<string, number> = {};
      for (const pair of m![2]!.split(",")) {
        const [k, v] = pair.split(":");
        if (!k || !v) continue;
        dims[k.trim()] = Number(v.trim());
      }
      const tier = DIMS_TIER[t]!;
      expect(dims, `${t} 发布端 dims 表与编辑区 ANNOTATION_DIM_INDEX.${tier} 漂移`).toEqual(ANNOTATION_DIM_INDEX[tier]);
      expect(m![3], `${t} 发布端 defaultDim 与面板第一档漂移`).toBe(DEFAULT_DIM[t]);
    }
    // 锚定作用对象：箱线只钉主箱体系列，K 线钉那根蜡烛系列本体
    expect(branchOf("echart-boxplot")).toContain("applySeriesAnnotation(seriesBx[0]");
    expect(branchOf("echart-candlestick")).toContain("applySeriesAnnotation(optK.series[0]");
  });

  test("位置五档两端同源（SSR 实测全出字的五档）", () => {
    const want = ["top", "bottom", "left", "right", "inside"];
    expect(CHART_ANNOTATION_POSITIONS.map((o) => String(o.value)), "面板位置档与实测五档漂移").toEqual(want);
    const codegenList = CODEGEN_SRC.match(/\[\s*"top",\s*"bottom",\s*"left",\s*"right",\s*"inside"\s*\]\.indexOf\(posA\)/);
    expect(codegenList, "发布端位置白名单被改动 —— 要改先重跑 SSR 实测").toBeTruthy();
  });
});

describe("C. 缺省 = 原行为（showAnnotation 没写 / false → 一个键都不加）", () => {
  test("编辑区函数：没写 / false 时 series 逐字不变", () => {
    for (const cfg of [{}, { showAnnotation: false }, { showAnnotation: false, annotationDim: "q1" }]) {
      const before = { type: "boxplot", data: [[1, 2, 3, 4, 5]] };
      const s = JSON.parse(JSON.stringify(before));
      applySeriesAnnotation(cfg, s, { dims: ANNOTATION_DIM_INDEX.box, defaultDim: "median", defaultColor: "#fff", defaultFontSize: 11 });
      expect(s, `cfg=${JSON.stringify(cfg)} 不该动 series`).toEqual(before);
    }
  });
  test("发布端 runtime：出厂样本（无标注键）→ series 里没有 markPoint", () => {
    const sBox = publishedSeries0("echart-boxplot", { categories: ["A", "B"], data: [[655, 850, 940, 980, 1070], [760, 800, 845, 885, 960]] });
    expect(sBox.markPoint).toBeUndefined();
    const sK = publishedSeries0("echart-candlestick", { xAxisData: ["a", "b"], data: [[20, 34, 10, 38], [34, 40, 33, 42]] });
    expect(sK.markPoint).toBeUndefined();
  });
});

describe("D. 两端同构：同一 cfg → markPoint 逐字段相等", () => {
  const BOX_DATA = [[655, 850, 940, 980, 1070], [760, 800, 845, 885, 960]] as unknown[];
  const K_DATA = [[20, 34, 10, 38], [34, 40, 33, 42]] as unknown[];
  const CASES: Array<[string, string, Record<string, unknown>, unknown[]]> = [
    ["箱线·只开开关（落第一档中位数）", "echart-boxplot", { showAnnotation: true, data: BOX_DATA }, [{ coord: [0, 940], value: 940 }, { coord: [1, 845], value: 845 }]],
    ["箱线·标最小值", "echart-boxplot", { showAnnotation: true, annotationDim: "min", data: BOX_DATA }, [{ coord: [0, 655], value: 655 }, { coord: [1, 760], value: 760 }]],
    ["箱线·档位外值回落第一档", "echart-boxplot", { showAnnotation: true, annotationDim: "median_typo", data: BOX_DATA }, [{ coord: [0, 940], value: 940 }, { coord: [1, 845], value: 845 }]],
    ["箱线·位置+颜色+字号", "echart-boxplot", { showAnnotation: true, annotationPosition: "bottom", annotationColor: "#ff0000", annotationFontSize: 16, data: BOX_DATA }, []],
    ["箱线·脏字号 16px 与脏数据项混排", "echart-boxplot", { showAnnotation: true, annotationFontSize: "16px", data: [BOX_DATA[0], "nope", { value: [1, 2, "x", 4, 5] }, [null, null, 60, null, null]] }, []],
    ["K线·只开开关（落第一档收盘价）", "echart-candlestick", { showAnnotation: true, data: K_DATA }, [{ coord: [0, 34], value: 34 }, { coord: [1, 40], value: 40 }]],
    ["K线·标最高价 + 位置回落", "echart-candlestick", { showAnnotation: true, annotationDim: "high", annotationPosition: "diagonal", data: K_DATA }, [{ coord: [0, 38], value: 38 }, { coord: [1, 42], value: 42 }]],
  ];
  for (const [title, type, cfg, expectPts] of CASES) {
    test(title, () => {
      const pub = publishedSeries0(type, cfg);
      const ed = editorSeries0(type, cfg);
      expect(pub.markPoint, "发布端没产出 markPoint").toBeTruthy();
      expect(ed.markPoint, "编辑区没产出 markPoint").toBeTruthy();
      // 逐字段比对（含 label 的 color/fontSize 缺省：dark 分支同源）
      expect(pub.markPoint, "两端 markPoint 异形（画布与发布产物会长得不一样）").toEqual(ed.markPoint);
      if (expectPts.length) expect((pub.markPoint as { data: unknown[] }).data, "标注点位与数据对不上").toEqual(expectPts);
    });
  }

  test("亮色主题缺省色两端同值（#333），暗色 rgba(255,255,255,0.85)", () => {
    for (const theme of ["light", "dark"]) {
      const cfg = { showAnnotation: true, theme, data: [[655, 850, 940, 980, 1070]] };
      const pub = publishedSeries0("echart-boxplot", cfg);
      const ed = editorSeries0("echart-boxplot", cfg);
      expect((pub.markPoint as { label: Record<string, unknown> }).label.color).toBe(theme === "light" ? "#333" : "rgba(255,255,255,0.85)");
      expect((pub.markPoint as { label: Record<string, unknown> }).label).toEqual((ed.markPoint as { label: Record<string, unknown> }).label);
    }
  });
});

/* ─────────────── E. SSR 真渲染（标注文字必须真的在画面上） ─────────────── */
function svgTexts(option: Record<string, unknown>): string[] {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 480, height: 340 });
  try {
    chart.setOption({ animation: false, ...option } as never);
    const svg = String(chart.renderToSVGString());
    return [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
  } finally {
    chart.dispose();
  }
}

describe("E. SSR 真渲染：标注打出来的就是用户点的那个数", () => {
  const boxOpt = (cfg: Record<string, unknown>) => {
    const opt: Record<string, unknown> = {
      xAxis: { type: "category", data: ["A", "B"] }, yAxis: {},
      series: [{ type: "boxplot", data: [[655, 850, 940, 980, 1070], [760, 800, 845, 885, 960]] }],
    };
    applySeriesAnnotation(cfg, (opt.series as Record<string, unknown>[])[0], {
      dims: ANNOTATION_DIM_INDEX.box, defaultDim: "median", defaultColor: "#333", defaultFontSize: 11,
    });
    return opt;
  };
  const kOpt = (cfg: Record<string, unknown>) => {
    const opt: Record<string, unknown> = {
      xAxis: { type: "category", data: ["06-01", "06-02"] }, yAxis: { scale: true },
      series: [{ type: "candlestick", data: [[20, 34, 10, 38], [34, 40, 33, 42]] }],
    };
    applySeriesAnnotation(cfg, (opt.series as Record<string, unknown>[])[0], {
      dims: ANNOTATION_DIM_INDEX.candle, defaultDim: "close", defaultColor: "#333", defaultFontSize: 11,
    });
    return opt;
  };
  /** 标注文本 = 开标注 − 关标注（轴文字多集差抵消；同一份 option 只切 showAnnotation） */
  function annotTextsOf(optOn: Record<string, unknown>): string[] {
    const off = JSON.parse(JSON.stringify(optOn)) as Record<string, unknown>;
    for (const s of off.series as Record<string, unknown>[]) delete s.markPoint;
    const rest = svgTexts(off);
    const out: string[] = [];
    for (const t of svgTexts(optOn)) {
      const i = rest.indexOf(t);
      if (i >= 0) rest.splice(i, 1);
      else out.push(t);
    }
    return out;
  }

  test("自检：探针在标注形态上确实测得到文字（否则后面的「空」没有意义）", () => {
    expect(annotTextsOf(boxOpt({ showAnnotation: true })), "箱线中位数标注没画出来 —— 锚点形态被 ECharts 改了？").toEqual(["940", "845"]);
  });
  test("箱线·关标注 = 零差（一个多余的字都不画）", () => {
    expect(annotTextsOf(boxOpt({ showAnnotation: false }))).toEqual([]);
    expect(annotTextsOf(boxOpt({}))).toEqual([]);
  });
  test("箱线·档位真换数：标最小值就是最小值", () => {
    expect(annotTextsOf(boxOpt({ showAnnotation: true, annotationDim: "min" }))).toEqual(["655", "760"]);
  });
  test("K线·只开开关逐根标收盘价；切最高价档位真跟着换", () => {
    expect(annotTextsOf(kOpt({ showAnnotation: true }))).toEqual(["34", "40"]);
    expect(annotTextsOf(kOpt({ showAnnotation: true, annotationDim: "high" }))).toEqual(["38", "42"]);
  });
});
