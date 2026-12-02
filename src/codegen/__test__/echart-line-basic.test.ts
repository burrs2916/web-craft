/**
 * 基础折线图（echart-line）契约锁 —— 2026-10-30 新增组件的「柱状图六条规格」专项锁
 *
 * 为什么单独一份：本图与 echart-line-stacked **共用同一条发布端分支**（fall-through），
 * 家族级锁（family-spec / label-family / axis-family）只验到「源码里有 cfg.<key>」这一层，
 * 抓不住这类共享分支特有的风险：① 有人把分支复制一份 → 从此改一处漏一处；
 * ② 出厂默认值与画面不一致（面板说「不堆叠」、画布却画成堆叠）；
 * ③ 共用块里新加的键只被一张图的编辑区认。因此这里跑**真发布端 runtime** 与
 * **真编辑区管线**逐字段对拍，而不是看源码猜。
 *
 * 顺带锁掉本轮修掉的两个真实缺陷：
 *  · 折线分支的「背景色」在发布端从未落地（面板有、画布会动、发布页不动）；
 *  · 折线族四兄弟不在 API 空态清单内（编辑区出空态提示、发布页照画示例线）。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { CHART_API_DATA_KEYS, CHART_API_STATE_TYPES } from "../../editor/chart/chartApiState";
import { buildLineChartOption } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import { convertPropsToConfig } from "../../editor/renderers/echarts/LineChartRenderer";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { makeBranchOf } from "./codegenBranchSlice";

beforeAll(() => registerChartComponents());

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const REGISTRY_SRC = fs.readFileSync(path.resolve(__dirname, "../components/index.ts"), "utf8");
const RENDERER_SRC = fs.readFileSync(
  path.resolve(__dirname, "../../editor/renderers/echarts/LineChartRenderer.tsx"), "utf8");
const branchOf = makeBranchOf(CODEGEN_SRC);

const TYPE = "echart-line";
const SIBLING = "echart-line-stacked";
/** 出厂配置（= 用户新拖一张图拿到的配置），每条用例都在它的副本上改值，避免互相污染 */
const factory = () => JSON.parse(JSON.stringify(componentRegistry.get(TYPE)!.defaultConfig ?? {})) as Record<string, unknown>;

// ── 真发布端 runtime：codegen → pageScript → vm 里跑，抓 setOption 的产出与 init 主题 ──
function publishedRt(type: string, config: Record<string, unknown>): string {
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

/** 跑 runtime，返回 { option, initTheme }（initTheme = 发布端 init 时实际传的主题串） */
function publishedRun(type: string, config: Record<string, unknown>): { opt: Record<string, any>; initTheme: unknown } {
  const rt = publishedRt(type, config);
  const captured: Record<string, unknown>[] = [];
  const initThemes: unknown[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {}, querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const echartsStub = {
    registerTheme() {}, registerMap() {}, getMap: () => ({}),
    init: (_el: unknown, theme: unknown) => {
      initThemes.push(theme);
      return { setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} };
    },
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
  return { opt: captured[captured.length - 1] as Record<string, any>, initTheme: initThemes[0] };
}

function publishedOption(type: string, config: Record<string, unknown>): Record<string, any> {
  return publishedRun(type, config).opt;
}


/** 真编辑区管线：config → convertPropsToConfig → buildLineChartOption（与 LineChartRenderer 同一条路） */
function editorOption(config: Record<string, unknown>): Record<string, any> {
  return buildLineChartOption(convertPropsToConfig(config), config.theme !== "light", 1) as unknown as Record<string, any>;
}

/** series 的结构指纹：只比 shape 相关字段（字号/像素随缩放，本锁不比那一层） */
function seriesShape(opt: Record<string, any>) {
  return (opt.series as any[]).map((s) => ({
    name: s.name,
    type: s.type,
    data: s.data,
    smooth: s.smooth,
    symbol: s.symbol,
    symbolSize: s.symbolSize,
    lineWidth: s.lineStyle?.width,
    lineType: s.lineStyle?.type,
    lineColor: s.lineStyle?.color,
    itemColor: s.itemStyle?.color,
    areaStyle: s.areaStyle,
    stack: s.stack,
    step: s.step,
    connectNulls: s.connectNulls,
  }));
}

describe("A. 注册与面板诚实性", () => {
  test("已注册为基础图表组成员，且与堆叠折线共用编辑区渲染器", () => {
    const def = componentRegistry.get(TYPE);
    expect(def, "echart-line 未注册").toBeTruthy();
    expect(def!.category).toBe("ccat_chart");
    expect(def!.name).toBe("基础折线图");
    expect(CODEGEN_SRC, "发布端缺 case").toContain(`case "${TYPE}"`);
    expect(REGISTRY_SRC, "codegen 注册表漏了本类型（发布端根本不会走 echarts 运行时）").toContain(`registerCodegen("${TYPE}"`);
  });

  test("出厂状态与画面一致：不堆叠、不填面积、拐点可见", () => {
    const cfg = factory();
    expect(cfg.stack).toBe("");
    expect(cfg.areaStyle).toBe(false);
    expect(cfg.showSymbol).toBe(true);
    const opt = publishedOption(TYPE, cfg);
    const ser = opt.series as any[];
    expect(ser.length).toBe(2);
    // 出厂就是两条独立的线：既没有 stack，也没有面积填充
    for (const s of ser) {
      expect(s.stack ?? "").toBe("");
      expect(s.areaStyle).toBe(false);
      expect(s.symbol).not.toBe("none");
    }
  });

  test("出厂数字键 = 编辑区实际生效值（symbolSize/lineWidth 不许「面板一个值、画面另一个值」）", () => {
    const cfg = factory();
    const ser = publishedOption(TYPE, cfg).series as any[];
    expect(ser[0].symbolSize).toBe(cfg.symbolSize);
    expect(ser[0].lineStyle.width).toBe(cfg.lineWidth);
    const ed = seriesShape(editorOption(cfg));
    expect(ed[0].symbolSize).toBe(ser[0].symbolSize);
    expect(ed[0].lineWidth).toBe(ser[0].lineStyle.width);
  });

  test("子项不越权占面板：面积透明度跟面积填充、点形状跟数据点、标签四项跟显示标签", () => {
    const schema = componentRegistry.get(TYPE)!.configSchema ?? [];
    const hiddenOf = (k: string) => {
      const f = schema.find((x) => String(x.key) === k);
      expect(f, `面板没有 ${k}`).toBeTruthy();
      return (c: Record<string, unknown>) => (f!.hidden ? (f!.hidden as (v: unknown) => boolean)(c as never) : false);
    };
    const off = {} as Record<string, unknown>;
    expect(hiddenOf("areaOpacity")(off)).toBe(true);
    expect(hiddenOf("areaOpacity")({ areaStyle: true })).toBe(false);
    expect(hiddenOf("symbolType")(off)).toBe(false);
    expect(hiddenOf("symbolType")({ showSymbol: false })).toBe(true);
    for (const k of ["labelPosition", "labelColor", "labelFontSize"]) {
      expect(hiddenOf(k)(off), `${k} 在未开标签时不该占面板`).toBe(true);
      expect(hiddenOf(k)({ showLabel: true })).toBe(false);
    }
  });

  test("单数值数据项的折线不得给「标签内容」档（给了就是选了没反应的假控件）", () => {
    const schema = componentRegistry.get(TYPE)!.configSchema ?? [];
    expect(schema.some((f) => String(f.key) === "labelContent")).toBe(false);
  });

  test("通用显示开关默认值全部预置（面板开关不许与画面相反）", () => {
    const cfg = componentRegistry.get(TYPE)!.defaultConfig as Record<string, unknown>;
    for (const k of ["showTooltip", "showAnimation", "showXAxis", "showYAxis", "showSplitLine"]) {
      expect(cfg[k], `${k} 未预置为 true`).toBe(true);
    }
    expect(cfg.titlePosition).toBe("top-center");
  });
});

describe("B. 与堆叠折线共用同一条发布端分支（不许复制成两份）", () => {
  test("两图分支切片的代码体逐字符相同（差别只有 case 标签行）", () => {
    const mine = branchOf(TYPE).replace(/^case "echart-line":\s*/, "");
    const sib = branchOf(SIBLING);
    expect(mine.trim(), "基础折线图不再是堆叠折线那条分支的 fall-through").toBe(sib.trim());
  });

  test("编辑区侧同样共用 LineChartRenderer（两图同管线，改一处两端都跟）", () => {
    const chartDir = path.resolve(__dirname, "../../editor/chart");
    const src = fs.readFileSync(path.join(chartDir, "basicCharts.ts"), "utf8");
    const seg = src.slice(src.indexOf(`type: "${TYPE}"`), src.indexOf(`type: "${SIBLING}"`));
    expect(seg).toContain("renderers/echarts/LineChartRenderer");
    expect(seg.match(/renderers\/echarts\/(\w+)/g)!.length, "本图引用了多个渲染器").toBe(1);
  });

  test("发布端暗色实例 init 不套内置 dark 主题（与编辑区不传主题同判据）", () => {
    // 主题走错 → 暗色下色板/轴/tooltip 全分裂（柱图当年「发布出来一片空白」的同源问题）。
    // 编辑区 LineChartRenderer 的 <ReactEChartsCore> 没有 theme prop ⇒ 发布端必须传空串。
    expect(publishedRun(TYPE, { theme: "dark" }).initTheme).toBe("");
    expect(publishedRun(SIBLING, { theme: "dark" }).initTheme).toBe("");
    expect(publishedRun(TYPE, { theme: "light" }).initTheme).toBe("");
  });

  test("主题白名单 ≡ 编辑区共用 LineChartRenderer 的全五兄弟（2026-10-30 像素比对补案）", () => {
    // 真浏览器 pixel diff 实测：分支只认 line/line-stacked 时，极坐标/数据集/迷你图暗色实例
    // 发布端吃内置 dark 主题（坐标文字 116,118,122 系 vs 编辑区 160,174,192 系、未配色的系列
    // 默认色整套分裂）。判据 = 渲染器共用关系：凡编辑区用 LineChartRenderer 的图，发布端
    // init 主题必须为空串；白名单多写少写都会在这里变红。
    const LINE_ALL = ["echart-line", "echart-line-stacked", "echart-line-polar", "echart-line-dataset", "echart-line-sparkline"];
    const chartSrc = fs.readFileSync(path.resolve(__dirname, "../../editor/chart/basicCharts.ts"), "utf8");
    for (const t of LINE_ALL) {
      // ① 该图编辑区确实共用 LineChartRenderer（唯一渲染器）
      const starts = [...chartSrc.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
      const idx = starts.findIndex((m) => m[1] === t);
      expect(idx, `注册表里找不到 ${t}`).toBeGreaterThanOrEqual(0);
      const seg = chartSrc.slice(starts[idx]!.index!, idx + 1 < starts.length ? starts[idx + 1]!.index! : chartSrc.length);
      expect(seg, `${t} 编辑区渲染器不是 LineChartRenderer`).toContain("renderers/echarts/LineChartRenderer");
      // ② 暗色出厂配置跑真 runtime：init 主题必须是空串
      const cfg = JSON.parse(JSON.stringify(componentRegistry.get(t)!.defaultConfig ?? {})) as Record<string, unknown>;
      cfg.theme = "dark";
      expect(publishedRun(t, cfg).initTheme, `${t} 暗色实例发布端吃到了内置主题（两端色板分裂）`).toBe("");
    }
    // ③ 白名单就是这五个，别人不许混进来（INDUSTRIAL_DARK_TYPES 各图走自己的主题，互不越界）
    const m = CODEGEN_SRC.match(/var LINE_THEMELESS_TYPES = (\[[^\]]+\]);/);
    expect(m, "发布端未定义 LINE_THEMELESS_TYPES").toBeTruthy();
    expect(JSON.parse(m![1].replace(/"/g, '"'))).toEqual(LINE_ALL);
  });
});

describe("C. 两端真同形（出厂 + 改值，跑真管线对拍）", () => {
  test("出厂配置：series 结构逐字段相等", () => {
    const cfg = factory();
    expect(seriesShape(editorOption(cfg))).toEqual(seriesShape(publishedOption(TYPE, cfg)));
  });

  test("逐系列配色 seriesColors：线色 / 点色 / 面积色三处都跟", () => {
    const cfg = { ...factory(), seriesColors: ["#ff6b6b", ""], areaStyle: true };
    const ed = seriesShape(editorOption(cfg));
    const pb = seriesShape(publishedOption(TYPE, cfg));
    expect(ed[0].lineColor).toBe("#ff6b6b");
    expect(ed[0].itemColor).toBe("#ff6b6b");
    expect(ed[1].lineColor ?? undefined).toBe(pb[1].lineColor ?? undefined);
    expect(ed).toEqual(pb);
  });

  test("堆叠三档：不堆叠 / 堆叠 / 百分比堆叠 两端一致", () => {
    const origin = factory();
    for (const stack of ["", "total", "percent"]) {
      const cfg: Record<string, unknown> = { ...origin, stack };
      const ed = seriesShape(editorOption(cfg));
      const pb = seriesShape(publishedOption(TYPE, cfg));
      expect(ed, `stack=${stack} 两端异形`).toEqual(pb);
      if (stack === "") expect(pb[0].stack ?? "").toBe("");
      else expect(pb[0].stack).toBe("total");
      if (stack === "percent") {
        // 百分比归一发生在渲染层，存值不许被改掉（面板写的还是用户填的原始数）
        expect(cfg.seriesData).toEqual(origin.seriesData);
        // 归一口径 = 「同一类目上各系列之和 = 100」，不是「单条线自己加起来 = 100」
        const n = (pb[0].data as number[]).length;
        for (let ci = 0; ci < n; ci++) {
          const colSum = pb.reduce((a, s) => a + (s.data as number[])[ci], 0);
          expect(Math.round(colSum), `第 ${ci} 个类目各系列之和应为 100`).toBe(100);
        }
      }
    }
  });

  test("面积填充与透明度真上屏（本图与堆叠折线出厂画面的分水岭）", () => {
    const cfg = { ...factory(), areaStyle: true, areaOpacity: 0.6 };
    const pb = publishedOption(TYPE, cfg).series as any[];
    expect(pb[0].areaStyle.opacity).toBe(0.6);
    expect(seriesShape(editorOption(cfg))).toEqual(seriesShape(publishedOption(TYPE, cfg)));
  });

  test("阶梯线与空值连线两端一致", () => {
    const cfg = { ...factory(), step: "middle", connectNulls: true };
    const pb = publishedOption(TYPE, cfg).series as any[];
    expect(pb[0].step).toBe("middle");
    expect(pb[0].connectNulls).toBe(true);
    expect(seriesShape(editorOption(cfg))).toEqual(seriesShape(publishedOption(TYPE, cfg)));
  });

  test("数值标签四项：写了真上屏，一个都不写时产物里不建 label 键", () => {
    const bare = publishedOption(TYPE, factory()).series as any[];
    expect(bare[0].label, "没写任何标签键却凭空造出 label（会改掉老实例画面）").toBeUndefined();

    const cfg: Record<string, unknown> = { ...factory(), showLabel: true, labelPosition: "bottom", labelColor: "#123456", labelFontSize: 18 };
    const pb = (publishedOption(TYPE, cfg).series as any[])[0].label;
    expect(pb.show).toBe(true);
    expect(pb.position).toBe("bottom");
    expect(pb.color).toBe("#123456");
    expect(pb.fontSize).toBe(18);
  });

  test("编辑区侧标签走的是同一个共享函数与同一份档位（逐字段对拍见 echart-label-family）", () => {
    // 本文件的 editorOption 只跑到 buildLineChartOption —— 标签是渲染器在其后一步套的，
    // 在这里"比"两端会得出「画布没标签」的假结论。因此这里锁接线与档位，严格逐字段同形由
    // echart-label-family 的 SAMPLES/POS 两表跑真管线对拍（本图与堆叠折线共用分支，各锁一次）。
    expect(RENDERER_SRC).toContain("applySeriesLabel");
    // 档位字面量与发布端分支的第 2 实参同档（三方对齐由 label-family 逐图把关，这里锁本渲染器这一方）
    expect(RENDERER_SRC).toContain('const labelPointPositions = ["top", "bottom", "left", "right", "inside"]');
    expect(RENDERER_SRC).toContain("positions: labelPointPositions");
  });
});

describe("D. 本轮修掉的两个真实缺陷（防回流）", () => {
  test("背景色两端同判据：写了才有键，没写时产物不出现该键", () => {
    const bare = publishedOption(TYPE, factory());
    expect("backgroundColor" in bare, "没写背景色却给 option 加了键（会改掉老实例画面）").toBe(false);
    const cfg = { ...factory(), backgroundColor: "#101418" };
    expect(publishedOption(TYPE, cfg).backgroundColor).toBe("#101418");
    expect(editorOption(cfg).backgroundColor).toBe("#101418");
    // 堆叠折线共用同一条分支，同一个缺陷一并锁住
    const sibCfg = JSON.parse(JSON.stringify(componentRegistry.get(SIBLING)!.defaultConfig ?? {}));
    expect("backgroundColor" in publishedOption(SIBLING, sibCfg)).toBe(false);
    expect(publishedOption(SIBLING, { ...sibCfg, backgroundColor: "#0b0e12" }).backgroundColor).toBe("#0b0e12");
  });

  test("折线族五张图全在 API 空态清单内，数据键与各图真实存储一致", () => {
    expect(CHART_API_DATA_KEYS[TYPE]).toEqual(["seriesData", "xAxisData"]);
    for (const t of [TYPE, SIBLING, "echart-line-polar", "echart-line-sparkline", "echart-line-dataset"]) {
      expect(CHART_API_STATE_TYPES, `${t} 不在清单 → 发布端不注入空态，接口无数据时照画示例线`).toContain(t);
    }
    // 数据集折线的本体数据是那张带表头的二维表，不是 seriesData
    expect(CHART_API_DATA_KEYS["echart-line-dataset"]).toEqual(["datasetSource"]);
  });

  test("编辑区空态真的把五个数据入口都清掉（与 CHART_API_DATA_KEYS 同源）", () => {
    for (const k of ["seriesData", "xAxisData", "values", "categories", "datasetSource"]) {
      expect(RENDERER_SRC, `apiOverlay 分支没清 ${k} → 画布空态提示下面仍画着示例数据`).toContain(`rawConfig.${k} = []`);
    }
  });

  test("发布端压制随清单生成：接口模式才注入，静态模式产物零字节", () => {
    const apiRt = publishedRt(TYPE, { dataMode: "api", apiUrl: "/api/metrics" });
    expect(apiRt).toContain('var ekD = ["seriesData","xAxisData"]');
    expect(apiRt).toContain("if (apiEmptyState) { xd = []; sdL = []; }");
    expect(publishedRt("echart-line-dataset", { dataMode: "api", apiUrl: "/api/m" })).toContain('var ekD = ["datasetSource"]');
    // 静态模式：空态机件一个字节都不该多出来（老实例产物零变化的纪律）
    const staticRt = publishedRt(TYPE, { theme: "dark" });
    expect(staticRt).not.toContain("apiEmptyState");
    expect(staticRt).not.toContain("resolveChartApiState");
  });
});
