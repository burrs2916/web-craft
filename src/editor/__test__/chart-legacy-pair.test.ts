/**
 * 图表族「历史数组键 → 两个数字键」回落契约锁（2026-10-29 P2 去 JSON 化）
 *
 * 覆盖：旭日图 radius/center、极坐标折线 polarRadius（编辑区共用 chartLegacyPair.ts）。
 * 这类键的风险不在「新功能不生效」，而在两件更隐蔽的事：
 *  ① 老实例仍带 radius:["5%","90%"] 历史数组 —— 新数字键一旦抢先，画面当场变样（违反「缺省 = 原行为」）；
 *  ② 两端判据各写一遍 —— 画布按老数组、发布按新数字键，同一份配置两种画面。
 *
 * 所以锁法是把**发布端分支里内联的那段 IIFE 真取出来跑**（连同它自己的 toArr/toNum），
 * 与编辑区共享函数逐配置比对，而不是检查源码里出现了哪些字符串。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { resolveLegacyPair, pairNum } from "../renderers/echarts/chartLegacyPair";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../../codegen/components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");

/* ═════════ 发布端运行时：真取真跑 ═════════ */

/** 发布端的 toArr / toNum 源码切片（回落判据的一半在这两个工具里，不能用测试自己的实现代替） */
const helpers = (() => {
  const a = CODEGEN_SRC.indexOf("function toArr(");
  const numAt = CODEGEN_SRC.indexOf("function toNum(");
  expect(a, "发布端 toArr 未内联进运行时").toBeGreaterThan(-1);
  expect(numAt, "发布端 toNum 未内联进运行时").toBeGreaterThan(a);
  const b = CODEGEN_SRC.indexOf("\n", numAt);
  // eslint-disable-next-line no-new-func
  const mk = new Function(`${CODEGEN_SRC.slice(a, b)}; return { toArr: toArr, toNum: toNum };`) as () => {
    toArr: (v: unknown) => unknown[];
    toNum: (v: unknown, d: number) => number;
  };
  return mk();
})();

/** 从 case 分支里切出一段 `key: (function () { … })(),` 的调用表达式（含括号平衡） */
function snippetOf(type: string, key: string): string {
  const from = CODEGEN_SRC.indexOf(`case "${type}"`);
  expect(from, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
  const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
  const branch = CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
  const at = branch.indexOf(`${key}: (function`);
  expect(at, `发布端 ${type} 的 ${key} 不是 IIFE 写法（判据换了地方？同步更新本锁）`).toBeGreaterThan(-1);
  const open = branch.indexOf("(", at);
  let depth = 0;
  let i = open;
  for (; i < branch.length; i++) {
    if (branch[i] === "(") depth++;
    else if (branch[i] === ")" && --depth === 0) break;
  }
  // 平衡扫描停在 IIFE 定义的收尾 `})` 上 —— 后面的调用括号 `()` 必须一起切走，
  // 否则取出的是一个函数而不是它的返回值。
  const tail = branch.slice(i + 1, i + 3) === "()" ? 2 : 0;
  expect(tail, "发布的片段不是立即执行函数").toBe(2);
  return branch.slice(open, i + 1 + tail);
}

const runCodegen = (snippet: string, cfg: Record<string, unknown>) =>
  // eslint-disable-next-line no-new-func
  new Function("cfg", "toArr", "toNum", `return ${snippet};`)(cfg, helpers.toArr, helpers.toNum);

/* ═════════ 编辑区侧：与渲染器同一处调用（含它自己声明的 defs / fallback） ═════════ */

interface Site {
  type: string;
  codegenKey: string;
  renderer: string;
  legacy: string;
  inner: string;
  outer: string;
  defs: [number, number];
  /** 画布最终生效的兜底值：渲染器拿到 null 之后由谁兜、兜什么
   *  （旭日图两项都在渲染器就地兜；极坐标半径由 builder 兜 ["0%","75%"]，见 ③ 的源码锁）
   *  undefined = 什么都不兜 = 干脆不写这个键，交给 ECharts 默认 */
  rendererFallback: [string, string] | undefined;
  /** 渲染器源码里必须出现的声明，防止「测试与渲染器各用一套缺省值」 */
  sourceLocks: string[];
}

const SITES: Site[] = [
  {
    type: "echart-sunburst", codegenKey: "radius", renderer: "SunburstChartRenderer",
    legacy: "radius", inner: "radiusInner", outer: "radiusOuter",
    defs: [10, 85], rendererFallback: ["10%", "85%"],
    sourceLocks: ["defs: [10, 85]", 'fallback: ["10%", "85%"]'],
  },
  {
    type: "echart-sunburst", codegenKey: "center", renderer: "SunburstChartRenderer",
    legacy: "center", inner: "centerX", outer: "centerY",
    defs: [50, 50], rendererFallback: undefined,
    sourceLocks: ["defs: [50, 50]", "fallback: null"],
  },
  {
    type: "echart-line-polar", codegenKey: "radius", renderer: "LineChartRenderer",
    legacy: "polarRadius", inner: "polarRadiusInner", outer: "polarRadiusOuter",
    defs: [0, 75], rendererFallback: ["0%", "75%"],
    sourceLocks: ["defs: [0, 75]", "fallback: null"],
  },
];

const editorOf = (s: Site, cfg: Record<string, unknown>) =>
  resolveLegacyPair({
    legacy: cfg[s.legacy], inner: cfg[s.inner], outer: cfg[s.outer],
    defs: s.defs, fallback: s.rendererFallback ?? null,
  }) ?? s.rendererFallback ?? undefined;

const CASES: Array<[string, Record<string, unknown>]> = [
  ["空配置", {}],
  ["只写内圈", { radiusInner: 20 }],
  ["只写外圈", { radiusOuter: 66 }],
  ["两圈都写", { radiusInner: 20, radiusOuter: 66 }],
  ["数字是字符串形态（输入框中间态）", { radiusInner: "30", radiusOuter: "" }],
  ["历史数组优先（新键同时存在也不许抢）", { radius: ["5%", "90%"], radiusInner: 20, radiusOuter: 66 }],
  ["历史数组是纯数字（像素语义，不许字符串化）", { radius: [0, 120] }],
  ["历史空数组 = 未写", { radius: [] }],
  ["越界值原样透传（本函数不做 clamp）", { radiusInner: -5, radiusOuter: 250 }],
];

describe("① 两端同形：同配置 → 同一对值（发布端 IIFE 真取真跑）", () => {
  for (const s of SITES) {
    for (const [name, raw] of CASES) {
      // 同一份语义喂三张图时键名不同 → 按本站点键名翻译一遍
      const cfg: Record<string, unknown> = {
        [s.legacy]: raw.radius,
        [s.inner]: raw.radiusInner,
        [s.outer]: raw.radiusOuter,
      };
      test(`${s.type} ${s.codegenKey}：${name}`, () => {
        const pub = runCodegen(snippetOf(s.type, s.codegenKey), cfg);
        const ed = editorOf(s, cfg);
        const norm = (v: unknown) => (v === undefined || v === null ? "<absent>" : JSON.stringify(v));
        expect(norm(ed), `编辑区 ${norm(ed)} ≠ 发布端 ${norm(pub)}`).toBe(norm(pub));
      });
    }
  }
});

describe("② 回落优先级本身（实测函数行为）", () => {
  test("历史数组非空 → 原样返回，元素类型一字不改", () => {
    expect(resolveLegacyPair({ legacy: ["15%", "70%"], inner: 1, outer: 2, defs: [10, 85], fallback: null }))
      .toEqual(["15%", "70%"]);
    expect(resolveLegacyPair({ legacy: [0, 120], inner: 1, outer: 2, defs: [10, 85], fallback: null }))
      .toEqual([0, 120]);
  });
  test("无历史数组 → 已写侧用其值、未写侧用 defs（不是把另一侧拖回 0）", () => {
    expect(resolveLegacyPair({ legacy: undefined, inner: 30, outer: undefined, defs: [10, 85], fallback: null }))
      .toEqual(["30%", "85%"]);
    expect(resolveLegacyPair({ legacy: undefined, inner: undefined, outer: 30, defs: [10, 85], fallback: null }))
      .toEqual(["10%", "30%"]);
  });
  test("空串 / null / 非数值 = 未写；两者皆空 → fallback（fallback 为 null 表示不写这个键）", () => {
    expect(resolveLegacyPair({ legacy: null, inner: "", outer: null, defs: [10, 85], fallback: ["9%", "99%"] }))
      .toEqual(["9%", "99%"]);
    expect(resolveLegacyPair({ legacy: undefined, inner: undefined, outer: undefined, defs: [10, 85], fallback: null }))
      .toBeNull();
    expect(pairNum("abc", 7)).toBe(7);
    expect(pairNum("12px", 7)).toBe(12); // 与发布端 parseFloat 同判据
    expect(pairNum("", 7)).toBe(7);
  });
});

describe("③ 渲染器不许改口（声明与测试所用一致，且真的在用共享函数）", () => {
  test("两个渲染器都调用 resolveLegacyPair，并带本次锁定的 defs / fallback", () => {
    const seen = new Map<string, string>();
    for (const s of SITES) {
      if (seen.has(s.renderer)) continue;
      seen.set(s.renderer, fs.readFileSync(path.join(RENDER_DIR, `${s.renderer}.tsx`), "utf8"));
    }
    for (const s of SITES) {
      const src = seen.get(s.renderer)!;
      expect(src, `${s.renderer} 不再使用 resolveLegacyPair`).toContain("resolveLegacyPair");
      for (const lock of s.sourceLocks) expect(src, `${s.renderer} 缺声明「${lock}」`).toContain(lock);
      for (const k of [s.legacy, s.inner, s.outer]) expect(src, `${s.renderer} 未读 ${k}`).toContain(k);
    }
  });
  test("极坐标半径缺省 = 原画面（builder 兜底 [0%,75%] 与发布端一致，新实例默认 10%/75%）", () => {
    const builder = fs.readFileSync(path.join(RENDER_DIR, "LineChartConfigBuilder.ts"), "utf8");
    expect(builder).toContain('coordinate.polarRadius ?? ["0%", "75%"]');
    expect(runCodegen(snippetOf("echart-line-polar", "radius"), {})).toEqual(["0%", "75%"]);
    expect(runCodegen(snippetOf("echart-line-polar", "radius"), { polarRadiusInner: 10, polarRadiusOuter: 75 }))
      .toEqual(["10%", "75%"]);
  });
});
