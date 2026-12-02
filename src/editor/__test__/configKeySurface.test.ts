/**
 * 层 1 · 组件「面板字段 → 实际占用 config 键」的展开表（2026-11-10 · 全量打通）
 *
 * 这张表是闸门与属性面板之间那把**同一把尺**：
 * 面板能写出来的键，外部 Agent 也必须能写；面板写不出来的键，Agent 也不该被诱导去写
 * （否则就是另一个「假控件」：Agent 写成功、画面不动）。
 *
 * 本锁钉四件事：
 *  ① 复合字段展开：pairKeys / seriesKeys / matrixKeys 的**写目标**键全部收进来；
 *     而 `matrixKeys.shape`（形状名）与 `matrixKeys.columnsFrom`（只读来源）**不许**收 ——
 *     它们不是键，混进去就是放行两个不存在的 config 目标。
 *  ② 图表映射键：只对声明了 chart-api-mapper 的组件放行，且**只放行本类型自己那个形状**的角色键。
 *     放行全表并集 = 让 Agent 往柱状图上写 K 线的 chartMapOpen = 又一个假控件。
 *  ③ 真注册表实测：每个图表的映射角色键、逐系列/逐项配色键都在可写键表里 ——
 *     这些键**两端渲染器真的读**（BarChartRenderer/RadarChartRenderer 读 seriesColors，
 *     PieChartRenderer/FunnelChartRenderer 读 itemColors，发布端 echart-pie 等孪生同读），
 *     此前被闸门丢弃 = 面板能写、Agent 写不进。
 *  ④ 分类：expanded（复合展开）与 hardcoded（图表硬编码）分开记账，便于回包点名。
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  chartMapConfigKeysOf,
  compositeConfigKeysOf,
  configKeySurfaceOf,
  fieldWritesOf,
} from "../data/configKeySurface";
import { componentRegistry, registerBuiltinComponents } from "../registry";
import { CHART_SHAPE_OF_TYPE, roleConfigKey, shapeDef } from "../chart/chartMappingShapes";
import type { ConfigField } from "../../types/editor";

describe("层 1 · configKeySurface 的展开口径", () => {
  it("pairKeys / seriesKeys / matrixKeys 的写目标键全部收进来", () => {
    const field = {
      key: "multiSeries",
      type: "series-values",
      seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" },
    } as unknown as ConfigField;
    expect(compositeConfigKeysOf(field)).toEqual(["categories", "values", "seriesName", "seriesColors"]);
  });

  it("matrixKeys 只收写目标：labels/values/names/cols/rowLabels/cells", () => {
    const field = {
      key: "matrixData",
      type: "matrix-values",
      matrixKeys: {
        shape: "grid",
        labels: "xAxisData",
        values: "data",
        names: "seriesNames",
        cols: "xAxisData",
        rowLabels: "yAxisData",
        cells: "data",
        columnsFrom: "dimensions",
      },
    } as unknown as ConfigField;
    const keys = compositeConfigKeysOf(field);
    expect(keys).toContain("xAxisData");
    expect(keys).toContain("yAxisData");
    expect(keys).toContain("data");
    // 形状名与只读来源不是写目标 —— 混进去等于放行两个不存在的 config 键
    expect(keys).not.toContain("grid");
    expect(keys).not.toContain("dimensions");
  });

  it("没有 mapper 字段的组件拿不到任何 chartMap* 键", () => {
    expect(chartMapConfigKeysOf("text", [{ key: "content", type: "text" }] as ConfigField[])).toEqual([]);
  });

  it("柱状图只拿到类目-数值形状的角色键（不许出现 K 线的 chartMapOpen）", () => {
    const keys = chartMapConfigKeysOf("echart-bar", [
      { key: "apiMapper", type: "chart-api-mapper", mapShape: "name-value" } as unknown as ConfigField,
    ]);
    expect(keys).toContain("chartMapShape");
    expect(keys).toContain("chartMapCategories");
    expect(keys).toContain("chartMapValues");
    expect(keys).toContain("chartMapSeriesName");
    expect(keys).not.toContain("chartMapOpen");
    expect(keys).not.toContain("chartMapDims");
  });

  it("K 线只拿到四价形状的角色键", () => {
    const keys = chartMapConfigKeysOf("echart-candlestick", [
      { key: "apiMapper", type: "chart-api-mapper", mapShape: "ohlc" } as unknown as ConfigField,
    ]);
    expect(keys).toContain("chartMapDate");
    expect(keys).toContain("chartMapOpen");
    expect(keys).toContain("chartMapHigh");
    expect(keys).not.toContain("chartMapCategories");
  });

  it("configKeySurfaceOf = defaultConfig ∪ schema ∪ 复合展开 ∪ 图表硬编码，且分类分开记账", () => {
    const surface = configKeySurfaceOf(
      "echart-bar",
      [
        { key: "barColor", type: "color" } as unknown as ConfigField,
        { key: "multiSeries", type: "series-values", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" } } as unknown as ConfigField,
        { key: "apiMapper", type: "chart-api-mapper", mapShape: "name-value" } as unknown as ConfigField,
      ],
      { barColor: "#1890ff" },
    );
    expect(surface.keys).toContain("barColor"); // 来自 defaultConfig
    expect(surface.keys).toContain("apiMapper"); // 普通 schema 字段：字段名就是 config 键
    expect(surface.keys).toContain("seriesColors"); // 复合展开
    expect(surface.keys).toContain("chartMapValues"); // 图表硬编码
    expect(surface.expanded).toContain("seriesColors");
    expect(surface.hardcoded).toContain("chartMapValues");
    // 键不重复
    expect(new Set(surface.keys).size).toBe(surface.keys.length);
  });

  it("虚拟字段键不进可写键表（面板写的是配对键，字段名本身没人写也没人读）", () => {
    const surface = configKeySurfaceOf(
      "echart-bar",
      [
        { key: "multiSeries", type: "series-values", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" } } as unknown as ConfigField,
      ],
      { barColor: "#1890ff" },
    );
    expect(surface.keys).not.toContain("multiSeries");
    expect(surface.virtual).toContain("multiSeries");
    // 配对键照旧在
    expect(surface.keys).toContain("seriesColors");
  });

  it("字段名本身在 defaultConfig 里 ⇒ 不是虚拟键（宁可不判也不误判）", () => {
    const surface = configKeySurfaceOf(
      "echart-bar",
      [
        { key: "multiSeries", type: "series-values", seriesKeys: { categories: "categories", values: "values" } } as unknown as ConfigField,
      ],
      { multiSeries: [] },
    );
    expect(surface.keys).toContain("multiSeries");
    expect(surface.virtual).not.toContain("multiSeries");
  });

  it("fieldWritesOf：普通字段写自己，复合字段写配对键", () => {
    const plain = { key: "content", type: "text" } as unknown as ConfigField;
    expect(fieldWritesOf(plain)).toEqual(["content"]);
    const composite = {
      key: "pieData",
      type: "category-values",
      pairKeys: { labels: "categories", values: "values", colors: "itemColors" },
    } as unknown as ConfigField;
    expect(fieldWritesOf(composite)).toEqual(["categories", "values", "itemColors"]);
  });
});

describe("层 1 · 真注册表实测（面板能写的键都在可写键表里）", () => {
  beforeAll(() => {
    registerBuiltinComponents();
  });

  it("每个声明了 chart-api-mapper 的图表，其形状的角色键都在可写键表里", () => {
    const problems: string[] = [];
    for (const def of componentRegistry.getAll()) {
      const fields = (def.configSchema ?? []).filter((f) => f.type === "chart-api-mapper");
      if (fields.length === 0) continue;
      const surface = configKeySurfaceOf(def.type, def.configSchema, def.defaultConfig);
      const shape = CHART_SHAPE_OF_TYPE[def.type];
      if (!shape) {
        problems.push(`${def.type} 声明了映射入口但形状表里没有它`);
        continue;
      }
      for (const role of shapeDef(shape).roles) {
        const k = roleConfigKey(role.key);
        if (!surface.keys.includes(k)) problems.push(`${def.type} 缺角色键 ${k}`);
      }
      if (!surface.keys.includes("chartMapShape")) problems.push(`${def.type} 缺 chartMapShape`);
    }
    expect(problems).toEqual([]);
  });

  it("逐系列/逐项配色键（两端渲染器真的读）在可写键表里", () => {
    // 这些键的落点：BarChartRenderer/RadarChartRenderer/LineChartRenderer 读 seriesColors，
    // PieChartRenderer/FunnelChartRenderer 读 itemColors，发布端 echart-* 孪生同读。
    const expectations: Array<[string, string]> = [
      ["echart-bar", "seriesColors"],
      ["echart-line", "seriesColors"],
      ["echart-line-stacked", "seriesColors"],
      ["echart-radar", "seriesColors"],
      ["echart-pie", "itemColors"],
      ["echart-funnel", "itemColors"],
    ];
    const problems: string[] = [];
    for (const [type, key] of expectations) {
      const def = componentRegistry.get(type);
      if (!def) {
        problems.push(`${type} 未注册`);
        continue;
      }
      const surface = configKeySurfaceOf(def.type, def.configSchema, def.defaultConfig);
      if (!surface.keys.includes(key)) problems.push(`${type} 缺 ${key}`);
    }
    expect(problems).toEqual([]);
  });

  it("非图表组件拿不到任何 chartMap* 键（不给非图表开口子）", () => {
    const textDef = componentRegistry.get("text");
    expect(textDef).toBeTruthy();
    const surface = configKeySurfaceOf("text", textDef!.configSchema, textDef!.defaultConfig);
    expect(surface.keys.some((k) => k.startsWith("chartMap"))).toBe(false);
  });

  it("复合数据字段的字段名是虚拟键：不在可写键表里，但配对键在", () => {
    const problems: string[] = [];
    let virtualCount = 0;
    for (const def of componentRegistry.getAll()) {
      const surface = configKeySurfaceOf(def.type, def.configSchema, def.defaultConfig);
      for (const v of surface.virtual) {
        virtualCount += 1;
        if (surface.keys.includes(v)) problems.push(`${def.type}.${v} 同时出现在 keys 与 virtual`);
        // 虚拟字段的配对键必须真的可写，否则就变成「面板也写不进」
        const field = (def.configSchema ?? []).find((f) => f.key === v);
        for (const w of fieldWritesOf(field!)) {
          if (!surface.keys.includes(w)) problems.push(`${def.type}.${v} 的配对键 ${w} 不可写`);
        }
      }
    }
    expect(problems).toEqual([]);
    expect(virtualCount, "复合数据字段一个都没识别出来 = 判定逻辑失效").toBeGreaterThan(0);
  });
});
