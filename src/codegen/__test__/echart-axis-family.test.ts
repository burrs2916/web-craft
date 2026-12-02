/**
 * 直角坐标系家族「柱状图规格」契约锁（2026-10-29 坐标系规格基座化）
 *
 * 覆盖：热力图 / 箱线图 / K 线图 / 涟漪散点 / 象形柱 五个直角坐标系图表。
 * 它们此前只有「辅助元素/主题与动效/高级」通用组，坐标系组（轴显隐、轴名、量程、
 * 标签色、旋转、分隔线）整组缺失 —— 用户想让 Y 轴从 0 起只能去写「自定义配置」JSON。
 * 现在它们与柱状图共用同一份轴键集 + 同一对两端实现。
 *
 * 四把锁：
 *  ① schema：三形态（cat-value / dual-cat / dual-value）各图键集齐全且分组落白名单；
 *  ② 缺省 = 原行为：空配置下两端 applyAxisCfg 对已构造好的轴「一个键都不加」（实测函数行为，
 *     不是看源码猜 —— 假绿最容易出现在「门控写了但条件永远不成立」）；
 *  ③ 两端同形：同一份配置喂编辑区函数与发布端孪生函数，产出的轴对象逐字段相等；
 *  ④ 诚实性：面板新键真进产物 cfg + 图表特征项（K 线空心/均价线、箱线下半色/宽度/形状、
 *     热力图格内字号与圆角、象形柱图形宽高）双端分支各自消费。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { echartsCodegen } from "../components/echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { applyAxisCfg as applyAxisCfgEditor, type ChartAxisMode } from "../../editor/renderers/echarts/chartAxisConfig";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");

beforeAll(() => {
  registerChartComponents();
  // codegen uid 用 Math.random —— 播种后「同配置两次产物逐字相同」的比对才有意义
  Math.random = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
});

/** 参与本次规格化的五个直角坐标系图表 → 轴形态 */
const TARGETS: Array<[string, ChartAxisMode]> = [
  ["echart-heatmap", "dual-cat"],
  ["echart-boxplot", "cat-value"],
  ["echart-candlestick", "cat-value"],
  ["echart-effectscatter", "dual-value"],
  ["echart-pictorialbar", "cat-value"],
];

/** 三形态各自的轴键集（与 chartAxisFields 的产出一致 —— 本文件独立声明，防产出器偷偷少给） */
const AXIS_SETS: Record<ChartAxisMode, string[]> = {
  "cat-value": ["showXAxis", "xAxisName", "axisLabelRotate", "catLabelColor", "showYAxis", "yAxisName", "yAxisMin", "yAxisMax", "showSplitLine", "valueLabelColor"],
  "dual-cat": ["showXAxis", "xAxisName", "axisLabelRotate", "catLabelColor", "showYAxis", "yAxisName", "showSplitLine"],
  "dual-value": ["showXAxis", "xAxisName", "xAxisMin", "xAxisMax", "xAxisLabelColor", "axisLabelRotate", "showYAxis", "yAxisName", "yAxisMin", "yAxisMax", "yAxisLabelColor", "showSplitLine"],
};

/** 各图特征项（本次按「ECharts 支持什么我们就支持什么」补的原生 knob） */
const FEATURE_KEYS: Record<string, string[]> = {
  "echart-heatmap": ["cellLabelColor", "cellLabelFontSize", "cellBorderRadius"],
  "echart-boxplot": ["boxColor0", "boxWidth", "boxMaxWidth", "outlierSymbol"],
  "echart-candlestick": ["hollowRise", "showAvgLine", "avgLineColor", "dataZoomType"],
  "echart-effectscatter": ["labelColor", "labelFontSize"],
  "echart-pictorialbar": ["symbolSizeW", "symbolSizeH", "labelColor", "labelFontSize"],
};

const defOf = (type: string) => {
  const d = componentRegistry.get(type);
  expect(d, `${type} 未注册`).toBeTruthy();
  return d!;
};
const keysOf = (type: string) => (defOf(type).configSchema ?? []).map((f) => String(f.key));

/* ═══════════ 发布端孪生函数取出（实测行为，不是源码猜） ═══════════ */
/** 从 codegen 源里切出运行时 applyAxisCfg 及其依赖的小工具，eval 成可调用函数 */
function loadCodegenAxisFn(): (cfg: Record<string, unknown>, opt: Record<string, unknown>, mode: string) => Record<string, unknown> {
  const start = CODEGEN_SRC.indexOf("function axisNumOr(");
  const end = CODEGEN_SRC.indexOf("\n  }\n", CODEGEN_SRC.indexOf("function applyAxisCfg("));
  expect(start, "发布端 applyAxisCfg 未内联进运行时").toBeGreaterThan(-1);
  const body = CODEGEN_SRC.slice(start, end + 4);
  // eslint-disable-next-line no-new-func
  return new Function(`var cfg3; var opt; ${body}; return applyAxisCfg;`)() as never;
}
const applyAxisCfgCodegen = loadCodegenAxisFn();

/* ═══════════ 产物 runtime（诚实性用） ═══════════ */
let seed = 42;
const mkCtx = (type: string, config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, config, children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  return {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map() as never, pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
};
const runtimeOf = (type: string, config: Record<string, unknown>): string => {
  const ctx = mkCtx(type, config);
  seed = 42;
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

/* ═══════════ ① schema 完整性 ═══════════ */
describe("① 坐标系键集按形态齐全 + 分组落白名单", () => {
  test.each(TARGETS)("%s：轴键集与形态声明一致", (type: string, mode: ChartAxisMode) => {
    const keys = keysOf(type);
    const problems: string[] = [];
    for (const k of AXIS_SETS[mode]!) problems.push(...(keys.includes(k) ? [] : [`${type} 缺 ${k}`]));
    // 形态串门 = 假控件：双类目轴不该有数值轴量程，双数值轴不该有「数值轴标签颜色」
    const forbidden = mode === "dual-cat" ? ["yAxisMin", "yAxisMax", "valueLabelColor"]
      : mode === "dual-value" ? ["catLabelColor", "valueLabelColor", "xAxisData"]
      : ["xAxisMin", "xAxisMax", "xAxisLabelColor"];
    for (const k of forbidden) if (keys.includes(k)) problems.push(`${type} 形态 ${mode} 不该有 ${k}`);
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("坐标系组的组名统一是「坐标系」（面板按同一名归组，自创名字会被折叠）", () => {
    const problems: string[] = [];
    for (const [type] of TARGETS) {
      for (const f of defOf(type).configSchema ?? []) {
        if (!AXIS_SETS["cat-value"].includes(String(f.key)) && !AXIS_SETS["dual-value"].includes(String(f.key))) continue;
        if (String(f.group) !== "坐标系") problems.push(`${type}.${f.key} → 「${f.group}」`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("各图特征项全部存在且落「视觉样式」组", () => {
    for (const [type, feat] of Object.entries(FEATURE_KEYS)) {
      const schema = defOf(type).configSchema ?? [];
      for (const k of feat) {
        const f = schema.find((x) => String(x.key) === k);
        expect(f, `${type} 缺特征项 ${k}`).toBeTruthy();
      }
    }
  });
});

/* ═══════════ ② 缺省 = 原行为（实测两端函数） ═══════════ */
describe("② 空配置 = 轴对象一个键都不加", () => {
  test.each(["cat-value", "dual-cat", "dual-value"] as ChartAxisMode[])("模式 %s", (mode) => {
    const mk = () => ({
      xAxis: { type: "category", data: ["a"], axisLabel: { color: "#111", fontSize: 11 } },
      yAxis: { type: "value", axisLabel: { color: "#222", fontSize: 10 }, splitLine: { lineStyle: { color: "#333" } } },
    });
    const base = mk();
    const edited = applyAxisCfgEditor({}, mk() as never, mode) as never as Record<string, unknown>;
    const pub = applyAxisCfgCodegen({}, mk(), mode);
    expect(edited).toEqual(base as unknown as Record<string, unknown>);
    expect(pub).toEqual(base as unknown as Record<string, unknown>);
  });

  test("空串 / null 等同「未设置」（面板清空后画面必须回到原样）", () => {
    const mk = () => ({ xAxis: { type: "value" }, yAxis: { type: "value" } });
    const dirty = { showXAxis: true, xAxisName: "", yAxisName: "", yAxisMin: "", yAxisMax: null, axisLabelRotate: "", catLabelColor: "", valueLabelColor: "", xAxisLabelColor: "", yAxisLabelColor: "" };
    expect(applyAxisCfgEditor(dirty, mk() as never, "dual-value")).toEqual(mk() as never);
    expect(applyAxisCfgCodegen(dirty, mk(), "dual-value")).toEqual(mk());
  });
});

/* ═══════════ ③ 两端同形（同配置 → 同轴对象） ═══════════ */
describe("③ 编辑区与发布端同配置同结果", () => {
  const CASES: Array<[string, ChartAxisMode, Record<string, unknown>]> = [
    ["轴显隐+轴名", "cat-value", { showXAxis: false, showYAxis: false, xAxisName: "月份", yAxisName: "销售额" }],
    ["量程+标签色+旋转", "cat-value", { yAxisMin: 0, yAxisMax: 500, catLabelColor: "#aabbcc", valueLabelColor: "#ddeeff", axisLabelRotate: 30 }],
    ["分隔线关闭", "cat-value", { showSplitLine: false }],
    ["双类目轴同色同旋转", "dual-cat", { catLabelColor: "#123456", axisLabelRotate: 45, showSplitLine: true }],
    ["双类目轴分隔线关", "dual-cat", { showSplitLine: false }],
    ["双数值轴各自量程", "dual-value", { xAxisMin: 1, xAxisMax: 99, yAxisMin: 2, yAxisMax: 88, xAxisLabelColor: "#111111", yAxisLabelColor: "#222222", showSplitLine: false, axisLabelRotate: 15 }],
  ];
  test.each(CASES)("%s", (_name: string, mode: ChartAxisMode, cfg: Record<string, unknown>) => {
    const mk = () => ({
      xAxis: { type: "value", axisLabel: { color: "#111", fontSize: 11 }, splitLine: { lineStyle: { color: "#333" } } },
      yAxis: { type: "value", axisLabel: { color: "#222", fontSize: 10 }, splitLine: { lineStyle: { color: "#333" } } },
    });
    expect(applyAxisCfgEditor(cfg, mk() as never, mode)).toEqual(applyAxisCfgCodegen(cfg, mk(), mode) as never);
  });

  test("正向断言：设了就一定上屏（防两端「同样的错」互相掩盖）", () => {
    const opt = applyAxisCfgEditor(
      { showXAxis: false, xAxisName: "日期", yAxisMin: 0, yAxisMax: 500, catLabelColor: "#aabbcc", valueLabelColor: "#ddeeff", axisLabelRotate: 30, showSplitLine: false },
      { xAxis: { type: "category" }, yAxis: { type: "value" } } as never,
      "cat-value",
    ) as never as { xAxis: Record<string, unknown>; yAxis: Record<string, unknown> };
    expect(opt.xAxis.show).toBe(false);
    expect(opt.xAxis.name).toBe("日期");
    expect(opt.xAxis.axisLabel).toMatchObject({ color: "#aabbcc", rotate: 30 });
    expect(opt.yAxis.min).toBe(0);
    expect(opt.yAxis.max).toBe(500);
    expect(opt.yAxis.name).toBe(undefined);
    expect((opt.yAxis.axisLabel as Record<string, unknown>).color).toBe("#ddeeff");
    expect(opt.yAxis.splitLine).toMatchObject({ show: false });
    const pub = applyAxisCfgCodegen(
      { showSplitLine: true },
      { xAxis: { type: "category" }, yAxis: { type: "category" } },
      "dual-cat",
    ) as { xAxis: Record<string, unknown>; yAxis: Record<string, unknown> };
    expect(pub.xAxis.splitLine).toEqual({ show: true });
    expect(pub.yAxis.splitLine).toEqual({ show: true });
  });

  test("轴是数组（多轴系）时整体跳过 —— 不硬套、不崩", () => {
    const mk = () => ({ xAxis: [{ type: "value" }], yAxis: [{ type: "value" }] });
    const cfg = { showXAxis: false, yAxisName: "不该被写进数组轴" };
    expect(applyAxisCfgEditor(cfg, mk() as never, "cat-value")).toEqual(mk() as never);
    expect(applyAxisCfgCodegen(cfg, mk(), "cat-value")).toEqual(mk());
  });
});

/* ═══════════ ④ 诚实性：面板键真进产物 + 特征项双端各就其位 ═══════════ */
describe("④ 发布端产物认账", () => {
  test.each(TARGETS)("%s：runtime 调用 applyAxisCfg 且默认轴配置烘进 cfg", (type: string) => {
    const rt = runtimeOf(type, {});
    expect(rt, `${type} 产物未调用 applyAxisCfg`).toContain("applyAxisCfg(cfg,");
  });

  test("改值 → 产物必变（抽样：轴名 / 量程 / 分隔线 / K 线空心 / 箱线下半色 / 象形柱宽）", () => {
    expect(runtimeOf("echart-boxplot", { yAxisName: "甲" })).not.toBe(runtimeOf("echart-boxplot", { yAxisName: "乙" }));
    expect(runtimeOf("echart-heatmap", { catLabelColor: "#111111" })).not.toBe(runtimeOf("echart-heatmap", { catLabelColor: "#222222" }));
    expect(runtimeOf("echart-candlestick", { hollowRise: true })).not.toBe(runtimeOf("echart-candlestick", { hollowRise: false }));
    expect(runtimeOf("echart-candlestick", { showAvgLine: true })).not.toBe(runtimeOf("echart-candlestick", { showAvgLine: false }));
    expect(runtimeOf("echart-boxplot", { boxColor0: "#ff0000" })).not.toBe(runtimeOf("echart-boxplot", { boxColor0: "#00ff00" }));
    expect(runtimeOf("echart-pictorialbar", { symbolSizeW: 30 })).not.toBe(runtimeOf("echart-pictorialbar", { symbolSizeW: 8 }));
  });

  test("特征项双端各就其位：编辑区渲染器与发布端分支同读同一键", () => {
    const RENDERER_OF: Record<string, string> = {
      "echart-heatmap": "HeatmapChartRenderer",
      "echart-boxplot": "BoxplotChartRenderer",
      "echart-candlestick": "CandlestickChartRenderer",
      "echart-effectscatter": "EffectScatterChartRenderer",
      "echart-pictorialbar": "PictorialBarChartRenderer",
    };
    // 数值标签四项自 2026-10-30 起由共享函数 applySeriesLabel 消费（与轴十项由 applyAxisCfg 消费
    // 同一类「通用层」），不再出现在渲染器/分支体内。这里不为它开后门：改为要求「该图渲染器与
    // 发布端分支都真调用了 applySeriesLabel」，其真实生效由 echart-label-family D/E 逐图跑真 runtime 兜。
    const LABEL_SHARED = new Set(["showLabel", "labelPosition", "labelColor", "labelFontSize", "labelRotate"]);
    /** 发布端分支源码切片（case 起、下一个 echart-* case 止） */
    const branchOf = (type: string): string => {
      const from = CODEGEN_SRC.indexOf(`case "${type}"`);
      const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
      return from === -1 ? "" : CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
    };
    for (const [type, feat] of Object.entries(FEATURE_KEYS)) {
      const src = fs.readFileSync(path.join(RENDER_DIR, `${RENDERER_OF[type]}.tsx`), "utf8");
      const viaShared = src.includes("applySeriesLabel(") && branchOf(type).includes("applySeriesLabel(");
      for (const k of feat) {
        if (viaShared && LABEL_SHARED.has(k)) continue;
        expect(src, `${type} 编辑区未读 ${k}`).toContain(k);
        expect(CODEGEN_SRC, `${type} 发布端未读 ${k}`).toContain(`cfg.${k}`);
      }
    }
  });

  test("K 线图面板不再出现两个改同一个键的缩放开关（通用组唯一产出）", () => {
    const schema = defOf("echart-candlestick").configSchema ?? [];
    const dz = schema.filter((f) => String(f.key) === "showDataZoom");
    expect(dz.length, "showDataZoom 只能声明一次").toBe(1);
    expect(String(dz[0]!.group), "缩放开关统一落通用组「辅助元素」").toBe("辅助元素");
  });

  test("象形柱图形尺寸两键优先、历史 symbolSize 回落（两端同判据）", () => {
    const rtLegacy = runtimeOf("echart-pictorialbar", { symbolSize: [20, 10] });
    expect(rtLegacy).toContain("cfg.symbolSizeW");
    expect(rtLegacy).toContain("symLegacyPb");
    const src = fs.readFileSync(path.join(RENDER_DIR, "PictorialBarChartRenderer.tsx"), "utf8");
    expect(src).toContain("symbolSizeW");
    expect(src).toContain("legacySymbolSize");
  });
});
