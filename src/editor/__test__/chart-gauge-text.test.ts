/**
 * 图表组件组「仪表盘族 · 文字与刻度」契约锁（2026-10-30）
 *
 * 补的是哪一格：仪表盘三兄弟（基础 / 进度条 / 百分比）是全家唯一**文字全部写死**的一组 ——
 * 大读数（gauge detail）的颜色与字号、仪表名称（title）的颜色与字号、刻度数字（axisLabel）在工业风下
 * 根本不显示且无法打开、分段线与细分刻度没有显隐入口。柱状图 2026-10-27 定稿的「数值标签四项
 *（显隐 / 位置 / 颜色 / 字号）」在它们身上是空的，想改只能去写「自定义配置」JSON。
 *
 * 六组锁（对应柱状图六条规格里本批能被代码锁住的部分，与 chart-link-style.test.ts 同门）：
 *  A.  两端函数级同构 —— 同一份配置分别喂编辑区 applyGaugeText 与发布端运行时孪生
 *     （真从发布端源码里切出来跑，不在测试里重抄判据），结果逐字段相等。
 *  A2. 改值必改画面 —— 防「两端相等但都没动」这种自证废话：每条配置都断言目标槽位真被写进去。
 *  B.  缺省 = 原行为 —— 一个键都没写时对 series **一个键都不加**；写了某一项也不许连带改到别项；
 *     并锁 defaultConfig 不许出现本批新键（进了 = 给老实例改画面）。
 *  C.  逐图真接线 —— 三个仪表盘类型的渲染器与**该图自己的发布端分支**各自真调用对应函数
 *     （不放「共享运行时里出现过」的口子，同 family-spec F 条对 applyAxisCfg 的处置）。
 *  D.  面板文案说实话 —— 十四键齐全、显示类开关用 field.defaultValue 兜出出厂真状态、
 *     刻度数字第一档 = 出厂观感、关掉开关后子项收起（真实 DOM 见 chart-panel-entry E 组）。
 *  F.  ECharts 6.1 真吃这些键 —— SSR(SVG) 实测：写与不写画出来的东西确实不同。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as echarts from "echarts";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import {
  applyGaugeText, hasGaugeTextCfg, GAUGE_TEXT_KEYS, GAUGE_SCALE_LABEL_MODES,
} from "../renderers/echarts/chartGaugeTextConfig";
import { makeBranchOf } from "../../codegen/__test__/codegenBranchSlice";

const CODEGEN_PATH = path.resolve(__dirname, "../../codegen/components/echarts.ts");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");
const CODEGEN_SRC = fs.readFileSync(CODEGEN_PATH, "utf8");
const branchOf = makeBranchOf(CODEGEN_SRC);

beforeAll(() => registerChartComponents());

/** 本批三张图（共用一个渲染器与一个发布端 case 块） */
const GAUGE_TYPES = ["echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"];
const rendererSrc = () => fs.readFileSync(path.join(RENDER_DIR, "GaugeChartRenderer.tsx"), "utf8");

/**
 * 取发布端运行时孪生：从生成源码里切出这一组函数的**原文**，连它们闭包读的 cfg 一起真跑。
 *（不在测试里重抄一遍判据 —— 重抄的那份永远不会红。）
 */
function loadCodegenTwin(cfg: Record<string, unknown>) {
  const from = CODEGEN_SRC.indexOf("function styleNumTx(v)");
  const to = CODEGEN_SRC.indexOf("function applyGaugeTextCfg(ser)");
  expect(from, "发布端缺 styleNumTx（仪表盘文字孪生函数被挪走了？同步本锁）").toBeGreaterThan(-1);
  expect(to, "发布端缺 applyGaugeTextCfg").toBeGreaterThan(from);
  // 函数收尾固定是「两空格缩进的 }」：内部闭合都是 4 空格以上，因此第一个匹配就是本函数结尾
  const close = CODEGEN_SRC.indexOf("\n  }\n", to);
  expect(close, "发布端 applyGaugeTextCfg 收尾找不到（改写法了？同步本锁）").toBeGreaterThan(to);
  const body = CODEGEN_SRC.slice(from, close + 4);
  // eslint-disable-next-line no-new-func
  const factory = new Function("cfg", body + "\nreturn { applyGaugeTextCfg: applyGaugeTextCfg, hasGaugeTextCfgTx: hasGaugeTextCfgTx };");
  return factory(cfg) as {
    applyGaugeTextCfg: (ser: unknown) => unknown;
    hasGaugeTextCfgTx: () => boolean;
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * 出厂 series —— 与两端各自构造的 gauge series 同形（暗色主题、工业 / 现代两档）。
 * 里的 axisLabel.show 直接取两端的真实缺省表达式（工业 false / 现代 true），
 * 这样「跟随风格」档在本种子上就是「一个键都不改」。
 */
function seedGauge(style: "industrial" | "modern"): Record<string, unknown>[] {
  const isIndus = style === "industrial";
  return [{
    type: "gauge",
    min: 0, max: 100, splitNumber: 5,
    axisLine: { lineStyle: { width: 2, color: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]] } },
    axisTick: { splitNumber: 5, length: 6, lineStyle: { color: "auto", width: 1 } },
    splitLine: { show: true, length: 2, lineStyle: { width: 2, color: "#fff" } },
    axisLabel: { show: !isIndus, color: "rgba(255,255,255,0.5)", fontSize: 9 },
    pointer: { show: true, length: "60%", itemStyle: { color: "auto" } },
    anchor: { show: true, size: 8, itemStyle: { borderWidth: 2, borderColor: "#fff" } },
    title: { show: true, offsetCenter: [0, isIndus ? "100%" : "80%"], fontSize: 10, color: "#fff" },
    detail: { valueAnimation: true, fontSize: 20, offsetCenter: [0, isIndus ? "0%" : "50%"], formatter: "{value}%", color: "#fff" },
    data: [{ value: 66, name: "完成率" }],
  }];
}

/** 哨兵：这一档 = 「未写」，A2 断言整个 series 一字不变 */
const UNCHANGED = Symbol("unchanged");

/** 本批配置样本：[名称, 配置, 目标槽位, 期望值] */
const CASES: Array<[string, Record<string, unknown>, (s: Record<string, any>) => unknown, unknown]> = [
  ["关掉读数", { showDetail: false }, (s) => s.detail.show, false],
  ["读数显式打开也写 show", { showDetail: true }, (s) => s.detail.show, true],
  ["读数颜色", { detailColor: "#ff0000" }, (s) => s.detail.color, "#ff0000"],
  ["读数字号", { detailFontSize: 44 }, (s) => s.detail.fontSize, 44],
  ["读数脏字号走 parseFloat", { detailFontSize: "28px" }, (s) => s.detail.fontSize, 28],
  ["读数纵向位置（百分比两元组）", { detailOffsetY: 30 }, (s) => s.detail.offsetCenter, [0, "30%"]],
  ["读数偏移 0 是有效值", { detailOffsetY: 0 }, (s) => s.detail.offsetCenter, [0, "0%"]],
  ["读数偏移空串 = 未写（保持出厂落点）", { detailOffsetY: "" }, (s) => s.detail.offsetCenter, [0, "50%"]],
  ["关掉仪表名称", { showGaugeName: false }, (s) => s.title.show, false],
  ["名称颜色", { gaugeNameColor: "#123456" }, (s) => s.title.color, "#123456"],
  ["名称字号", { gaugeNameFontSize: 16 }, (s) => s.title.fontSize, 16],
  ["名称纵向位置", { gaugeNameOffsetY: 120 }, (s) => s.title.offsetCenter, [0, "120%"]],
  ["刻度数字强制显示（工业风出厂不显示）", { scaleLabelMode: "on" }, (s) => s.axisLabel.show, true],
  ["刻度数字强制隐藏（现代风出厂显示）", { scaleLabelMode: "off" }, (s) => s.axisLabel.show, false],
  ["刻度数字跟随风格 = 一个键都不加", { scaleLabelMode: "" }, (s) => s.axisLabel, UNCHANGED],
  ["刻度数字档位外的脏值不上屏", { scaleLabelMode: "yes" }, (s) => s.axisLabel, UNCHANGED],
  ["刻度数字颜色", { scaleLabelColor: "#0aff0a" }, (s) => s.axisLabel.color, "#0aff0a"],
  ["刻度数字字号", { scaleLabelFontSize: 14 }, (s) => s.axisLabel.fontSize, 14],
  ["刻度数字距环距离", { scaleLabelOffset: 20 }, (s) => s.axisLabel.distance, 20],
  ["关掉分段线", { showScaleLine: false }, (s) => s.splitLine.show, false],
  ["分段线显式打开也写 show", { showScaleLine: true }, (s) => s.splitLine.show, true],
  ["关掉细分刻度", { showScaleTick: false }, (s) => s.axisTick.show, false],
];

/** 全组同写（互不覆盖、互不丢失） */
const ALL_IN: Record<string, unknown> = {
  showDetail: true, detailColor: "#111111", detailFontSize: 30, detailOffsetY: 10,
  showGaugeName: true, gaugeNameColor: "#222222", gaugeNameFontSize: 12, gaugeNameOffsetY: 90,
  scaleLabelMode: "on", scaleLabelColor: "#333333", scaleLabelFontSize: 9, scaleLabelOffset: 6,
  showScaleLine: true, showScaleTick: false,
};

describe("A. 两端函数级同构：同配置 → 同结果（实测函数，不是读源码）", () => {
  const allCases: Array<[string, Record<string, unknown>]> = [...CASES.map(([n, c]) => [n, c] as [string, Record<string, unknown>]), ["全组同写", ALL_IN]];
  for (const style of ["industrial", "modern"] as const) {
    for (const [name, cfg] of allCases) {
      test(`${style} · ${name}`, () => {
        const ed = seedGauge(style);
        applyGaugeText(cfg, ed);
        const cg = seedGauge(style);
        loadCodegenTwin(cfg).applyGaugeTextCfg(cg);
        expect(cg).toEqual(ed);
      });
    }
  }

  test("空串 / null / undefined 一律 = 未写，画面一个键都不加", () => {
    const cfg = { showDetail: "", detailColor: null, detailFontSize: undefined, detailOffsetY: "", scaleLabelMode: "", showScaleLine: null, showScaleTick: "" };
    const ed = seedGauge("modern");
    const before = clone(ed);
    applyGaugeText(cfg as never, ed);
    expect(ed).toEqual(before);
    expect(hasGaugeTextCfg(cfg as never)).toBe(false);
    expect(loadCodegenTwin(cfg as never).hasGaugeTextCfgTx()).toBe(false);
  });

  test("非 gauge 系列不吃本组键（防把读数写进别的系列）", () => {
    const cfg = { detailColor: "#ffffff", showScaleLine: false };
    const seed = [{ type: "bar" } as Record<string, unknown>];
    const ed = clone(seed);
    applyGaugeText(cfg, ed);
    expect(ed).toEqual(seed);
    const cg = clone(seed);
    loadCodegenTwin(cfg).applyGaugeTextCfg(cg);
    expect(cg).toEqual(seed);
  });
});

describe("A2. 改值必改画面：每条配置真写进目标槽位", () => {
  for (const [name, cfg, slot, expectVal] of CASES) {
    test(name, () => {
      const seed = seedGauge("modern");
      const ed = clone(seed);
      applyGaugeText(cfg, ed);
      if (expectVal === UNCHANGED) {
        expect(ed, "这一档是「未写」，series 不许有任何变化").toEqual(seed);
        return;
      }
      // 目标槽位必须等于本档声明的落点（A 条另锁两端一致，B 条另锁「除这一项别处不动」）
      const after = slot(ed[0] as never);
      expect(after).toEqual(expectVal);
    });
  }

  test("全组同写：十四项各自落位，互不覆盖", () => {
    const ed = seedGauge("modern");
    applyGaugeText(ALL_IN, ed);
    const s = ed[0] as Record<string, any>;
    expect(s.detail).toMatchObject({ show: true, color: "#111111", fontSize: 30, offsetCenter: [0, "10%"] });
    expect(s.title).toMatchObject({ color: "#222222", fontSize: 12, offsetCenter: [0, "90%"] });
    // showGaugeName 显式 true 不写 show（出厂 show 已是 !!gaugeName，写 true 等于替用户造空标签）
    expect(s.title.show).toBe(true);
    expect(s.axisLabel).toMatchObject({ show: true, color: "#333333", fontSize: 9, distance: 6 });
    expect(s.splitLine.show).toBe(true);
    expect(s.axisTick.show).toBe(false);
  });
});

describe("B. 缺省 = 原行为（老实例画面与产物字节零变化）", () => {
  test("一个键都没写 → 对 series 一个键都不加", () => {
    for (const style of ["industrial", "modern"] as const) {
      const before = seedGauge(style);
      const ed = clone(before);
      applyGaugeText({}, ed);
      expect(ed).toEqual(before);
      const cg = clone(before);
      loadCodegenTwin({}).applyGaugeTextCfg(cg);
      expect(cg).toEqual(before);
    }
  });

  /**
   * 展平成「路径 → 叶子值」：顶层 series 数组按下标展开，深层数组（如 offsetCenter 两元组、
   * axisLine.color 色段）当叶子整体比 —— 否则「只改了目标那一项」会被拆成一堆下标路径，
   * 断言变成在测试里重抄数据结构。
   */
  function flatLeaf(o: unknown, prefix = ""): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (o && typeof o === "object" && !Array.isArray(o)) {
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
        const p = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(out, flatLeaf(v, p));
        else out[p] = v;
      }
      return out;
    }
    out[prefix] = o;
    return out;
  }
  const flat = (series: unknown): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    (series as unknown[]).forEach((s, i) => Object.assign(out, flatLeaf(s, `${i}`)));
    return out;
  };
  const diffPaths = (a: unknown, b: unknown): string[] => {
    const fa = flat(a); const fb = flat(b);
    const keys = new Set([...Object.keys(fa), ...Object.keys(fb)]);
    const out: string[] = [];
    for (const k of [...keys].sort()) {
      if (JSON.stringify(fa[k]) !== JSON.stringify(fb[k])) out.push(k);
    }
    return out;
  };

  test("写了某一项不许连带改到别项（只许目标那一个槽位动）", () => {
    const probes: Array<[Record<string, unknown>, string[]]> = [
      [{ showDetail: false }, ["0.detail.show"]],
      [{ detailColor: "#abcdef" }, ["0.detail.color"]],
      [{ detailFontSize: 22 }, ["0.detail.fontSize"]],
      [{ detailOffsetY: 40 }, ["0.detail.offsetCenter"]],
      [{ showGaugeName: false }, ["0.title.show"]],
      [{ gaugeNameColor: "#abcdef" }, ["0.title.color"]],
      [{ gaugeNameFontSize: 14 }, ["0.title.fontSize"]],
      [{ gaugeNameOffsetY: 70 }, ["0.title.offsetCenter"]],
      [{ scaleLabelMode: "on" }, [] /* 工业/现代缺省已是 true → 见下条专项 */],
      [{ scaleLabelColor: "#abcdef" }, ["0.axisLabel.color"]],
      [{ scaleLabelFontSize: 12 }, ["0.axisLabel.fontSize"]],
      [{ scaleLabelOffset: 8 }, ["0.axisLabel.distance"]],
      [{ showScaleLine: false }, ["0.splitLine.show"]],
      [{ showScaleTick: false }, ["0.axisTick.show"]],
    ];
    for (const [cfg, allowed] of probes) {
      const base = seedGauge("modern");
      const ed = clone(base);
      applyGaugeText(cfg, ed);
      const changed = diffPaths(base, ed);
      expect(changed, JSON.stringify(cfg)).toEqual(allowed);
    }
  });

  test("本批新键一律不进 defaultConfig（进了 = 给老实例改画面）", () => {
    const problems: string[] = [];
    for (const t of GAUGE_TYPES) {
      const def = (componentRegistry.get(t)!.defaultConfig ?? {}) as Record<string, unknown>;
      for (const k of GAUGE_TEXT_KEYS) if (k in def) problems.push(`${t} defaultConfig 出现了 ${k}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("C. 逐图真接线（不放「共享运行时里出现过」的口子）", () => {
  for (const t of GAUGE_TYPES) {
    test(`${t}：渲染器与发布端分支各自真调用`, () => {
      expect(rendererSrc(), "编辑区 GaugeChartRenderer 没调 applyGaugeText").toContain("applyGaugeText(");
      const branch = branchOf(t);
      expect(branch, `${t} 的发布端分支没调 applyGaugeTextCfg`).toContain("applyGaugeTextCfg(");
      // 调用点必须在通用组交接之前（否则 option 已经交出去了，写了也不上屏）
      const callAt = branch.indexOf("applyGaugeTextCfg(");
      const retAt = branch.indexOf("return applyCommonOptions(cfg, { series: [seriesG] }");
      expect(retAt, "发布端 gauge 分支收尾写法变了？同步本锁").toBeGreaterThan(-1);
      expect(callAt).toBeLessThan(retAt);
    });
    test(`${t}：面板声明的每个本批键，两端源码都真读`, () => {
      const keys = (componentRegistry.get(t)!.configSchema ?? []).map((f) => String(f.key));
      const shared = fs.readFileSync(path.join(RENDER_DIR, "chartGaugeTextConfig.ts"), "utf8");
      const problems: string[] = [];
      for (const k of GAUGE_TEXT_KEYS) {
        if (!keys.includes(k)) { problems.push(`${t} 面板缺 ${k}`); continue; }
        if (!shared.includes(`cfg.${k}`)) problems.push(`${t}.${k} 编辑区共享层未消费`);
        if (!CODEGEN_SRC.includes(`cfg.${k}`)) problems.push(`${t}.${k} 发布端未消费`);
      }
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }
});

describe("D. 面板文案说实话", () => {
  test("刻度数字是三档而非开关，第一档 = 出厂观感（跟随风格）", () => {
    const f = (componentRegistry.get("echart-gauge-basic")!.configSchema ?? []).find((x) => String(x.key) === "scaleLabelMode")!;
    const opts = (f.options ?? []).map((o) => String(o.value));
    expect(opts).toEqual([...GAUGE_SCALE_LABEL_MODES]);
    expect(opts[0], "第一档必须是跟随风格（空串）= 两端出厂画面").toBe("");
  });

  test("显示类开关用 field.defaultValue 兜出厂真状态，且不写进 config", () => {
    const schema = componentRegistry.get("echart-gauge-basic")!.configSchema ?? [];
    // 出厂真实画面：读数显示、名称显示（有名称时）、分段线显示、细分刻度显示 → 开关不许显示「关」
    for (const k of ["showDetail", "showGaugeName", "showScaleLine", "showScaleTick"]) {
      const f = schema.find((x) => String(x.key) === k)!;
      expect(f.defaultValue, `${k} 出厂是显示的，面板 defaultValue 必须为 true`).toBe(true);
    }
  });

  test("关掉读数 / 名称后其颜色与字号项收起（不给改了没反应的控件占面板）", () => {
    const schema = componentRegistry.get("echart-gauge-basic")!.configSchema ?? [];
    const hid = (k: string) => (schema.find((x) => String(x.key) === k)!.hidden as (c: Record<string, unknown>) => boolean);
    expect(hid("detailColor")({ showDetail: false })).toBe(true);
    expect(hid("detailFontSize")({ showDetail: false })).toBe(true);
    expect(hid("detailOffsetY")({ showDetail: false })).toBe(true);
    expect(hid("detailColor")({ showDetail: true })).toBe(false);
    expect(hid("detailColor")({})).toBe(false);
    expect(hid("gaugeNameColor")({ showGaugeName: false })).toBe(true);
    expect(hid("gaugeNameFontSize")({ showGaugeName: false })).toBe(true);
    expect(hid("gaugeNameOffsetY")({ showGaugeName: false })).toBe(true);
    expect(hid("gaugeNameColor")({})).toBe(false);
  });

  test("三兄弟面板字段齐全度一致（同一产出器，不许谁少一项）", () => {
    const keysets = GAUGE_TYPES.map((t) => new Set((componentRegistry.get(t)!.configSchema ?? []).map((f) => String(f.key))));
    const problems: string[] = [];
    for (const k of GAUGE_TEXT_KEYS) {
      keysets.forEach((s, i) => { if (!s.has(k)) problems.push(`${GAUGE_TYPES[i]} 缺 ${k}`); });
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

/** SVG 文本集（与 echart-label-ssr 同一探针口径：不靠猜，渲染出来看） */
function svgTexts(option: Record<string, unknown>): string[] {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 360, height: 280 });
  try {
    chart.setOption({ animation: false, ...option } as never);
    return [...String(chart.renderToSVGString()).matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim()).filter(Boolean);
  } finally { chart.dispose(); }
}
function svgOf(option: Record<string, unknown>): string {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 360, height: 280 });
  try {
    chart.setOption({ animation: false, ...option } as never);
    return String(chart.renderToSVGString());
  } finally { chart.dispose(); }
}
const asOption = (series: Record<string, unknown>[]): Record<string, unknown> => ({ series });

describe("F. ECharts 6.1 真吃这些键（SSR 实测，防「两端都读了但画面不动」）", () => {
  test("探针自检：出厂工业风没有刻度数字、现代风有", () => {
    expect(svgTexts(asOption(seedGauge("industrial")))).not.toContain("100");
    expect(svgTexts(asOption(seedGauge("modern")))).toContain("100");
  });

  test("工业风开「强制显示」→ 刻度数字真出字", () => {
    const s = seedGauge("industrial");
    applyGaugeText({ scaleLabelMode: "on" }, s);
    const texts = svgTexts(asOption(s));
    expect(texts).toContain("100");
    expect(texts).toContain("0");
  });

  test("现代风开「强制隐藏」→ 刻度数字真消失，读数与名称不受影响", () => {
    const s = seedGauge("modern");
    applyGaugeText({ scaleLabelMode: "off" }, s);
    const texts = svgTexts(asOption(s));
    expect(texts).not.toContain("100");
    expect(texts).toContain("66%");
    expect(texts).toContain("完成率");
  });

  test("读数码色与字号真上屏（写与不写 SVG 不同）", () => {
    const base = svgOf(asOption(seedGauge("modern")));
    const s = seedGauge("modern");
    applyGaugeText({ detailColor: "#ff0000", detailFontSize: 60 }, s);
    const after = svgOf(asOption(s));
    expect(after).not.toEqual(base);
    expect(/fill="#ff0000"/i.test(after)).toBe(true);
    expect(/font-size: ?60px/.test(after)).toBe(true);
  });

  test("关掉分段线与细分刻度 → 画面真的少掉那些线", () => {
    const s = seedGauge("modern");
    applyGaugeText({ showScaleLine: false, showScaleTick: false }, s);
    expect(svgOf(asOption(s)).length).toBeLessThan(svgOf(asOption(seedGauge("modern"))).length);
  });

  test("名称纵向偏移真挪位置", () => {
    const base = svgOf(asOption(seedGauge("modern")));
    const s = seedGauge("modern");
    applyGaugeText({ gaugeNameOffsetY: 20 }, s);
    expect(svgOf(asOption(s))).not.toEqual(base);
  });

  test("读数纵向偏移真挪位置（同字号同色，只有位置变）", () => {
    const base = svgOf(asOption(seedGauge("modern")));
    const s = seedGauge("modern");
    applyGaugeText({ detailOffsetY: 10 }, s);
    expect(svgOf(asOption(s))).not.toEqual(base);
  });
});
