import { describe, test, expect } from "vitest";
import { echartsCodegen } from "../components/echarts";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import { buildScatterData, scatterSymbolSize, scatterNumOrText } from "../../editor/renderers/echarts/ScatterChartRenderer";
import { buildRadarDataset } from "../../editor/renderers/echarts/RadarChartRenderer";
import { PIE_LABEL_FORMATTERS } from "../../editor/renderers/echarts/PieChartRenderer";
import { CHART_API_STATE_TYPES } from "../../editor/chart/chartApiState";
import { registerPieScatterRadarCharts } from "../../editor/chart/pieScatterRadarCharts";
import { chartCommonFields, chartLabelFields } from "../../editor/chart/chartCommonFields";
import { componentRegistry } from "../../editor/registryCore";

/**
 * 饼图 / 散点图 / 雷达图 —— 按柱状图技术规格全量化后的「两端同形」契约锁（2026-10-29）。
 *
 * 柱状图定下的五条规格，这里逐条锁：
 *  ① 面板每个可配键，编辑区渲染器与发布端 codegen 必须都消费（面板诚实性 · 图表版）；
 *  ② 全部新键「缺省 = 原行为」门控，历史配置产物零变化；
 *  ③ 数据键收敛到同一份图表契约（categories / values / seriesName / seriesColors），
 *     接口映射（applyChartMapping）产出同键 → 三组件无需再写适配；
 *  ④ 暗色时 init 传 industrial-dark（与编辑区渲染器同主题），大画布同 dpr 策略；
 *  ⑤ API 空态两端同形：编辑区居中提示 + 发布端压制示例数据。
 */

registerPieScatterRadarCharts();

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

const PIE = 'case "echart-pie"';
const SCATTER = 'case "echart-scatter"';
// 2026-10-29：发布端曾同时存在两份 case "echart-effectscatter"（legacy + parity），
// switch 只认第一个 → parity 分支不可达，涟漪散点面板项在发布端全成假控件。
// legacy 那份已删；散点分支的终点常量随之由 EFFECT 改为 RADAR，EFFECT 留作下面的重复 case 锁。
const EFFECT = 'case "echart-effectscatter"';
const RADAR = 'case "echart-radar"';
const GAUGE = 'case "echart-gauge-basic"';

/* ═══════════════ ⌀0 基础：产物可解析 ═══════════════ */
describe("三组件 runtime 语法合法（new Function 仅解析）", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["echart-pie", {}],
    ["echart-pie", { dataMode: "api", apiUrl: "/api/x", chartMapValues: "list[].v" }],
    ["echart-scatter", { categories: [1, 2], values: [3, 4], sizeFromValue: true }],
    ["echart-radar", { categories: ["A", "B"], values: [[1, 2]], seriesName: ["S"] }],
    ["echart-radar", { dataMode: "api", apiUrl: "/api/x" }],
  ];
  for (const [type, config] of cases) {
    test(`${type} ${JSON.stringify(config).slice(0, 46)}`, () => {
      expect(() => new Function(runtimeOf(type, config))).not.toThrow();
    });
  }
});

/* ═══════════════ ① 面板诚实性（图表版）═══════════════ */
/**
 * applyCommonOptions（通用层）消费的键：分支内不直接出现也算真控件。
 * 取自通用产出器而非手抄名单（2026-10-30 通用组补图例样式两项时手抄名单漏更过，详见
 * echart-namevalue-charts 同处注释）—— 注：本组三图的图例是自己分支内建的，图例样式在分支里
 * 也各自真消费，这里放行的是「即便分支不写，通用层也会兜住」的那一半。
 */
const COMMON_KEYS = new Set<string>(chartCommonFields({ cartesian: true }).map((f) => String(f.key)));
/**
 * 数值标签组（散点/雷达 2026-10-30 第二批接入）：与通用组同一处置 —— 由运行时共享函数
 * applySeriesLabel 统一消费，因此不出现在各分支内部。名单同样**从产出器取**（手抄漏更过一次），
 * 真调用与否由 echart-label-family B 条逐图把关，这里不放口子。
 */
const LABEL_KEYS = new Set<string>(chartLabelFields({
  positions: [{ label: "档", value: "档" }], contents: [{ label: "档", value: "档" }], withRotate: true,
}).map((f) => String(f.key)));
/** 复合编辑器字段：自身不写值，写回的是它声明的子键 */
const COMPOSITE_KEYS = new Set(["chartApiMapper", "multiSeries", "pieData", "scatterData"]);

describe("① 面板每个可配键两端都真消费", () => {
  for (const type of ["echart-pie", "echart-scatter", "echart-radar"]) {
    test(`${type}：面板键 ∈ 分支消费 ∪ 通用层 ∪ 复合编辑器`, () => {
      const def = componentRegistry.get(type);
      expect(def, `${type} 未注册`).toBeTruthy();
      const rt = runtimeOf(type, {});
      const [from, to] = type === "echart-pie" ? [PIE, SCATTER]
        : type === "echart-scatter" ? [SCATTER, RADAR] : [RADAR, GAUGE];
      const branch = branchOf(rt, from, to);
      const missing: string[] = [];
      for (const f of def!.configSchema ?? []) {
        const key = f.key;
        if (COMMON_KEYS.has(key) || COMPOSITE_KEYS.has(key)) continue;
        // 数据源共享字段组（dataMode/staticData/apiUrl…）由统一取数骨架消费，不在分支内
        if (/^(dataSourceId|dataMode|staticData|apiUrl|apiPath|apiMethod|apiHeaders|apiBody|apiInterval|apiDataPath|authEnabled|chartMap)/.test(key)) continue;
        // 标签组走共享消费方：仅当该图分支真调用 applySeriesLabel 时才放行（与 namevalue 锁同口径）
        if (branch.includes("applySeriesLabel(") && LABEL_KEYS.has(key)) continue;
        if (!branch.includes(`cfg.${key}`)) missing.push(key);
      }
      expect(missing, `${type} 面板键未被发布端消费：${missing.join(", ")}`).toEqual([]);
    });
  }
});

/* ═══════════════ ② 缺省 = 原行为（零回归）═══════════════ */
describe("② 历史配置零回归", () => {
  test("饼图：radius / center 旧键优先于拆分键", () => {
    const branch = branchOf(runtimeOf("echart-pie", { radius: ["11%", "22%"], center: ["33%", "44%"], radiusOuter: 90, centerY: 99 }), PIE, SCATTER);
    expect(branch).toContain('if (cfg.radius != null)');
    expect(branch).toContain('if (cfg.center != null)');
    // 旧键都不在时，兜底仍是原写死值
    const plain = branchOf(runtimeOf("echart-pie", {}), PIE, SCATTER);
    expect(plain).toContain('radiusP = roseP ? ["20%", "65%"] : ["0%", "55%"]');
    expect(plain).toContain('centerP = ["50%", "60%"]');
  });

  test("饼图：roseType 判据仍是 radius/area 白名单（历史脏值字符串 false 不得变玫瑰图）", () => {
    for (const v of [false, "false", null, 0]) {
      expect(branchOf(runtimeOf("echart-pie", { roseType: v }), PIE, SCATTER)).toContain('cfg.roseType === "radius" || cfg.roseType === "area"');
    }
  });

  test("饼图：无 categories/values 时回落历史 data，两者皆缺位才用内置示例", () => {
    const b = branchOf(runtimeOf("echart-pie", {}), PIE, SCATTER);
    expect(b).toContain("else if (legacyP && legacyP.length > 0)");
    expect(b).toContain('dataP = [{ name: "A", value: 1048 }');
  });

  test("散点图：无 categories 时回落历史 data；点大小仍是最小 4px 的缩放公式", () => {
    const b = branchOf(runtimeOf("echart-scatter", {}), SCATTER, RADAR);
    expect(b).toContain("else if (Array.isArray(cfg.data))");
    expect(b).toContain("Math.max(4, Math.round(toNum(cfg.symbolSize, 10) * scSc))");
    // 两端同公式
    expect(scatterSymbolSize(10, 1.5)).toBe(15);
    expect(scatterSymbolSize(2, 0.4)).toBe(4);
  });

  test("雷达图：indicator / seriesData 旧键仍是回落路径，默认上限 100", () => {
    const b = branchOf(runtimeOf("echart-radar", {}), RADAR, GAUGE);
    expect(b).toContain('Array.isArray(cfg.indicator)');
    expect(b).toContain('Array.isArray(cfg.seriesData)');
    expect(b).toContain('toNum(cfg.radarIndicatorMax, 100) : 100');
  });
});

/* ════ ③ 数据契约同源（编辑区纯函数 ≡ 发布端内联孪生语义）═══ */
describe("③ 数据归一函数两端语义一致", () => {
  test("散点：categories+values 配对优先，数值转 number、非数值保留原文", () => {
    expect(buildScatterData(["1", "2"], ["3.5", "4"], [[9, 9]])).toEqual([[1, 3.5], [2, 4]]);
    expect(buildScatterData(["低", "中"], ["1", "2"], null)).toEqual([["低", 1], ["中", 2]]);
    expect(scatterNumOrText(" 12 ")).toBe(12);
    expect(scatterNumOrText("abc")).toBe("abc");
    // 回落历史 data
    expect(buildScatterData([], [], [[1, 2], [3, 4]])).toEqual([[1, 2], [3, 4]]);
    // 两者皆缺 → 内置示例（与发布端写死的同一组）
    expect((buildScatterData([], [], null) as number[][])[0]).toEqual([10, 8.04]);
  });

  test("雷达：指标名 / 上限 / 系列值 / 系列名 四级回落", () => {
    const canonical = buildRadarDataset({
      categories: ["A", "B", "C"], values: [[1, 2, 3], [4, 5, 6]], seriesName: ["一", "二"], radarIndicatorMax: 200,
    });
    expect(canonical.indicatorNames).toEqual(["A", "B", "C"]);
    expect(canonical.maxes).toEqual([200, 200, 200]);
    expect(canonical.seriesValues).toEqual([[1, 2, 3], [4, 5, 6]]);
    expect(canonical.seriesNames).toEqual(["一", "二"]);

    // 单系列 number[] 归一为 [[...]]
    expect(buildRadarDataset({ categories: ["A", "B"], values: [1, 2] }).seriesValues).toEqual([[1, 2]]);
    // 数组响应落点 data 优先于 values
    expect(buildRadarDataset({ categories: ["A"], data: [[7]], values: [1] }).seriesValues).toEqual([[7]]);
    // 历史 indicator/seriesData 回落：逐项 max 优先于 radarIndicatorMax
    const legacy = buildRadarDataset({
      indicator: [{ name: "X", max: 50 }, { name: "Y" }],
      seriesData: [{ value: [1, 2], name: "旧系列" }],
      radarIndicatorMax: 200,
    });
    expect(legacy.indicatorNames).toEqual(["X", "Y"]);
    expect(legacy.maxes).toEqual([50, 200]);
    expect(legacy.seriesNames).toEqual(["旧系列"]);
    // 全缺位 → 与发布端同一组内置示例
    const sample = buildRadarDataset({});
    expect(sample.indicatorNames.length).toBe(6);
    expect(sample.seriesValues.length).toBe(2);
    expect(sample.seriesNames).toEqual(["预算", "实际"]);
  });

  test("饼图标签格式化预设表两端同源（发布端 PIE_LABEL_FORMATTERS_P 镜像）", () => {
    const rt = runtimeOf("echart-pie", {});
    for (const [k, v] of Object.entries(PIE_LABEL_FORMATTERS)) {
      expect(rt).toContain(`${k}: "${v.replace("\n", "\\n")}"`);
    }
  });
});

/* ═══════════════ ④ 主题与 dpr 两端对齐 ═══════════════ */
describe("④ industrial-dark 扩到三组件", () => {
  test("industrial-dark 类型清单包含 bar/pie/scatter/radar", () => {
    const rt = runtimeOf("echart-pie", {});
    expect(rt).toContain('var INDUSTRIAL_DARK_TYPES = ["echart-bar", "echart-pie", "echart-scatter", "echart-radar"];');
    expect(rt).toContain("INDUSTRIAL_DARK_TYPES.indexOf(type) >= 0");
    expect(rt).toContain('initTheme = "industrial-dark"');
    expect(rt).toContain("initOpts.devicePixelRatio");
  });

  test("发布端 buildOption 的 switch 不得出现重复 case（后分支不可达 = 假控件之源）", () => {
    const rt = runtimeOf("echart-bar", {});
    const seen = new Map<string, number>();
    for (const m of rt.matchAll(/^\s*case "(echart-[a-z0-9-]+)":/gm)) {
      seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
    }
    const dup = [...seen.entries()].filter(([, c]) => c > 1).map(([t, c]) => `${t}x${c}`);
    expect(dup, `重复 case: ${dup.join(", ")}`).toEqual([]);
    expect(rt.split(EFFECT).length - 1, "effectscatter 分支应恰好出现一次").toBe(1);
  });

  test("三组件都走 applyCommonOptions（标题/图例/提示/动画门控不再各自写死）", () => {
    for (const [type, from, to] of [["echart-pie", PIE, SCATTER], ["echart-scatter", SCATTER, RADAR], ["echart-radar", RADAR, GAUGE]] as const) {
      const branch = branchOf(runtimeOf(type, {}), from, to);
      expect(branch, `${type} 未走通用层`).toContain("applyCommonOptions(cfg,");
      // 旧写死入口已摘除
      expect(branch).not.toContain("mkTitle");
      expect(branch).not.toContain("mkTooltip");
    }
  });
});

/* ═══════════════ ⑤ API 空态两端同形 ═══════════════ */
describe("⑤ API 空态扩批", () => {
  test("三组件登记进空态清单", () => {
    for (const t of ["echart-pie", "echart-scatter", "echart-radar"]) {
      expect(CHART_API_STATE_TYPES).toContain(t);
    }
  });

  test("api 模式：注入判定并压制示例数据", () => {
    const cfg = { dataMode: "api", apiUrl: "/api/metrics" };
    expect(branchOf(runtimeOf("echart-pie", cfg), PIE, SCATTER)).toContain("if (apiEmptyState) { dataP = []; }");
    expect(branchOf(runtimeOf("echart-scatter", cfg), SCATTER, RADAR)).toContain("if (apiEmptyState) { dataSc = []; }");
    expect(branchOf(runtimeOf("echart-radar", cfg), RADAR, GAUGE)).toContain("if (apiEmptyState) { namesR = []; maxesR = []; seriesValsR = []; }");
    expect(runtimeOf("echart-pie", cfg)).toContain("function resolveChartApiState");
  });

  test("静态模式：空态代码零注入（老实例产物零字节）", () => {
    for (const type of ["echart-pie", "echart-scatter", "echart-radar"]) {
      const rt = runtimeOf(type, {});
      expect(rt, type).not.toContain("apiEmptyState =");
      expect(rt, type).not.toContain("resolveChartApiState(String(cfg.dataMode");
    }
  });
});

/* ═════════════ ⑥ 特征能力：逐键双端都真消费 ═════════════ */
describe("⑥ 组件特征键双端消费", () => {
  test("饼图几何与样式：startAngle/minAngle/padAngle/selectedOffset 均条件注入", () => {
    const branch = branchOf(runtimeOf("echart-pie", {}), PIE, SCATTER);
    for (const k of ["sP.startAngle", "sP.minAngle", "sP.padAngle", "sP.selectedOffset", "cfg.pieColor", "cfg.shadowBlur", "cfg.labelFormatter"]) {
      expect(branch, k).toContain(k);
    }
  });

  test("散点图气泡：sizeFromValue 切函数式 symbolSize，倍率可配", () => {
    const branch = branchOf(runtimeOf("echart-scatter", {}), SCATTER, RADAR);
    expect(branch).toContain("cfg.sizeFromValue === true");
    expect(branch).toContain("cfg.bubbleFactor");
    expect(branch).toContain("Math.max(1,");
    // 坐标轴十项
    for (const k of ["cfg.xAxisMin", "cfg.xAxisMax", "cfg.yAxisMin", "cfg.yAxisMax", "cfg.xAxisLabelColor", "cfg.yAxisLabelColor", "cfg.showXAxis", "cfg.showYAxis", "cfg.showSplitLine"]) {
      expect(branch, k).toContain(k);
    }
  });

  test("雷达形态：shape/splitNumber/radius/center/startAngle 与网格三开关", () => {
    const branch = branchOf(runtimeOf("echart-radar", {}), RADAR, GAUGE);
    for (const k of ["cfg.radarShape", "cfg.splitNumber", "cfg.radarRadius", "cfg.centerX", "cfg.centerY", "cfg.startAngle", "cfg.showSplitLine", "cfg.showSplitArea", "cfg.showRadarAxisLine", "cfg.axisNameGap", "cfg.areaOpacity", "cfg.seriesColors"]) {
      expect(branch, k).toContain(k);
    }
  });
});

/* ═════════════ ⑦ 产物真执行：抓发布端实际 option ═════════════ */
/**
 * 用 stub echarts 在 vm 里跑发布端 runtime，抓 setOption 的实参。
 * 只做 new Function 解析不够 —— 变量名拼错、Object.assign 写错这类问题只有跑起来才暴露。
 */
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
    init: () => ({ setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} }),
  };
  const sandbox: Record<string, unknown> = {
    // runtime 内部用**裸 echarts**（浏览器里是全局），只挂 window.echarts 会 ReferenceError，
    // 并被 init 的 try/catch 静默吞掉 → 两处必须给同一个 stub
    echarts: echartsStub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {},
      head: { appendChild() {} },
    },
    window: { echarts: echartsStub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic" },
    setTimeout: (fn: () => void) => fn(),
    setInterval: () => 0,
    // 浏览器里本来有 fetch；给一个「永不 resolve」的 stub = 请求在途，正好复现 apiLoading=true 的空态路径
    fetch: () => new Promise(() => {}),
    console,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(rt, ctx);
  expect(captured.length, "发布端 runtime 未产出 option").toBeGreaterThan(0);
  return captured[captured.length - 1]!;
}

describe("⑦ 发布端产物实际执行结果", () => {
  test("新实例默认值 = 两端真实渲染兜底（注册表 defaultConfig 烘进产物后逐项自洽）", async () => {
    for (const type of ["echart-pie", "echart-scatter", "echart-radar"]) {
      const def = componentRegistry.get(type)!.defaultConfig as Record<string, unknown>;
      expect(() => new Function(runtimeOf(type, def))).not.toThrow();
    }
    const defPie = componentRegistry.get("echart-pie")!.defaultConfig as Record<string, unknown>;
    const opt = await publishedOption("echart-pie", defPie);
    const s = opt.series[0];
    expect(s.type).toBe("pie");
    // 默认值等价换算自历史 radius ["35%","65%"] / center ["50%","50%"] / data 五扇区
    expect(s.radius).toEqual(["35%", "65%"]);
    expect(s.center).toEqual(["50%", "50%"]);
    expect(s.data.length).toBe(5);
    expect(s.data[0].name).toBe("A");
    expect(s.data[0].itemStyle.color).toBe("#1089E7");
    expect(s.label.formatter).toBe("{b}\n{d}%");
    expect(opt.legend.bottom).toBe(0);
    expect(opt.legend.left).toBe("center");
    expect(s.itemStyle.borderWidth).toBe(2);
    expect(s.itemStyle.borderRadius).toBe(6);
  });

  test("饼图：老实例（无新键）仍走原兜底 0%/55% 实心饼 —— 零回归", async () => {
    const legacy = await publishedOption("echart-pie", { data: [{ name: "旧", value: 1 }] });
    expect(legacy.series[0].radius).toEqual(["0%", "55%"]);
    expect(legacy.series[0].center).toEqual(["50%", "60%"]);
    expect(legacy.series[0].data).toEqual([{ name: "旧", value: 1, itemStyle: { color: "#1089E7" } }]);
  });

  test("饼图：图例「顶部居左」真正生效（此前只认裸 top → 三个 top-* 选项全失效）", async () => {
    for (const pos of ["top-left", "top-center", "top-right"]) {
      const opt = await publishedOption("echart-pie", { legendPosition: pos });
      expect(opt.legend.top, pos).toBe(0);
      expect("bottom" in opt.legend, pos).toBe(false);
    }
    const right = await publishedOption("echart-pie", { legendPosition: "top-right" });
    expect(right.legend.right).toBe(0);
  });

  test("饼图：新键全开时逐项落进 option（含换行 formatter 预设）", async () => {
    const opt = await publishedOption("echart-pie", {
      categories: ["甲", "乙"], values: [3, 7], radiusInner: 10, radiusOuter: 80,
      centerX: 40, centerY: 55, startAngle: 45, minAngle: 12, padAngle: 3,
      selectedMode: true, selectedOffset: 14, pieColor: "#ff0000",
      labelFormatter: "name_value_percent", labelColor: "#123456", labelFontSize: 18,
      showLabelLine: false, shadowBlur: 0, legendPosition: "top-left", legendColor: "#abcdef",
    });
    const s = opt.series[0];
    expect(s.data.map((d: { name: string; value: number }) => d.name)).toEqual(["甲", "乙"]);
    expect(s.data[1].value).toBe(7);
    expect(s.radius).toEqual(["10%", "80%"]);
    expect(s.center).toEqual(["40%", "55%"]);
    expect(s.startAngle).toBe(45);
    expect(s.minAngle).toBe(12);
    expect(s.padAngle).toBe(3);
    expect(s.selectedMode).toBe("single");
    expect(s.selectedOffset).toBe(14);
    expect(s.data[0].itemStyle.color).toBe("#ff0000");
    expect(s.label.formatter).toBe("{b} : {c}\n({d}%)");
    expect(s.label.color).toBe("#123456");
    expect(s.label.fontSize).toBe(18);
    expect(s.labelLine.show).toBe(false);
    expect(s.itemStyle.shadowBlur).toBe(0);
    expect(opt.legend.top).toBe(0);
    expect(opt.legend.left).toBe(0);
    expect(opt.legend.textStyle.color).toBe("#abcdef");
  });

  test("散点图：X/Y 配对成 [x,y]、气泡模式切函数、轴范围与显隐落地", async () => {
    const plain = await publishedOption("echart-scatter", { categories: [1, 2, 3], values: [4, 5, 6] });
    expect(plain.series[0].data).toEqual([[1, 4], [2, 5], [3, 6]]);
    expect(typeof plain.series[0].symbolSize).toBe("number");
    expect(plain.grid).toEqual({ left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true });
    expect(plain.series[0].symbol).toBe("circle");

    const bubble = await publishedOption("echart-scatter", { sizeFromValue: true, bubbleFactor: 2 });
    expect(typeof bubble.series[0].symbolSize).toBe("function");
    expect(bubble.series[0].symbolSize([0, 0, 5])).toBe(10);

    const axes = await publishedOption("echart-scatter", {
      showXAxis: false, xAxisMin: 5, xAxisMax: 50, yAxisMin: 1, yAxisMax: 9,
      xAxisLabelColor: "#111111", showSplitLine: false, axisLabelRotate: 30,
    });
    expect(axes.xAxis.show).toBe(false);
    expect(axes.xAxis.min).toBe(5);
    expect(axes.xAxis.max).toBe(50);
    expect(axes.yAxis.min).toBe(1);
    expect(axes.yAxis.max).toBe(9);
    expect(axes.xAxis.axisLabel.color).toBe("#111111");
    expect(axes.xAxis.axisLabel.rotate).toBe(30);
    expect(axes.xAxis.splitLine.show).toBe(false);
    expect(axes.yAxis.splitLine.show).toBe(false);
  });

  test("雷达图：指标/上限/系列色/形态/网格开关逐项落进 option", async () => {
    const opt = await publishedOption("echart-radar", {
      categories: ["A", "B", "C"], values: [[10, 20, 30], [30, 20, 10]],
      seriesName: ["一", "二"], seriesColors: ["#ff0000", ""], radarIndicatorMax: 50,
      radarShape: "circle", splitNumber: 3, radarRadius: 70, centerX: 45, centerY: 52,
      startAngle: 120, showSplitArea: false, showRadarAxisLine: false,
      axisNameColor: "#654321", axisNameFontSize: 16, axisNameGap: 8,
      showArea: true, areaOpacity: 0.5, showSymbol: false,
    });
    expect(opt.radar.indicator).toEqual([{ name: "A", max: 50 }, { name: "B", max: 50 }, { name: "C", max: 50 }]);
    expect(opt.radar.shape).toBe("circle");
    expect(opt.radar.splitNumber).toBe(3);
    expect(opt.radar.radius).toBe("70%");
    expect(opt.radar.center).toEqual(["45%", "52%"]);
    expect(opt.radar.startAngle).toBe(120);
    expect(opt.radar.splitArea.show).toBe(false);
    expect(opt.radar.axisLine.show).toBe(false);
    expect(opt.radar.axisName.color).toBe("#654321");
    expect(opt.radar.axisName.fontSize).toBe(16);
    expect(opt.radar.axisName.gap).toBe(8);
    const d = opt.series[0].data;
    expect(d[0].name).toBe("一");
    expect(d[0].itemStyle.color).toBe("#ff0000");
    expect(d[1].itemStyle.color).not.toBe("#ff0000"); // 空项回退主题调色板
    expect(d[0].areaStyle.color).toBe("#ff000080");    // 0.5 → 80（十六进制透明度）
    expect(d[0].symbol).toBe("none");
    expect(opt.legend.data).toEqual(["一", "二"]);
  });

  test("雷达图：缺省兜底与编辑区写死值一致", async () => {
    const rd = await publishedOption("echart-radar", {});
    expect(rd.radar.shape).toBe("polygon");
    expect(rd.radar.radius).toBe("65%");
    expect(rd.radar.center).toEqual(["50%", "48%"]);
    expect(rd.radar.splitNumber).toBe(5);
    expect(rd.radar.indicator.length).toBe(6);
    expect(rd.series[0].data.length).toBe(2);
  });

  test("接口映射 + 空态：api 无数据时发布端产出空数据（不再照画示例假图）", async () => {
    const empty = await publishedOption("echart-pie", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(empty.series[0].data).toEqual([]);
    const emptyScatter = await publishedOption("echart-scatter", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(emptyScatter.series[0].data).toEqual([]);
    const emptyRadar = await publishedOption("echart-radar", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(emptyRadar.radar.indicator).toEqual([]);
    expect(emptyRadar.series[0].data).toEqual([]);
  });
});
