/**
 * 图表组「门控型面板字段」运行时双向锁（2026-10-30）
 *
 * 起因：对 28 个图表组件做「面板改值 → 发布端 option 是否真差分」的实测审计，报出 8 个无差分字段
 * （饼图 shadowColor / 散点 symbolSize+bubbleFactor / 仪表盘 basic+percent 的 showGaugeName /
 * 箱线图 outlierColor+outlierSize+outlierSymbol）。逐个复核后的结论是**全部为合法门控**，
 * 不是假控件 —— 但"合法"这件事本身必须被锁住，否则下一次改动把门改了、面板与画面分家，
 * 又要靠人肉审计才发现。于是本锁对每个字段锁三件事：
 *
 *  ① 开门必改画面：给了前置条件后改这个键，发布端真 runtime 产出的 option 必须变；
 *  ② 关门必不改画面：没给前置条件时改这个键，option 必须一字不变（堵「无处可写却参与取色」的暗键）；
 *  ③ 面板说的要与门一致：本字段在「开门配置」下必须可见、在「关门配置」下必须隐藏 ——
 *     门在代码里而面板不照着显隐，用户就会在看不见控件时看到画面变化，或在看见控件时改不动画面。
 *
 * 判据全部是实测（真跑发布端 runtime + 真调面板 hidden 谓词），不看源码字面量猜。
 * 序列化带函数感知：symbolSize 这类回调会被 JSON.stringify 静默丢掉 → 那正是「改了没反应」的误判来源。
 */
import { describe, test, expect, beforeAll } from "vitest";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import type { ConfigField } from "../../types/editor";

beforeAll(() => registerChartComponents());

let LAST_OPT: Record<string, any> | null = null;

/** 跑一次发布端 runtime，返回 (函数感知序列化文本, 原始 option) */
function published(type: string, config: Record<string, unknown>): string {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  const view = { id: "v1", name: "D", components: [comp], layers: [] };
  const ctx = {
    view, canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [view] },
    preview: true, componentMap: new Map([[comp.id, comp]]),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
  echartsCodegen(comp, ctx);
  const rt = ctx.pageScripts.join("\n");
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild: () => undefined,
    querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const stub = {
    registerTheme: () => undefined, registerMap: () => undefined, getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => { captured.push(o); }, resize: () => undefined }),
  };
  vm.runInContext(rt, vm.createContext({
    echarts: stub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute: () => undefined, appendChild: () => undefined, style: {} }),
      addEventListener: () => undefined,
      head: { appendChild: () => undefined },
    },
    window: { echarts: stub, addEventListener: () => undefined, devicePixelRatio: 1, __WC_SITE_MODE: "dynamic", __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => { fn(); },
    setInterval: () => 0,
    fetch: () => new Promise(() => undefined),
    console,
  }));
  expect(captured.length, `${type} 发布端 runtime 未产出 option`).toBeGreaterThan(0);
  LAST_OPT = (captured[captured.length - 1] ?? null) as Record<string, any> | null;
  const seen = new WeakSet<object>();
  return JSON.stringify(LAST_OPT, (_k, v) => {
    if (typeof v === "function") return "#fn:" + String(v);
    if (v && typeof v === "object") { if (seen.has(v as object)) return "#cyc"; seen.add(v as object); }
    return v;
  });
}

const factory = (type: string) =>
  JSON.parse(JSON.stringify(componentRegistry.get(type)!.defaultConfig ?? {})) as Record<string, unknown>;

function fieldOf(type: string, key: string): ConfigField {
  const f = ((componentRegistry.get(type)!.configSchema ?? []) as ConfigField[]).find((x) => x.key === key);
  expect(f, `${type} 面板没有字段 ${key}`).toBeTruthy();
  return f!;
}

/** 面板显隐的真实判据：hidden 谓词（可缺省 = 恒可见） */
function panelVisible(type: string, key: string, cfg: Record<string, unknown>): boolean {
  const hidden = fieldOf(type, key).hidden as ((c: Record<string, unknown>) => boolean) | undefined;
  return hidden ? !hidden(cfg) : true;
}

interface GatedCase {
  type: string;
  key: string;
  /** 开门配置：让本字段进入"应当生效"的状态（同时必须是面板把该控件显示出来的状态） */
  open: Record<string, unknown>;
  /** 关门配置：本字段不该影响画面的状态（缺省 = 出厂配置） */
  closed?: Record<string, unknown>;
  /** 两个足够区分的取值 */
  values: [unknown, unknown];
  /** 关门态下要不要断言"改了不动画面"（默认为真；字段本身就是门的情形可关） */
  assertClosed?: boolean;
  /** 面板是否声明了与本门同条件的 hidden 谓词（有则要求关门态收起控件） */
  hideWhenClosed?: boolean;
  /**
   * 差分回读器：本字段的效果落在**闭包函数**里（如气泡倍率藏在 symbolSize 回调内），
   * 函数源码文本不随配置变 → 只比序列化文本会把它误判成假控件。给了回读器就改成比"真调用后的值"。
   */
  readback?: (opt: Record<string, any>) => unknown;
}

const CASES: GatedCase[] = [
  {
    // 面板：hidden = shadowBlur 未写；发布端：shadowBlur 未写时整块阴影走暗/亮写死值
    type: "echart-pie", key: "shadowColor",
    open: { shadowBlur: 12 }, closed: {}, values: ["#123456", "#654321"],
  },
  {
    // 面板：hidden = sizeFromValue === true；发布端：该态下 symbolSize 是数据第三维的回调
    type: "echart-scatter", key: "symbolSize",
    open: { sizeFromValue: false }, closed: { sizeFromValue: true }, values: [5, 60],
    hideWhenClosed: true,
  },
  {
    type: "echart-scatter", key: "bubbleFactor",
    open: { sizeFromValue: true }, closed: { sizeFromValue: false }, values: [1, 50],
    hideWhenClosed: true,
    readback: (o) => {
      const ss = ((o.series ?? [{}])[0] ?? {}).symbolSize;
      return typeof ss === "function" ? ss([0, 0, 10]) : ss;
    },
  },
  {
    // 异常值系列只在"有异常值数据"时存在（outBx.length > 0），没有点就没有色/形状/尺寸可谈
    type: "echart-boxplot", key: "outlierColor",
    open: { outliers: [[0, 1.2]] }, closed: {}, values: ["#123456", "#654321"],
  },
  {
    type: "echart-boxplot", key: "outlierSize",
    open: { outliers: [[0, 1.2]] }, closed: {}, values: [4, 22],
  },
  {
    type: "echart-boxplot", key: "outlierSymbol",
    open: { outliers: [[0, 1.2]] }, closed: {}, values: ["circle", "diamond"],
  },
  {
    // 名称为空时 title 根本不画，开关无从表现 —— 门其实是 gaugeName；这里用有名称的实例验证开关真生效
    type: "echart-gauge-basic", key: "showGaugeName",
    open: { gaugeName: "负载", showGaugeName: false }, closed: { gaugeName: "" },
    values: [false, true],
  },
  {
    type: "echart-gauge-percent", key: "showGaugeName",
    open: { gaugeName: "完成率", showGaugeName: false }, closed: { gaugeName: "" },
    values: [false, true],
  },
];

describe("门控型面板字段 · 开门必改 / 关门必不改 / 面板显隐与门一致", () => {
  for (const c of CASES) {
    const label = `${c.type} · ${c.key}`;
    // 注意：不能在 describe 收集期取注册表（beforeAll 还没跑），配置一律在各用例内部现取
    const openOf = () => ({ ...factory(c.type), ...c.open });
    const closedOf = () => ({ ...factory(c.type), ...(c.closed ?? {}) });

    test(`${label}：开门态改值，发布端 option 必变`, () => {
      if (c.readback) {
        published(c.type, { ...openOf(), [c.key]: c.values[0] });
        const ra = c.readback(LAST_OPT as Record<string, any>);
        published(c.type, { ...openOf(), [c.key]: c.values[1] });
        const rb = c.readback(LAST_OPT as Record<string, any>);
        expect(ra === rb, `${label} 在开门态下改了值，回读结果却没有差分（假控件）`).toBe(false);
        return;
      }
      const a = published(c.type, { ...openOf(), [c.key]: c.values[0] });
      const b = published(c.type, { ...openOf(), [c.key]: c.values[1] });
      expect(a === b, `${label} 在开门态下改了值却没有任何差分（假控件）`).toBe(false);
    });

    if (c.assertClosed !== false) {
      test(`${label}：关门态改值，发布端 option 必须一字不变（暗能力防扩散）`, () => {
        const a = published(c.type, { ...closedOf(), [c.key]: c.values[0] });
        const b = published(c.type, { ...closedOf(), [c.key]: c.values[1] });
        expect(a === b, `${label} 在关门态下参与了画面（暗键）`).toBe(true);
      });
    }

    test(`${label}：面板显隐与门同判据（开门可见${c.hideWhenClosed ? " / 关门隐藏" : ""}）`, () => {
      expect(panelVisible(c.type, c.key, openOf()), `${label} 开门态下面板却没显示这个控件`).toBe(true);
      // 只有「面板自己就写着隐藏条件」的门才要求关门时收起控件；
      // 数据型门（有没有异常值、仪表名有没有填）恒可见是诚实的 —— 控件说的是"如果有，会长什么样"。
      if (c.hideWhenClosed) {
        expect(panelVisible(c.type, c.key, closedOf()), `${label} 关门态下面板仍在承诺这个控件`).toBe(false);
      }
    });
  }

  test("散点气泡倍率真的作用在 symbolSize 回调上（不是只写进 option 的死键）", () => {
    const sizeAt = (bubble: number) => {
      published("echart-scatter", { ...factory("echart-scatter"), sizeFromValue: true, bubbleFactor: bubble });
      const ss = (LAST_OPT?.series ?? [{}])[0]?.symbolSize;
      return typeof ss === "function" ? ss([0, 0, 10]) : ss;
    };
    const one = sizeAt(1);
    const fifty = sizeAt(50);
    expect(Number(one), "bubbleFactor=1 的点位尺寸").toBe(10);
    expect(Number(fifty), "bubbleFactor=50 的点位尺寸").toBe(500);
  });

  test("箱线异常值三项落在那个 scatter 系列上（形状/尺寸/颜色逐项）", () => {
    published("echart-boxplot", {
      ...factory("echart-boxplot"), outliers: [[0, 1.2]],
      outlierColor: "#123456", outlierSize: 22, outlierSymbol: "diamond",
    });
    const list = (LAST_OPT?.series ?? []) as Record<string, any>[];
    const out = list.find((s) => s?.name === "异常值");
    expect(out, "没有产出异常值系列").toBeTruthy();
    expect(out!.symbol).toBe("diamond");
    expect(out!.symbolSize).toBe(22);
    expect(out!.itemStyle.color).toBe("#123456");
  });

  test("饼图阴影色落在 itemStyle 上（开门态），关门态保持暗/亮写死值", () => {
    published("echart-pie", { ...factory("echart-pie"), shadowBlur: 12, shadowColor: "#123456" });
    const openItem = (LAST_OPT?.series as Record<string, any>[])[0]?.itemStyle ?? {};
    expect(openItem.shadowColor).toBe("#123456");
    expect(openItem.shadowBlur).toBe(12);

    published("echart-pie", { ...factory("echart-pie"), shadowColor: "#123456" });
    const closedItem = (LAST_OPT?.series as Record<string, any>[])[0]?.itemStyle ?? {};
    expect(closedItem.shadowColor, "关门态却被面板阴影色改了").not.toBe("#123456");
  });
});
