import { describe, test, expect } from "vitest";
import { resolveChartApiState, CHART_API_STATE_JS, CHART_API_STATE_TYPES } from "../../editor/chart/chartApiState";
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
  test("清单 = A 批两端已同形的类型（扩批须同批接编辑区 overlay）", () => {
    expect(CHART_API_STATE_TYPES).toEqual(["echart-bar", "echart-line-stacked"]);
  });

  test("bar + api：注入判定/叠加层/示例压制/取数钩子", () => {
    const rt = runtimeOf("echart-bar", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).toContain("function resolveChartApiState");
    expect(rt).toContain("function showChartApiState");
    expect(rt).toContain("apiEmptyState = apiSt != null");
    expect(rt).toContain('if (apiEmptyState) { cats = []; vals = []; }');
    expect(rt).toContain('apiHasData = true; apiDataRaw = data; apiLoading = false;');
    expect(rt).toContain('apiLoading = true; apiError = ""; apiHttpStatus = ""; render();');
    expect(rt).toContain('apiError = apiHttpStatus !== "" ? ("HTTP " + apiHttpStatus) : "";');
    // HTTP 状态捕获写在共享骨架的 !res.ok 分支（statusVar 生效）
    expect(rt).toContain('apiHttpStatus = res.status + ": " + (res.statusText || "");');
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

  test("pie（B 批未接清单）+ api：同样零注入 —— 不与编辑区（无 overlay）制造新分裂", () => {
    const rt = runtimeOf("echart-pie", { dataMode: "api", apiUrl: "/api/metrics" });
    expect(rt).not.toContain("resolveChartApiState");
    expect(rt).not.toContain("apiEmptyState");
  });

  test("api 意图但地址为空（isApi=false）：仍注入（编辑区该场景显示「请配置接口获取动态数据」）", () => {
    const rt = runtimeOf("echart-bar", { dataMode: "api" });
    expect(rt).toContain("function resolveChartApiState");
    // 初始不置 loading（无地址不发请求，与编辑区 mixinMode=static 一致）
    expect(rt).toContain("var apiLoading = false;");
  });
});
