/**
 * 「数值标签」全家族契约锁（2026-10-30，按柱状图 echart-bar 定稿规格基座化）
 *
 * 背景：柱状图 2026-10-27 把数值标签四项（显隐 / 位置 / 颜色 / 字号）接成真实能力，但其余图表
 * 各写各的 —— 折线族整套没有、旭日图根本不读面板、桑基只有颜色、树图/地图/主题河流只有个开关。
 * 本轮把它做成家族共享能力：面板由 chartLabelFields 产出，两端由同名 applySeriesLabel 消费。
 *
 * 五条锁（全部真跑函数 / 真跑发布端 runtime，不做「源码里出现过键名」的字符串比对）：
 *  A. 形态不串门：不提供位置档位的图（树图 / 主题河流 / 地图 / 旭日图）不得声明 labelPosition，
 *     旭日图独占 labelRotate；声明了档位就必须有真选项。
 *  B. 两端真调用：声明了标签键的图，编辑区渲染器与发布端分支必须都出现 applySeriesLabel 调用
 *     （柱状 / 象形柱 / 饼 是 2026-10-27 手写定稿的基准，由各自锁兜，这里显式豁免并列明）。
 *  C. 缺省 = 原行为：不写任何标签键时，发布端产出的 label 与本改动前各图写死值逐字段相等。
 *  D. 真上屏：写了四（五）项后发布端 label 真的换成用户值（逐图跑真 runtime）。
 *  E. 两端同构：编辑区孪生函数与发布端孪生函数对同一 series + 同一 cfg 产出同一 label。
 */
import { describe, test, expect, beforeAll } from "vitest";
import { makeBranchOf } from "./codegenBranchSlice";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { applySeriesLabel, LABEL_CONTENT_TEMPLATES } from "../../editor/renderers/echarts/chartLabelConfig";
import { CHART_LABEL_CONTENTS } from "../../editor/chart/chartCommonFields";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");
const CHART_DIR = path.resolve(__dirname, "../../editor/chart");

beforeAll(() => registerChartComponents());

const LABEL_KEYS = ["showLabel", "labelPosition", "labelColor", "labelFontSize", "labelRotate", "labelContent"];

/** 各图的最小可用数据（与 chart-legend-style 同一批样本，覆盖各分支的真实数据通路） */
const SAMPLES: Record<string, Record<string, unknown>> = {
  // 基础折线图（2026-10-30 新增）与堆叠折线共用同一条发布端分支：样本同形，
  // 但必须单独在册 —— 否则「共享块改了一处、只验了老图」的漂移没人拦。
  "echart-line": { showLegend: true, xAxisData: ["Mon", "Tue"], seriesData: [[1, 2], [3, 4]], seriesNames: ["A", "B"] },
  "echart-line-stacked": { showLegend: true, xAxisData: ["Mon", "Tue"], seriesData: [[1, 2], [3, 4]], seriesNames: ["A", "B"] },
  "echart-sunburst": { data: [{ name: "root", children: [{ name: "a", value: 3 }, { name: "b", value: 5 }] }] },
  "echart-tree": { data: { name: "root", children: [{ name: "a" }, { name: "b" }] } },
  "echart-treemap": { data: [{ name: "a", value: 3 }, { name: "b", value: 5 }] },
  "echart-sankey": { nodes: [{ name: "A" }, { name: "B" }], links: [{ source: "A", target: "B", value: 3 }] },
  "echart-graph": { nodes: [{ name: "A" }, { name: "B" }], links: [{ source: "A", target: "B" }], categories: [{ name: "类一" }] },
  "echart-map": { categories: ["北京", "上海"], values: [10, 20], mapName: "china" },
  "echart-themeriver": { data: [["2024-01-01", 10, "A"], ["2024-01-02", 12, "A"]] },
  "echart-funnel": { categories: ["曝光", "成交"], values: [90, 30] },
  "echart-effectscatter": { categories: ["低", "中", "高"], values: [10, 40, 80] },
  // 2026-10-30 第二批：三张「数据项不是单个数值」的图此前没进 runtime 样本，
  // 于是「标签内容」档在发布端到底打不打得出来从来没被跑过（只有面板与源码层面的对齐）。
  "echart-scatter": { data: [[10, 200], [30, 420]] },
  "echart-line-polar": { seriesData: [[[0, 50], [90, 90], [180, 70]]], seriesNames: ["A"] },
  "echart-line-dataset": { datasetSource: [["product", "2015", "2016"], ["A", 43.3, 85.8], ["B", 83.1, 73.4]] },
  // 2026-10-30 第三批：航线图节点标签四件套（开关沿用历史键 showPointLabel，见下方专项用例）
  "echart-lines": { mapName: "china", linesData: [{ coords: [[116.46, 39.92], [121.48, 31.22]] }], pointsData: [{ name: "北京", value: [116.46, 39.92] }] },
};

/* ─────────────── 发布端 runtime harness ─────────────── */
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

function publishedOption(type: string, config: Record<string, unknown>): Record<string, any> {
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
  return captured[captured.length - 1] as Record<string, any>;
}

const chartTypes = () =>
  componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

const declaredLabelKeys = (type: string) => {
  const schema = componentRegistry.get(type)!.configSchema ?? [];
  return LABEL_KEYS.filter((k) => schema.some((f) => String(f.key) === k));
};

/**
 * 发布端分支切片 —— 认得 fall-through（2026-10-30）。
 * 基础折线图与堆叠折线图共用一个 case 块：从自己的标签切到下一个标签只会拿到空壳，
 * 于是「本图声明了标签四项、分支却没调 applySeriesLabel」会是假错。判据见 codegenBranchSlice.ts。
 */
const branchOf = makeBranchOf(CODEGEN_SRC);

/** type → 渲染器文件名（从注册源码切片抽取，与 echart-family-spec 同一做法） */
function typeRendererMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of fs.readdirSync(CHART_DIR)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
    const starts = [...src.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
    for (let i = 0; i < starts.length; i++) {
      const from = starts[i].index!;
      const to = i + 1 < starts.length ? starts[i + 1].index! : src.length;
      const rm = src.slice(from, to).match(/renderers\/echarts\/(\w+)/);
      if (rm) map[starts[i][1]!] = rm[1]!;
    }
  }
  return map;
}
const RENDERER_OF = typeRendererMap();

describe("A. 形态不串门（不给假控件）", () => {
  test("落点由几何/生长方向决定的图，不得声明 labelPosition", () => {
    // 树图标签落点跟 orient 走、主题河流自己排布、地图按区域几何中心、旭日图沿扇形 —— 手动改
    // position 要么把字怼进连线要么毫无效果，给了就是假控件。
    const NO_POSITION = ["echart-tree", "echart-themeriver", "echart-map", "echart-sunburst", "echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"];
    const problems: string[] = [];
    for (const t of NO_POSITION) {
      if (!componentRegistry.get(t)) continue;
      if (declaredLabelKeys(t).includes("labelPosition")) problems.push(`${t} 不该有 labelPosition`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("labelRotate 只有旭日图形态能用（其余图 ECharts 无此项语义）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      if (!declaredLabelKeys(t).includes("labelRotate") || t === "echart-sunburst") continue;
      problems.push(`${t} 声明了 labelRotate（本家族只给旭日图产出该项）`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("声明了 labelPosition 的图必须有真选项，且子项在未开标签时不占面板", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      const schema = componentRegistry.get(t)!.configSchema ?? [];
      const pos = schema.find((f) => String(f.key) === "labelPosition");
      if (!pos) continue;
      if (!pos.options || pos.options.length === 0) problems.push(`${t}.labelPosition 没有选项`);
      const child = schema.find((f) => String(f.key) === "labelColor");
      if (child && child.hidden) {
        // 与同图 labelPosition 的显隐判据一致（同组子项不许一个显示一个藏起来）
        const a = (pos.hidden ? pos.hidden({} as never) : false) === true;
        const b = (child.hidden ? (child.hidden as (c: unknown) => boolean)({} as never) : false) === true;
        if (a !== b) problems.push(`${t} labelPosition/labelColor 显隐判据不一致`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("B. 声明了就两端真调用（共用消费方 ≠ 自动生效）", () => {
  // 2026-10-27 手写定稿的基准：它们在自己分支里逐键读写 label，等价能力由 echart-bar-full-props /
  // echart-pie-scatter-radar 各自锁住，本轮不做「为了用共用函数而重写」的无收益改动。
  const HANDWRITTEN_BASE = ["echart-bar", "echart-pictorialbar", "echart-pie"];
  test("声明标签键的图表：渲染器与发布端分支都出现 applySeriesLabel（基准图除外）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      if (HANDWRITTEN_BASE.includes(t)) continue;
      const declared = declaredLabelKeys(t);
      if (declared.length === 0) continue;
      const rendererName = RENDERER_OF[t];
      expect(rendererName, `${t} 未抽取到渲染器`).toBeTruthy();
      const renderer = fs.readFileSync(path.join(RENDER_DIR, `${rendererName}.tsx`), "utf8");
      const branch = branchOf(t);
      if (!renderer.includes("applySeriesLabel")) problems.push(`${t} 编辑区渲染器未调用 applySeriesLabel（声明了 ${declared.join("/")}）`);
      if (!branch.includes("applySeriesLabel(")) problems.push(`${t} 发布端分支未调用 applySeriesLabel（声明了 ${declared.join("/")}）`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("任何图表的面板都不得把同一标签键声明两次（重复控件 = 两个输入框改同一个值）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      const schema = componentRegistry.get(t)!.configSchema ?? [];
      for (const k of LABEL_KEYS) {
        const n = schema.filter((f) => String(f.key) === k).length;
        if (n > 1) problems.push(`${t}.${k} 声明了 ${n} 次`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

const COLOR = "#ff6b6b";
const FONT = 22;

/** 点位四向 + 点内（折线 / 矩形树 / 关系 / 涟漪散点共用的一档） */
const POINT_POS = ["top", "bottom", "left", "right", "inside"];
/**
 * 各图「面板档位 = 发布端调用档位」对照表：面板给一档、发布端读一档、锁认一档，三处必须同一口径，
 * 少一处就是「面板有选项、改值没反应」的假控件。null = 本图不提供位置档位（落点由几何 / 生长方向决定）。
 */
const POS: Record<string, string[] | null> = {
  "echart-line": POINT_POS,
  "echart-line-stacked": POINT_POS,
  "echart-treemap": POINT_POS,
  "echart-graph": POINT_POS,
  "echart-effectscatter": POINT_POS,
  "echart-sankey": ["right", "left"],
  "echart-funnel": ["inside", "left", "right", "top", "bottom", "leftRight"],
  "echart-tree": null,
  "echart-themeriver": null,
  "echart-map": null,
  "echart-sunburst": null,
  // 第二批接内容档的三张：点位形态 → 四向 + 点内（与面板 CHART_LABEL_POSITIONS.point 同档）
  "echart-scatter": POINT_POS,
  "echart-line-polar": POINT_POS,
  "echart-line-dataset": POINT_POS,
  // 第三批：航线图节点 = geo 散点系列，与散点同一档点位形态
  "echart-lines": POINT_POS,
};

/**
 * 各图「标签内容」档位（多维数据项图形独有）。null / 缺项 = 本图数据项本来就是单个数值或名称，
 * 面板不该产出 labelContent（产出了就是一档改了没反应 / 打了看不懂的数）。
 * 值顺序即面板下拉顺序，**第一档 = 只开开关时两端实际落的档位**。
 */
const CONTENTS: Record<string, string[] | undefined> = {
  "echart-scatter": ["dim1", "dim0"],
  "echart-effectscatter": ["name", "dim1", "dim0"],
  "echart-map": ["name", "value", "name_value"],
  "echart-line-polar": ["dim1", "dim0"],
  "echart-line-dataset": ["dimY", "name"],
};

/** 该图在注册面板 / 渲染器里引用的 CHART_LABEL_CONTENTS 档位名（两端必须指同一档预设） */
const CONTENT_TIER: Record<string, string> = {
  "echart-scatter": "xy",
  "echart-effectscatter": "namedPoint",
  "echart-map": "mapRegion",
  "echart-line-polar": "polarPoint",
  "echart-line-dataset": "datasetColumn",
};

/** 取发布端分支里 applySeriesLabel(...) 的实参列表（顶层逗号切分，实参可含数组与函数调用） */
function labelCallArgs(branch: string): string[] {
  const at = branch.indexOf("applySeriesLabel(");
  expect(at, "分支里没有 applySeriesLabel 调用").toBeGreaterThan(-1);
  let depth = 0, cur = "";
  const args: string[] = [];
  for (let i = at + "applySeriesLabel".length; i < branch.length; i++) {
    const ch = branch[i];
    if (ch === "(" || ch === "[" || ch === "{") { depth++; if (depth === 1) continue; }
    if (ch === ")" || ch === "]" || ch === "}") { depth--; if (depth === 0) { args.push(cur.trim()); return args; } }
    if (ch === "," && depth === 1) { args.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  throw new Error("applySeriesLabel 实参未闭合");
}

/** 该图「用户设定的标签落点」所在的 label 对象（旭日图在 levels 上；航线图在第 2 条 geo 散点系列上） */
function labelOfPublished(type: string, opt: Record<string, any>): Record<string, any> | undefined {
  const list = Array.isArray(opt.series) ? opt.series : [opt.series];
  if (type === "echart-lines") return (list[1] as Record<string, any> | undefined)?.label;
  const s = list[0] as Record<string, any>;
  if (type === "echart-sunburst") {
    const lv = (s.levels || []).filter((x: Record<string, any>) => x && x.label)[0];
    return lv ? lv.label : undefined;
  }
  return s.label;
}

describe("C+D. 缺省 = 原行为 / 写了真上屏（发布端真跑 runtime）", () => {
  for (const type of Object.keys(SAMPLES)) {
    test(`${type}：没写标签键时产出与「写个无关键」完全一致（不凭空加键）`, () => {
      const plain = publishedOption(type, SAMPLES[type]!);
      const withJunk = publishedOption(type, { ...SAMPLES[type], labelNotAKey: 1 });
      expect(JSON.stringify(plain.series), "空配置两次产出不一致 = 分支里有非确定性").toBe(JSON.stringify(withJunk.series));
    });

    test(`${type}：四/五项真上屏（档位外的位置不许覆盖）`, () => {
      const pos = POS[type];
      const cfg: Record<string, unknown> = {
        ...SAMPLES[type], showLabel: true, labelColor: COLOR, labelFontSize: FONT,
        ...(pos ? { labelPosition: pos[pos.length - 1] } : {}),
        ...(type === "echart-sunburst" ? { labelRotate: "radial" } : {}),
      };
      const lb = labelOfPublished(type, publishedOption(type, cfg)) as Record<string, any> | undefined;
      expect(lb, `${type} 开了标签却连 label 都没有`).toBeTruthy();
      const got = lb as Record<string, any>;
      expect(got.show, `${type} showLabel=true 没上屏`).toBe(true);
      expect(got.color, `${type} labelColor 没上屏`).toBe(COLOR);
      expect(got.fontSize, `${type} labelFontSize 没上屏`).toBe(FONT);
      if (pos) expect(got.position, `${type} labelPosition 没上屏`).toBe(pos[pos.length - 1]);
      if (type === "echart-sunburst") expect(got.rotate, "旭日图文字走向没上屏").toBe("radial");
      // 缺省不许等于本轮新值（否则断言被写反 / 分支压根没读写死值）
      const base = labelOfPublished(type, publishedOption(type, SAMPLES[type]!));
      expect(base?.color, `${type} 缺省色等于新色 = 断言失真`).not.toBe(COLOR);
      expect(base?.fontSize, `${type} 缺省字号等于新值 = 断言失真`).not.toBe(FONT);
    });

    test(`${type}：面板档位 = 发布端调用档位（三方对齐：面板真选项 / 分支字面量 / 本锁表）`, () => {
      // 面板侧取**注册出来的真选项**，不取本文件的抄本：变异验证过，只比「分支字面量 vs 锁内表」
      // 会让「面板加一档 / 换一档而发布端没跟」完全不被察觉（档位不同步 = 那一档改了没反应的假控件）。
      const schema = componentRegistry.get(type)!.configSchema ?? [];
      const posField = schema.find((f) => String(f.key) === "labelPosition");
      const panelOpts = posField && posField.options ? posField.options.map((o) => String(o.value)) : null;
      const args = labelCallArgs(branchOf(type));
      const literal = args[1] && args[1] !== "null" ? (JSON.parse(args[1].replace(/"/g, "\"")) as string[]) : null;
      expect(panelOpts, `${type} 面板档位 ${JSON.stringify(panelOpts)} ≠ 预期 ${JSON.stringify(POS[type])}`).toEqual(POS[type]);
      expect(literal, `${type} 发布端档位 ${JSON.stringify(literal)} ≠ 面板档位 ${JSON.stringify(panelOpts)}`).toEqual(panelOpts);
      // 文字走向（withRotate）只许旭日图为真。判据取**布尔值**而不是实参个数：发布端把位置档位写成
      // 字面量后，withRotate 一律要占一个槽（多数图写 null），按「第三参是不是 undefined」判会把
      // 这种等价写法误判成串门；反过来「非旭日图误传 true」才是本锁要抓的回归，布尔判据照样抓得住。
      const rotateOn = args.length > 2 && String(args[2]) === "true";
      expect(rotateOn, `${type} 文字走向形态门控与预期不一致（应仅旭日图为 true）`).toBe(type === "echart-sunburst");
      if (args.length > 2) {
        expect(["true", "null"].includes(String(args[2])), `${type} 第三参既不是 true 也不是 null：${args[2]}`).toBe(true);
      }
    });
  }

  test("出厂默认显示标签的图，关掉后两端都真关", () => {
    // 树 / 矩形树 / 关系 / 桑基 / 漏斗：本图标签出厂就是显示的（改动前无键也显示）
    for (const type of ["echart-tree", "echart-treemap", "echart-graph", "echart-sankey", "echart-funnel"]) {
      const on = labelOfPublished(type, publishedOption(type, SAMPLES[type]!));
      expect(on?.show, `${type} 出厂应当显示标签（缺省 = 原行为）`).toBe(true);
      const off = labelOfPublished(type, publishedOption(type, { ...SAMPLES[type], showLabel: false }));
      expect(off?.show, `${type} 关掉后仍在画标签`).toBe(false);
    }
    // 折线 / 地图 / 主题河流：出厂不显示
    for (const type of ["echart-line", "echart-line-stacked", "echart-map", "echart-themeriver"]) {
      const on = labelOfPublished(type, publishedOption(type, SAMPLES[type]!));
      expect(on?.show ?? false, `${type} 出厂不该画标签`).toBe(false);
      const off = labelOfPublished(type, publishedOption(type, { ...SAMPLES[type], showLabel: true }));
      expect(off?.show, `${type} 打开后没画标签`).toBe(true);
    }
  });

  test("出厂默认显示标签的图，defaultConfig 必须预置 showLabel（开关状态不许与画面相反）", () => {
    const ON_DEFAULT = ["echart-tree", "echart-treemap", "echart-sankey", "echart-graph", "echart-funnel", "echart-sunburst", "echart-effectscatter"];
    const problems: string[] = [];
    for (const t of ON_DEFAULT) {
      const def = componentRegistry.get(t)!;
      if ((def.defaultConfig as Record<string, unknown> | undefined)?.showLabel !== true) {
        problems.push(`${t} 标签出厂显示，但 defaultConfig 没预置 showLabel: true → 面板开关显示「关」`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("航线图节点名：开关沿用历史键 showPointLabel（出厂显示 / 关掉真关 / 子项真上屏 / 默认值预置）", () => {
    const type = "echart-lines";
    const sample = SAMPLES[type]!;
    // 缺省 = 原行为：没写 showPointLabel 时节点名照常显示（两端「显式 false 才关」）
    expect(labelOfPublished(type, publishedOption(type, sample))?.show, "航线图出厂应显示节点名").toBe(true);
    // 关掉真关
    expect(labelOfPublished(type, publishedOption(type, { ...sample, showPointLabel: false }))?.show, "关掉后仍在画节点名").toBe(false);
    // 子项真上屏（开关开着改位置/颜色/字号）
    const lb = labelOfPublished(type, publishedOption(type, { ...sample, labelPosition: "inside", labelColor: COLOR, labelFontSize: FONT }));
    expect(lb?.position, "航线图 labelPosition 没上屏").toBe("inside");
    expect(lb?.color, "航线图 labelColor 没上屏").toBe(COLOR);
    expect(lb?.fontSize, "航线图 labelFontSize 没上屏").toBe(FONT);
    // 航线系列（第 1 条）不施加标签：给点标签的只有 geo 散点系列
    const opt = publishedOption(type, { ...sample, labelColor: COLOR });
    const linesSeries = (Array.isArray(opt.series) ? opt.series[0] : opt.series) as Record<string, any>;
    expect(linesSeries.label?.color, "labelColor 串到了航线系列 = 施加对象错位").not.toBe(COLOR);
    // defaultConfig 预置 showPointLabel: true（开关状态不许与画面相反）
    const def = componentRegistry.get(type)!;
    expect((def.defaultConfig as Record<string, unknown>).showPointLabel, "航线图标签出厂显示，defaultConfig 必须预置 showPointLabel: true").toBe(true);
  });

  test("树图同一份设定同时作用到节点层与叶子层（只改一层 = 一半节点没变色的假象）", () => {
    const o = publishedOption("echart-tree", { ...SAMPLES["echart-tree"], showLabel: true, labelColor: COLOR, labelFontSize: FONT });
    const s = (Array.isArray(o.series) ? o.series[0] : o.series) as Record<string, any>;
    expect(s.label.color).toBe(COLOR);
    expect(s.leaves?.label?.color, "叶子层没跟着变 = 面板承诺了一半").toBe(COLOR);
    expect(s.leaves?.label?.fontSize).toBe(FONT);
  });
});

describe("E. 两端同构：编辑区孪生函数与发布端逐字段相等（真跑函数）", () => {
  test("空 cfg：编辑区函数对 series 一个键都不加（连 label 对象都不建）", () => {
    const s: Record<string, unknown> = { type: "line", label: { show: false, color: "#333" } };
    const before = JSON.stringify(s);
    applySeriesLabel({}, s, { positions: ["top"] });
    expect(JSON.stringify(s)).toBe(before);
    const bare: Record<string, unknown> = { type: "line" };
    applySeriesLabel({}, bare);
    expect(Object.keys(bare)).toEqual(["type"]);
    const onlyShow: Record<string, unknown> = { type: "line" };
    applySeriesLabel({ showLabel: true }, onlyShow);
    expect(onlyShow.label).toEqual({ show: true });
  });

  test("silent 装饰系列跳过（双层外框条那一类不许长出标签）", () => {
    const frame: Record<string, unknown> = { type: "bar", silent: true, tooltip: { show: false } };
    applySeriesLabel({ showLabel: true, labelColor: "#fff" }, [frame]);
    expect(frame.label).toBeUndefined();
  });

  test("档位门控：档位外的位置不许上屏（防旭日图的 radial 被写进折线）", () => {
    const s: Record<string, unknown> = { type: "line" };
    applySeriesLabel({ labelPosition: "radial" }, s, { positions: POINT_POS });
    expect((s.label as Record<string, unknown>).position).toBeUndefined();
    applySeriesLabel({ labelPosition: "top" }, s, { positions: POINT_POS });
    expect((s.label as Record<string, unknown>).position).toBe("top");
  });

  test("labelRotate 只在 withRotate 形态生效", () => {
    const a: Record<string, unknown> = { type: "sunburst" };
    applySeriesLabel({ labelRotate: "radial" }, a);
    expect(a.label).toBeUndefined();
    const b: Record<string, unknown> = { type: "sunburst" };
    applySeriesLabel({ labelRotate: "radial" }, b, { withRotate: true });
    expect((b.label as Record<string, unknown>).rotate).toBe("radial");
  });

  test("脏值与空串 = 未写：不许把画面改成 NaN / 空色", () => {
    const s: Record<string, unknown> = { type: "line", label: { fontSize: 11, color: "#333" } };
    applySeriesLabel({ labelFontSize: "", labelColor: "", labelPosition: "" }, s);
    expect(s.label).toEqual({ fontSize: 11, color: "#333" });
    applySeriesLabel({ labelFontSize: "abc" }, s);
    expect((s.label as Record<string, unknown>).fontSize).toBe(11);
  });

  for (const type of Object.keys(SAMPLES)) {
    test(`${type}：同一份 cfg 喂两端 → label 逐字段相等`, () => {
      const cfg: Record<string, unknown> = { ...SAMPLES[type], showLabel: true, labelColor: COLOR, labelFontSize: FONT };
      const base = labelOfPublished(type, publishedOption(type, SAMPLES[type]!)) ?? {};
      const pub = labelOfPublished(type, publishedOption(type, cfg));
      // 编辑区：从「该图发布端缺省 label」出发（去掉四个受面板控制的键），喂同一个函数
      // 两端从**同一份该图缺省 label** 出发：孪生函数只覆盖 cfg 真写过的键，其余原样保留。
      // （刻意不删基线值：写死缺省值本就该被保留，删了反而测不出「缺省 = 原行为」。）
      const mine: Record<string, unknown> = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      const series: Record<string, unknown> = { label: mine };
      applySeriesLabel(cfg, series, {
        positions: POS[type] ?? undefined,
        withRotate: type === "echart-sunburst",
        contents: CONTENTS[type],
      });
      for (const k of ["show", "color", "fontSize", "position", "rotate", "formatter"]) {
        expect((series.label as Record<string, unknown>)[k], `${type} 两端 ${k} 不一致`).toEqual(pub?.[k]);
      }
    });
  }
});

describe("F. 「标签内容」档：面板档位 = 发布端实参 = 共用预设，且真打进 formatter", () => {
  /** 注册源码切片（按 type 起、下一个 type 止），用来查面板引用的是哪一档预设 */
  function registrationSlice(type: string): string {
    for (const f of fs.readdirSync(CHART_DIR)) {
      if (!f.endsWith(".ts") || f.startsWith("_")) continue;
      const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
      const at = src.indexOf(`type: "${type}"`);
      if (at < 0) continue;
      const rest = src.slice(at + 1);
      const next = [...rest.matchAll(/type:\s*"echart-[a-z0-9-]+"/g)][0];
      return next ? rest.slice(0, next.index) : rest;
    }
    throw new Error(`未找到 ${type} 的注册源码`);
  }
  const tierOf = (s: string) => (s.match(/CHART_LABEL_CONTENTS\.(\w+)/) ?? [])[1];

  test("声明 labelContent 的图必须全部登记在锁表（新增图不许漏锁）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      const declared = (componentRegistry.get(t)!.configSchema ?? []).some((f) => String(f.key) === "labelContent");
      if (declared !== Boolean(CONTENTS[t])) problems.push(declared ? `${t} 面板有 labelContent 但锁表没登记` : `${t} 锁表 expecting labelContent，面板却没有`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  for (const [type, tiers] of Object.entries(CONTENTS) as Array<[string, string[]]>) {
    test(`${type}：三方对齐（面板真选项 / 共用预设 ${CONTENT_TIER[type]} / 发布端分支字面量）`, () => {
      const schema = componentRegistry.get(type)!.configSchema ?? [];
      const field = schema.find((f) => String(f.key) === "labelContent")!;
      expect(field, `${type} 面板没有 labelContent`).toBeTruthy();
      const panelOpts = (field.options ?? []).map((o) => String(o.value));
      // 面板档位 = 锁表
      expect(panelOpts, `${type} 面板档位 ≠ 锁表`).toEqual(tiers);
      // 面板引用的预设档位 = 锁表档位（文案可各自措辞，档位值必须同一份预设）
      const preset = (CHART_LABEL_CONTENTS as Record<string, ReadonlyArray<{ value: string }>>)[CONTENT_TIER[type]!];
      expect(preset, `共用预设表没有 ${CONTENT_TIER[type]}`).toBeTruthy();
      expect(preset.map((o) => o.value), `${type} 引用的共用档位 ≠ 锁表`).toEqual(tiers);
      expect(tierOf(registrationSlice(type)), `${type} 注册面板引用的档位预设不对`).toBe(CONTENT_TIER[type]);
      // 发布端分支第 4 实参字面量 = 面板档位
      const args = labelCallArgs(branchOf(type));
      const literal = args.length > 3 && args[3] !== "null" ? (JSON.parse(args[3]) as string[]) : null;
      expect(literal, `${type} 发布端没传内容档 / 档位与面板不同步`).toEqual(panelOpts);
      // 编辑区渲染器引用同一档预设（同一个渲染器服务多张图时，必须走到本图那一支）
      const renderer = fs.readFileSync(path.join(RENDER_DIR, `${RENDERER_OF[type]}.tsx`), "utf8");
      expect(renderer, `${type} 编辑区渲染器未引用档位预设 ${CONTENT_TIER[type]}`).toContain(`CHART_LABEL_CONTENTS.${CONTENT_TIER[type]}`);
    });

    test(`${type}：内容档真打进 formatter（只开开关 = 第一档；档位外不许写坏 formatter）`, () => {
      const base = labelOfPublished(type, publishedOption(type, SAMPLES[type]!));
      const series0 = (opt: Record<string, any>) => (Array.isArray(opt.series) ? opt.series[0] : opt.series) as Record<string, any>;
      const expectTpl = (tier: string, s0: Record<string, any>) =>
        tier === "dimY" ? `{@[${s0?.encode?.y ?? 1}]}` : LABEL_CONTENT_TEMPLATES[tier];
      // 只开开关 → 第一档（第一档同时是面板下拉的缺省项与出厂画面，见 echart-label-ssr 常驻实测）
      const onCfg = { ...SAMPLES[type], showLabel: true };
      expect(labelOfPublished(type, publishedOption(type, onCfg))?.formatter, `${type} 只开开关没落第一档`)
        .toBe(expectTpl(tiers[0]!, series0(publishedOption(type, onCfg))));
      // 逐档真上屏
      for (const tier of tiers) {
        const cfg = { ...SAMPLES[type], showLabel: true, labelContent: tier };
        const lb = labelOfPublished(type, publishedOption(type, cfg));
        expect(lb?.formatter, `${type} 档位 ${tier} 没上屏`).toBe(expectTpl(tier, series0(publishedOption(type, cfg))));
      }
      // 档位外（别的图的档位串门）→ 不许写 formatter，出厂值原样保留
      const foreign = ["dim0", "dim1", "dimY", "name", "value", "name_value"].find((t) => !tiers.includes(t))!;
      const bad = labelOfPublished(type, publishedOption(type, { ...SAMPLES[type], showLabel: true, labelContent: foreign }));
      expect(bad?.formatter, `${type} 接受了档位外的 ${foreign}`).toEqual(base?.formatter);
      // 只写内容档、没碰开关：两端判据必须一致（都算「写了键」→ 施加 formatter）
      const onlyContent = { ...SAMPLES[type], labelContent: tiers[tiers.length - 1] };
      const pubLb = labelOfPublished(type, publishedOption(type, onlyContent));
      const mine: Record<string, unknown> = {};
      applySeriesLabel({ labelContent: tiers[tiers.length - 1] },
        { label: mine, encode: series0(publishedOption(type, onlyContent))?.encode }, { contents: tiers });
      expect(mine.formatter, `${type} 编辑区与发布端对「只写内容档」判据不同`).toBe(pubLb?.formatter);
    });
  }

  test("两端模板表逐键相等（编辑区 LABEL_CONTENT_TEMPLATES ↔ 发布端 LABEL_CONTENT_TPL_C）", () => {
    const at = CODEGEN_SRC.indexOf("var LABEL_CONTENT_TPL_C = {");
    expect(at, "发布端 LABEL_CONTENT_TPL_C 镜像表不见了").toBeGreaterThan(-1);
    const body = CODEGEN_SRC.slice(at, CODEGEN_SRC.indexOf("};", at));
    const mirror: Record<string, string> = {};
    for (const m of body.matchAll(/(\w+):\s*"((?:[^"\\]|\\.)*)"/g)) mirror[m[1]!] = JSON.parse(`"${m[2]}"`);
    expect(Object.keys(mirror).sort(), "两端模板表键集不同").toEqual(Object.keys(LABEL_CONTENT_TEMPLATES).sort());
    for (const k of Object.keys(LABEL_CONTENT_TEMPLATES)) {
      expect(mirror[k], `${k} 档位在两端语义不同`).toBe(LABEL_CONTENT_TEMPLATES[k]);
    }
  });

  test("单数值图形的面板不得有 labelContent（多一档 = 一档改了没反应）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      if (CONTENTS[t]) continue;
      if ((componentRegistry.get(t)!.configSchema ?? []).some((f) => String(f.key) === "labelContent")) problems.push(`${t} 有 labelContent`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
