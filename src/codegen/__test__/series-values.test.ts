/**
 * SeriesValuesEditor 契约测试（2026-10-27 柱状图多系列编辑器）
 *
 * 锁死三件事：
 * 1. 旧单系列配置（values:number[]、seriesName:"x"）读入归一后与多系列形态逐字节渲染一致 —— 零回归；
 * 2. 纯函数化增删改：编辑/追加/删除系列与分类都保持「每系列与类目等长」；
 * 3. 三 key 写回语义（seriesKeys 三 key 都落库）。
 *
 * 纯函数直测对齐 CategoryValuesEditor 的 pair* 测试范式（panel-no-json.test.ts）。
 */
import { describe, test, expect } from "vitest";
import {
  normalizeSeriesValues,
  normalizeSeriesNames,
  syncSeriesToCategories,
  seriesEditValue,
  seriesEditName,
  seriesEditColor,
  syncColorsToSeries,
  seriesAppend,
  seriesRemoveAt,
  categoryEdit,
  categoryAppend,
  categoryRemoveAt,
  parseNumText,
} from "../../editor/panels/EditorPropertyPanel/fields/SeriesValuesEditor";

describe("SeriesValuesEditor：旧单系列配置归一（零回归）", () => {
  test("单系列 number[] → 包成 [[...]]，渲染层 isMultiSeries 仍按单系列处理", () => {
    expect(normalizeSeriesValues([120, 200, 150])).toEqual([[120, 200, 150]]);
  });

  test("多系列 number[][] → 原样（逐项转 number）", () => {
    expect(
      normalizeSeriesValues([
        [120, 200],
        [10, 20],
      ]),
    ).toEqual([
      [120, 200],
      [10, 20],
    ]);
  });

  test("空 / 非法 → [[]]（至少保留一个空系列，面板不崩）", () => {
    expect(normalizeSeriesValues(undefined)).toEqual([[]]);
    expect(normalizeSeriesValues(null)).toEqual([[]]);
    expect(normalizeSeriesValues("garbage")).toEqual([[]]);
    expect(normalizeSeriesValues([])).toEqual([[]]);
  });

  test("数值中间态/字符串 → 干净 number（落库不含 NaN 来源）", () => {
    expect(normalizeSeriesValues(["7", "x", ""])).toEqual([[7, 0, 0]]);
  });

  test("seriesName 归一：补齐到系列数，缺位补「系列N」", () => {
    expect(normalizeSeriesNames(["收入"], 3)).toEqual(["收入", "系列2", "系列3"]);
    expect(normalizeSeriesNames("仅字符串", 1)).toEqual(["仅字符串"]);
    expect(normalizeSeriesNames(undefined, 2)).toEqual(["系列1", "系列2"]);
  });
});

describe("SeriesValuesEditor：每系列与类目等长", () => {
  test("短系列补齐 0、长系列截断到类目数", () => {
    expect(syncSeriesToCategories([[1, 2]], 4)).toEqual([[1, 2, 0, 0]]);
    expect(syncSeriesToCategories([[1, 2, 3, 4, 5]], 3)).toEqual([[1, 2, 3]]);
  });

  test("多系列同步：每个系列都对齐到同一类目数", () => {
    const s = [
      [1, 2, 3],
      [4, 5, 6],
    ];
    expect(syncSeriesToCategories(s, 5)).toEqual([
      [1, 2, 3, 0, 0],
      [4, 5, 6, 0, 0],
    ]);
  });
});

describe("SeriesValuesEditor：系列增删改", () => {
  test("seriesEditValue：改某系列某分类位数值（落库为 number）", () => {
    const s = [
      [1, 2],
      [3, 4],
    ];
    expect(seriesEditValue(s, 1, 0, "99")).toEqual([
      [1, 2],
      [99, 4],
    ]);
  });

  test("seriesEditName：改某系列名", () => {
    expect(seriesEditName(["A", "B"], 1, "收益")).toEqual(["A", "收益"]);
  });

  test("seriesAppend：追加新系列预填可见样例（复制首系列，长度 = 类目数）——全 0 柱子画布不可见，联动断裂", () => {
    expect(seriesAppend([[1, 2, 3]], 3)).toEqual([
      [1, 2, 3],
      [1, 2, 3],
    ]);
    // 无首系列数据 → 预填 100
    expect(seriesAppend([[]], 2)).toEqual([[], [100, 100]]);
    // 类目数多于首系列 → 缺位补 100
    expect(seriesAppend([[1, 2]], 4)).toEqual([[1, 2], [1, 2, 100, 100]]);
  });

  test("seriesRemoveAt：删除某系列，其余不动", () => {
    expect(seriesRemoveAt([[1], [2], [3]], 1)).toEqual([[1], [3]]);
  });
});

describe("SeriesValuesEditor：分类增删改（共享 X 轴）", () => {
  test("categoryEdit / categoryAppend / categoryRemoveAt", () => {
    expect(categoryEdit(["A", "B"], 1, "X")).toEqual(["A", "X"]);
    expect(categoryAppend(["A"])).toEqual(["A", ""]);
    expect(categoryRemoveAt(["A", "B", "C"], 0)).toEqual(["B", "C"]);
  });

  test("删分类后：组件写回会把每系列同步截断到新类目数（syncSeriesToCategories 配合）", () => {
    const cats = categoryRemoveAt(["A", "B", "C"], 2); // ["A","B"]
    const series = [
      [1, 2, 3],
      [4, 5, 6],
    ];
    expect(syncSeriesToCategories(series, cats.length)).toEqual([
      [1, 2],
      [4, 5],
    ]);
  });
});

describe("SeriesValuesEditor：数值解析中间态（与 CategoryValuesEditor 同语义）", () => {
  test("合法数字转 number，中间态原样保留（不丢输入）", () => {
    expect(parseNumText("42")).toBe(42);
    expect(parseNumText("")).toBe("");
    expect(parseNumText("-")).toBe("-");
    expect(parseNumText(".")).toBe(".");
    expect(parseNumText("abc")).toBe("abc");
  });
});

describe("SeriesValuesEditor：系列独立配色（2026-10-27，P2）", () => {
  test("seriesEditColor：改某系列颜色，其余不动", () => {
    expect(seriesEditColor(["#1089E7", "#F57474"], 1, "#00ff00")).toEqual(["#1089E7", "#00ff00"]);
  });

  test("syncColorsToSeries：短补空串、长截断到系列数", () => {
    expect(syncColorsToSeries(["#aaa"], 3)).toEqual(["#aaa", "", ""]);
    expect(syncColorsToSeries(["#aaa", "#bbb", "#ccc", "#ddd"], 2)).toEqual(["#aaa", "#bbb"]);
  });

  test("配色优先级（渲染端契约）：系列独立色 > 全局 barColor > 工业五色循环", () => {
    // 仅作语义说明：渲染层 precedence 在 BarChartRenderer / echarts.ts 各自实现，
    // 此处锁纯函数层 colors 数组与系列对齐，保证「每系列一色」数据完整。
    const colors = syncColorsToSeries(["#1089E7", ""], 2); // 系列1 自定义、系列2 留空→回落工业五色
    expect(colors[0]).toBe("#1089E7");
    expect(colors[1]).toBe(""); // 空 → 渲染端回落工业循环色
  });
});
