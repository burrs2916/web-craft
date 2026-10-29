import { describe, it, expect } from "vitest";
import { applyChartMapping, hasChartMapping, APPLY_CHART_MAPPING_JS, type ChartDataMap } from "../applyChartMapping";

// 把内联 JS 孪生编译成可调函数，用于两端同构断言
const jsApply: typeof applyChartMapping = new Function(
  APPLY_CHART_MAPPING_JS + "\nreturn applyChartMapping;",
)();

const SAMPLES: Array<{ name: string; raw: unknown; map: ChartDataMap }> = [
  {
    name: "对象数组 · 多系列",
    raw: {
      data: {
        list: [
          { date: "a", sales: 10, clicks: 20 },
          { date: "b", sales: 15, clicks: 25 },
          { date: "c", sales: 12, clicks: 18 },
        ],
      },
    },
    map: {
      chartMapCategories: "data.list[].date",
      chartMapValues: "data.list[].sales,data.list[].clicks",
    },
  },
  {
    name: "单系列",
    raw: { rows: [{ k: "x", v: 3 }, { k: "y", v: 7 }] },
    map: { chartMapCategories: "rows[].k", chartMapValues: "rows[].v" },
  },
  {
    name: "无类目 → 自动编号",
    raw: { list: [{ s: 1 }, { s: 2 }, { s: 3 }] },
    map: { chartMapValues: "list[].s" },
  },
  {
    name: "显式系列名",
    raw: { list: [{ d: "d1", a: 1, b: 2 }] },
    map: {
      chartMapCategories: "list[].d",
      chartMapValues: "list[].a,list[].b",
      chartMapSeriesName: "销量,访客",
    },
  },
  {
    name: "数组本身是数组（data.cats 已结构化）",
    raw: { cats: ["p", "q"], vals: [5, 6] },
    map: { chartMapCategories: "cats", chartMapValues: "vals" },
  },
  {
    name: "未配置映射（空 values）",
    raw: { anything: 1 },
    map: { chartMapValues: "" },
  },
  {
    name: "顶层数组 · 路径 [].字段",
    raw: [
      { date: "a", sales: 10 },
      { date: "b", sales: 15 },
      { date: "c", sales: 12 },
    ],
    map: { chartMapCategories: "[].date", chartMapValues: "[].sales" },
  },
];

describe("applyChartMapping（编辑端 TS）", () => {
  it("对象数组多系列：类目/多系列/字段名系列",
    () => {
      const r = applyChartMapping(SAMPLES[0].raw, SAMPLES[0].map);
      expect(r.categories).toEqual(["a", "b", "c"]);
      expect(r.values).toEqual([[10, 15, 12], [20, 25, 18]]);
      expect(r.seriesName).toEqual(["sales", "clicks"]);
    });

  it("单系列返回扁平 number[]，系列名回退单名",
    () => {
      const r = applyChartMapping(SAMPLES[1].raw, SAMPLES[1].map);
      expect(r.categories).toEqual(["x", "y"]);
      expect(r.values).toEqual([3, 7]);
      expect(r.seriesName).toEqual(["v"]);
    });

  it("无类目路径 → 按长度补「项N」编号",
    () => {
      const r = applyChartMapping(SAMPLES[2].raw, SAMPLES[2].map);
      expect(r.categories).toEqual(["项1", "项2", "项3"]);
      expect(r.values).toEqual([1, 2, 3]);
    });

  it("显式系列名优先于字段名",
    () => {
      const r = applyChartMapping(SAMPLES[3].raw, SAMPLES[3].map);
      expect(r.seriesName).toEqual(["销量", "访客"]);
      expect(r.values).toEqual([[1], [2]]);
    });

  it("已结构化数组（data.cats / data.vals）原样采用",
    () => {
      const r = applyChartMapping(SAMPLES[4].raw, SAMPLES[4].map);
      expect(r.categories).toEqual(["p", "q"]);
      expect(r.values).toEqual([5, 6]);
    });

  it("空 values → hasChartMapping=false，返回空（调用方回落零配置）",
    () => {
      expect(hasChartMapping(SAMPLES[5].map)).toBe(false);
      const r = applyChartMapping(SAMPLES[5].raw, SAMPLES[5].map);
      expect(r).toEqual({ categories: [], values: [], seriesName: [] });
    });

  it("顶层数组（[].字段）也能收敛成图表契约",
    () => {
      const r = applyChartMapping(SAMPLES[6].raw, SAMPLES[6].map);
      expect(r.categories).toEqual(["a", "b", "c"]);
      expect(r.values).toEqual([10, 15, 12]);
      expect(r.seriesName).toEqual(["sales"]);
    });
});

describe("两端同构：TS 函数 ≡ 内联 JS 孪生", () => {
  for (const s of SAMPLES) {
    it(`「${s.name}」两端行为一致`, () => {
      const ts = applyChartMapping(s.raw, s.map);
      const js = jsApply(s.raw, s.map);
      expect(JSON.stringify(js)).toBe(JSON.stringify(ts));
    });
  }
});
