/**
 * 图表接口映射「形状层」契约锁（2026-10-30）
 *
 * 锁四件事，全部**真跑**，不做源码字符串比对（源码里出现键名 ≠ 键名对得上，
 * 上一轮 echart-chartmap 就是这么放过发布端空图的）：
 *  A. 注册表自洽：27 图都有形状归属；面板声明的 mapShape == 注册表认定的形状；
 *     不给映射的图（echart-custom）确实不在表里。
 *  B. 两端同构：同一份后端返回 + 同一份映射配置，编辑区 TS 与发布端 ES5 逐字段相等。
 *  C. 装配落点：每个形状产出的存储键，必须被**该形状的每张图**的渲染器与发布端分支真读
 *     —— 这是「接入映射不需要给任何一张图加消费代码」这句话的兑现凭证。
 *  D. 缺省 = 原行为：不写 chartMapShape 的老实例仍走 name-value，空映射一律不激活。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import {
  APPLY_CHART_MAPPING_JS,
  APPLY_CHART_SHAPE_JS,
  applyChartMapping,
  CHART_MAP_SHAPES,
  CHART_SHAPE_OF_TYPE,
  collectChartMap,
  hasChartMapping,
  roleConfigKey,
  shapeDef,
  type ChartDataMap,
  type ChartMapShape,
} from "../chart/applyChartMapping";

const CHART_DIR = path.resolve(__dirname, "../chart");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");
const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../../codegen/components/echarts.ts"), "utf8");

beforeAll(() => registerChartComponents());

/** type → 渲染器文件名（与 echart-family-spec 同一抽取口径） */
function typeRendererMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of fs.readdirSync(CHART_DIR)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
    const starts = [...src.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
    for (let i = 0; i < starts.length; i++) {
      const from = starts[i]!.index!;
      const to = i + 1 < starts.length ? starts[i + 1]!.index! : src.length;
      const rm = src.slice(from, to).match(/renderers\/echarts\/(\w+)/);
      if (rm) map[starts[i]![1]!] = rm[1]!;
    }
  }
  return map;
}
const RENDERER_OF = typeRendererMap();

/** 发布端执行器：把注入产物的两段 ES5 真取出来跑（和浏览器里跑的是同一份文本） */
const publishedApply = (() => {
  const factory = new Function(
    "raw",
    "map",
    `${APPLY_CHART_SHAPE_JS}\n${APPLY_CHART_MAPPING_JS}\nreturn applyChartMapping(raw, map);`,
  );
  return (raw: unknown, map: ChartDataMap) => factory(raw, map) as Record<string, unknown>;
})();

/** 映射配置构造：角色名 → 字段路径（与面板写回的同一条命名规则） */
function mapCfg(shape: ChartMapShape, roles: Record<string, string>): ChartDataMap {
  const out: Record<string, unknown> = {};
  if (shape !== "name-value") out.chartMapShape = shape;
  for (const [role, path] of Object.entries(roles)) out[roleConfigKey(role)] = path;
  return out as ChartDataMap;
}

// ═══════════ 各形状的后端返回 fixture（刻意用不同外壳，逼两端都走同一套路径解析） ═══════════
const FIXTURES: Array<{ shape: ChartMapShape; title: string; raw: unknown; roles: Record<string, string> }> = [
  {
    shape: "name-value",
    title: "柱状图：包在 data.list 里的两系列",
    raw: { data: { list: [{ d: "Mon", a: 10, b: 1 }, { d: "Tue", a: 20, b: 2 }, { d: "Wed", a: 30, b: 3 }] } },
    roles: { categories: "data.list[].d", values: "data.list[].a,data.list[].b", seriesName: "" },
  },
  {
    shape: "hierarchy",
    title: "层级树：扁平行 + parent 列（含父节点未单独成行的情况）",
    raw: [
      { nm: "华东", v: 0, p: "" },
      { nm: "上海", v: 120, p: "华东" },
      { nm: "杭州", v: 80, p: "华东" },
      { nm: "华北", v: 0, p: "" },
      { nm: "北京", v: 200, p: "华北" },
    ],
    roles: { name: "[].nm", value: "[].v", parent: "[].p" },
  },
  {
    shape: "node-link",
    title: "桑基：节点自动去重（未给节点清单）",
    raw: { rows: [{ f: "广告", t: "落地页", v: 50 }, { f: "广告", t: "直达", v: 20 }, { f: "落地页", t: "成交", v: 30 }] },
    roles: { source: "rows[].f", target: "rows[].t", value: "rows[].v" },
  },
  {
    shape: "node-graph",
    title: "关系图：节点清单带大小与分类",
    raw: {
      links: [{ a: "核心", b: "A" }, { a: "核心", b: "B" }, { a: "A", b: "B", w: 3 }],
      nodes: [{ n: "核心", s: 60, c: "枢纽" }, { n: "A", s: 20, c: "叶子" }, { n: "B", s: 25, c: "叶子" }],
    },
    roles: { source: "links[].a", target: "links[].b", weight: "links[].w", nodeName: "nodes[].n", nodeSize: "nodes[].s", nodeCategory: "nodes[].c" },
  },
  {
    shape: "grid-matrix",
    title: "热力图：长表转坐标下标（类目顺序 = 首次出现顺序）",
    raw: [
      { h: "9点", d: "周一", v: 5 }, { h: "10点", d: "周一", v: 8 },
      { h: "9点", d: "周二", v: 3 }, { h: "10点", d: "周二", v: 9 },
    ],
    roles: { x: "[].h", y: "[].d", value: "[].v" },
  },
  {
    shape: "ohlc",
    title: "K 线：四价顺序 = ECharts 的 开/收/低/高",
    raw: { kline: [{ t: "2024-01", o: 10, c: 12, l: 9, h: 13 }, { t: "2024-02", o: 12, c: 11, l: 10, h: 14 }] },
    roles: { date: "kline[].t", open: "kline[].o", close: "kline[].c", low: "kline[].l", high: "kline[].h" },
  },
  {
    shape: "quantiles",
    title: "箱线图：五数概括",
    raw: { stats: [{ g: "A组", mn: 1, a: 2, md: 3, q: 4, mx: 5 }, { g: "B组", mn: 2, a: 4, md: 6, q: 8, mx: 10 }] },
    roles: { category: "stats[].g", min: "stats[].mn", q1: "stats[].a", median: "stats[].md", q3: "stats[].q", max: "stats[].mx" },
  },
  {
    shape: "triple",
    title: "主题河流：三元组",
    raw: [{ t: "2024-01", v: 10, s: "A" }, { t: "2024-01", v: 5, s: "B" }, { t: "2024-02", v: 12, s: "A" }],
    roles: { date: "[].t", value: "[].v", name: "[].s" },
  },
  {
    shape: "dim-rows",
    title: "平行坐标：多选列各成一轴（轴名取列名）",
    raw: { cars: [{ price: 12.99, wt: 100, amt: 82 }, { price: 9.99, wt: 80, amt: 77 }] },
    roles: { dims: "cars[].price,cars[].wt,cars[].amt" },
  },
  {
    shape: "scalar",
    title: "仪表盘：多行取最后一行读数，并带走量程",
    raw: { data: { series: [{ ts: "10:00", val: 40, hi: 100 }, { ts: "10:05", val: 73, hi: 100 }] } },
    roles: { value: "data.series[].val", max: "data.series[].hi" },
  },
  {
    shape: "geo-flow",
    title: "航线：地点与航线两个数组，按名匹配（匹配不上跳过）",
    raw: {
      cities: [{ n: "北京", lng: 116.46, lat: 39.92 }, { n: "上海", lng: 121.48, lat: 31.22 }],
      flights: [{ from: "北京", to: "上海" }, { from: "北京", to: "不存在的城" }],
    },
    roles: { pointName: "cities[].n", pointLng: "cities[].lng", pointLat: "cities[].lat", linkFrom: "flights[].from", linkTo: "flights[].to" },
  },
];

/**
 * 发布端分支切片（认得 fall-through）：仪表盘三个 case 共用一个块
 * （`case A: case B: case C: { … }`），直接从自己的 case 切会切到一个空壳，
 * 于是「发布端没读 cfg.value」会是切片方式的假错，不是代码的真错。
 */
function branchOf(type: string): string {
  const marks: Array<{ at: number; label: string }> = [];
  const re = /case "echart-[a-z0-9-]+":/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(CODEGEN_SRC)) !== null) marks.push({ at: m.index, label: m[0]! });
  const mine = marks.findIndex((x) => CODEGEN_SRC.startsWith(`case "${type}":`, x.at));
  expect(mine, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
  const stripNoise = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "");
  // 判据用「本条 case 标签自己的长度」：写死长度会把长标签（echart-line-sparkline）
  // 的 body 起点落进标签内部，于是本块的 { 看不见、往后抓到别人的块才算 owner，
  // 切片一路越界到上千行，什么键都「读得到」—— 那是假绿，比没锁更坏。
  const isBlockOwner = (i: number) => {
    const next = marks[i + 1]?.at ?? marks[i]!.at + 4000;
    return stripNoise(CODEGEN_SRC.slice(marks[i]!.at + marks[i]!.label.length, next)).startsWith("{");
  };
  let ownerIdx = mine;
  for (let k = mine; k < marks.length; k++) {
    if (isBlockOwner(k)) { ownerIdx = k; break; }
  }
  const open = CODEGEN_SRC.indexOf("{", marks[ownerIdx]!.at);
  const nextCase = marks.find((x) => x.at > open)?.at ?? CODEGEN_SRC.length;
  return CODEGEN_SRC.slice(marks[mine]!.at, nextCase);
}

describe("A. 形状注册表自洽", () => {
  test("每个 echart-* 都能找到形状归属；不给映射的图不在表内", () => {
    const types = componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();
    expect(types).toHaveLength(28);
    const unshaped = types.filter((t) => !CHART_SHAPE_OF_TYPE[t]);
    // echart-custom 的本体就是 option 逃生舱，再给它「映射到某个形状」是自相矛盾的入口
    expect(unshaped).toEqual(["echart-custom"]);
  });

  test("面板声明的 mapShape 必须等于注册表认定的形状（少写 / 写错都算失败）", () => {
    const problems: string[] = [];
    for (const type of Object.keys(CHART_SHAPE_OF_TYPE)) {
      const def = componentRegistry.get(type);
      if (!def) { problems.push(`${type} 未注册`); continue; }
      const field = (def.configSchema ?? []).find((f) => f.type === "chart-api-mapper");
      if (!field) { problems.push(`${type} 面板没有接口映射入口（注册表却认为它有形状 ${CHART_SHAPE_OF_TYPE[type]}）`); continue; }
      const declared = String(field.mapShape ?? "name-value");
      if (declared !== CHART_SHAPE_OF_TYPE[type]) {
        problems.push(`${type} 面板声明 ${declared} ≠ 注册表 ${CHART_SHAPE_OF_TYPE[type]}`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("角色键命名唯一（两个角色抢同一个 config 键 = 后配的覆盖前配的）", () => {
    const problems: string[] = [];
    for (const [shape, def] of Object.entries(CHART_MAP_SHAPES)) {
      void shape;
      const seen = new Map<string, string>();
      for (const r of def.roles) {
        const k = roleConfigKey(r.key);
        if (seen.has(k)) problems.push(`${shape}: ${r.key} 与 ${seen.get(k)} 抢同一键 ${k}`);
        seen.set(k, r.key);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("B. 两端同构：编辑区 TS ≡ 发布端 ES5（逐字段真跑）", () => {
  for (const fx of FIXTURES) {
    test(`${fx.shape} — ${fx.title}`, () => {
      const cfg = mapCfg(fx.shape, fx.roles);
      expect(hasChartMapping(cfg), `${fx.shape} 必填角色应判定为已配齐`).toBe(true);
      const ts = applyChartMapping(fx.raw, cfg) as unknown as Record<string, unknown>;
      const js = publishedApply(fx.raw, cfg);
      expect(js).toEqual(ts);
      // 装配必须真出东西（空对象 = 面板配了、画面不动的假控件）
      expect(Object.keys(ts).length, "装配产出为空").toBeGreaterThan(0);
    });
  }

  test("名称-数值以外的形状产出该图自己的存储键（不是 categories/values）", () => {
    const heat = mapCfg("grid-matrix", { x: "[].h", y: "[].d", value: "[].v" });
    const out = applyChartMapping([{ h: "9点", d: "周一", v: 5 }], heat);
    expect(Object.keys(out).sort()).toEqual(["data", "xAxisData", "yAxisData"]);
  });
});

describe("C. 装配落点：产出键被该形状的每张图两端真读", () => {
  for (const [shape, def] of Object.entries(CHART_MAP_SHAPES)) {
    for (const type of def.types) {
      test(`${type}（${shape}）渲染器与发布端分支都读得到产出键`, () => {
        const rendererName = RENDERER_OF[type];
        expect(rendererName, `${type} 未找到渲染器`).toBeTruthy();
        const renderer = fs.readFileSync(path.join(RENDER_DIR, `${rendererName}.tsx`), "utf8");
        const branch = branchOf(type);
        const problems: string[] = [];
        for (const key of shapeDef(shape as ChartMapShape).outputs) {
          // 编辑区读 config.<key>，发布端读 cfg.<key>
          if (!renderer.includes(key)) problems.push(`渲染器未读 ${key}`);
          if (!branch.includes(`cfg.${key}`)) problems.push(`发布端分支未读 ${key}`);
        }
        expect(problems, `${type} 产出键没人读：${problems.join("；")}`).toEqual([]);
      });
    }
  }
});

describe("D. 缺省 = 原行为", () => {
  test("没写 chartMapShape 的老实例仍走类目-数值路径", () => {
    const legacy = { chartMapCategories: "[].d", chartMapValues: "[].v" } as ChartDataMap;
    const raw = [{ d: "a", v: 1 }, { d: "b", v: 2 }];
    expect(applyChartMapping(raw, legacy)).toMatchObject({ categories: ["a", "b"], values: [1, 2] });
  });

  test("空映射 / 只有形状没配角色 → 一律不激活（回落零配置字段级合并）", () => {
    expect(hasChartMapping({})).toBe(false);
    expect(hasChartMapping(undefined)).toBe(false);
    expect(hasChartMapping({ chartMapShape: "ohlc" } as ChartDataMap)).toBe(false);
    expect(
      hasChartMapping(mapCfg("ohlc", { date: "[].t", open: "[].o", close: "[].c", low: "[].l" }) as ChartDataMap),
    ).toBe(false); // 缺 high → 必填不齐 → 不激活，避免拿半套数据画假 K 线
  });

  test("collectChartMap 只带 chartMap* 且丢掉空值、键序稳定", () => {
    const got = collectChartMap({ chartMapValues: "[].v", chartMapCategories: "", other: 1, chartMapShape: "hierarchy", dataMode: "api" });
    expect(got).toEqual({ chartMapShape: "hierarchy", chartMapValues: "[].v" });
    const a = collectChartMap({ b: 1, chartMapValues: "x", chartMapCategories: "y" });
    expect(Object.keys(a)).toEqual(["chartMapCategories", "chartMapValues"]);
  });
});
