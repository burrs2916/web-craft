/**
 * 图表组件组「连线与节点配色」契约锁（2026-10-30）
 *
 * 补的是结构型 / 层级型 / 地理型图表缺的那一格：树图 / 桑基 / 关系图 / 平行坐标 / 航线图
 * 此前是全家唯一**完全没有配色入口**的一族（连线颜色、粗细、透明度、节点色、底图色全部写死），
 * 漏斗图与旭日图的扇形描边同样只能靠「自定义配置」JSON。柱状图规格里「视觉样式组按各图特征齐全」
 * 这一条在它们身上是空的。
 *
 * 六组锁（对应柱状图六条规格里本批能被代码锁住的部分）：
 *  A. 两端函数级同构 —— 同一份配置分别喂编辑区 applyLinkStyle / applyBorderStyle /
 *     applyAxisStyleColors 与发布端运行时孪生（真取出来跑，不是在测试里重抄判据），结果逐字段相等。
 *  B. 缺省 = 原行为 —— 一个键都没写时对目标对象**一个键都不加**（连 lineStyle / itemStyle 都不建）。
 *  C. 逐图真接线 —— 声明了新键的 7 张图，其渲染器与**该图自己的发布端分支**各自真调用对应函数
 *     （不放「共享运行时里出现过」的口子，同 F 条对 applyAxisCfg 的处置）。
 *  D. 面板诚实 —— 新键齐全、落白名单分组、不进 defaultConfig（进了就等于给老实例改画面）。
 *  E. 真实属性栏 DOM 里看得见这些控件（SSR，不是看 configSchema 猜）。
 *  F. ECharts 真吃这些键 —— SSR(SVG) 实测：写与不写画出来的东西确实不同（防止接了个渲染端
 *     根本不认的键，源码两边都"读"了却什么也不变，那是最难自查的一类假控件）。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as echarts from "echarts";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import {
  applyLinkStyle, applyBorderStyle, applyAxisStyleColors,
} from "../renderers/echarts/chartLinkStyleConfig";
import { makeBranchOf } from "../../codegen/__test__/codegenBranchSlice";

const CODEGEN_PATH = path.resolve(__dirname, "../../codegen/components/echarts.ts");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");
const CODEGEN_SRC = fs.readFileSync(CODEGEN_PATH, "utf8");
const branchOf = makeBranchOf(CODEGEN_SRC);

beforeAll(() => registerChartComponents());

/**
 * 取发布端运行时孪生：从生成源码里切出这一组共享函数的**原文**，连它们闭包读的 cfg 一起真跑。
 * （不在测试里重抄一遍判据 —— 重抄的那份永远不会红。）
 */
function loadCodegenTwin(cfg: Record<string, unknown>) {
  const from = CODEGEN_SRC.indexOf("function styleNumLk(v)");
  const toLabel = "function applyAxisStyleColorsCfg(def)";
  const to = CODEGEN_SRC.indexOf(toLabel);
  expect(from, "发布端缺 styleNumLk（共享配色函数被挪走了？同步本锁）").toBeGreaterThan(-1);
  expect(to, "发布端缺 applyAxisStyleColorsCfg").toBeGreaterThan(from);
  // 函数体到 applyAxisStyleColorsCfg 的收尾 "  }" 为止：取到下一个「函数定义或注释」边界
  const tail = CODEGEN_SRC.indexOf("\n  // ", to);
  const body = CODEGEN_SRC.slice(from, tail === -1 ? to + 900 : tail);
  // eslint-disable-next-line no-new-func
  const factory = new Function("cfg", body + "\nreturn { applyLinkStyleCfg: applyLinkStyleCfg, applyBorderStyleCfg: applyBorderStyleCfg, applyAxisStyleColorsCfg: applyAxisStyleColorsCfg };");
  return factory(cfg) as {
    applyLinkStyleCfg: (ser: unknown, opts?: Record<string, unknown>) => unknown;
    applyBorderStyleCfg: (ser: unknown, host?: string) => unknown;
    applyAxisStyleColorsCfg: (def: unknown) => unknown;
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** 本批新增键 → 落在哪张图（面板侧与两端消费侧共用同一张表，改图不用改两处判据） */
const BATCH: Record<string, string[]> = {
  "echart-tree": ["lineColor", "lineWidth", "lineCurveness", "nodeColor"],
  "echart-sankey": ["linkColorMode", "lineColor", "lineOpacity"],
  "echart-graph": ["edgeColorMode", "lineColor", "lineWidth", "lineOpacity"],
  "echart-parallel": ["axisLineColor", "axisLabelColor", "axisNameColor"],
  "echart-lines": ["lineOpacity", "pointColor", "pointSymbol", "areaColor", "areaBorderColor", "emphasisColor"],
  "echart-funnel": ["borderWidth", "borderColor"],
  "echart-sunburst": ["borderWidth", "borderColor"],
};
/** 各图渲染器 / 发布端分支应当调用的共享函数 */
const CONSUMER_OF: Record<string, string> = {
  "echart-tree": "applyLinkStyle",
  "echart-sankey": "applyLinkStyle",
  "echart-graph": "applyLinkStyle",
  "echart-parallel": "applyAxisStyleColors",
  "echart-lines": "",
  "echart-funnel": "applyBorderStyle",
  "echart-sunburst": "applyBorderStyle",
};
const RENDERER_OF: Record<string, string> = {
  "echart-tree": "TreeChartRenderer",
  "echart-sankey": "SankeyChartRenderer",
  "echart-graph": "GraphChartRenderer",
  "echart-parallel": "ParallelChartRenderer",
  "echart-lines": "LinesChartRenderer",
  "echart-funnel": "FunnelChartRenderer",
  "echart-sunburst": "SunburstChartRenderer",
};
const rendererSrc = (type: string) =>
  fs.readFileSync(path.join(RENDER_DIR, `${RENDERER_OF[type]!}.tsx`), "utf8");

describe("A. 两端函数级同构：同配置 → 同结果（实测函数，不是读源码）", () => {
  const linkCases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ["只写统一线色", { lineColor: "#ff0000" }, { modes: ["gradient", "source", "target"] }],
    ["只写线宽", { lineWidth: 3 }, {}],
    ["空串 = 未写", { lineColor: "", lineWidth: "", lineOpacity: "" }, {}],
    ["脏值走 parseFloat", { lineWidth: "2.5px" }, {}],
    ["合法取色档位", { linkColorMode: "source" }, { mode: "source", modes: ["gradient", "source", "target"] }],
    ["统一色覆盖取色档位", { lineColor: "#00ff00", linkColorMode: "source" }, { mode: "source", modes: ["gradient", "source", "target"] }],
    ["档位外不上屏（桑基档位喂关系图）", { edgeColorMode: "gradient" }, { mode: "gradient", modes: ["source", "target"] }],
    ["节点色 + 描边同色（树图档）", { nodeColor: "#123456" }, { nodeColor: true, nodeColorBorder: true }],
    ["节点色不碰描边（默认档）", { nodeColor: "#123456" }, { nodeColor: true }],
    ["弯曲度只在本图开了这一档时消费", { lineCurveness: 0.8 }, {}],
    ["弯曲度开了才消费", { lineCurveness: 0.8 }, { curveness: true }],
    ["透明度与线宽同时写", { lineOpacity: 0.25, lineWidth: 6 }, {}],
  ];
  for (const [name, cfg, opts] of linkCases) {
    test(`连线配色 · ${name}`, () => {
      const seed: Record<string, unknown>[] = [{ type: "tree" }, { type: "scatter", silent: true }];
      const edTarget = clone(seed);
      applyLinkStyle(cfg, edTarget, opts as never);
      const cgTarget = clone(seed);
      loadCodegenTwin(cfg).applyLinkStyleCfg(cgTarget, opts);
      expect(cgTarget).toEqual(edTarget);
    });
  }

  const borderCases: Array<[string, Record<string, unknown>]> = [
    ["只写描边宽度", { borderWidth: 4 }],
    ["只写描边颜色", { borderColor: "#abcdef" }],
    ["两键同时写", { borderWidth: 1.5, borderColor: "#123456" }],
    ["空串 = 未写", { borderWidth: "", borderColor: "" }],
  ];
  for (const [name, cfg] of borderCases) {
    test(`描边两键 · ${name}`, () => {
      const seed: Record<string, unknown>[] = [{ itemStyle: { color: "#000" } }];
      const edTarget = clone(seed);
      applyBorderStyle(cfg, edTarget);
      const cgTarget = clone(seed);
      loadCodegenTwin(cfg).applyBorderStyleCfg(cgTarget);
      expect(cgTarget).toEqual(edTarget);
    });
  }

  const axisCases: Array<[string, Record<string, unknown>]> = [
    ["只改维度轴线色", { axisLineColor: "#111111" }],
    ["只改刻度标签色", { axisLabelColor: "#222222" }],
    ["只改维度名称色", { axisNameColor: "#333333" }],
    ["三键同时改", { axisLineColor: "#111111", axisLabelColor: "#222222", axisNameColor: "#333333" }],
    ["空串 = 未写", { axisLineColor: "", axisLabelColor: "", axisNameColor: "" }],
  ];
  for (const [name, cfg] of axisCases) {
    test(`维度轴样式 · ${name}`, () => {
      const mk = () => ({
        axisLine: { lineStyle: { color: "#ddd" } },
        axisLabel: { color: "#999", fontSize: 11 },
        axisTick: { lineStyle: { color: "#ddd" } },
        name: { textStyle: { color: "#666", fontSize: 10 } },
      });
      const ed = mk();
      applyAxisStyleColors(cfg, ed);
      const cg = mk();
      loadCodegenTwin(cfg).applyAxisStyleColorsCfg(cg);
      expect(cg).toEqual(ed);
    });
  }
});

describe("A2. 改值必改画面（防止「两端相等但都没动」这种自证的废话）", () => {
  const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, string]> = [
    ["连线统一色", { lineColor: "#ff0000" }, {}, "lineStyle"],
    ["取色档位", { linkColorMode: "target" }, { mode: "target", modes: ["gradient", "source", "target"] }, "lineStyle"],
    ["线宽与透明度", { lineWidth: 4, lineOpacity: 0.2 }, {}, "lineStyle"],
    ["弯曲度（开档）", { lineCurveness: 0.9 }, { curveness: true }, "lineStyle"],
    ["节点色", { nodeColor: "#abcdef" }, { nodeColor: true }, "itemStyle"],
  ];
  for (const [name, cfg, opts, slot] of cases) {
    test(`${name} · ${slot} 真的被写进去`, () => {
      const seed: Record<string, unknown>[] = [{ type: "tree" }];
      const t = clone(seed);
      applyLinkStyle(cfg, t, opts as never);
      expect(t[0][slot], "写了键却没动画面 = 假控件").toBeTruthy();
      const cg = clone(seed);
      loadCodegenTwin(cfg).applyLinkStyleCfg(cg, opts);
      expect(cg[0][slot], "发布端同样没动").toBeTruthy();
    });
  }
  test("描边 / 维度轴样式同样改到值", () => {
    const t: Record<string, unknown>[] = [{ itemStyle: {} }];
    applyBorderStyle({ borderWidth: 3 }, t);
    expect((t[0].itemStyle as Record<string, unknown>).borderWidth).toBe(3);
    const d = { axisLabel: { color: "#999" } };
    applyAxisStyleColors({ axisLabelColor: "#123123" }, d);
    expect((d.axisLabel as Record<string, unknown>).color).toBe("#123123");
  });
});

describe("B. 缺省 = 原行为：一个键都没写时对目标一个键都不加", () => {
  test("连线配色：不建 lineStyle / itemStyle（老实例画面与产物字节零变化）", () => {
    const t: Record<string, unknown>[] = [{ type: "tree", lineStyle: { color: "orig" }, itemStyle: { color: "orig" } }];
    applyLinkStyle({}, t, { curveness: true, nodeColor: true, nodeColorBorder: true });
    expect(t[0]).toEqual({ type: "tree", lineStyle: { color: "orig" }, itemStyle: { color: "orig" } });
    const bare: Record<string, unknown>[] = [{ type: "tree" }];
    applyLinkStyle({}, bare, { curveness: true, nodeColor: true });
    expect(bare[0]).toEqual({ type: "tree" }); // 连 lineStyle / itemStyle 都不该被造出来
    const twin = loadCodegenTwin({});
    const bareCg: Record<string, unknown>[] = [{ type: "tree" }];
    twin.applyLinkStyleCfg(bareCg, { curveness: true, nodeColor: true });
    expect(bareCg[0]).toEqual({ type: "tree" });
  });

  test("描边两键 / 维度轴三键同样零改动", () => {
    const f: Record<string, unknown>[] = [{ itemStyle: { borderWidth: 2 } }];
    applyBorderStyle({}, f);
    expect(f[0]).toEqual({ itemStyle: { borderWidth: 2 } });
    const d = { axisLine: { lineStyle: { color: "#ddd" } }, axisLabel: { color: "#999" } };
    applyAxisStyleColors({}, d);
    expect(d).toEqual({ axisLine: { lineStyle: { color: "#ddd" } }, axisLabel: { color: "#999" } });
  });

  test("defaultConfig 里不得出现本批新键（出现 = 出厂画面被改掉 / 老实例被拉进新分支）", () => {
    const problems: string[] = [];
    for (const [type, keys] of Object.entries(BATCH)) {
      const dc = componentRegistry.get(type)!.defaultConfig ?? {};
      for (const k of keys) if (k in dc) problems.push(`${type}.defaultConfig 带了 ${k}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("C. 逐图真接线（共享运行时里出现过 ≠ 本图真调用）", () => {
  test("渲染器与面板键集一一对应：声明了才调用，调用了必须声明", () => {
    const problems: string[] = [];
    for (const [type, keys] of Object.entries(BATCH)) {
      const schema = (componentRegistry.get(type)!.configSchema ?? []).map((f) => String(f.key));
      for (const k of keys) if (!schema.includes(k)) problems.push(`${type} 面板没有 ${k}`);
      const src = rendererSrc(type);
      const fn = CONSUMER_OF[type]!;
      if (fn && !src.includes(fn)) problems.push(`${type} 渲染器没调用 ${fn}`);
      if (fn && !src.includes("chartLinkStyleConfig")) problems.push(`${type} 渲染器未引入共享消费器`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  /**
   * 判据与 F 条对 applyAxisCfg 的处置同门：两端要么**真调用同一个共享函数**（本批全部走这条），
   * 要么逐键在各自分支/渲染器里手写消费。前者由 A/B 两条实测函数行为兜住（同配置同结果 + 空配置零改动），
   * 因此不会因为「键名不在分支字面量里」判成假错，也不会放开「共享函数里出现过就算读到了」。
   */
  test("发布端各图分支各自真调用（切片到本分支，不顺着共享运行时放宽）", () => {
    const problems: string[] = [];
    for (const type of Object.keys(BATCH)) {
      const branch = branchOf(type);
      const renderer = rendererSrc(type);
      const fn = CONSUMER_OF[type]!;
      const cgFn = fn === "applyLinkStyle" ? "applyLinkStyleCfg" : fn === "applyBorderStyle" ? "applyBorderStyleCfg" : "applyAxisStyleColorsCfg";
      const usesShared = branch.includes(`${cgFn}(`) && renderer.includes(fn);
      for (const k of BATCH[type]!) {
        if (usesShared) continue;
        if (!branch.includes(`cfg.${k}`)) problems.push(`${type} 发布端分支既没调 ${cgFn} 也没逐键读 cfg.${k}`);
        if (!renderer.includes(k)) problems.push(`${type} 渲染器既没调 ${fn} 也没逐键读 ${k}`);
      }
      // 真调用共享函数时，档位一类的值必须以 cfg.<键> 字面量传进去（动态取键会绕开源码锁）
      if (usesShared && type === "echart-sankey") expect(branch).toContain("cfg.linkColorMode");
      if (usesShared && type === "echart-graph") expect(branch).toContain("cfg.edgeColorMode");
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("档位互不串门：桑基的 gradient 不许出现在关系图档位里", () => {
    const sankey = rendererSrc("echart-sankey");
    const graph = rendererSrc("echart-graph");
    const skModes = (sankey.match(/modes:\s*\[([^\]]*)\]/)?.[1] ?? "").replace(/["\s]/g, "");
    const gpModes = (graph.match(/modes:\s*\[([^\]]*)\]/)?.[1] ?? "").replace(/["\s]/g, "");
    expect(skModes.split(",")).toContain("gradient");
    expect(gpModes.split(",")).not.toContain("gradient");
    expect(gpModes.split(",")).toEqual(["source", "target"]);
  });
});

describe("D. 面板诚实：分组落白名单、文案说实话", () => {
  const PANEL_SRC = fs.readFileSync(path.resolve(__dirname, "../panels/EditorPropertyPanel/ComponentConfigPanel.tsx"), "utf8");
  test("本批新键全部落「视觉样式」组（面板白名单内，不会被默认折叠）", () => {
    const problems: string[] = [];
    for (const [type, keys] of Object.entries(BATCH)) {
      const schema = componentRegistry.get(type)!.configSchema ?? [];
      for (const k of keys) {
        const f = schema.find((x) => String(x.key) === k);
        if (!f) { problems.push(`${type} 没有 ${k}`); continue; }
        if (String(f.group) !== "视觉样式") problems.push(`${type}.${k} 分组「${f.group}」`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
  test("面板白名单里确实有「视觉样式」（上一条款的前提，单独钉住）", () => {
    // 分组名已 i18n 化：把 i18n.t("editor:X.y") 解析回 zh 词表值后再钉「视觉样式」
    const start = PANEL_SRC.indexOf("const PRIORITY_GROUPS = new Set([");
    expect(start, "面板 PRIORITY_GROUPS 找不到（面板结构变了？同步更新本锁）").toBeGreaterThan(-1);
    const body = PANEL_SRC.slice(start, PANEL_SRC.indexOf("]);", start));
    const zhBook = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../locales/zh-CN/editor.json"), "utf8"),
    ) as Record<string, Record<string, string>>;
    const groups = [...body.matchAll(/i18n\.t\("([^"]+)"\)|'([^']+)'|"([^"]+)"/g)].map((m) => {
      if (m[1]) {
        const [file, sub] = m[1].split(":")[1].split(".");
        return zhBook[file]?.[sub] ?? m[1];
      }
      return m[2] ?? m[3] ?? "";
    });
    expect(groups).toContain("视觉样式");
  });
  test("树图的连线弯曲度只在「曲线」边形状下占面板（折线档 ECharts 不吃 curveness）", () => {
    const f = (componentRegistry.get("echart-tree")!.configSchema ?? []).find((x) => String(x.key) === "lineCurveness")!;
    expect(f, "树图没有 lineCurveness").toBeTruthy();
    const hidden = f.hidden!;
    expect(hidden({})).toBe(false);                       // 缺省 curve → 显示
    expect(hidden({ edgeShape: "curve" })).toBe(false);
    expect(hidden({ edgeShape: "polyline" })).toBe(true);  // 折线 → 收起，不给假控件
  });
});

/**
 * E. 真实属性栏 DOM 实测放在 chart-panel-entry.test.ts（那里已有可跑的面板 SSR harness，
 *    本文件不重复搭一套 mock store —— 两套 harness 迟早漂移）。
 */
describe("E. 面板文案说实话（形态不给假控件；真实 DOM 见 chart-panel-entry）", () => {
  test("面板文案说实话：树图的「折线」边形状下不出现弯曲度控件", () => {
    const f = (componentRegistry.get("echart-tree")!.configSchema ?? []).find((x) => String(x.key) === "lineCurveness")!;
    expect((f.hidden as (c: Record<string, unknown>) => boolean)({ edgeShape: "polyline" })).toBe(true);
  });

  test("桑基不给「连线粗细」：流带宽度 = 流量本身，给了就是和数据抢方向盘", () => {
    const schema = (componentRegistry.get("echart-sankey")!.configSchema ?? []).map((x) => String(x.key));
    expect(schema).not.toContain("lineWidth");
    expect(schema).toContain("lineWidth".replace("lineWidth", "nodeWidth")); // 节点宽度仍是有的
  });

  test("关系图不开节点色：节点色由分类色板决定（图例色同源），全局色会只改一半", () => {
    const schema = (componentRegistry.get("echart-graph")!.configSchema ?? []).map((x) => String(x.key));
    expect(schema).not.toContain("nodeColor");
    expect(rendererSrc("echart-graph")).not.toMatch(/nodeColor:\s*true/);
  });
});

describe("F. ECharts 6.1 真吃这些键（SSR(SVG) 实测，不靠猜）", () => {
  type Opt = Record<string, unknown>;
  const svg = (option: Opt): string => {
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 480, height: 340 });
    try {
      chart.setOption({ animation: false, ...option } as never);
      return String(chart.renderToSVGString());
    } finally { chart.dispose(); }
  };
  const TREE_DATA = { name: "根", children: [{ name: "A" }, { name: "B" }] };

  test("自检：探针测得出颜色差异（否则下面的「没变」毫无意义）", () => {
    const mk = (color: string): Opt => ({ series: [{ type: "funnel", data: [{ name: "a", value: 10 }, { name: "b", value: 5 }], itemStyle: { borderWidth: 2, borderColor: color } }] });
    expect(svg(mk("#ff0000"))).not.toEqual(svg(mk("#0000ff")));
  });

  // 树图实测限制（2026-10-30 记录）：series.type = "tree" 在 echarts 6.1 的 SSR(SVG) 下必抛
  // "Cannot read properties of null"（View 坐标系要真实尺寸，roam/top 都绕不过）→ 本图只做
  // **对象级**两端比对（A/B 两条已实测函数行为），像素级留给真机抽查，不在这里假装测过。
  test("树图：nodeColor 同写 fill 与描边；三键落到 lineStyle 的对应属性", () => {
    const t: Opt[] = [{ type: "tree", data: TREE_DATA, itemStyle: { color: "#00c1de", borderColor: "#00c1de" } }];
    applyLinkStyle({ nodeColor: "#ff0000" }, t, { nodeColor: true, nodeColorBorder: true });
    expect(t[0].itemStyle).toEqual({ color: "#ff0000", borderColor: "#ff0000" }); // 不留一圈旧色边
    const bare: Opt[] = [{ type: "tree", data: TREE_DATA, lineStyle: { color: "#aaa", width: 1, curveness: 0.5 } }];
    applyLinkStyle({ lineColor: "#00ff00", lineWidth: 5, lineCurveness: 0.9 }, bare, { curveness: true });
    expect(bare[0].lineStyle).toEqual({ color: "#00ff00", width: 5, curveness: 0.9 });
    const twin = loadCodegenTwin({ nodeColor: "#ff0000" });
    const cg: Opt[] = [{ type: "tree", itemStyle: { color: "#00c1de", borderColor: "#00c1de" } }];
    twin.applyLinkStyleCfg(cg, { nodeColor: true, nodeColorBorder: true });
    expect(cg[0].itemStyle).toEqual({ color: "#ff0000", borderColor: "#ff0000" });
  });

  test("桑基：取色档位改变流带填充；档位外的值不上屏", () => {
    const nodes = [{ name: "a" }, { name: "b" }];
    const links = [{ source: "a", target: "b", value: 5 }];
    const mk = (): Opt => ({ series: [{ type: "sankey", data: nodes, links, lineStyle: { color: "gradient", curveness: 0.5 } }] });
    const base = mk();
    const t: Opt = JSON.parse(JSON.stringify(mk()));
    applyLinkStyle({ linkColorMode: "source" }, t.series, { mode: "source", modes: ["gradient", "source", "target"] });
    const ls = (t.series as Record<string, unknown>[])[0].lineStyle as Record<string, unknown>;
    expect(ls.color).toBe("source");
    expect(svg(t)).not.toEqual(svg(base));
    // 档位外（gradient 给只认 source/target 的关系图档位）→ 一个键都不写
    const bad: Opt = { series: [{ type: "graph", layout: "none", data: [], links: [], lineStyle: { color: "source" } }] };
    applyLinkStyle({ edgeColorMode: "gradient" }, bad.series, { mode: "gradient", modes: ["source", "target"] });
    expect((bad.series as Record<string, unknown>[])[0].lineStyle).toEqual({ color: "source" });
  });

  test("漏斗 / 旭日：描边两键真的改变扇形分隔（写了才有 stroke）", () => {
    const funnel: Opt = { series: [{ type: "funnel", data: [{ name: "a", value: 10 }, { name: "b", value: 5 }], itemStyle: { borderWidth: 2, borderColor: "#fff" } }] };
    const t: Opt = JSON.parse(JSON.stringify(funnel));
    applyBorderStyle({ borderWidth: 6, borderColor: "#ff0000" }, t.series);
    const it = (t.series as Record<string, unknown>[])[0].itemStyle as Record<string, unknown>;
    expect(it.borderWidth).toBe(6);
    expect(it.borderColor).toBe("#ff0000");
    expect(svg(t)).not.toEqual(svg(funnel));

    const sb: Opt = { series: [{ type: "sunburst", data: [{ name: "A", value: 1, children: [{ name: "A1", value: 1 }] }], levels: [{}, { r0: "15%", r: "40%", itemStyle: { borderWidth: 2, borderColor: "#fff" }, label: {} }] }] };
    const t2: Opt = JSON.parse(JSON.stringify(sb));
    const levels = ((t2.series as Record<string, unknown>[])[0].levels as Record<string, unknown>[]);
    applyBorderStyle({ borderWidth: 4, borderColor: "#00ff00" }, levels.filter((lv) => lv.itemStyle != null));
    expect(levels[1].itemStyle).toEqual({ borderWidth: 4, borderColor: "#00ff00" });
    expect(levels[0].itemStyle).toBeUndefined(); // 中心圆不被造出描边
  });

  test("平行坐标：维度轴三键真的写进 parallelAxisDefault 并改变产物", () => {
    const mkDefault = () => ({
      parallel: { parallelAxisDefault: { axisLine: { lineStyle: { color: "#ddd" } }, axisLabel: { color: "#999" }, name: { textStyle: { color: "#666" } } } },
      parallelAxis: [{ dim: 0, name: "A", min: 0, max: 10 }, { dim: 1, name: "B", min: 0, max: 10 }],
      series: [{ type: "parallel", data: [[1, 2], [3, 4]] }],
    });
    const base = mkDefault();
    const t = mkDefault();
    applyAxisStyleColors({ axisLineColor: "#ff0000", axisLabelColor: "#00ff00", axisNameColor: "#0000ff" }, t.parallel.parallelAxisDefault);
    const d = t.parallel.parallelAxisDefault as unknown as Record<string, Record<string, Record<string, unknown>>>;
    expect(d.axisLine.lineStyle.color).toBe("#ff0000");
    expect(d.axisLabel.color).toBe("#00ff00");
    expect(d.name.textStyle.color).toBe("#0000ff");
    expect(svg(t as Opt)).not.toEqual(svg(base as Opt));
  });

  test("航线图：底图与端点配色写的是 geo / scatter 各自该待的位置", () => {
    // 本图不套共享函数（geo 不是 series），因此锁「分支里写的路径」而不是函数：见 C 条分支真读。
    // 这里锁编辑区渲染器侧的同判据 —— 端点色回退到航线色、形状写了才写 key。
    const src = rendererSrc("echart-lines");
    expect(src).toMatch(/pointColor[\s\S]*\|\|\s*lineColor/);
    expect(src).toMatch(/pointSymbol\s*\?\s*\{\s*symbol:\s*pointSymbol\s*\}/);
    expect(src).toMatch(/config\.areaColor[\s\S]*rgba\(0,193,222,0\.06\)/);
  });
});
