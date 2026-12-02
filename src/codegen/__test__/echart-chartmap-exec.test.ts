import { describe, test, expect } from "vitest";
import { echartsCodegen } from "../components/echarts";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import { applyChartMapping, hasChartMapping, type ChartDataMap } from "../../editor/chart/applyChartMapping";

/**
 * 图表接口映射「执行式」契约锁（2026-10-30）
 *
 * 为什么要再写一份：既有 echart-chartmap.test.ts 只做**字符串包含**断言
 * （产物里出现了 "function applyChartMapping"、"var CHART_MAP"、路径字面量），
 * 于是它放过了一个真实的致命异形 ——
 *   编译期烘进的 CHART_MAP 用的是 { categories, values, seriesName }（无前缀），
 *   而注入的运行时读的是 map.chartMapValues / map.chartMapCategories / map.chartMapSeriesName，
 *   两个键名对不上 → valuePaths = [] → 返回全空 → mergeChartData 把 categories/values 覆盖成空数组
 *   → **编辑区映射生效、发布出去一张空图**。
 * 字符串锁永远看不见这件事，因为「代码在」和「代码能跑通」是两回事。
 *
 * 本锁的做法：把产物里注入的那段 JS **真的取出来跑**，喂同一份 mock 返回，
 * 断言它收敛出的数据与编辑区（TS 同源实现）逐字段相等。这才是「两端同形」的判据。
 */

const RAW = {
  data: {
    list: [
      { date: "周一", sales: 120, clicks: 30 },
      { date: "周二", sales: 200, clicks: 41 },
      { date: "周三", sales: 150, clicks: 26 },
    ],
  },
};

const MAP_CFG = {
  dataMode: "api",
  apiUrl: "https://api.example.com/metrics",
  chartMapCategories: "data.list[].date",
  chartMapValues: "data.list[].sales,data.list[].clicks",
  chartMapSeriesName: "销售额,点击量",
};

const mkCtx = (config: Record<string, unknown>, type = "echart-bar"): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  return {
    view: { id: "v1", name: "D", components: [comp], layers: [] },
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    scene: { id: "s", name: "S", status: "draft", tags: [], metadata: {}, createdAt: 0, updatedAt: 0, views: [{ id: "v1", name: "D", components: [comp], layers: [] }] },
    preview: true,
    componentMap: new Map([[comp.id, comp]]),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  } as unknown as CodegenContext;
};

const runtimeOf = (config: Record<string, unknown>, type?: string): string => {
  const ctx = mkCtx(config, type);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

/** 从产物里把「注入的映射函数 + CHART_MAP」切出来，返回一个可直接调用的发布端映射器 */
function publishedMapper(rt: string): (raw: unknown) => Record<string, unknown> {
  // 形状层的注入顺序是「装配器在前、映射器在后」，起点必须取两者更早的那个：
  // 只盯着 applyChartMapping 切，会把 assembleChartShape 切掉 → 真跑时 ReferenceError。
  const shapeStart = rt.indexOf("function assembleChartShape");
  const fnStart = rt.indexOf("function applyChartMapping");
  const start = shapeStart > -1 && shapeStart < fnStart ? shapeStart : fnStart;
  expect(start, "产物未注入 applyChartMapping").toBeGreaterThan(-1);
  const mapStart = rt.indexOf("var CHART_MAP =");
  expect(mapStart, "产物未注入 CHART_MAP").toBeGreaterThan(-1);
  const fnSrc = rt.slice(start, mapStart);
  const mm = rt.slice(mapStart).match(/^var CHART_MAP = (\{.*?\});/m);
  expect(mm, "CHART_MAP 不可解析").toBeTruthy();
  const factory = new Function("raw", `${fnSrc}\n${mm![0]}\nreturn applyChartMapping(raw, CHART_MAP);`);
  return (raw: unknown) => factory(raw) as Record<string, unknown>;
}

describe("发布端接口映射：真跑产物（字符串锁的盲区）", () => {
  const rt = runtimeOf(MAP_CFG);
  const published = publishedMapper(rt);

  test("① 产物映射器对 mock 返回收敛出非空数据（曾返回全空 → 发布空图）", () => {
    const out = published(RAW);
    expect(out.categories, "类目为空 = 发布端画不出横轴").toEqual(["周一", "周二", "周三"]);
    expect(out.values).toEqual([[120, 200, 150], [30, 41, 26]]);
    expect(out.seriesName).toEqual(["销售额", "点击量"]);
  });

  test("② 两端同形：编辑区 TS 与发布端 JS 对同一份返回逐字段相等", () => {
    const cfgMap: ChartDataMap = {
      chartMapCategories: MAP_CFG.chartMapCategories,
      chartMapValues: MAP_CFG.chartMapValues,
      chartMapSeriesName: MAP_CFG.chartMapSeriesName,
    };
    expect(hasChartMapping(cfgMap)).toBe(true);
    expect(published(RAW)).toEqual(applyChartMapping(RAW, cfgMap) as unknown as Record<string, unknown>);
  });

  test("③ 配置里写过的每个 chartMap 键，都必须以同名落进 CHART_MAP（异形根因直锁）", () => {
    const mm = rt.slice(rt.indexOf("var CHART_MAP =")).match(/^var CHART_MAP = (\{.*?\});/m);
    const baked = JSON.parse(mm![1]!) as Record<string, unknown>;
    // 曾经这里烘的是 { categories, values, seriesName } 短名，而运行时读 map.chartMapValues
    // → 键名对不上 → 映射白配、发布空图。锁「同名落地」而不是锁某三个键存在，形状再怎么扩都成立。
    for (const k of Object.keys(MAP_CFG).filter((k) => k.startsWith("chartMap"))) {
      expect(rt, `运行时应通过 map.${k} 读取，但产物里找不到该读取`).toContain(`map.${k}`);
      expect(baked, `CHART_MAP 缺少配置里已写的 ${k}`).toHaveProperty(k);
      expect(baked[k]).toBe(MAP_CFG[k as keyof typeof MAP_CFG]);
    }
  });

  test("④ 未配置映射 → 产物零注入（老实例字节不变的护栏）", () => {
    const plain = runtimeOf({ dataMode: "api", apiUrl: "https://api.example.com/metrics" });
    expect(plain).not.toContain("applyChartMapping");
    expect(plain).not.toContain("CHART_MAP");
  });
});

/* ═════════ ⑤–⑦ 形状层（结构型图表）：契约不同形的图，发布端也真跑得通 ═════════ */
/**
 * 2026-10-30 形状层落地后补的锁。上面 ①–④ 只覆盖 name-value（柱状图那条 categories/values 老路径），
 * 而结构型图表的装配器是**另一份内联 JS**（APPLY_CHART_SHAPE_JS），注入顺序还排在映射器前面 ——
 * 换句话说「①–④ 全绿」完全不能证明桑基图发布后画得出来。这里按同一套做法真跑结构图产物。
 */
describe("发布端接口映射 · 形状层（结构型图表真跑产物）", () => {
  const SANKEY_RAW = {
    data: {
      rows: [
        { f: "广告", t: "落地页", v: 50 },
        { f: "广告", t: "直达", v: 20 },
        { f: "落地页", t: "成交", v: 30 },
      ],
    },
  };
  const SANKEY_CFG = {
    dataMode: "api",
    apiUrl: "https://api.example.com/flow",
    chartMapShape: "node-link",
    chartMapSource: "data.rows[].f",
    chartMapTarget: "data.rows[].t",
    chartMapValue: "data.rows[].v",
  };
  const rt = runtimeOf(SANKEY_CFG, "echart-sankey");
  const published = publishedMapper(rt);

  test("⑤ 桑基产物映射器真跑出非空 nodes/links（不是把结构数据塞进 categories 后画空图）", () => {
    const out = published(SANKEY_RAW);
    expect(Array.isArray(out.nodes), "nodes 必须是数组（桑基渲染器读的就是数组）").toBe(true);
    expect((out.nodes as unknown[]).length).toBeGreaterThan(0);
    expect((out.links as unknown[]).length).toBe(3);
    expect(Object.keys(out).sort()).toEqual(["links", "nodes"]);
  });

  test("⑥ 两端同形：结构图发布端 JS 与编辑区 TS 对同一份返回逐字段相等", () => {
    expect(published(SANKEY_RAW)).toEqual(applyChartMapping(SANKEY_RAW, SANKEY_CFG as unknown as ChartDataMap) as unknown as Record<string, unknown>);
  });

  test("⑦ 形状运行时按需注入：结构图带上装配器，name-value 图一个字节都不多", () => {
    expect(rt, "结构图产物应内联 assembleChartShape").toContain("function assembleChartShape");
    const nv = runtimeOf(MAP_CFG, "echart-bar");
    // 判据是「函数定义」而非「标识符」：映射器本体里那句 shape !== name-value 的分派调用
    // 本来就会提到这个名字，锁标识符等于锁一句永远为假的废话。
    expect(nv, "类目-数值图不需要装配器，注入了就是产物漂移").not.toContain("function assembleChartShape");
    // 装配产出的存储键必须就在该图自己的发布端分支里被读（否则 m 合并进 cfg 也没人看）
    const branch = rt.slice(rt.indexOf('case "echart-sankey"'));
    expect(branch).toContain("cfg.nodes");
    expect(branch).toContain("cfg.links");
  });
});
