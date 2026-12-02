/**
 * 「数据转换步骤」契约锁（2026-10-30，数据集折线图去 JSON 化收尾 = 图表组最后一箱）
 *
 * 背景：datasetTransform 此前是面板最后一个裸 JSON 框，且两端异形 —— 编辑区把整包 transform
 * 交给 ECharts（系列按原始表头推断），发布端只认 tr[0] 且一配 transform 就退化成单条匿名线。
 * 本轮把 ECharts 6.1 仅有的两档注册 transform（filter/sort，install.js 实测）做成表单整套能力：
 * 两端孪生（编辑区 chartDatasetTransform.ts ↔ codegen 运行时）把可表达步骤预应用到二维表，
 * 再走本来就同构的系列推断；表达不了的条目整包退回旧透传。本锁钉六条：
 *
 *  A. 面板诚实性：字段从 json 换成结构化编辑器类型、组名落 Dataset；编辑器档位表与消费端算子表同源。
 *  B. 语义本体：TS 函数的 filter/sort 行为逐档锁（eq 跨型数值相等 / 序比较非数值 rval 零命中 /
 *     正则非法零命中 / 稳定排序 / incomparable 沉底 / 解析不了的列 = 空操作 / 不改入参）。
 *  C. 两端同构：同一批 transform fixture 分别喂 TS 与「从发布端源码真取出来跑」的 ES5 孪生，
 *     classify 与 apply 结果逐字段相等（不是比源码字符串）。
 *  D. 真管线：同一 cfg 喂编辑区 builder 与发布端完整 runtime（vm + stub），
 *     「变换后的表」与「系列集（条数/名字/encode）」逐字段相等 —— 旧异形（发布单条匿名线）必须不复现。
 *  E. 缺省与透传档 = 原行为：无键/空数组 → 表原样、transform 不写；含进阶条目 → 编辑区整包透传、
 *     发布端维持 tr[0] 旧路径（老实例零变化的回归门）。
 *  F. 面板编辑器纯函数：行模型 ↔ ECharts 原生形态往返无损（历史 JSON 不许被编辑器改写/吃掉）。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import {
  classifyDatasetTransforms, applyDatasetSteps, splitDatasetSource,
  DATASET_FILTER_OP_PRESETS, DATASET_FILTER_OP_KEYS,
} from "../../editor/renderers/echarts/chartDatasetTransform";
import { convertPropsToConfig, applyDatasetAxisCfg } from "../../editor/renderers/echarts/LineChartRenderer";
import { buildLineChartOption } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import {
  rowsFromValue, serializeRows, dimensionOptions, encodeDimension, decodeDimension,
} from "../../editor/panels/EditorPropertyPanel/fields/DatasetTransformEditor";
import { echartsCodegen } from "../components/echarts";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");

beforeAll(() => registerChartComponents());

const TYPE = "echart-line-dataset";
const schemaOf = () => componentRegistry.get(TYPE)!.configSchema ?? [];

const SRC: (string | number)[][] = [
  ["product", "2015", "2016", "2017"],
  ["Matcha Latte", 43.3, 85.8, 93.7],
  ["Milk Tea", 83.1, 73.4, 55.1],
  ["Cheese Cocoa", 86.4, 65.2, 82.5],
];

/* ═════════ 发布端 ES5 孪生：从 codegen 源码真取真跑（不是测试自己重抄） ═════════ */

const twins = (() => {
  const a = CODEGEN_SRC.indexOf("function numericToNumberC(v)");
  const b = CODEGEN_SRC.indexOf("function mergeChartData(data)", a);
  expect(a, "发布端 numericToNumberC 孪生未内联进运行时").toBeGreaterThan(-1);
  expect(b, "发布端孪生区段尾部未找到 mergeChartData").toBeGreaterThan(a);
  const body = CODEGEN_SRC.slice(a, b);
  // eslint-disable-next-line no-new-func
  const mk = new Function(`${body};
    return { classifyTransformsC: classifyTransformsC, applyStepsC: applyStepsC };`) as () => {
    classifyTransformsC: (tr: unknown[]) => { pre: boolean; steps: unknown[] };
    applyStepsC: (src: unknown[], steps: unknown[]) => unknown[];
  };
  return mk();
})();

/* ═════════ A. 面板诚实性 ═════════ */

describe("A. 面板诚实性：最后一箱真的不再是 JSON", () => {
  test("datasetTransform 字段 = 结构化步骤编辑器类型，且落 Dataset 组", () => {
    const f = schemaOf().find((x) => String(x.key) === "datasetTransform")!;
    expect(f, "datasetTransform 字段不见了").toBeTruthy();
    expect(String(f.type), "还在用裸 JSON 框？").toBe("dataset-transform");
    expect(String(f.group)).toBe("Dataset");
  });
  test("编辑器档位表 = 存储符号表的键集（面板能给的下拉不许超出消费端认识的操作符）", () => {
    const presetOps = DATASET_FILTER_OP_PRESETS.map((o) => String(o.value));
    const storedKeys = Object.keys(DATASET_FILTER_OP_KEYS);
    expect([...presetOps].sort()).toEqual([...storedKeys].sort());
  });
  test("每个存储符号都是 ECharts parseRelationalOption 认识的算子键（别名表镜像锁的可达性前提）", () => {
    // ECharts 6.1 算子别名：value/=/!=/<>/</<=/>/>= → eq/ne/lt/lte/gt/gte；reg → RegExpEvaluator
    const EC_OK = new Set(["value", "=", "!=", "<>", "<", "<=", ">", ">=", "reg"]);
    for (const k of Object.values(DATASET_FILTER_OP_KEYS)) {
      expect(EC_OK.has(String(k)), `存储键 ${k} 不是 ECharts 认识的操作符`).toBe(true);
    }
  });
});

/* ═════════ B. 消费端语义本体（逐档行为） ═════════ */

describe("B. 语义本体：filter/sort 逐档真实行为（镜像 ECharts 比较规则）", () => {
  const run = (tr: unknown, src: (string | number)[][] = SRC) => {
    const cls = classifyDatasetTransforms(tr);
    expect(cls.passthrough, `这批步骤应全部可表单表达：${JSON.stringify(tr)}`).toBe(false);
    return JSON.parse(JSON.stringify(applyDatasetSteps(src, cls.steps)));
  };

  test("eq（按表头名）：等于只留命中行，表头不动", () => {
    expect(run([{ type: "filter", config: { dimension: "product", value: "Milk Tea" } }])).toEqual([
      ["product", "2015", "2016", "2017"],
      ["Milk Tea", 83.1, 73.4, 55.1],
    ]);
  });
  test("eq 跨型数值相等：表里是 86.4（number），条件写 \"86.4\"（串）也命中（FilterEqualityComparator 同判据）", () => {
    const out = run([{ type: "filter", config: { dimension: "2015", value: "86.4" } }]);
    expect((out as unknown[][]).length).toBe(2);
  });
  test("ne（<> 存储）：不等于是反向筛", () => {
    const out = run([{ type: "filter", config: { dimension: "product", "<>": "Milk Tea" } }]) as unknown[][];
    expect(out.length).toBe(3);
    expect(out.some((r) => r[0] === "Milk Tea")).toBe(false);
  });
  test("gt 数值右值：只留更大的行（73.4 与 85.8 都大于 70）", () => {
    const out = run([{ type: "filter", config: { dimension: "2016", ">": 70 } }]) as unknown[][];
    expect(out.map((r) => r[0])).toEqual(["product", "Matcha Latte", "Milk Tea"]);
  });
  test("gt 右值不是数 → 一行都不留（旧版这里 ECharts 直接 throw 崩图；我们选择诚实空表）", () => {
    const out = run([{ type: "filter", config: { dimension: "2016", ">": "很高" } }]) as unknown[][];
    expect(out.length).toBe(1);
    expect(out[0]![0]).toBe("product");
  });
  test("reg：按正则筛；非法正则 = 零命中而不是崩页", () => {
    expect((run([{ type: "filter", config: { dimension: "product", reg: "^M" } }]) as unknown[][]).length).toBe(3);
    expect((run([{ type: "filter", config: { dimension: "product", reg: "(" } }]) as unknown[][]).length).toBe(1);
  });
  test("sort：升序按数值序；两行同值稳定（原相对顺序保持）", () => {
    const src: (string | number)[][] = [["n", "v"], ["a", 5], ["b", 5], ["c", 1]];
    const out = run([{ type: "sort", config: { dimension: "v", order: "asc" } }], src) as unknown[][];
    expect(out.map((r) => r[0])).toEqual(["n", "c", "a", "b"]);
  });
  test("sort：非数值（不可比）升序/降序都沉底（SortOrderComparator incomparable 同判据）", () => {
    const src: (string | number)[][] = [["n", "v"], ["a", "N/A"], ["b", 3], ["c", 9]];
    const asc = run([{ type: "sort", config: { dimension: "v", order: "asc" } }], src) as unknown[][];
    const desc = run([{ type: "sort", config: { dimension: "v", order: "desc" } }], src) as unknown[][];
    expect(asc.map((r) => r[0])).toEqual(["n", "b", "c", "a"]);
    expect(desc.map((r) => r[0])).toEqual(["n", "c", "b", "a"]);
  });
  test("sort：双非数值字符串按字符串序（ECharts 把同标签凑一起的既为）", () => {
    const src: (string | number)[][] = [["n", "tag"], ["x", "beta"], ["y", "alpha"]];
    const out = run([{ type: "sort", config: { dimension: "tag", order: "asc" } }], src) as unknown[][];
    expect(out.map((r) => r[0])).toEqual(["n", "y", "x"]);
  });
  test("无表头二维表：按下标排序/过滤（dim=0 第一列）", () => {
    const src: (string | number)[][] = [[3], [1], [2]];
    const out = run([{ type: "sort", config: { dimension: 0, order: "asc" } }], src) as unknown[][];
    expect(out).toEqual([[1], [2], [3]]);
  });
  test("列名对不上 → 整步空操作（与其清屏，不如保持原表）", () => {
    const out = run([{ type: "filter", config: { dimension: "不存在", value: "x" } }]) as unknown[][];
    expect(out.length).toBe(SRC.length);
  });
  test("零步骤 = 原引用返回；非数组入参原样返回；入参不被就地改", () => {
    const srcCopy = JSON.stringify(SRC);
    const cls = classifyDatasetTransforms([{ type: "sort", config: { dimension: "2015", order: "asc" } }]);
    applyDatasetSteps(SRC, cls.steps);
    expect(JSON.stringify(SRC)).toBe(srcCopy);
    expect(applyDatasetSteps(SRC, [])).toBe(SRC);
    expect(applyDatasetSteps("不是数组", cls.steps)).toBe("不是数组");
  });

  test("classify：表达不了的一律透传（组合/parser/多操作符/未知档/坏串）", () => {
    const PASS: unknown[] = [
      [{ type: "filter", config: { dimension: "a", or: [{ value: 1 }] } }],
      [{ type: "filter", config: { dimension: "a", value: 1, parser: "number" } }],
      [{ type: "filter", config: { dimension: "a", value: 1, "<": 5 } }],
      [{ type: "filter", config: { dimension: "a" } }],
      [{ type: "lookup", config: { dimension: "a" } }],
      [{ type: "sort", config: [{ dimension: "a", order: "asc" }, { dimension: "b", order: "asc" }] }],
      [{ type: "sort", config: { dimension: "a", order: "up" } }],
      ["{坏掉的 JSON 串"],
      "也不是数组",
    ];
    for (const p of PASS) expect(classifyDatasetTransforms(p).passthrough, JSON.stringify(p)).toBe(true);
    // echarts: 前缀（文档里的官方写法）也算表单可表达
    expect(classifyDatasetTransforms([{ type: "echarts:filter", config: { dimension: "a", value: 1 } }]).passthrough).toBe(false);
  });
});

/* ═════════ C. 两端同构：同 fixture 喂 TS 与发布端真孪生 ═════════ */

describe("C. 两端同构：classify 与 apply 真跑比对（孪生从发布端源码取出）", () => {
  const FIXTURES: Array<[string, unknown]> = [
    ["无键", undefined],
    ["空数组", []],
    ["eq 表头名", [{ type: "filter", config: { dimension: "product", value: "Milk Tea" } }]],
    ["ne <>", [{ type: "filter", config: { dimension: "product", "<>": "Milk Tea" } }]],
    ["= 号写法", [{ type: "filter", config: { dimension: "2015", "=": 83.1 } }]],
    ["!= 写法", [{ type: "filter", config: { dimension: "2015", "!=": 83.1 } }]],
    ["gte", [{ type: "filter", config: { dimension: "2016", ">=": 70 } }]],
    ["lt", [{ type: "filter", config: { dimension: "2016", "<": 70 } }]],
    ["lte 字符串数值", [{ type: "filter", config: { dimension: "2016", "<=": "70" } }]],
    ["reg", [{ type: "filter", config: { dimension: "product", reg: "^M" } }]],
    ["echarts: 前缀", [{ type: "echarts:sort", config: { dimension: "2015", order: "desc" } }]],
    ["下标维度", [{ type: "sort", config: { dimension: 2, order: "asc" } }]],
    ["过滤+排序两步", [
      { type: "filter", config: { dimension: "product", "<>": "Milk Tea" } },
      { type: "sort", config: { dimension: "2016", order: "asc" } },
    ]],
    ["JSON 字符串存值", JSON.stringify([{ type: "sort", config: { dimension: "2015", order: "asc" } }])],
    ["组合条件 → 双端同判透传", [{ type: "filter", config: { dimension: "a", and: [{ value: 1 }] } }]],
    ["未知档 → 双端同判透传", [{ type: "join", config: {} }]],
    ["sort 数组 config → 透传", [{ type: "sort", config: [{ dimension: "a", order: "asc" }] }]],
  ];
  for (const [name, tr] of FIXTURES) {
    test(`${name}：TS 与 ES5 孪生 classify/apply 逐字段一致`, () => {
      const ts = classifyDatasetTransforms(tr);
      // 发布端分支的入口永远先过 toArr（数组 / JSON 串→数组 / 其它→[]），孪生侧同口径喂
      const asArr: unknown[] = Array.isArray(tr) ? tr
        : ((): unknown[] => { try { const p = typeof tr === "string" ? JSON.parse(tr) : tr; return Array.isArray(p) ? p : []; } catch { return []; } })();
      const cc = twins.classifyTransformsC(asArr);
      expect(cc.pre, `${name} 透传判定分裂`).toBe(!ts.passthrough);
      if (!ts.passthrough) {
        expect(JSON.parse(JSON.stringify(cc.steps)), `${name} 步骤装配分裂`).toEqual(JSON.parse(JSON.stringify(ts.steps)));
        const appliedTs = JSON.stringify(applyDatasetSteps(SRC, ts.steps));
        const appliedC = JSON.stringify(twins.applyStepsC(JSON.parse(JSON.stringify(SRC)), cc.steps as never));
        expect(appliedC, `${name} 应用结果分裂`).toBe(appliedTs);
      }
    });
  }
});

/* ═════════ D/E. 真管线：编辑区 builder ↔ 发布端 runtime ═════════ */

function publishedOption(config: Record<string, unknown>): Record<string, any> {
  const comp: SceneComponent = {
    id: "c1", type: TYPE, name: "数据集折线",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  const ctx = {
    view: { id: "v1", name: "D", components: [comp], layers: [] },
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [{ id: "v1", name: "D", components: [comp], layers: [] }] },
    preview: true,
    componentMap: new Map([[comp.id, comp]]),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
  echartsCodegen(comp, ctx);
  const captured: Record<string, unknown>[] = [];
  const container: Record<string, unknown> = {
    innerHTML: "", style: {},
    getBoundingClientRect: () => ({ width: 400, height: 300 }),
    appendChild() {}, querySelector: () => ({ innerHTML: "", textContent: "", style: {} }),
  };
  const stub = {
    registerTheme() {}, registerMap() {}, getMap: () => ({}),
    init: () => ({ setOption: (o: Record<string, unknown>) => captured.push(o), resize() {} }),
  };
  const sandbox: Record<string, unknown> = {
    echarts: stub,
    document: {
      readyState: "complete",
      getElementById: () => container,
      createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }),
      addEventListener() {}, head: { appendChild() {} },
    },
    window: { echarts: stub, addEventListener() {}, devicePixelRatio: 1, __wcMapLoaded: { china: 1 } },
    setTimeout: (fn: () => void) => fn(), setInterval: () => 0,
    fetch: () => new Promise(() => {}), console,
  };
  vm.runInContext(ctx.pageScripts.join("\n"), vm.createContext(sandbox));
  expect(captured.length, "发布端 runtime 未产出 option").toBeGreaterThan(0);
  return captured[captured.length - 1] as Record<string, any>;
}

function editorOption(config: Record<string, unknown>): Record<string, any> {
  return buildLineChartOption(convertPropsToConfig(config), true, 1) as Record<string, any>;
}

const seriesShape = (opt: Record<string, any>) =>
  (opt.series as Record<string, any>[]).map((s) => ({ name: s.name ?? null, type: s.type, encode: JSON.stringify(s.encode ?? null) }));

describe("D. 真管线两端同形：变换后的表 + 系列集逐字段一致", () => {
  const CASES: Array<[string, Record<string, unknown>]> = [
    ["无 transform（缺省 = 原行为）", { datasetSource: SRC }],
    ["空数组", { datasetSource: SRC, datasetTransform: [] }],
    ["单步过滤", { datasetSource: SRC, datasetTransform: [{ type: "filter", config: { dimension: "product", "<>": "Milk Tea" } }] }],
    ["过滤+排序", {
      datasetSource: SRC,
      datasetTransform: [
        { type: "filter", config: { dimension: "2016", ">=": 60 } },
        { type: "sort", config: { dimension: "2016", order: "desc" } },
      ],
    }],
    ["JSON 串写法", { datasetSource: SRC, datasetTransform: JSON.stringify([{ type: "sort", config: { dimension: "2015", order: "asc" } }]) }],
    ["全滤光（一行不剩）：两端同走兜底系列", { datasetSource: SRC, datasetTransform: [{ type: "filter", config: { dimension: "product", value: "不存在的商品" } }] }],
    ["空表：两端同走兜底系列", { datasetSource: [], datasetTransform: [{ type: "sort", config: { dimension: 0, order: "asc" } }] }],
  ];
  for (const [name, cfg] of CASES) {
    test(`${name}：发布端表数据与系列集 = 编辑区`, () => {
      const eo = editorOption(cfg);
      const po = publishedOption(cfg);
      const edSrc = eo.dataset.source;
      const pubSrc = po.dataset.source;
      expect(JSON.stringify(pubSrc), `${name} 两端变换后的表不一致`).toBe(JSON.stringify(edSrc));
      expect(seriesShape(po), `${name} 两端系列集不一致`).toEqual(seriesShape(eo));
      // 2026-10-30 像素比对补案：发布端与编辑区同写「单对象」dataset（旧为一张单元素数组，
      // ECharts 语义相同，但逐字段比对会把形态差当成真漂移掩盖）
      expect(Array.isArray(po.dataset), `${name} 不该再挂第二张变换 dataset`).toBe(false);
    });
  }
});

describe("E. 缺省与透传 = 旧行为回归门", () => {
  test("缺省：编辑区 dataset 不写 transform 键、表原引用；发布端只有一张 dataset", () => {
    const eo = editorOption({ datasetSource: SRC });
    expect(eo.dataset.transform).toBeUndefined();
    expect(eo.dataset.source).toBe(SRC);
    const po = publishedOption({ datasetSource: SRC });
    expect(Array.isArray(po.dataset)).toBe(false); // 2026-10-30 与编辑区同写单对象
    expect(po.dataset.source).toEqual(SRC);
  });
  test("透传档：编辑区整包原样交给 ECharts（连引用都不换），发布端维持旧 tr[0] 路径", () => {
    const exotic = [{ type: "filter", config: { dimension: "product", or: [{ value: "Milk Tea" }] } }];
    const eo = editorOption({ datasetSource: SRC, datasetTransform: exotic });
    expect(eo.dataset.transform).toBe(exotic);
    expect(eo.dataset.source).toBe(SRC);
    const po = publishedOption({ datasetSource: SRC, datasetTransform: exotic });
    expect(po.dataset.length).toBe(2);
    expect(JSON.stringify(po.dataset[1].transform)).toBe(JSON.stringify(exotic[0]));
    expect(po.series.length).toBe(1);
    expect(po.series[0].datasetIndex).toBe(1);
  });
  test("非数组单对象（旧版既有边界）：发布端维持「当没写过」的旧行为，编辑区维持旧透传", () => {
    const single = { type: "filter", config: { dimension: "product", value: "Milk Tea" } };
    const po = publishedOption({ datasetSource: SRC, datasetTransform: single as never });
    expect(Array.isArray(po.dataset)).toBe(false); // 旧判据 toArr(对象)=[] → 缺省形态（2026-10-30 起为单对象）
    expect(po.dataset.source).toEqual(SRC);
    const eo = editorOption({ datasetSource: SRC, datasetTransform: single as never });
    expect(eo.dataset.transform).toBe(single);
  });
});

/* ═════════ F. 面板编辑器纯函数：行模型 ↔ 原生形态往返 ═════════ */

describe("F. 面板编辑器：往返无损、透传不吃、写回是 ECharts 原生形态", () => {
  test("eq 步骤序列化 = {type:\"filter\",config:{dimension,value}}（与手写 JSON 互通）", () => {
    const items = serializeRows(rowsFromValue([{ type: "filter", config: { dimension: "product", value: "Milk Tea" } }]).rows);
    expect(JSON.stringify(items)).toBe(JSON.stringify([{ type: "filter", config: { dimension: "product", value: "Milk Tea" } }]));
  });
  test("序比较步骤：右值按数落库；非数右值保持原样交给消费端的「零命中」规则", () => {
    const items = serializeRows([{ step: { kind: "filter", dimension: "2015", op: "gt", valueText: "50" } }]) as never as Array<{ config: Record<string, unknown> }>;
    expect(items[0]!.config[">"] ).toBe(50);
    const items2 = serializeRows([{ step: { kind: "filter", dimension: "2015", op: "gt", valueText: "" } }]) as never as Array<{ config: Record<string, unknown> }>;
    // 中间态空串 → NaN 落库，JSON 化后成 null；消费端按「非数值右值 = 零命中」处理，两端一致
    const rawGt = items2[0]!.config[">"];
    expect(rawGt === null || Number.isNaN(rawGt)).toBe(true);
  });
  test("含进阶条目的历史 JSON：往返一轮，条目一个不少、一字不改", () => {
    const legacy = [
      { type: "filter", config: { dimension: "product", value: "Milk Tea" } },
      { type: "filter", config: { dimension: "a", or: [{ value: 1 }] } },
      { type: "lookup", outline: { a: 1 } },
    ];
    const back = serializeRows(rowsFromValue(JSON.stringify(legacy)).rows);
    expect(JSON.stringify(back)).toBe(JSON.stringify(legacy));
  });
  test("坏 JSON 串：不清空（进透传位），删掉才可重新用表单配", () => {
    const { rows, unparseable } = rowsFromValue("{坏");
    expect(unparseable).toBe(true);
    expect(rows.length).toBe(1);
    expect(rows[0]!.step).toBeNull();
  });
  test("清空所有步骤 → 写回 undefined（cfg 干脆没这个键 = 出厂形态）", () => {
    expect(serializeRows([])).toBeUndefined();
  });
  test("列选项：有表头给列名、没表头给下标、空表给空（编辑器不许凭空造列）", () => {
    expect(dimensionOptions(SRC).map((o) => o.dimension)).toEqual(["product", "2015", "2016", "2017"]);
    expect(dimensionOptions([[3], [1]]).map((o) => o.dimension)).toEqual([0]);
    expect(dimensionOptions(undefined)).toEqual([]);
    expect(dimensionOptions(JSON.stringify(SRC)).map((o) => o.dimension)).toEqual(["product", "2015", "2016", "2017"]);
  });
  test("维度编码往返：名字/下标/暂时对不上的名字都不丢", () => {
    const opts = dimensionOptions(SRC);
    expect(decodeDimension(encodeDimension("2016", opts)!, opts)).toBe("2016");
    // 有表头时历史下标写法原样往返（面板显示「按序号」幽灵项，不强行改名改语义）
    expect(decodeDimension(encodeDimension(2, opts)!, opts)).toBe(2);
    const ghost = encodeDimension("已被删掉的列", opts);
    expect(decodeDimension(ghost, opts)).toBe("已被删掉的列");
  });
});

/* ═════════ G. 接线与防漂移源码锁 ═════════ */

describe("G. 接线与防漂移", () => {
  const builderSrc = fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/LineChartConfigBuilder.ts"), "utf8");
  test("编辑区 builder 真调孪生对（而不是又抄一份判据）", () => {
    expect(builderSrc).toContain("classifyDatasetTransforms(");
    expect(builderSrc).toContain("applyDatasetSteps(");
    expect(builderSrc).toContain("dsCls.passthrough ? data.datasetTransform : undefined");
  });
  test("发布端 dataset 分支真调 classifyTransformsC/applyStepsC，且透传档仍走旧 t0", () => {
    const from = CODEGEN_SRC.indexOf('case "echart-line-dataset"');
    const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
    const branch = CODEGEN_SRC.slice(from, next);
    expect(branch).toContain("classifyTransformsC(tr)");
    expect(branch).toContain("applyStepsC(src0, dsCls.steps)");
    expect(branch).toContain("dsCls.pre ? null : (tr.length ? toObj(tr[0]) : null)");
  });
  test("表头判据只有一个真源：编辑区导出函数被面板编辑器引用（grep 判据）", () => {
    const edSrc = fs.readFileSync(path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/DatasetTransformEditor.tsx"), "utf8");
    expect(edSrc).toContain("splitDatasetSource");
    expect(typeof splitDatasetSource).toBe("function");
  });
  test("dataset 轴管线（applyDatasetAxisCfg）没被本轮改动带偏：坐标系十项在预应用后的表上照常生效", () => {
    const opt = editorOption({ datasetSource: SRC, showXAxis: false, axisLabelRotate: 30, datasetTransform: [{ type: "sort", config: { dimension: "2015", order: "asc" } }] });
    applyDatasetAxisCfg({ datasetSource: SRC, showXAxis: false, axisLabelRotate: 30 }, opt);
    expect(opt.xAxis.show).toBe(false);
    expect(opt.xAxis.axisLabel.rotate).toBe(30);
  });
});
