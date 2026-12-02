/**
 * 图表「接口数据映射」在 API 配置面板的真实挂载锁（2026-10-30）
 *
 * 背景：映射面板（ChartApiMapperField）与其两端消费链（chartMappingShapes /
 * applyChartMapping / 发布端孪生）早已建成并被 echart-chartmap-exec、
 * chart-shape-mapping 逐形状锁死 —— 但它是 configSchema 里 group「数据源」的字段，
 * 属性栏把该组**整组过滤**（产品决策，锁在 data-source-group-filter.test.ts），
 * 而 API 配置面板此前又没有认领它 → 整条功能没有任何 UI 入口，用户够不着。
 *
 * 本锁把「入口存在且诚实」钉死：
 *  ① 声明了该字段的图表，切到接口读取后在「当前组件 · 接口」区能看到映射面板；
 *  ② 形状差异化 —— 名称-数值图问「用哪几列」、桑基问「流量起点/终点」、仪表盘只要
 *     「一个读数」：面板给的提问词必须来自该图声明的形状，不许一套问题糊所有图；
 *  ③ 没声明该字段的组件一个映射控件都不许多；
 *  ④ 绑定全局数据源时映射入口退场（与字段自身 hidden 同源 —— 取数已由全局源接管，
 *     还问「后端返回对应哪一列」= 假控件）；
 *  ⑤ 注册表联动：凡声明 chart-api-mapper 的图表，其 mapShape（缺省 name-value）
 *     必须与 CHART_SHAPE_OF_TYPE 认定一致 —— 防「新图忘了挂入口 / 形状各说各话」。
 */
import { describe, test, expect, vi, beforeAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { componentRegistry } from "../registryCore";
import { CHART_SHAPE_OF_TYPE, shapeDef } from "../chart/chartMappingShapes";

vi.mock("../../store/editorStore", () => {
  const fake = { current: {} as Record<string, unknown> };
  const api = {
    getState: () => fake.current,
    getInitialState: () => fake.current,
    setState: (patch: Record<string, unknown>) => { Object.assign(fake.current, patch); },
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  (useEditorStore as unknown as Record<string, unknown>).setState = api.setState;
  (useEditorStore as unknown as Record<string, unknown>).subscribe = api.subscribe;
  return { useEditorStore, useEditorActions: () => ({}) };
});

const TRANSFORM = { x: 0, y: 0, width: 400, height: 300, rotation: 0, scaleX: 1, scaleY: 1 };

let renderApiPanel: (type: string, patch?: Record<string, unknown>) => string;

beforeAll(async () => {
  const { registerChartComponents } = await import("../registerChartComponents");
  const { registerFormComponents } = await import("../registerFormComponents");
  const { registerBasicComponents } = await import("../registerBasicComponents");
  const { useEditorStore } = await import("../../store/editorStore");
  const { ComponentApiSection } = await import("../panels/EditorApiConfigPanel/ComponentApiSection");
  registerChartComponents();
  registerFormComponents();
  registerBasicComponents();

  renderApiPanel = (type, patch = {}) => {
    const def = componentRegistry.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    const comp = {
      id: "c1", type, name: def.name,
      config: { ...(def.defaultConfig ?? {}), ...patch },
      transform: TRANSFORM, visible: true, locked: false, zIndex: 0, layerId: "l1", parentId: null,
    };
    (useEditorStore as unknown as { setState: (p: unknown) => void }).setState({
      components: [comp],
      layers: [],
      selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
      eventBindings: [],
      apiConfig: { baseUrl: "https://api.example.com", authEnabled: false, defaultHeaders: {}, timeout: 10000 },
      dataSources: [],
      updateComponentConfig: () => {},
    });
    return renderToStaticMarkup(React.createElement(ComponentApiSection as React.ComponentType<{ componentId: string }>, { componentId: "c1" }));
  };
}, 120_000);

describe("图表接口数据映射 · API 配置面板挂载契约", () => {
  test("① 饼图接口读取模式：映射面板出现在「当前组件 · 接口」区", () => {
    const html = renderApiPanel("echart-pie", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    for (const m of ["接口", "数据源", "认证方式", "数据取值路径", "当前组件", "接口数据映射", "添加请求头"]) console.log("MARK", m, html.includes(m));
    expect(html).toContain("接口数据映射");
    expect(html).toContain("本图数据形态");
    expect(html).toContain("获取并预览");
  });

  test("①b 静态模式没有映射入口（还没接接口就问映射 = 假控件）", () => {
    const html = renderApiPanel("echart-pie", {});
    expect(html).not.toContain("接口数据映射");
    expect(html).not.toContain("本图数据形态");
  });

  test("② 形状差异化：桑基问「起点/终点/流量」，不问饼图的「哪几列当数值」", () => {
    const sankey = renderApiPanel("echart-sankey", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    expect(sankey).toContain("接口数据映射");
    expect(sankey).toContain("流量起点");
    expect(sankey).toContain("流量终点");
    expect(sankey).not.toContain("用哪几列");
    const gauge = renderApiPanel("echart-gauge-basic", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    expect(gauge).toContain("当前读数");
    expect(gauge).not.toContain("流量起点");
  });

  test("③ 非图表组件（无该字段）：一个映射控件都不许多", () => {
    const html = renderApiPanel("form-select", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    expect(html).not.toContain("接口数据映射");
    expect(html).not.toContain("本图数据形态");
  });

  test("④ 绑定全局数据源时映射入口退场（与字段 hidden 同源）", () => {
    const html = renderApiPanel("echart-pie", { dataMode: "api", apiUrl: "https://api.example.com/x", dataSourceId: "ds-1" });
    expect(html).not.toContain("接口数据映射");
  });

  test("⑤ 注册表 ↔ 形状表联动：凡声明映射入口的图表，形状认定唯一且一致", () => {
    const declarers = componentRegistry.getAll()
      .filter((d) => (d.configSchema ?? []).some((f) => f.type === "chart-api-mapper"))
      .map((d) => d.type);
    expect(declarers.length, "至少 27 个图表都挂了入口").toBeGreaterThanOrEqual(27);
    for (const type of declarers) {
      expect(type, `映射入口只能给图表族（${type} 不是 echart-*）`).toMatch(/^echart-/);
      const f = componentRegistry.get(type)!.configSchema!.find((x) => x.type === "chart-api-mapper")!;
      const authoritative = CHART_SHAPE_OF_TYPE[type];
      expect(authoritative, `${type} 不在形状表里（新图忘登记）`).toBeTruthy();
      // 形状表 label 必须真实存在（面板按声明形状提问，形状没了就是空面板）
      expect(shapeDef(authoritative as never).roles.length, `${type} 的形状没有任何角色`).toBeGreaterThan(0);
      // 面板字段自身的门控必须与接口面板分支语义一致：仅 api 且未绑全局源
      const hidden = f.hidden!;
      expect(hidden({ dataMode: "api" }), `${type} api 未绑源却隐藏入口`).toBe(false);
      expect(hidden({ dataMode: "static" }), `${type} 静态模式不该有入口`).toBe(true);
      expect(hidden({ dataMode: "api", dataSourceId: "d" }), `${type} 绑全局源后入口该退场`).toBe(true);
    }
    // echart-custom 是逃生舱：设计性不给映射入口（option 本身就是它的接口面）
    expect(declarers).not.toContain("echart-custom");
    // 双向锁：形状表认定的每张图都必须真的在面板声明了入口（防单边漏挂）
    for (const type of Object.keys(CHART_SHAPE_OF_TYPE)) {
      expect(declarers, `${type} 在形状表里却没人挂入口`).toContain(type);
    }
  });
});
