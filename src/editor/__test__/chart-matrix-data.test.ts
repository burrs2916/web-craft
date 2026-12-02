/**
 * 图表族「矩阵数据编辑器」（ConfigField.type === "matrix-values"）契约锁（2026-10-29）
 *
 * 背景：热力图 / 箱线图 / K 线图 / 平行坐标 / 极坐标折线 / 数据集折线 这 6 个组件的数据天生是
 * **二维**的，既有的 category-values（一维成对）与 series-values（共享类目 × 一维多系列）
 * 都套不上，原先只能给用户一个 json 文本框（热力图要手写 28 个 [下标,下标,值] 三元组）。
 * MatrixValuesEditor 用四种形态（rows / grid / points / dataset）把它们全部表单化，
 * **存储键与存储形态一字不变** → 渲染层与发布端零改动、历史实例零迁移。
 *
 * 「存储形态一字不变」是这一整套设计的全部风险所在，所以本文件锁三件事：
 *  ① 纯函数行为：normalize / edit / serialize 的真实读写结果（实测函数，不读源码猜）；
 *  ② 形态无损：拿各组件出厂 defaultConfig 走一遍「读 → 写」，数据必须原样回来
 *     —— 编辑器与渲染层/发布端认的是同一个形态，任何一侧理解偏了这里立刻红；
 *  ③ 接线诚实：matrixKeys 声明的每个存储键，都要在**该图的渲染器**与**该图的发布端分支**
 *     里真被读取（不是"全仓某处出现过"），且挂载键本身不得被当成存储键。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import type { ConfigField } from "../../types/editor";
import {
  normalizeRowsTable, rowsAppend, rowsEditCell, rowsRemoveAt, matrixColumnLabels, matrixNum, matrixToArr,
  normalizeGridTable, gridAppendCol, gridAppendRow, gridEditCell, gridRemoveCol, serializeGridCells,
  normalizePointsTable, pointsAppendPoint, pointsAppendSeries, serializePoints,
  normalizeDatasetTable, datasetRemoveCol, datasetEditCell, serializeDatasetTable,
} from "../panels/EditorPropertyPanel/fields/MatrixValuesEditor";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../../codegen/components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");
const CHART_DIR = path.resolve(__dirname, "../chart");

beforeAll(() => registerChartComponents());

/** type → 渲染器文件名（与 echart-family-spec 同一抽取口径：注册源码切片） */
function typeRendererMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of fs.readdirSync(CHART_DIR)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
    const starts = [...src.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
    for (let i = 0; i < starts.length; i++) {
      const from = starts[i].index!;
      const to = i + 1 < starts.length ? starts[i + 1].index! : src.length;
      const rm = src.slice(from, to).match(/renderers\/echarts\/(\w+)/);
      if (rm) map[starts[i][1]!] = rm[1]!;
    }
  }
  return map;
}
const RENDERER_OF = typeRendererMap();

/** 发布端分支源码切片（case 起、下一个 echart case 止） */
function branchOf(type: string): string {
  const from = CODEGEN_SRC.indexOf(`case "${type}"`);
  expect(from, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
  const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
  return CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
}

function matrixFieldsOf(type: string): Array<ConfigField & { matrixKeys?: Record<string, string>; matrixSkipEmpty?: boolean }> {
  const def = componentRegistry.get(type);
  expect(def, `${type} 未注册`).toBeTruthy();
  return (def!.configSchema ?? []).filter((f) => String(f.type) === "matrix-values") as never;
}

/** 全 27 图里真的用上了矩阵编辑器的组件（少一个就是有人退回 json 文本框）
 *  ⚠ 必须现算：模块顶层求值早于 beforeAll 的 registerChartComponents()，registry 还是空的。 */
const matrixUsers = () =>
  componentRegistry
    .getAll()
    .map((d) => d.type)
    .filter((t) => t.startsWith("echart-") && matrixFieldsOf(t).length > 0)
    .sort();

/* ══════════════ ① 纯函数行为 ══════════════════ */

describe("①-A rows 形态（箱线 / K 线 / 平行坐标）", () => {
  test("行长度不齐 → 短补 0、长截断；老写法是 JSON 串也读得出来", () => {
    const t = normalizeRowsTable(undefined, JSON.stringify([[1, 2], [3, 4, 5, 6]]), 3);
    expect(t.rows).toEqual([[1, 2, 0], [3, 4, 5]]);
  });
  test("labels 缺失或短于行数 → 补「第N行」，不让用户对着空框猜自己改的哪一行", () => {
    const t = normalizeRowsTable(["A"], [[1], [2], [3]], 1);
    expect(t.labels).toEqual(["A", "第2行", "第3行"]);
  });
  test("新增行预填首行的值（填 0 的箱子/K 线在画布上看不见 —— 2026-10-28 同款教训）", () => {
    const t = rowsAppend({ labels: ["A"], rows: [[10, 20]] }, 2);
    expect(t.rows[1]).toEqual([10, 20]);
    expect(t.labels[1]).toBe("第2行");
    expect(rowsAppend({ labels: [], rows: [] }, 3).rows[0]).toEqual([100, 100, 100]);
  });
  test("单元格写回恒为 number（中间态 \"\" / \"-\" / \"abc\" 归 0，两端不踩 NaN）", () => {
    expect(rowsEditCell({ labels: ["A"], rows: [[1, 2]] }, 0, 1, "-").rows[0]).toEqual([1, 0]);
    expect(matrixNum("abc")).toBe(0);
    expect(matrixNum(12.5)).toBe(12.5);
  });
  test("删行同时删标签，两个键不会错位", () => {
    const t = rowsRemoveAt({ labels: ["A", "B", "C"], rows: [[1], [2], [3]] }, 1);
    expect(t).toEqual({ labels: ["A", "C"], rows: [[1], [3]] });
  });
  test("列头两个来源：写死声明 / 从同级键现取（平行坐标的维度名）", () => {
    expect(matrixColumnLabels([{ name: "Price" }, { name: "" }, {}], 0, "维度")).toEqual(["Price", "维度2", "维度3"]);
    expect(matrixColumnLabels(null, 2, "列")).toEqual(["列1", "列2"]);
  });
});

describe("①-B grid 形态（热力图数值网格）", () => {
  test("稀疏三元组 → 稠密网格；越界下标撑出额外行列并保留（直接丢等于吞用户数据）", () => {
    const t = normalizeGridTable(["a", "b"], ["r1"], [[0, 0, 5], [5, 5, 9]]);
    expect(t.cols).toEqual(["a", "b", "X3", "X4", "X5", "X6"]);
    expect(t.cells[0]![0]).toBe(5);
    expect(t.cells[5]![5]).toBe(9);
    expect(t.cells.length).toBe(6);
    expect(t.cells.every((r) => r.length === 6)).toBe(true);
  });
  test("留空的格子不写入（0 会被色标尺着成最低色 = 凭空多出深色格子）", () => {
    const t = normalizeGridTable(["a", "b"], ["r1", "r2"], [[0, 0, 7]]);
    expect(serializeGridCells(t)).toEqual([[0, 0, 7]]);
    expect(serializeGridCells(t, false).length).toBe(4);
    expect(serializeGridCells(t, false)).toContainEqual([1, 1, 0]);
  });
  test("清空一个格子 = 回到未填，而不是变成 0", () => {
    const t = gridEditCell(normalizeGridTable(["a"], ["r1"], [[0, 0, 3]]), 0, 0, "  ");
    expect(t.cells[0]![0]).toBeNull();
  });
  test("加行 / 加列留空；删列同时删掉该列所有格子", () => {
    const base = normalizeGridTable(["a", "b"], ["r1"], [[0, 0, 1], [1, 0, 2]]);
    expect(serializeGridCells(gridAppendCol(base))).toEqual([[0, 0, 1], [1, 0, 2]]);
    expect(gridAppendRow(base).cells[1]).toEqual([null, null]);
    const cut = gridRemoveCol(base, 0);
    expect(cut.cols).toEqual(["b"]);
    expect(serializeGridCells(cut)).toEqual([[0, 0, 2]]);
  });
});

describe("①-C points 形态（极坐标折线点集）", () => {
  test("一维老写法 [[角度,数值],…] 归一为单系列，不会被当成「两个系列各一个点」", () => {
    const t = normalizePointsTable([[0, 50], [30, 80]], undefined);
    expect(t.series.length).toBe(1);
    expect(t.series[0]!.pts).toEqual([[0, 50], [30, 80]]);
    expect(t.series[0]!.name).toBe("系列1");
  });
  test("多系列点集写回仍是 seriesData: [[[x,y],…],…] + seriesNames: string[]", () => {
    const s = serializePoints(normalizePointsTable([[[0, 50]], [[10, 20]]], ["甲"]));
    expect(s.values).toEqual([[[0, 50]], [[10, 20]]]);
    expect(s.names).toEqual(["甲", "系列2"]);
  });
  test("新增点落在末点 +30°（0° 处再加会和原点重叠，看不出加了什么）；新系列沿用首系列点集", () => {
    const t = pointsAppendPoint(normalizePointsTable([[[0, 50], [30, 80]]], undefined), 0);
    expect(t.series[0]!.pts[2]).toEqual([60, 80]);
    expect(pointsAppendPoint(normalizePointsTable([[]], undefined), 0).series[0]!.pts).toEqual([[0, 50]]);
    expect(pointsAppendSeries(normalizePointsTable([[[0, 50]]], undefined)).series[1]!.pts).toEqual([[0, 50]]);
  });
});

describe("①-D dataset 形态（数据集折线）", () => {
  test("表头本身就是 source 第一行 —— 编辑表头 = 编辑数据，不另立键", () => {
    const t = normalizeDatasetTable([["product", "2015", "2016"], ["A", 1, 2]]);
    expect(t.headers).toEqual(["product", "2015", "2016"]);
    expect(serializeDatasetTable(t)).toEqual([["product", "2015", "2016"], ["A", 1, 2]]);
  });
  test("空表头补「列N」；首列保持文本、其余列强制数值", () => {
    const t = normalizeDatasetTable([["", "2015"], ["B", "12"]]);
    expect(t.headers).toEqual(["列1", "2015"]);
    expect(datasetEditCell(t, 0, 1, "x").rows[0]).toEqual(["B", 0]);
    expect(datasetEditCell(t, 0, 0, "C").rows[0]).toEqual(["C", 12]);
  });
  test("首列与「只剩两列」不给删 —— 删完这张表就没法定位行/列了", () => {
    const two = normalizeDatasetTable([["n", "a"], ["A", 1]]);
    expect(datasetRemoveCol(two, 1).headers).toEqual(["n", "a"]);
    const four = normalizeDatasetTable([["n", "a", "b", "c"], ["A", 1, 2, 3]]);
    expect(datasetRemoveCol(four, 0).headers).toEqual(["n", "a", "b", "c"]);
    expect(datasetRemoveCol(four, 2).headers).toEqual(["n", "a", "c"]);
  });
  test("非数组脏值一律归成空表，不炸面板", () => {
    expect(matrixToArr("{坏掉的 json").length).toBe(0);
    expect(matrixToArr(undefined).length).toBe(0);
  });
});

/* ══════════════ ② 出厂数据过一遍编辑器必须原样回来 ═══════════════ */

const norm = (v: unknown) => JSON.stringify([...new Set((v as unknown[]).map((x) => JSON.stringify(x)))].sort());

describe("② 各图 defaultConfig 经编辑器读写一轮，存储形态无损", () => {
  test("热力图 grid：三元组集合一致（顺序按行优先重排，ECharts 不认顺序）", () => {
    const d = componentRegistry.get("echart-heatmap")!.defaultConfig as Record<string, unknown>;
    const t = normalizeGridTable(d.xAxisData, d.yAxisData, d.data);
    expect(norm(serializeGridCells(t))).toBe(norm(d.data));
    expect(t.cols).toEqual(d.xAxisData);
    expect(t.rowLabels).toEqual(d.yAxisData);
  });
  test("箱线图 rows：categories + 5 列五数概括逐字相同", () => {
    const d = componentRegistry.get("echart-boxplot")!.defaultConfig as Record<string, unknown>;
    const t = normalizeRowsTable(d.categories, d.data, 5);
    expect(t).toEqual({ labels: d.categories, rows: d.data });
  });
  test("K 线图 rows：日期 + 4 列四价逐字相同", () => {
    const d = componentRegistry.get("echart-candlestick")!.defaultConfig as Record<string, unknown>;
    const t = normalizeRowsTable(d.xAxisData, d.data, 4);
    expect(t).toEqual({ labels: d.xAxisData, rows: d.data });
  });
  test("平行坐标 rows：列头取自维度定义，记录矩阵逐字相同", () => {
    const d = componentRegistry.get("echart-parallel")!.defaultConfig as Record<string, unknown>;
    const heads = matrixColumnLabels(d.parallelAxis, 0, "维度");
    expect(heads).toEqual(["Price", "Net Weight", "Amount", "Score"]);
    expect(normalizeRowsTable(undefined, d.data, heads.length).rows).toEqual(d.data);
  });
  test("极坐标折线 points：多系列点集与系列名逐字相同", () => {
    const d = componentRegistry.get("echart-line-polar")!.defaultConfig as Record<string, unknown>;
    expect(serializePoints(normalizePointsTable(d.seriesData, d.seriesNames))).toEqual({
      values: d.seriesData,
      names: d.seriesNames,
    });
  });
  test("数据集折线 dataset：含表头整表逐字相同", () => {
    const d = componentRegistry.get("echart-line-dataset")!.defaultConfig as Record<string, unknown>;
    expect(serializeDatasetTable(normalizeDatasetTable(d.datasetSource))).toEqual(d.datasetSource);
  });
});

/* ════════════ ③ 接线诚实性（声明的存储键两端真读） ════════════ */

/** 各形态必需的键（少一个就是编辑器写不出渲染层认的形态） */
const REQUIRED: Record<string, string[]> = {
  rows: ["values"],
  grid: ["cols", "rowLabels", "cells"],
  points: ["values", "names"],
  dataset: ["values"],
};

describe("③ matrix-values 声明与其两端消费接线", () => {
  test("参与组件不少于 6 个（退回 json 文本框 = 少一个）", () => {
    const users = matrixUsers();
    expect(users.length).toBeGreaterThanOrEqual(6);
    for (const t of ["echart-boxplot", "echart-candlestick", "echart-heatmap", "echart-line-dataset", "echart-line-polar", "echart-parallel"]) {
      expect(users, `${t} 的数据还在裸 JSON`).toContain(t);
    }
  });

  test("matrixKeys 形态合法且必需键齐全；rows 形态不得同时给 cols/cells", () => {
    const problems: string[] = [];
    for (const type of matrixUsers()) {
      for (const f of matrixFieldsOf(type)) {
        const mk = (f.matrixKeys ?? {}) as Record<string, string | undefined>;
        const shape = String(mk.shape);
        if (!REQUIRED[shape]) { problems.push(`${type}.${f.key} 形态「${shape}」未知`); continue; }
        for (const k of REQUIRED[shape]!) if (!mk[k]) problems.push(`${type}.${f.key} 形态 ${shape} 缺 ${k}`);
        if (shape === "rows" && (mk.cols || mk.cells || mk.names)) problems.push(`${type}.${f.key} rows 形态混入了别的形态键`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("声明的每个存储键：该图渲染器 + 该图发布端分支各自真读（不放「全仓某处出现过」的口子）", () => {
    const problems: string[] = [];
    for (const type of matrixUsers()) {
      const rendererName = RENDERER_OF[type];
      expect(rendererName, `${type} 未抽取到渲染器`).toBeTruthy();
      const renderer = fs.readFileSync(path.join(RENDER_DIR, `${rendererName}.tsx`), "utf8");
      const branch = branchOf(type);
      for (const f of matrixFieldsOf(type)) {
        const mk = (f.matrixKeys ?? {}) as Record<string, string | undefined>;
        for (const k of [mk.labels, mk.values, mk.names, mk.cols, mk.rowLabels, mk.cells, mk.columnsFrom]) {
          if (!k) continue;
          if (!renderer.includes(k)) problems.push(`${type}.${f.key} → ${k} 编辑区渲染器没读`);
          if (!branch.includes(`cfg.${k}`)) problems.push(`${type}.${f.key} → ${k} 发布端分支没读`);
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("挂载键只是编辑器的挂载点，不得被当成存储键（写回的是 matrixKeys）", () => {
    const problems: string[] = [];
    for (const type of matrixUsers()) {
      const renderer = fs.readFileSync(path.join(RENDER_DIR, `${RENDERER_OF[type]}.tsx`), "utf8");
      const branch = branchOf(type);
      for (const f of matrixFieldsOf(type)) {
        const k = String(f.key);
        if (renderer.includes(k)) problems.push(`${type}.${k} 出现在渲染器里`);
        if (branch.includes(`cfg.${k}`)) problems.push(`${type}.${k} 出现在发布端分支里`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("数据分组落「数据 / 基础 / Dataset」，整组默认可见（面板白名单锁见 family-spec E 条）", () => {
    const ALLOWED = new Set(["数据", "基础", "Dataset"]);
    const problems: string[] = [];
    for (const type of matrixUsers()) {
      for (const f of matrixFieldsOf(type)) {
        const g = String(f.group ?? "");
        if (!ALLOWED.has(g)) problems.push(`${type}.${f.key} 分组「${g}」`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
