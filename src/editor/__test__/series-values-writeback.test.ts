/**
 * 数据编辑器**写回行为**锁（真实点击，不是在测试里重抄组件逻辑）
 *
 * 起因（2026-10-30 用户报「基础折线图我们设置的颜色和编辑预览的颜色无法对应」）：
 * 取色判据三处共读一张表之后，「面板色块 / 编辑区 option / 发布端 option」在 11 个静态场景
 * 已逐字相同（见 `codegen/__test__/echart-series-colors.test.ts`），说明颜色不是没接上，
 * 而是**存错了下标** —— 面板里 values / names / colors 是同一张表的三列平行数组，
 * 旧实现删系列只删 values、删分类只删类目（长度差靠 slice(0,n) 尾截断），于是
 * 幸存的那条线顶着被删系列的名字与颜色，数据与类目还整体错位一格。
 *
 * 为什么必须真点击：错位发生在组件调用点（`write(...)` 的实参），
 * 只测纯函数等于在测试里重抄一遍组件逻辑，抄错方向就会假绿。
 * 本文件挂载真实 `SeriesValuesEditor` + 真实注册字段（echart-line / echart-bar / echart-line-sparkline），
 * 点真实按钮、收真实 onChange，再按写回顺序合成落库值 —— 与用户操作后存进 JSON 的东西同源。
 */
// @vitest-environment jsdom
import { describe, test, expect, beforeAll } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import { SeriesValuesEditor } from "../panels/EditorPropertyPanel/fields/SeriesValuesEditor";
import type { ConfigField } from "../../types/editor";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => registerChartComponents());

/** 取某张图真实注册的 series-values 字段（不自己拼一份：注册侧改了锁就该红） */
function seriesFieldOf(type: string): ConfigField {
  const def = componentRegistry.get(type);
  expect(def, `未注册组件 ${type}`).toBeTruthy();
  const f = (def!.configSchema as ConfigField[]).find((x) => x.type === "series-values");
  expect(f, `${type} 没有 series-values 字段`).toBeTruthy();
  return f!;
}

const factory = (type: string): Record<string, unknown> =>
  JSON.parse(JSON.stringify(componentRegistry.get(type)!.defaultConfig));

/** 按 aria-label（图标按钮）或可见文案（文字按钮）找到面板上的那个按钮并点击 */
function findButton(host: HTMLElement, label: string): HTMLElement | undefined {
  return Array.from(host.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === label || (b.textContent ?? "").trim() === label,
  ) as HTMLElement | undefined;
}

/** 挂真实编辑器 → 点真实按钮 → 按写回顺序合成落库值 */
function clickAndCollect(
  type: string, config: Record<string, unknown>, label: string,
): { written: Array<[string, unknown]>; after: Record<string, unknown> } {
  const writes: Array<[string, unknown]> = [];
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(React.createElement(SeriesValuesEditor, {
      field: seriesFieldOf(type), config, onChange: (k: string, v: unknown) => { writes.push([k, v]); },
    }));
  });
  const btn = findButton(host, label);
  expect(btn, `面板上没有「${label}」这个按钮`).toBeTruthy();
  act(() => { (btn as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  const after: Record<string, unknown> = JSON.parse(JSON.stringify(config));
  for (const [k, v] of writes) after[k] = v;
  act(() => root.unmount());
  host.remove();
  return { written: writes, after };
}

describe("系列数据编辑器：删除必须三列同下标（颜色/名字不再张冠李戴）", () => {
  const lineCfg = () => {
    const c = factory("echart-line");
    c.seriesColors = ["#ff0000", "#00ff00"];
    return c;
  };

  test("① 删第 1 个系列 → 幸存线是「去年 + 绿」，不是「今年 + 红」", () => {
    const c = lineCfg();
    const { after } = clickAndCollect("echart-line", c, "删除第 1 个系列");
    expect(after.seriesData).toEqual([[90, 140, 110, 130, 160, 150, 170]]);
    expect(after.seriesNames).toEqual(["去年"]);
    expect(after.seriesColors).toEqual(["#00ff00"]);
  });

  test("② 删中间系列 → 头尾两条各自的名字与颜色留在原位", () => {
    const c = lineCfg();
    c.xAxisData = ["一"];
    c.seriesData = [[1], [2], [3]];
    c.seriesNames = ["A", "B", "C"];
    c.seriesColors = ["#111111", "#222222", "#333333"];
    const { after } = clickAndCollect("echart-line", c, "删除第 2 个系列");
    expect(after.seriesData).toEqual([[1], [3]]);
    expect(after.seriesNames).toEqual(["A", "C"]);
    expect(after.seriesColors).toEqual(["#111111", "#333333"]);
  });

  test("③ 删第 1 个分类 → 每个系列删掉同一格，其余左移（不是尾部截断）", () => {
    const c = lineCfg();
    const { after } = clickAndCollect("echart-line", c, "删除第 1 个分类");
    expect(after.xAxisData).toEqual(["Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(after.seriesData).toEqual([
      [200, 150, 80, 170, 230, 190],
      [140, 110, 130, 160, 150, 170],
    ]);
  });

  test("④ 删中间分类 → 该列数值消失，末位数值不被吃掉", () => {
    const c = lineCfg();
    const { after } = clickAndCollect("echart-line", c, "删除第 3 个分类");
    expect(after.xAxisData).toEqual(["Mon", "Tue", "Thu", "Fri", "Sat", "Sun"]);
    expect(after.seriesData).toEqual([
      [120, 200, 80, 170, 230, 190],
      [90, 140, 130, 160, 150, 170],
    ]);
  });

  test("⑤ 历史脏数据（names 比系列多一条）：删一次就收敛成等长，不再留尾巴", () => {
    const c = lineCfg();
    c.seriesData = [[1, 2], [3, 4]];
    c.xAxisData = ["A", "B"];
    c.seriesNames = ["甲", "乙", "多余的一条"];
    const { after } = clickAndCollect("echart-line", c, "删除第 1 个系列");
    expect(after.seriesNames).toEqual(["乙"]);
    expect(after.seriesColors).toEqual(["#00ff00"]);
  });

  test("⑥ 加系列 → names 补齐到系列数，缺位串与两端渲染器无名兜底完全一致（画面零变化）", () => {
    const c = lineCfg();
    c.seriesData = [[1, 2]];
    c.xAxisData = ["A", "B"];
    c.seriesNames = ["唯一"];
    delete c.seriesColors;
    const { after } = clickAndCollect("echart-line", c, "添加系列");
    expect(after.seriesNames).toEqual(["唯一", "系列2"]);
    expect(after.seriesData).toEqual([[1, 2], [1, 2]]);
  });

  test("⑦ 柱状图同款修复：多系列删一条，颜色跟着系列走（同一编辑器 = 同一判据）", () => {
    const c = factory("echart-bar");
    c.categories = ["A", "B", "C"];
    c.values = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
    c.seriesName = ["一", "二", "三"];
    c.seriesColors = ["#ff0000", "#00ff00", "#0000ff"];
    const { after } = clickAndCollect("echart-bar", c, "删除第 1 个系列");
    expect(after.values).toEqual([[4, 5, 6], [7, 8, 9]]);
    expect(after.seriesName).toEqual(["二", "三"]);
    expect(after.seriesColors).toEqual(["#00ff00", "#0000ff"]);
  });

  test("⑧ 未声明 colors 的图（迷你图矩阵）：写回的键必须全在它声明的键里，不得多写颜色", () => {
    const field = seriesFieldOf("echart-line-sparkline");
    expect(field.seriesKeys!.colors).toBeFalsy();
    const declared = new Set(Object.values(field.seriesKeys!).filter(Boolean) as string[]);
    const c = factory("echart-line-sparkline");
    const { written } = clickAndCollect("echart-line-sparkline", c, "删除第 1 个系列");
    expect(written.length, "点击后没有任何写回").toBeGreaterThan(0);
    const strays = written.map(([k]) => String(k)).filter((k) => !declared.has(k));
    expect(strays, `写出了未声明的键：${JSON.stringify(strays)}`).toEqual([]);
  });
});
