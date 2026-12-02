import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolveChartApiState, CHART_API_STATE_JS, CHART_API_STATE_TYPES, CHART_API_DATA_KEYS } from "../../editor/chart/chartApiState";
import { echartsCodegen } from "../components/echarts";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

/**
 * 图表 API 空态两端同形契约（2026-10-29 用户报障：编辑区接口模式无数据时图表隐藏，
 * 发布端却照画 Mon/Tue 示例假图 —— 根因是发布端 runtime 没有空态概念）。
 *
 * 锁三层：
 *  1. TS 判定函数 ≡ 发布端内联 JS 孪生（输入矩阵逐条对拍）
 *  2. 注入门控：仅「组件自身 dataMode==="api" 且类型 ∈ CHART_API_STATE_TYPES」才注入，
 *     静态模式 / 未接清单类型的产物零出现
 *  3. 空态压制与取数钩子接线（HTTP 错误文案与编辑区 useApiDataFetch 同口径）
 */

const mkCtx = (type: string, config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config,
    children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  return {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
};

const runtimeOf = (type: string, config: Record<string, unknown>): string => {
  const ctx = mkCtx(type, config);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

describe("API 空态：TS 判定 ≡ 发布端 JS 孪生（逐用例对拍）", () => {
  const fn: (...a: unknown[]) => unknown = new Function(
    CHART_API_STATE_JS + "\n return resolveChartApiState;",
  )() as (...a: unknown[]) => unknown;

  type Case = { dataMode: string; isApi: boolean; loading: boolean; error: string | null; blocked: boolean; apiData: unknown; hasStaticData: boolean };
  const cases: Case[] = [
    { dataMode: "static", isApi: false, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false },
    { dataMode: "api", isApi: true, loading: true, error: null, blocked: false, apiData: null, hasStaticData: false },
    { dataMode: "api", isApi: true, loading: true, error: null, blocked: true, apiData: null, hasStaticData: false }, // blocked 优先于 loading
    { dataMode: "api", isApi: true, loading: false, error: "HTTP 404: Not Found", blocked: false, apiData: null, hasStaticData: false },
    { dataMode: "api", isApi: false, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false }, // 地址没配 → 请配置
    { dataMode: "api", isApi: true, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false }, // 无数据 → 暂无数据
    { dataMode: "api", isApi: true, loading: false, error: null, blocked: false, apiData: null, hasStaticData: true }, // 有静态数据 → 正常渲染
    { dataMode: "api", isApi: true, loading: false, error: null, blocked: false, apiData: { categories: ["a"], values: [1] }, hasStaticData: false }, // 有接口数据 → 正常渲染
    { dataMode: "api", isApi: true, loading: false, error: null, blocked: false, apiData: [], hasStaticData: false }, // 空数组也按有数据渲染（编辑区 apiData != null 同判）
    { dataMode: "", isApi: false, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false },
  ];

  for (const [i, c] of cases.entries()) {
    test(`孪生对拍 #${i + 1}`, () => {
      const ts = resolveChartApiState({ ...c, error: c.error });
      const js = fn(c.dataMode, c.isApi, c.loading, c.error, c.blocked, c.apiData, c.hasStaticData);
      expect(js).toEqual(ts);
    });
  }

  test("编辑区委托层（resolveChartApiOverlay）与共享层同结果", async () => {
    const { resolveChartApiOverlay } = await import("../../editor/renderers/echarts/chartApiEmptyState");
    const input = { dataMode: "api", isApi: true, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false };
    expect(resolveChartApiOverlay(input)).toEqual(resolveChartApiState(input));
  });
});

describe("API 空态：发布端注入门控与接线", () => {
  test("清单 = 两端已同形的类型（2026-10-29 B 批收尾 + 2026-10-30 折线族四兄弟补入：图表组件组 27 类）", () => {
    // 清单由 CHART_API_DATA_KEYS 的键派生 —— 数据键表与空态清单不可能再各说一套。
    expect(CHART_API_STATE_TYPES).toEqual(Object.keys(CHART_API_DATA_KEYS));
    expect(CHART_API_STATE_TYPES).toEqual(RENDERER_OF.map(function (r) { return r[0]; }));
  });

  test("数据键表：每个类型都得有可清空的数据入口（否则空态压制是空转）", () => {
    for (const entries of Object.entries(CHART_API_DATA_KEYS)) {
      expect(entries[1].length, entries[0] + " 没有数据键 → 接口无数据时仍会照画示例值").toBeGreaterThan(0);
    }
  });

  /**
   * 「同批三处齐」自动锁：清单里每个类型必须同时具备
   *   ① 发布端注入空态机件 + 该分支的 apiEmptyState 压制；
   *   ② 编辑区渲染器接 resolveChartApiOverlay。
   * 少任何一处就会重新出现「编辑区空态、发布端照画假数据」的分裂，本用例直接失败。
   */
  const RENDERER_OF: Array<[string, string]> = [
    ["echart-bar", "BarChartRenderer.tsx"],
    // 折线族四兄弟与 2026-10-30 新增的基础折线图共用 LineChartRenderer：那条清数据分支
    // 一直对它们全部生效（画布出空态），但类型此前不在清单内 → 发布端不注入判定与压制，
    // 接口无数据时发布页照画示例线。四者同批补入（本表顺序必须与 CHART_API_DATA_KEYS 一致）。
    ["echart-line", "LineChartRenderer.tsx"],
    ["echart-line-stacked", "LineChartRenderer.tsx"],
    ["echart-line-polar", "LineChartRenderer.tsx"],
    ["echart-line-sparkline", "LineChartRenderer.tsx"],
    ["echart-line-dataset", "LineChartRenderer.tsx"],
    ["echart-pie", "PieChartRenderer.tsx"],
    ["echart-scatter", "ScatterChartRenderer.tsx"],
    ["echart-radar", "RadarChartRenderer.tsx"],
    ["echart-gauge-basic", "GaugeChartRenderer.tsx"],
    ["echart-gauge-progress", "GaugeChartRenderer.tsx"],
    ["echart-gauge-percent", "GaugeChartRenderer.tsx"],
    ["echart-heatmap", "HeatmapChartRenderer.tsx"],
    ["echart-treemap", "TreemapChartRenderer.tsx"],
    ["echart-sunburst", "SunburstChartRenderer.tsx"],
    ["echart-boxplot", "BoxplotChartRenderer.tsx"],
    ["echart-candlestick", "CandlestickChartRenderer.tsx"],
    ["echart-funnel", "FunnelChartRenderer.tsx"],
    ["echart-sankey", "SankeyChartRenderer.tsx"],
    ["echart-graph", "GraphChartRenderer.tsx"],
    ["echart-tree", "TreeChartRenderer.tsx"],
    ["echart-themeriver", "ThemeRiverChartRenderer.tsx"],
    ["echart-parallel", "ParallelChartRenderer.tsx"],
    ["echart-map", "MapChartRenderer.tsx"],
    ["echart-lines", "LinesChartRenderer.tsx"],
    ["echart-effectscatter", "EffectScatterChartRenderer.tsx"],
    ["echart-pictorialbar", "PictorialBarChartRenderer.tsx"],
  ];
  for (const pair of RENDERER_OF) {
    const type = pair[0];
    const rendererFile = pair[1];
    test(`${type}：两端同批齐备（空态机件 + 数据键压制 + 编辑区 overlay）`, () => {
      const rt = runtimeOf(type, { dataMode: "api", apiUrl: "/api/metrics" });
      expect(rt).toContain("apiEmptyState = apiSt != null");
      expect(rt).toContain("if (apiEmptyState)");
      const src = readFileSync(new URL(`../../editor/renderers/echarts/${rendererFile}`, import.meta.url), "utf8");
      // 编辑区侧接入形态两种皆可：B 批起统一走 useChartApiView（内部即 resolveChartApiOverlay），A 批两个渲染器仍是手写
      expect(src.indexOf("resolveChartApiOverlay") >= 0 || src.indexOf("useChartApiView") >= 0,
        rendererFile + " 未接 API 空态").toBe(true);
    });
  }

  test("bar + api：注入判定/叠加层/示例压制/取数钩子", () => {
    const rt = runtimeOf("echart-bar", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).toContain("function resolveChartApiState");
    expect(rt).toContain("function showChartApiState");
    expect(rt).toContain("apiEmptyState = apiSt != null");
    expect(rt).toContain('if (apiEmptyState) { cats = []; vals = []; }');
    expect(rt).toContain('apiHasData = true; apiDataRaw = data; apiLoading = false;');
    expect(rt).toContain('apiLoading = true; apiError = ""; apiHttpStatus = ""; render();');
    expect(rt).toContain('apiError = apiHttpStatus !== "" ? ("HTTP " + apiHttpStatus) : "";');
    // HTTP 状态捕获写在共享骨架的 !ok 分支（降级路径 statusVar 生效；http 路径由 catch 解析 HTTP 状态码）
    expect(rt).toContain('apiHttpStatus = __r.status + ": " + (__r.statusText || "");');
    // 站点静态模式守卫与编辑区 blocked 同判据
    expect(rt).toContain('(window.__WC_SITE_MODE || "auto") === "static"');
  });

  test("line-stacked + api：压制默认示例折线数据", () => {
    const rt = runtimeOf("echart-line-stacked", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).toContain("function resolveChartApiState");
    expect(rt).toContain('if (apiEmptyState) { xd = []; sdL = []; }');
  });

  test("bar 静态模式：空态代码零注入（老实例产物零字节）", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).not.toContain("resolveChartApiState");
    expect(rt).not.toContain("apiEmptyState");
    expect(rt).not.toContain("apiHttpStatus");
  });

  // 2026-10-29 B 批第一批落地：饼/散点/雷达已接 overlay + 进清单 + 分支补压制（三处同批，缺一即分裂）。
  // 未接清单的类型（热力/箱线/自定义…）仍须零注入，见下一条。
  test("pie + api：已进清单 → 注入判定并压制示例扇区数据", () => {
    const rt = runtimeOf("echart-pie", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).toContain("function resolveChartApiState");
    expect(rt).toContain("if (apiEmptyState) { dataP = []; }");
  });

  test("清单外类型（自定义图表）+ api：零注入 —— 不给没接 overlay 的渲染器制造新分裂", () => {
    const rt = runtimeOf("echart-custom", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).not.toContain("resolveChartApiState");
    expect(rt).not.toContain("apiEmptyState");
  });

  test("空态压制按类型数据键生成（通用压制，不再每分支各写一份）", () => {
    const rt = runtimeOf("echart-funnel", { dataMode: "api", apiUrl: "/api/f" });
    // 2026-10-29 漏斗数据契约收敛：categories/values 与 data 同属可清空数据键，
    // 表扩键后通用压制必须带上新键（漏一个 = 空态时示例兜底从新键溜进画面）。
    expect(rt).toContain('if (apiEmptyState) { var ekD = ["data","categories","values"]');
    expect(rt).toContain("cfg[ekD[eki]] = (ekv instanceof Array) ? []");
    // 静态模式产物里连这个变量都不该出现（零字节纪律）
    expect(runtimeOf("echart-funnel", { dataMode: "static" })).not.toContain("apiEmptyState");
  });

  test("api 意图但地址为空（isApi=false）：仍注入（编辑区该场景显示「请配置接口获取动态数据」）", () => {
    const rt = runtimeOf("echart-bar", { dataMode: "api" });
    expect(rt).toContain("function resolveChartApiState");
    // 初始不置 loading（无地址不发请求，与编辑区 mixinMode=static 一致）
    expect(rt).toContain("var apiLoading = false;");
  });
});
