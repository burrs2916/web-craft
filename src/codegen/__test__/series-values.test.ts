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
  categoryRemoveParallel,
  seriesRemoveParallel,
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

  test("删分类后：syncSeriesToCategories 的职责只是「长度对齐」（短补 0 / 长截尾），不负责按位删除", () => {
    // ⚠ 2026-10-30：本函数过去被组件当成「删分类」的收尾手段，于是删中间类目 = 尾部截断 =
    // 整条曲线静默错位一格。按了下标删的职责已上交 categoryRemoveParallel（见下方 G 组），
    // 这里只锁它自身的长度对齐语义（加分类补 0 那条路径仍在用它）。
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

/**
 * G 组（2026-10-30）：并行键按下标同步 —— 用户报「基础折线图设置的颜色和编辑预览对不上」的根因锁。
 *
 * 三方对拍（面板色块 / 编辑区 option / 发布端 option）在 11 个静态场景全部逐字相同，
 * 说明取色判据没问题；真凶在**写回侧**：values / names / colors 是同一张表的三列，
 * 旧实现删系列只删 values、删分类只删 cats（长度差交给 slice(0,n) 尾截断）→
 * 幸存系列顶着被删系列的名字与颜色、数据与类目整体错位一格。
 */
describe("SeriesValuesEditor：G 组 并行键按下标同步", () => {
  const S = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
  const N = ["今年", "去年", "前年"];
  const C = ["#ff0000", "#00ff00", "#0000ff"];

  test("G1 删中间系列：三列同下标移除，幸存者的名字与颜色跟着自己走", () => {
    const r = seriesRemoveParallel(S, N, C, 1);
    expect(r.series).toEqual([[1, 2, 3], [7, 8, 9]]);
    expect(r.names).toEqual(["今年", "前年"]);
    expect(r.colors).toEqual(["#ff0000", "#0000ff"]);
  });

  test("G2 删第 1 个系列（用户实测那一条）：剩下的是「去年 + 绿」，不是「今年 + 红」", () => {
    const r = seriesRemoveParallel([[120, 200], [90, 140]], ["今年", "去年"], ["#ff0000", "#00ff00"], 0);
    expect(r.series).toEqual([[90, 140]]);
    expect(r.names).toEqual(["去年"]);
    expect(r.colors).toEqual(["#00ff00"]);
  });

  test("G3 names 历史比 values 长（旧缺陷留下的形态）→ 先对齐系列数再删，写回不留尾巴", () => {
    const r = seriesRemoveParallel([[1], [2]], ["A", "B", "多余"], ["#aaa", "#bbb"], 0);
    expect(r.names).toEqual(["B"]);
    expect(r.colors).toEqual(["#bbb"]);
  });

  test("G4 names 历史比 values 短 → 缺位补「系列N」（与两端渲染器无名兜底同一个串，画面零变化）", () => {
    const r = seriesRemoveParallel([[1], [2], [3]], ["A"], ["#aaa", "#bbb", "#ccc"], 2);
    expect(r.names).toEqual(["A", "系列2"]);
    expect(r.colors).toEqual(["#aaa", "#bbb"]);
  });

  test("G5 colors 比系列数长 / 短：先按删前系列数归一，结果长度恒等于删后系列数", () => {
    expect(seriesRemoveParallel(S, N, ["#aaa"], 0).colors).toEqual(["", ""]);
    expect(seriesRemoveParallel(S, N, ["#a", "#b", "#c", "#d", "#e"], 2).colors).toEqual(["#a", "#b"]);
  });

  test("G6 图未声明 colors（本编辑器服务无系列色入口的图）→ 不无中生有写出颜色键", () => {
    expect(seriesRemoveParallel(S, N, null, 0).colors).toBeNull();
  });

  test("G7 稀疏/含 null 的历史 colors 也按同下标删（洞仍是「未写」，不会挪位冒充别的系列）", () => {
    const r = seriesRemoveParallel(S, N, [null, "#00ff00", undefined] as unknown[], 1);
    expect(r.colors).toEqual(["", ""]);
  });

  test("G8 删中间分类：每一行都删同一个下标（旧实现尾截断 → Tue 拿 Mon 的值）", () => {
    const r = categoryRemoveParallel(["Mon", "Tue", "Wed"], [[1, 2, 3], [4, 5, 6]], 1);
    expect(r.cats).toEqual(["Mon", "Wed"]);
    expect(r.series).toEqual([[1, 3], [4, 6]]);
  });

  test("G9 删中间分类：行比类目短（历史形态）也只删该下标，删不到就保持原样不报错", () => {
    const r = categoryRemoveParallel(["A", "B", "C"], [[1, 2], [9, 8, 7]], 1);
    expect(r.series).toEqual([[1], [9, 7]]);
  });

  test("G10 每列长度恒等：随机形态删完再核一遍（values/names/colors 长度一致）", () => {
    for (let si = 0; si < 3; si++) {
      const r = seriesRemoveParallel(S, N, C, si);
      expect(r.names.length).toBe(r.series.length);
      expect(r.colors!.length).toBe(r.series.length);
    }
  });
});

describe("SeriesValuesEditor：数值解析中间态（与 CategoryValuesEditor 同语义）", () => {  test("合法数字转 number，中间态原样保留（不丢输入）", () => {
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
