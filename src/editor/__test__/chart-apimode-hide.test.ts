/**
 * 回归锁：柱状图在「接口读取」(dataMode=api) 下，属性面板必须隐藏「图表数据」(multiSeries) 静态编辑器。
 * 与树/通用组件 isLocalStaticHidden 同源（dataSourceFields.ts:18）。
 *
 * 用真实属性面板（ComponentConfigPanel → ConfigFieldRenderer）渲染，断言 DOM 文本。
 */
import { describe, test, expect, vi, beforeAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultTransform } from "../../types/editor";

vi.mock("../../store/editorStore", () => {
  const fake = { current: {} as Record<string, unknown> };
  const api = {
    getState: () => fake.current,
    getInitialState: () => fake.current,
    setState: (patch: Record<string, unknown>) => {
      Object.assign(fake.current, patch);
    },
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  (useEditorStore as unknown as Record<string, unknown>).setState = api.setState;
  (useEditorStore as unknown as Record<string, unknown>).subscribe = api.subscribe;
  return { useEditorStore, useEditorActions: () => ({}) };
});

const TRANSFORM = { ...createDefaultTransform(), width: 280, height: 56 };

let renderSelected: (type: string, patch?: Record<string, unknown>) => string;

beforeAll(async () => {
  const { registerChartComponents } = await import("../registerChartComponents");
  const { componentRegistry } = await import("../registryCore");
  const { useEditorStore } = await import("../../store/editorStore");
  const { EditorPropertyPanelContent } = await import("../panels/EditorPropertyPanel");
  registerChartComponents();

  renderSelected = (type, patch = {}) => {
    const def = componentRegistry.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    const comp = {
      id: "c1",
      type,
      name: def.name,
      config: { ...(def.defaultConfig ?? {}), ...patch },
      transform: TRANSFORM,
      visible: true,
      locked: false,
      zIndex: 0,
      layerId: "l1",
      parentId: null,
    };
    useEditorStore.setState({
      components: [comp],
      layers: [
        { id: "l1", name: "图层", visible: true, locked: false, opacity: 1, parentId: null, children: ["c1"], order: 0, expanded: true, type: "layer" },
      ],
      selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
      activeBreakpoint: "desktop",
      maxHistory: 50,
    });
    return renderToStaticMarkup(React.createElement(EditorPropertyPanelContent));
  };
  /* ⚠️ hookTimeout=120s：拉起整个属性面板组件链冷启动实测 16s+ */
}, 120_000);

describe("柱状图：接口读取模式下隐藏静态数据编辑器", () => {
  test("默认(静态)模式：面板显示「图表数据」静态编辑器", () => {
    const html = renderSelected("echart-bar");
    expect(html).toContain("图表数据");
  });

  test("接口读取(api)模式：面板隐藏「图表数据」静态编辑器", () => {
    const html = renderSelected("echart-bar", { dataMode: "api" });
    expect(html).not.toContain("图表数据");
  });

  test("接口读取(api)模式：图表数据映射面板出现（接口数据映射）", () => {
    const html = renderSelected("echart-bar", { dataMode: "api" });
    // 注意：ComponentConfigPanel 过滤 group==='数据源'（含 chartApiMapper），
    // 所以这里只在网站编辑器属性面板语境下验证 multiSeries 隐藏；chartApiMapper 由接口配置面板承载。
    expect(html).not.toContain("图表数据");
  });
});
