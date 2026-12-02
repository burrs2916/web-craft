/**
 * 图表组「逐数据项配色」（`itemColors`）契约锁（2026-10-30）
 *
 * 背景：柱状图 2026-10-27 属性栏全量化时拿到「逐系列配色」（`seriesKeys.colors` → `seriesColors`，
 * 判据 = 系列独立色 > 全局柱体色 > 工业五色循环）。但**饼图与漏斗图天生只有一个系列**，
 * 它们的「类别」落在 `series.data` 的每一项上 —— 于是那套逐系列能力在这两张图上完全落不到地：
 * 面板只给一个「统一扇区颜色」，想给「成交」那一片单独指定品牌色就只能去写「自定义配置」JSON。
 * 本锁把补齐后的口径钉住（按各自图形语义：逐扇区 / 逐阶段）。
 *
 * 沿用图表组既有的规格判据：
 *  A 面板诚实 —— 声明了 colors 列的图，两端必须真消费；没声明的图不得被消费（不多给不少给）；
 *  B 缺省 = 原行为 —— 键缺位 / 空数组 / 某项空串，发布端产出的 option 必须与改动前同形；
 *  C 两端同构 —— 把产物里注入的 JS 真取出来跑，与编辑区 TS 本体喂同一批 fixture 逐字段比；
 *  D 真落地 —— 发布端真跑出的 series.data[i].itemStyle.color 就是用户选的那一色；
 *  E 回落表三方一致 —— 面板色块显示用的调色板 ≡ 渲染器调色板 ≡ 发布端内联副本。
 *
 * ⚠ 为什么 C/D 必须真跑而不是字符串包含：本项目已两次踩到「代码在 ≠ 代码跑得通」
 *   （见 echart-chartmap-exec.test.ts 开头记录的键名异形事故）。
 *
 * 面板真 DOM 那一组（色块出现/不出现、数量跟数据行走）不在本文件：
 * 它需要属性面板的 store mock 装具，已并到 editor/__test__/panel-field-render.test.ts 的既有装具里。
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
import { resolveItemColor, PIE_ITEM_COLORS, FALLBACK_PALETTE } from "../../editor/chart/chartPalettes";
import { THEME_COLORS } from "../../editor/renderers/echarts/echartsCore";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

registerChartComponents();

const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");
const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");

/** 面板声明了逐数据项配色的图 = 本锁的唯一清单（加图必须同时补两端消费） */
const ITEM_COLOR_CHARTS = ["echart-pie", "echart-funnel"];

/** 各图对应：编辑区渲染器文件 / 出厂回落调色板 */
const CHART_META: Record<string, { renderer: string; palette: readonly string[] }> = {
  "echart-pie": { renderer: "PieChartRenderer", palette: PIE_ITEM_COLORS },
  "echart-funnel": { renderer: "FunnelChartRenderer", palette: FALLBACK_PALETTE },
};

/* ─────────────── 发布端：真跑产物拿 option ─────────────── */

/** 永不到账的 thenable（接口模式用）：任何 .then/.catch/.finally 都续得上，但回调永不触发 */
const neverPromise: Record<string, unknown> = {};
neverPromise.then = () => neverPromise;
neverPromise.catch = () => neverPromise;
neverPromise.finally = () => neverPromise;

function mkCtx(type: string, config: Record<string, unknown>): CodegenContext {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  const view = { id: "v1", name: "D", components: [comp], layers: [] };
  return {
    view, componentMap: new Map([[comp.id, comp]]),
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [view] },
    preview: true, childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
}

/**
 * 执行发布端注入的那段 runtime，返回它真正 setOption 出去的 option。
 * 桩只覆盖 runtime 实际碰到的面（container 尺寸 + innerHTML、echarts.init/register*、window 全局位）。
 * 预置 window.echarts 已就绪 → bootChart() 直接走同步 start()，setOption 当场可见。
 */
function publishedOption(type: string, config: Record<string, unknown>): Record<string, unknown> {
  const ctx = mkCtx(type, config);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  const rt = ctx.pageScripts.join("\n");
  const uidMatch = rt.match(/var uid = "([^"]+)"/);
  expect(uidMatch, "产物未生成容器 uid").toBeTruthy();
  const uid = uidMatch![1]!;
  let captured: Record<string, unknown> | null = null;
  /** 够用的元素桩：API 空态叠加层会 createElement / appendChild / querySelector 取子槽 */
  const makeEl = () => {
    const el: Record<string, unknown> = {
      innerHTML: "", textContent: "", id: "", style: {},
      setAttribute() {}, getAttribute: () => null, appendChild() {}, remove() {},
      querySelector: () => makeEl(), querySelectorAll: () => [],
      parentNode: { removeChild() {}, appendChild() {}, insertBefore() {} },
    };
    return el;
  };
  const container = {
    ...makeEl(),
    getBoundingClientRect: () => ({ width: 400, height: 300, top: 0, left: 0 }),
  };
  const chartStub = {
    setOption: (o: Record<string, unknown>) => { captured = o; },
    resize() {}, dispose() {}, on() {},
  };
  // runtime 里既写 `window.echarts`（就绪判定）也写裸 `echarts.init/registerTheme`（真调用）
  // → 两个名字必须给同一个桩，只挂 window 会 ReferenceError（首轮实测踩过）。
  const lib = { init: () => chartStub, registerTheme() {}, registerMap() {}, getMap: () => undefined };
  const sandbox: Record<string, unknown> = {};
  const win: Record<string, unknown> = {
    echarts: lib,
    addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1,
    requestAnimationFrame: (f: () => void) => f(),
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    location: { href: "https://example.test/" },
  };
  Object.assign(sandbox, {
    window: win, console, echarts: lib,
    setTimeout: (f: () => void) => { f(); return 0; }, clearTimeout() {},
    setInterval: () => 0, clearInterval() {},
    // 接口模式会真的调 fetch 取数。给一个「永不到账」的 thenable：链式 .then().then().catch()
    // 都能续上，但任何回调都不触发 → 同步阶段停在「还没拿到数据」这一态，正是本用例要的场景。
    fetch: () => neverPromise,
    document: {
      readyState: "complete",
      getElementById: (id: string) => (id === uid ? container : null),
      querySelector: () => null,
      addEventListener() {},
      createElement: () => makeEl(),
      head: { appendChild() {} },
      body: { appendChild() {} },
    },
  });
  sandbox.globalThis = sandbox;
  sandbox.self = win;
  vm.runInNewContext(rt, sandbox);
  expect(captured, `${type} 的 runtime 未 setOption（桩不完整或分支未跑通）`).toBeTruthy();
  return captured as unknown as Record<string, unknown>;
}

/** 在同一个 vm 沙箱里跑任意一段产物 JS（用于把注入的孪生函数真取出来调用） */
function runInSandbox<T>(code: string): T {
  const sandbox: Record<string, unknown> = { console, JSON, Array, String, Number, Math, Object };
  sandbox.globalThis = sandbox;
  return vm.runInNewContext(code, sandbox) as T;
}

const seriesOf = (opt: Record<string, unknown>) => (opt.series as Record<string, unknown>[]) ?? [];
/** 逐项颜色：series[i].data[j].itemStyle.color 扁平成一维 */
const dataColorsOf = (opt: Record<string, unknown>) =>
  seriesOf(opt).flatMap((s) =>
    ((s.data as Record<string, unknown>[]) ?? []).map((d) => {
      const is = d && (d.itemStyle as Record<string, unknown> | undefined);
      return is && is.color != null ? String(is.color) : "";
    }));

/* ─────────────── 各组 fixture ─────────────── */

/** 三分类的公共数据形态（两张图的成对编辑器都写 categories/values） */
const TRIO = { categories: ["曝光", "点击", "成交"], values: [100, 40, 12] };

/* ═════════ A 面板诚实（声明 ↔ 两端真消费）═════════ */

describe("A 面板诚实 · 声明了 colors 列的图两端必须真消费", () => {
  test("① 唯一清单：只有饼图 / 漏斗图声明了逐数据项配色，且都写回 itemColors", () => {
    const declared = componentRegistry.getAll()
      .filter((d) => d.type.startsWith("echart-"))
      .filter((d) => (d.configSchema ?? []).some((f) => f.pairKeys?.colors))
      .map((d) => d.type)
      .sort();
    expect(declared).toEqual([...ITEM_COLOR_CHARTS].sort());
    for (const type of ITEM_COLOR_CHARTS) {
      const f = componentRegistry.getAll().find((d) => d.type === type)!.configSchema!
        .find((x) => x.pairKeys?.colors)!;
      expect(f.pairKeys!.colors, `${type} 的 colors 列必须写回 itemColors`).toBe("itemColors");
      expect(f.type).toBe("category-values");
    }
  });

  test("② 声明了 colors 列的图必须给回落调色板 —— 否则面板色块显示的是猜测值（面板撒谎）", () => {
    for (const type of ITEM_COLOR_CHARTS) {
      const f = componentRegistry.getAll().find((d) => d.type === type)!.configSchema!
        .find((x) => x.pairKeys?.colors)!;
      expect(Array.isArray(f.colorFallbacks) && f.colorFallbacks!.length > 0,
        `${type} 缺 colorFallbacks`).toBe(true);
      for (const c of f.colorFallbacks!) expect(c, `${type} 回落色必须是 #rrggbb（<input type=color> 只认这个形态）`).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  test("③ 编辑区渲染器真调 resolveItemColor（不是只在面板挂了控件）", () => {
    for (const type of ITEM_COLOR_CHARTS) {
      const src = fs.readFileSync(path.join(RENDER_DIR, `${CHART_META[type]!.renderer}.tsx`), "utf8");
      expect(src, `${type} 渲染器未 import resolveItemColor`).toContain("resolveItemColor");
      expect(src, `${type} 渲染器未读 config.itemColors`).toContain("config.itemColors");
    }
  });

  test("④ 发布端分支真调 resolveItemColorC，且参数顺序 = (cfg.itemColors, 下标, 全局色, 调色板)", () => {
    const call = (type: string) => {
      const from = CODEGEN_SRC.indexOf(`case "${type}"`);
      expect(from, `${type} 无发布端分支`).toBeGreaterThan(-1);
      const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
      return CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
    };
    expect(call("echart-pie")).toContain("resolveItemColorC(cfg.itemColors, i, pieColorP, PIE_COLORS)");
    // 漏斗没有「统一颜色」这一档 → 全局色参数必须是空串（传错就成了「面板没给的东西改变了画面」）
    expect(call("echart-funnel")).toContain('resolveItemColorC(cfg.itemColors, i2, "", THEME_COLORS_SC)');
  });

  test("⑤ 没声明 colors 列的图：两端都不得消费 itemColors（防「面板没给、代码却在读」的暗能力）", () => {
    const others = componentRegistry.getAll()
      .filter((d) => d.type.startsWith("echart-") && !ITEM_COLOR_CHARTS.includes(d.type))
      .filter((d) => !!(d.configSchema ?? []).some((f) => f.key === "itemColors"));
    expect(others.map((d) => d.type)).toEqual([]);
    for (const type of ITEM_COLOR_CHARTS) {
      const opt = publishedOption(type, { ...TRIO, itemColors: ["#111111", "#222222", "#333333"] });
      expect(dataColorsOf(opt).slice(0, 3)).toEqual(["#111111", "#222222", "#333333"]);
    }
  });
});

/* ═════════ B 缺省 = 原行为 ═════════ */

describe("B 缺省 = 原行为（老实例画面与产物零变化）", () => {
  for (const type of ITEM_COLOR_CHARTS) {
    test(`${type}：itemColors 键缺位 / 空数组 / 全空串 / 非数组 —— 四种形态颜色完全一致`, () => {
      const base = dataColorsOf(publishedOption(type, { ...TRIO }));
      expect(base.length).toBe(3);
      for (const variant of [
        { ...TRIO, itemColors: [] },
        { ...TRIO, itemColors: ["", "", ""] },
        { ...TRIO, itemColors: null },
        { ...TRIO, itemColors: "#abc" },        // 非数组（历史脏值）→ 整体忽略
        { ...TRIO, itemColors: "{\"a\":1}" },   // 串（脏值）→ 整体忽略
      ]) {
        expect(dataColorsOf(publishedOption(type, variant)), `变体 ${JSON.stringify ? JSON.stringify(variant) : "?"} 不得改变颜色`)
          .toEqual(base);
      }
    });
  }

  test("饼图：统一扇区颜色仍排在逐项色之后生效（补了逐项色也没抢走原有语义）", () => {
    const g = "#FF8800";
    const only = dataColorsOf(publishedOption("echart-pie", { ...TRIO, pieColor: g }));
    expect(only).toEqual([g, g, g]);
    const mixed = dataColorsOf(publishedOption("echart-pie", { ...TRIO, pieColor: g, itemColors: ["#00FF00", "", "#0000FF"] }));
    expect(mixed).toEqual(["#00FF00", g, "#0000FF"]);
  });

  test("颜色数组比数据短 / 长：短的落回落、多的忽略（绝不越界也不把多余色塞给数据）", () => {
    const palette = PIE_ITEM_COLORS;
    const short = dataColorsOf(publishedOption("echart-pie", { ...TRIO, itemColors: ["#123456"] }));
    expect(short).toEqual(["#123456", palette[1], palette[2]]);
    const long = dataColorsOf(publishedOption("echart-pie", { ...TRIO, itemColors: ["#123456", "#234567", "#345678", "#456789"] }));
    expect(long).toEqual(["#123456", "#234567", "#345678"]);
  });
});

/* ═════════ C 两端孪生真跑比对 ═════════ */

describe("C 两端同构 · 发布端注入的孪生函数真取出来跑", () => {
  /** 从源码里切出注入用的调色板数组 + 孪生函数，包成可直接调用的实现（不是"字符串里有就算"） */
  const publishedResolver = (paletteVar: string) => {
    const arr = CODEGEN_SRC.match(new RegExp(`var ${paletteVar} = (\\[[^\\]]+\\]);`));
    expect(arr, `发布端未内联 ${paletteVar}`).toBeTruthy();
    // 2026-10-30：孪生实现拆成两个函数（colorOwnC 只读「自己写的色」，resolveItemColorC 负责优先级）。
    // 取色本体仍是同一个口径，但锁必须把**两个**函数都切出来跑 —— 只切一个会在调用未注入的
    // colorOwnC 时抛错（这正是「代码在 ≠ 跑得通」的老坑），也才真的覆盖到洞值这条新判据。
    const fn = CODEGEN_SRC.match(/function resolveItemColorC\(colors, i, globalC, palette\) \{[\s\S]*?\n  \}/);
    expect(fn, "发布端未注入 resolveItemColorC").toBeTruthy();
    const own = CODEGEN_SRC.match(/function colorOwnC\(colors, i\) \{[\s\S]*?\n  \}/);
    expect(own, "发布端未注入 colorOwnC（resolveItemColorC 的取色前提）").toBeTruthy();
    const palette = runInSandbox<string[]>(`${arr![1]};`);
    const resolver = runInSandbox<(c: unknown, i: number, g: string, p: string[]) => string>(
      `${arr![0]}\n${own![0]}\n${fn![0]}\nresolveItemColorC;`,
    );
    return { palette, resolver };
  };

  const FIXTURES: [string, unknown, number, string][] = [
    ["键缺位", undefined, 1, ""],
    ["空数组", [], 0, ""],
    ["命中下标", ["#111111", "#222222"], 1, ""],
    ["下标越界", ["#111111"], 4, ""],
    ["该项空串", ["#111111", ""], 1, ""],
    ["该项 null", ["#111111", null], 1, ""],
    ["全局色接管", ["", "#222222"], 0, "#FF8800"],
    ["逐项优先于全局", ["#00FF00"], 0, "#FF8800"],
    ["非数组脏值(对象)", { 0: "#111111" }, 0, ""],
    ["非数组脏值(串)", "#111111", 0, ""],
    ["脏值里夹合法项仍整体忽略", " ", 0, "#FF8800"],
    // 2026-10-30 面板稀疏数组写回落进存储后就是 null / "null"（先给第 2 项配色即触发）。
    // 它们必须是「未写」，绝不能当成颜色 —— 否则那一项在两端双双变黑，而面板色块显示的是色板色。
    ["历史洞值 null", [null, "#222222"], 0, ""],
    ["历史洞值字符串 null", ["null", "#222222"], 0, ""],
    ["历史洞值字符串 undefined", ["undefined"], 0, "#FF8800"],
  ];

  for (const type of ITEM_COLOR_CHARTS) {
    test(`${type}：同一批 fixture，编辑区 TS 与发布端 JS 取色逐条相等`, () => {
      const { palette, resolver } = publishedResolver(type === "echart-pie" ? "PIE_COLORS" : "THEME_COLORS_SC");
      for (const [name, colors, idx, globalC] of FIXTURES) {
        const editorSide = resolveItemColor(colors, idx, globalC, CHART_META[type]!.palette);
        const publishedSide = resolver(colors, idx, globalC, palette);
        expect(publishedSide, `${type} fixture「${name}」两端异形`).toBe(editorSide);
      }
    });
  }

  test("负数/超大下标不越界（调色板取模口径两端一致）", () => {
    const { palette, resolver } = publishedResolver("PIE_COLORS");
    for (const i of [0, 6, 7, 13, 99]) {
      expect(resolver(undefined, i, "", palette)).toBe(resolveItemColor(undefined, i, "", PIE_ITEM_COLORS));
    }
  });
});

/* ════════ D 真落地（完整 runtime 出字）════════ */

describe("D 真落地 · 发布端 option 的 data[i].itemStyle.color 就是所选那一色", () => {
  test("饼图逐项色 + 漏斗逐项色：按数据行顺序逐一对应", () => {
    const pie = dataColorsOf(publishedOption("echart-pie", { ...TRIO, itemColors: ["#101010", "#202020", "#303030"] }));
    expect(pie).toEqual(["#101010", "#202020", "#303030"]);
    const fn = dataColorsOf(publishedOption("echart-funnel", { ...TRIO, itemColors: ["#A1A1A1", "", "#C3C3C3"] }));
    expect(fn[0]).toBe("#A1A1A1");
    expect(fn[2]).toBe("#C3C3C3");
    // 中间那项留色 → 落主题色板第 2 位（面板色块显示的就是同一个值）
    expect(fn[1]).toBe(FALLBACK_PALETTE[1]);
  });

  test("逐项色不受「历史 data 形态」影响（老 [{name,value}] 实例也认下标）", () => {
    const legacy = [{ name: "A", value: 1 }, { name: "B", value: 2 }];
    const opt = publishedOption("echart-pie", { data: legacy, itemColors: ["#AAAAAA", "#BBBBBB"] });
    expect(dataColorsOf(opt)).toEqual(["#AAAAAA", "#BBBBBB"]);
  });

  test("接口模式（api）无数据时不产生颜色副作用", () => {
    const opt = publishedOption("echart-pie", { dataMode: "api", apiUrl: "https://api.example.com/x", itemColors: ["#123456"] });
    // 空态下没有数据行 → 一个颜色都不该出现（有颜色 = 拿配色当数据用了）
    expect(dataColorsOf(opt)).toEqual([]);
  });
});

/* ═════════ E 回落表三方一致 ═════════ */

describe("E 调色板回落表 · 面板 ↔ 渲染器 ↔ 发布端", () => {
  test("① 面板用给饼图的表 ≡ 发布端 PIE_COLORS ≡ 渲染器实际用的表", () => {
    const pub = runInSandbox<string[]>(`${CODEGEN_SRC.match(/var PIE_COLORS = (\[[^\]]+\]);/)![1]};`);
    expect(pub).toEqual([...PIE_ITEM_COLORS]);
    const rsrc = fs.readFileSync(path.join(RENDER_DIR, "PieChartRenderer.tsx"), "utf8");
    expect(rsrc, "饼图渲染器必须改成共读 chartPalettes，否则调色板又是第二份源").toContain("chartPalettes");
  });

  test("② 面板用给漏斗的表 ≡ 编辑区 THEME_COLORS ≡ 发布端 THEME_COLORS_SC", () => {
    const pub = runInSandbox<string[]>(`${CODEGEN_SRC.match(/var THEME_COLORS_SC = (\[[^\]]+\]);/)![1]};`);
    expect([...THEME_COLORS]).toEqual([...FALLBACK_PALETTE]);
    expect(pub).toEqual([...FALLBACK_PALETTE]);
  });

  test("③ 面板色块缺省值 = 该项不选色时真正会拿到的色（与发布端真跑结果对齐）", () => {
    // 面板算法：globalColor 优先，否则 palette[i % len]；这里取发布端真跑的 option 反证
    const pubColors = dataColorsOf(publishedOption("echart-funnel", { ...TRIO }));
    const panelShown = [0, 1, 2].map((i) => FALLBACK_PALETTE[i % FALLBACK_PALETTE.length]);
    expect(pubColors).toEqual(panelShown);
  });
});
