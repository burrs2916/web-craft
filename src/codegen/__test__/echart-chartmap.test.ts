import { describe, test, expect } from "vitest";
import { echartsCodegen } from "../components/echarts";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

/**
 * 图表接口映射 codegen 契约：
 *  - 配置了 chartMapValues（接口模式）→ 运行时注入 applyChartMapping + var CHART_MAP，
 *    onData 改为「先映射再合并」；
 *  - 未配置（老实例 / 仅静态字段）→ 运行时零注入，与改动前字节一致（回归护栏）。
 */

const mkCtx = (config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type: "echart-bar", name: "柱状图",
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

const runtimeOf = (config: Record<string, unknown>): string => {
  const ctx = mkCtx(config);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

describe("echart-bar 接口映射 codegen", () => {
  test("① 接口模式 + 配置映射 → 注入 applyChartMapping 与 CHART_MAP，onData 先映射", () => {
    const rt = runtimeOf({
      dataMode: "api",
      apiUrl: "https://api.example.com/metrics",
      chartMapCategories: "data.list[].date",
      chartMapValues: "data.list[].sales,data.list[].clicks",
      chartMapSeriesName: "",
    });
    expect(rt).toContain("function applyChartMapping(raw, map)");
    expect(rt).toContain("var CHART_MAP =");
    // onData 回调：先映射再合并
    expect(rt).toContain("applyChartMapping(data, CHART_MAP)");
    expect(rt).toContain("mergeChartData(m)");
    // CHART_MAP 携带了真实路径
    expect(rt).toContain("data.list[].sales");
  });

  test("② 接口模式但无映射 → 零注入（老实例字节不变），onData 仍是原始合并", () => {
    const rt = runtimeOf({
      dataMode: "api",
      apiUrl: "https://api.example.com/metrics",
    });
    expect(rt).not.toContain("applyChartMapping");
    expect(rt).not.toContain("CHART_MAP");
    expect(rt).toContain("mergeChartData(data); render();");
  });

  test("③ 仅静态字段、无映射 → 同样零注入", () => {
    const rt = runtimeOf({ categories: ["a", "b"], values: [1, 2] });
    expect(rt).not.toContain("applyChartMapping");
    expect(rt).not.toContain("CHART_MAP");
  });
});
