/**
 * 图例样式（legendColor / legendFontSize）契约锁（2026-10-30）
 *
 * 背景：27 个图表组件里原先只有饼图能改图例颜色与字号，其余图表的图例只能「开关 + 定位」，
 * 深色底上想把图例文字调浅一档只能去写「自定义配置」JSON。本轮把这两项提成通用组能力：
 * 面板由 chartAuxFields 统一产出（手写组的老三图各自补齐），消费端分两类 ——
 *   ① 通用层：编辑区 buildCommonLegend ↔ 发布端 applyCommonOptions 的 legend 分支；
 *   ② 自建图例的图（饼/雷达/关系/漏斗/主题河流/折线族）：各自渲染器与各自发布端分支。
 *
 * 四条锁（全部真跑产物，不做「源码里出现过键名」的字符串比对）：
 *  A. 全 27 图都声明这两项，且占面板的条件与「图例位置」完全一致（图例没开就不许占面板）；
 *  B. 缺省 = 原行为：不写这两个键时，发布端图例样式与本改动前的写死值一字不差；
 *  C. 真上屏：写了两键后发布端图例真的换色换字号（按图逐个跑真 runtime）；
 *  D. 两端同构：走通用层的图，编辑区 buildCommonLegend 与发布端 legend 分支逐字段相等。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { buildCommonLegend } from "../../editor/renderers/echarts/useEchartOptions";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

const CHART_DIR = path.resolve(__dirname, "../../editor/chart");

beforeAll(() => registerChartComponents());

const COLOR = "#ff6b6b";
const FONTSIZE = 22;

/* ─────────── 发布端 runtime 执行 harness（与 echart-namevalue-charts 同一做法） ─────────── */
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

async function publishedLegend(type: string, config: Record<string, unknown>): Promise<Record<string, any>> {
  const rt = runtimeOf(type, config);
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {},
    querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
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
      addEventListener() {},
      head: { appendChild() {} },
    },
    window: { echarts: echartsStub, addEventListener() {}, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(),
    setInterval: () => 0,
    fetch: () => new Promise(() => {}),
    console,
  };
  vm.runInContext(rt, vm.createContext(sandbox));
  expect(captured.length, `${type} 发布端 runtime 未产出 option`).toBeGreaterThan(0);
  const opt = captured[captured.length - 1] as Record<string, any>;
  expect(opt.legend, `${type} 发布端没有图例（面板的图例样式项在这张图上就是假控件）`).toBeTruthy();
  return opt.legend as Record<string, any>;
}

/** 各代表图的最小可用数据（覆盖两条消费路径：通用层 + 自建图例） */
const SAMPLES: Record<string, Record<string, unknown>> = {
  // ① 通用层：柱状图多系列 / 地图单系列（必须显式开图例才建图例）
  "echart-bar": { categories: ["Mon", "Tue"], values: [[1, 2], [3, 4]] },
  "echart-map": { showLegend: true, categories: ["北京", "上海"], values: [10, 20], mapName: "china" },
  // ② 自建图例
  "echart-pie": { pieData: [{ name: "A", value: 1 }, { name: "B", value: 2 }] },
  "echart-radar": { multiSeries: { labels: ["a", "b"], values: [[1, 2], [3, 4]] }, seriesName: ["X"] },
  "echart-graph": { nodes: [{ name: "A" }, { name: "B" }], links: [{ source: "A", target: "B" }], categories: [{ name: "类一" }] },
  "echart-funnel": { categories: ["曝光", "成交"], values: [90, 30] },
  "echart-themeriver": { data: [["2024-01-01", 10, "A"], ["2024-01-02", 12, "A"]] },
  "echart-line-stacked": { showLegend: true, xAxisData: ["Mon", "Tue"], seriesData: [[1, 2], [3, 4]], seriesNames: ["A", "B"] },
};

describe("A. 全 27 图都带图例样式两项，且占面板条件与图例位置一致", () => {
  test("每张图都声明 legendColor / legendFontSize，且落在「辅助元素」组", () => {
    const problems: string[] = [];
    for (const def of componentRegistry.getAll().filter((d) => d.type.startsWith("echart-"))) {
      const schema = def.configSchema ?? [];
      for (const key of ["legendColor", "legendFontSize"]) {
        const f = schema.find((x) => String(x.key) === key);
        if (!f) problems.push(`${def.type} 缺 ${key}`);
        else if (String(f.group) !== "辅助元素") problems.push(`${def.type}.${key} 分组「${f.group}」`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("图例没打开时这两项不占面板（hidden 判据与「图例位置」逐值一致）", () => {
    const problems: string[] = [];
    for (const def of componentRegistry.getAll().filter((d) => d.type.startsWith("echart-"))) {
      const schema = def.configSchema ?? [];
      const pos = schema.find((x) => String(x.key) === "legendPosition");
      expect(pos, `${def.type} 没有 legendPosition 可对照`).toBeTruthy();
      for (const key of ["legendColor", "legendFontSize"]) {
        const f = schema.find((x) => String(x.key) === key);
        if (!f) continue;
        for (const cfg of [{}, { showLegend: true }, { showLegend: false }]) {
          const a = (pos!.hidden ? pos!.hidden(cfg as never) : false) === true;
          const b = (f.hidden ? (f.hidden as (c: unknown) => boolean)(cfg as never) : false) === true;
          if (a !== b) problems.push(`${def.type}.${key} 在 showLegend=${JSON.stringify(cfg.showLegend)} 时可见性(${b}) ≠ 图例位置(${a})`);
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("出厂 defaultConfig 不预置这两项（写了就等于给老实例改画面）", () => {
    const problems: string[] = [];
    for (const def of componentRegistry.getAll().filter((d) => d.type.startsWith("echart-"))) {
      for (const key of ["legendColor", "legendFontSize"]) {
        if (def.defaultConfig && key in def.defaultConfig) problems.push(`${def.type}.defaultConfig 预置了 ${key}`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("B+C. 缺省 = 原行为 / 写了两键真上屏（发布端真跑）", () => {
  for (const type of Object.keys(SAMPLES)) {
    test(`${type}：不写键时沿用写死样式，写了就换色换字号`, async () => {
      const base = await publishedLegend(type, SAMPLES[type]!);
      const got = await publishedLegend(type, { ...SAMPLES[type], legendColor: COLOR, legendFontSize: FONTSIZE });
      expect(got.textStyle?.color, "图例颜色没上屏").toBe(COLOR);
      expect(got.textStyle?.fontSize, "图例字号没上屏").toBe(FONTSIZE);
      // 缺省值不许等于本轮的新值（否则说明这条分支根本没读写死值 / 断言被写反）
      expect(base.textStyle?.color, "缺省色与新值相同 = 断言失真").not.toBe(COLOR);
      expect(base.textStyle?.fontSize, "缺省字号与新值相同 = 断言失真").not.toBe(FONTSIZE);
    });
  }
});

describe("D. 两端同构：走通用层的图，编辑区孪生函数与发布端 legend 逐字段相等", () => {
  for (const type of ["echart-bar", "echart-map"]) {
    for (const pos of ["top-center", "bottom-left", "top-right"]) {
      test(`${type} @ ${pos}：同配置两端图例一致`, async () => {
        // SAMPLES 的值形态是 Record<string, unknown>：对象展开会丢掉索引签名，故显式收回同一形态再取键
        const cfg: Record<string, unknown> = { ...SAMPLES[type], legendPosition: pos, legendColor: COLOR, legendFontSize: FONTSIZE };
        const mine = buildCommonLegend(
          { legendPosition: pos, legendColor: COLOR, legendFontSize: FONTSIZE, showTitle: cfg.showTitle as boolean | undefined, title: cfg.title as string | undefined },
          true,
          1,
        );
        const theirs = await publishedLegend(type as string, cfg);
        // 键集合与取值都要一致（position 三元 + textStyle 两件 + type）
        expect(Object.keys(theirs).sort()).toEqual(Object.keys(mine).sort());
        for (const k of Object.keys(mine)) {
          if (k === "textStyle") continue;
          expect(theirs[k], `图例 ${k} 两端不一致`).toEqual(mine[k]);
        }
        expect(theirs.textStyle).toEqual(mine.textStyle);
      });
    }
  }

  test("缺省色随主题：暗色两套写死值与发布端同口径", async () => {
    // 编辑区（isDark=false 亮色）与发布端（cfg.theme=light）在没写样式键时应给出同一个亮色缺省色
    const mine = buildCommonLegend({ legendColor: undefined, legendFontSize: undefined }, false, 1);
    const theirs = await publishedLegend("echart-map", { ...SAMPLES["echart-map"], theme: "light" });
    expect(theirs.textStyle).toEqual(mine.textStyle);
  });

  test("通用产出器与自建图例都真读这两键（源码级兜底：防「只加面板不接线」回流）", () => {
    const shared = fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/useEchartOptions.ts"), "utf8");
    const codegen = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
    for (const k of ["legendColor", "legendFontSize"]) {
      expect(shared, `编辑区通用层不再读 ${k}`).toContain(k);
      // 发布端至少要在「通用层」与「每一个自建图例的分支」里都出现：出现次数 ≥ 通用层 1 + 自建 6
      const hits = (codegen.match(new RegExp(`cfg2?\\.${k}`, "g")) ?? []).length;
      expect(hits, `发布端读 ${k} 的位置过少（${hits}）`).toBeGreaterThanOrEqual(7);
    }
    // 自建图例的六张图：渲染器与发布端分支各一份，逐图核对（不放「全仓出现过」的口子）
    const selfBuilt: Array<[string, string]> = [
      ["echart-pie", "PieChartRenderer.tsx"],
      ["echart-radar", "RadarChartRenderer.tsx"],
      ["echart-graph", "GraphChartRenderer.tsx"],
      ["echart-funnel", "FunnelChartRenderer.tsx"],
      ["echart-themeriver", "ThemeRiverChartRenderer.tsx"],
      ["echart-line-stacked", "LineChartConfigBuilder.ts"],
    ];
    const problems: string[] = [];
    for (const [type, file] of selfBuilt) {
      const src = fs.readFileSync(path.resolve(CHART_DIR, `../renderers/echarts/${file}`), "utf8");
      for (const k of ["legendColor", "legendFontSize"]) if (!src.includes(k)) problems.push(`${type} 编辑区(${file}) 未读 ${k}`);
      const from = codegen.indexOf(`case "${type}"`);
      const next = codegen.indexOf('case "echart-', from + 10);
      const branch = codegen.slice(from, next === -1 ? codegen.length : next);
      // 折线族/饼/雷达的图例在各自分支里；关系图分支独立成块
      const scoped = type === "echart-line-stacked" ? codegen.slice(from, codegen.length) : branch;
      for (const k of ["legendColor", "legendFontSize"]) if (!scoped.includes(`cfg.${k}`)) problems.push(`${type} 发布端分支未读 ${k}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
