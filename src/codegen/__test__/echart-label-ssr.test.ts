/**
 * ECharts 6.1「标签」语义常驻实测锁（SSR(SVG) 真渲染，2026-10-30）
 *
 * 为什么必须有这一份：图表家族的「数值标签 / 标签内容」两端都只写模板字符串（`{b}` `{c}` `{@[n]}`），
 * 而这些模板的真实输出**只有渲染出来才知道**。此前每轮改动都靠临时脚本 .tmp/ssr-probe*.cjs 手测，
 * 测完就扔 —— 源码注释里写的「见 echart-label-ssr.test.ts 常驻实测锁」长期并不存在，等于把
 * 「散点 {b} 到底打什么」「箱线图能不能出标签」这类判据留在口头。本文件把它变成常驻锁：
 * 换 ECharts 版本、改模板表、给不该接标签的图接标签，都会在这里变红。
 *
 * 判据方法：label 文本 = 「打开标签的 SVG 文本集」减掉「label.show:false 基线文本集」（多集差），
 * 轴文字与类目文字自动抵消，剩下的就是这个 series 的标签本体 —— 不靠猜、也不写死轴文本。
 * 自检条（SANITY）先证明探针在 ECharts 支持标签的形态上确实测得到文字，否则后面的「空」毫无意义。
 */
import { describe, test, expect } from "vitest";
import * as echarts from "echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { LABEL_CONTENT_TEMPLATES } from "../../editor/renderers/echarts/chartLabelConfig";

registerChartComponents();

type Opt = Record<string, unknown>;
type Series = Record<string, unknown>;

/** 该 option 渲染出来的全部 SVG 文本 */
function svgTexts(option: Opt): string[] {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 480, height: 340 });
  try {
    chart.setOption({ animation: false, ...option } as never);
    const svg = String(chart.renderToSVGString());
    return [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
  } finally {
    chart.dispose();
  }
}

/** 换 series.label 后渲染 */
function withLabel(base: Opt, label: Series): string[] {
  const opt = JSON.parse(JSON.stringify(base)) as Opt;
  opt.series = (opt.series as Series[]).map((s) => ({ ...s, label }));
  return svgTexts(opt);
}

/** 标签本体 = 开标签的文本 − 关标签的文本（多集差，轴/类目文字抵消） */
function labelOf(base: Opt, label: Series): string[] {
  const rest = withLabel(base, { show: false });
  const out: string[] = [];
  for (const t of withLabel(base, { show: true, ...label })) {
    const i = rest.indexOf(t);
    if (i >= 0) rest.splice(i, 1);
    else out.push(t);
  }
  return out;
}

const geo = {
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: { name: "北京" }, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } }],
} as never;
echarts.registerMap("wc-ssr-map", geo);

/** 各图真实数据形态（与各组件出厂数据结构同形） */
const SHAPES: Record<string, Opt> = {
  bar: { xAxis: { type: "category", data: ["a", "b"] }, yAxis: {}, series: [{ type: "bar", data: [3, 5] }] },
  scatter: { xAxis: { type: "value" }, yAxis: {}, series: [{ type: "scatter", data: [[10, 200], [30, 420]] }] },
  effectScatter: { xAxis: { type: "value" }, yAxis: {}, series: [{ type: "effectScatter", data: [{ name: "北京", value: [10, 200] }] }] },
  polarLine: { polar: {}, angleAxis: { type: "value", min: 0, max: 360 }, radiusAxis: {}, series: [{ type: "line", coordinateSystem: "polar", data: [[0, 50], [90, 90]] }] },
  datasetLine: {
    xAxis: { type: "category" }, yAxis: {},
    dataset: { source: [["product", "2015", "2016"], ["A", 43.3, 85.8], ["B", 83.1, 73.4]] },
    series: [{ type: "line", seriesLayoutBy: "column", encode: { x: 0, y: 2 } }],
  },
  themeRiver: { singleAxis: { type: "time" }, series: [{ type: "themeRiver", data: [["2010-01-12", 5, "A"], ["2010-01-13", 10, "A"], ["2010-01-12", 8, "B"]] }] },
  map: { series: [{ type: "map", map: "wc-ssr-map", data: [{ name: "北京", value: 120 }] }] },
  radar: { radar: { indicator: [{ name: "销量", max: 100 }, { name: "售后", max: 100 }] }, series: [{ type: "radar", data: [{ name: "甲", value: [80, 60] }] }] },
  graph: { series: [{ type: "graph", layout: "none", data: [{ name: "A", x: 100, y: 100 }, { name: "B", x: 300, y: 200 }], links: [{ source: "A", target: "B" }] }] },
  sankey: { series: [{ type: "sankey", data: [{ name: "A" }, { name: "B" }], links: [{ source: "A", target: "B", value: 3 }] }] },
  tree: { series: [{ type: "tree", data: [{ name: "root", children: [{ name: "a" }] }] }] },
  sunburst: { series: [{ type: "sunburst", data: [{ name: "root", children: [{ name: "a", value: 3 }] }] }] },
  treemap: { series: [{ type: "treemap", data: [{ name: "a", value: 3 }, { name: "b", value: 5 }] }] },
  funnel: { series: [{ type: "funnel", data: [{ name: "曝光", value: 90 }, { name: "成交", value: 30 }] }] },
  heatmap: { xAxis: { type: "category", data: ["a"] }, yAxis: { type: "category", data: ["x"] }, visualMap: { show: false, min: 0, max: 9 }, series: [{ type: "heatmap", data: [[0, 0, 5]] }] },
  boxplot: { xAxis: { type: "category", data: ["A"] }, yAxis: {}, series: [{ type: "boxplot", data: [[655, 850, 940, 980, 1070]] }] },
  candlestick: { xAxis: { type: "category", data: ["06-01"] }, yAxis: { scale: true }, series: [{ type: "candlestick", data: [[20, 34, 10, 38]] }] },
  parallel: { parallelAxis: [{ dim: 0, name: "A" }, { dim: 1, name: "B" }], series: [{ type: "parallel", data: [[1, 2]] }] },
};

describe("0. 探针自检（证明测不到文字 ≠ 探针坏了）", () => {
  test("ECharts 支持标签的形态上，标签文本确实被本文件测得到", () => {
    expect(labelOf(SHAPES.bar!, {})).toEqual(["3", "5"]);
  });
});

describe("A. 模板档位语义：内容档打出来的必须是用户以为的那个值", () => {
  /** 档位值 → [图形, 模板, 实测文本]（模板取两端共用表，锁的就是线上真正写进去的那一份） */
  const CASES: Array<[string, keyof typeof SHAPES, string, string[]]> = [
    // 散点：数据项 [x,y]
    ["dim0", "scatter", "dim0", ["10", "30"]],
    ["dim1", "scatter", "dim1", ["200", "420"]],
    // 涟漪散点：{name,value:[x,y]}
    ["name", "effectScatter", "name", ["北京"]],
    ["dim1", "effectScatter", "dim1", ["200"]],
    // 极坐标折线：[角度, 数值]
    ["dim0", "polarLine", "dim0", ["0", "90"]],
    ["dim1", "polarLine", "dim1", ["50", "90"]],
    // 数据集折线：dimY 按本系列 encode.y 取列（这里 y=2 → 2016 那一列）
    ["dimY", "datasetLine", "dimY", ["85.8", "73.4"]],
    ["name", "datasetLine", "name", ["A", "B"]],
    // 地图：区域名 / 区域数值 / 名+值
    ["name", "map", "name", ["北京"]],
    ["value", "map", "value", ["120"]],
    ["name_value", "map", "name_value", ["北京: 120"]],
    // 主题河流：标签按主题排布，`{b}` 是主题名（数值档见下面「拿不到数值」条）
    ["name", "themeRiver", "name", ["A", "B"]],
  ];
  for (const [tier, shape, tplKey, want] of CASES) {
    test(`${tier} → ${shape}：实测输出 ${JSON.stringify(want)}`, () => {
      const tpl = LABEL_CONTENT_TEMPLATES[tplKey];
      expect(tpl, `共用模板表没有档位 ${tplKey}`).toBeTruthy();
      // dimY 是「按系列 encode.y 解析」的动态模板，实测按本例 encode.y=2 写死等价模板
      const formatter = tplKey === "dimY" ? "{@[2]}" : tpl;
      expect(labelOf(SHAPES[shape]!, { formatter: formatter! }), `档位 ${tier} 在 ${shape} 上的输出变了`).toEqual(want);
    });
  }

  test("散点是纯坐标数据：{b} 什么都打不出来 → 面板不给它「名称」档是对的", () => {
    expect(labelOf(SHAPES.scatter!, { formatter: "{b}" })).toEqual([]);
  });

  test("主题河流只能标主题名：数值模板打出来的仍是主题名 → 不给「数值」档是对的", () => {
    // 数据项本来是 [时间, 值, 主题名] 三元组，直觉上 {@[1]} 该打值；实测标签由 ECharts 按主题
    // 聚合排布，任何维度模板都落回主题名。给它一档「数值」= 选了没反应的假控件。
    expect(labelOf(SHAPES.themeRiver!, { formatter: "{@[1]}" })).toEqual(["A", "B"]);
    expect(labelOf(SHAPES.themeRiver!, { formatter: "{c}" })).toEqual(["A", "B"]);
  });
});

describe("B. 第一档 = 出厂画面（用户只拨开关，不许看到意外内容）", () => {
  const FIRST_TIER: Array<[keyof typeof SHAPES, string, string[]]> = [
    ["scatter", "dim1", ["200", "420"]],
    ["polarLine", "dim1", ["50", "90"]],
    ["map", "name", ["北京"]],
    ["themeRiver", "name", ["A", "B"]],
    ["datasetLine", "dimY", ["85.8", "73.4"]],
  ];
  for (const [shape, firstTier, want] of FIRST_TIER) {
    test(`${shape}：裸开标签与「第一档 ${firstTier}」同画面`, () => {
      const bare = labelOf(SHAPES[shape]!, {});
      const tpl = LABEL_CONTENT_TEMPLATES[firstTier]!;
      const formatter = firstTier === "dimY" ? "{@[2]}" : tpl;
      expect(labelOf(SHAPES[shape]!, { formatter }), `${shape} 第一档与裸开标签不同画面 = 开关一拨画面就跳`).toEqual(bare);
      expect(bare, `${shape} 裸开标签的输出与预期不符（面板文案要跟着改）`).toEqual(want);
    });
  }
  test("涟漪散点出厂由两端显式写 {b}（ECharts 裸开会打数值 → 回落必须落到名称档）", () => {
    expect(labelOf(SHAPES.effectScatter!, {})).toEqual(["200"]);
    expect(labelOf(SHAPES.effectScatter!, { formatter: LABEL_CONTENT_TEMPLATES.name })).toEqual(["北京"]);
  });
});

describe("C. ECharts 不支持标签的形态：面板一个标签控件都不许给", () => {
  /** 实测（含写死字面量 formatter）都画不出任何文字 —— 接面板就是「开关拨了画面不动」的假控件 */
  const NO_LABEL = ["boxplot", "candlestick", "parallel"] as const;
  for (const shape of NO_LABEL) {
    test(`${shape}：show + 字面量 formatter 仍无标签文本`, () => {
      expect(labelOf(SHAPES[shape]!, { formatter: "WC-LABEL-PROBE" }),
        `${shape} 竟然画出标签了 → 本锁与「面板不给标签控件」的判定都要重新评估`).toEqual([]);
    });
  }

  test("对应组件（箱线 / K 线 / 平行坐标）面板里没有 showLabel / labelContent", () => {
    const problems: string[] = [];
    for (const type of componentRegistry.getAll().map((d) => d.type)) {
      if (!/^echart-(boxplot|candlestick|parallel)$/.test(type)) continue;
      const schema = componentRegistry.get(type)!.configSchema ?? [];
      for (const k of ["showLabel", "labelContent", "labelPosition", "labelColor", "labelFontSize"]) {
        if (schema.some((f) => String(f.key) === k)) problems.push(`${type} 声明了 ${k}（ECharts 该形态无标签能力）`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("D. 单数值 / 名称形态（无内容档的图）裸开标签打的是名字，不是乱码", () => {
  const NAME_ONLY: Array<[keyof typeof SHAPES, string[]]> = [
    ["graph", ["A", "B"]],
    ["sankey", ["A", "B"]],
    ["tree", ["root", "a"]],
    ["sunburst", ["root", "a"]],
    ["treemap", ["a", "b"]],
    ["funnel", ["曝光", "成交"]],
    ["radar", ["80", "60"]],
    ["heatmap", ["5"]],
  ];
  for (const [shape, want] of NAME_ONLY) {
    test(`${shape}：裸开标签 = ${JSON.stringify(want)}`, () => {
      expect(labelOf(SHAPES[shape]!, {}), `${shape} 的出厂标签内容变了（面板文案与 help 需同步）`).toEqual(want);
    });
  }
});
