import { describe, it, expect } from "vitest";
import { resolveChartApiOverlay } from "../renderers/echarts/chartApiEmptyState";

/**
 * 图表 API 模式居中空态：锁死用户要求的中间提示文案与触发条件。
 * 整图在 API 模式无真实数据时必须显示中间提示，而非消失或回落假示例数据。
 */
describe("resolveChartApiOverlay — 图表 API 模式居中空态", () => {
  const base = { isApi: false, loading: false, error: null, blocked: false, apiData: null, hasStaticData: false };

  it("静态模式：永不显示空态覆盖层", () => {
    expect(resolveChartApiOverlay({ ...base, dataMode: "static" })).toBeNull();
  });

  it("接口模式但没配地址：提示「请配置接口获取动态数据」", () => {
    const r = resolveChartApiOverlay({ ...base, dataMode: "api", isApi: false });
    expect(r).not.toBeNull();
    expect(r!.type).toBe("info");
    expect(r!.text).toContain("请配置接口获取动态数据");
  });

  it("接口模式、地址已配、正在拉取：显示「数据加载中…」", () => {
    const r = resolveChartApiOverlay({ ...base, dataMode: "api", isApi: true, loading: true });
    expect(r!.type).toBe("loading");
    expect(r!.text).toContain("数据加载中");
  });

  it("接口模式、拉取失败：显示「接口错误：…」", () => {
    const r = resolveChartApiOverlay({ ...base, dataMode: "api", isApi: true, error: "HTTP 404" });
    expect(r!.type).toBe("error");
    expect(r!.text).toContain("接口错误：HTTP 404");
  });

  it("接口模式、地址已配、拉到但为空：显示「暂无数据」", () => {
    const r = resolveChartApiOverlay({ ...base, dataMode: "api", isApi: true, apiData: null });
    expect(r!.type).toBe("info");
    expect(r!.text).toContain("暂无数据");
  });

  it("站点静态模式禁用动态接口：提示该状态", () => {
    const r = resolveChartApiOverlay({ ...base, dataMode: "api", blocked: true });
    expect(r!.type).toBe("warn");
    expect(r!.text).toContain("静态模式");
  });

  it("接口模式、已取到真实数据：不显示空态（正常渲染图表）", () => {
    expect(resolveChartApiOverlay({ ...base, dataMode: "api", isApi: true, apiData: { categories: ["a"], values: [1] } })).toBeNull();
  });
});
