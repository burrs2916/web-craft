/**
 * 动态联动锁：模拟用户真实操作 —— 在「API 设置」面板点「接口读取」等价于
 * `updateComponentConfig(id, { dataMode: "api" })`，属性面板（编辑区）必须随之
 * 隐藏「图表数据」(multiSeries) 静态编辑器。
 *
 * 与 chart-apimode-hide.test.ts 的区别：
 *   - hide 版：mock editorStore + renderToStaticMarkup 注入 dataMode 后渲染一次（验证 schema 静态契约）；
 *   - 本文件：真实 store + 真实 action（updateComponentConfig）+ createRoot 客户端挂载（真实订阅），
 *     验证「动作 → 订阅触发重渲染」全链路，专治「点了没反应 / 编辑区没隐藏」这类实测反馈。
 *
 * 注意：不能用 renderToStaticMarkup 测真实 store 联动 —— zustand v5 的 useSyncExternalStore
 * 在 SSR 下读 getInitialState()（永远是空初始态），setState 改动被忽略。必须在 jsdom 里
 * 用 createRoot 客户端挂载，订阅才会生效、动作才会触发重渲染。
 */
// @vitest-environment jsdom
import { describe, test, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { createDefaultTransform } from "../../types/editor";
import { registerChartComponents } from "../registerChartComponents";
import { componentRegistry } from "../registryCore";
import { useEditorStore } from "../../store/editorStore";
import { EditorPropertyPanelContent } from "../panels/EditorPropertyPanel";

const TRANSFORM = { ...createDefaultTransform(), width: 280, height: 56 };

describe("柱状图：点「接口读取」后编辑区实时隐藏静态数据编辑器（真实 store 动作链路）", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    registerChartComponents();
  }, 120_000);

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test("默认静态模式显示「图表数据」→ 调真实 updateComponentConfig 切 api → 订阅触发重渲染后消失", () => {
    const type = "echart-bar";
    const def = componentRegistry.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    const comp = {
      id: "c1",
      type,
      name: def.name,
      config: { ...(def.defaultConfig ?? {}) },
      transform: TRANSFORM,
      visible: true,
      locked: false,
      zIndex: 0,
      layerId: "l1",
      parentId: null,
    };
    act(() => {
      useEditorStore.setState({
        components: [comp],
        layers: [
          { id: "l1", name: "图层", visible: true, locked: false, opacity: 1, parentId: null, children: ["c1"], order: 0, expanded: true, type: "layer" },
        ],
        selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
        activeBreakpoint: "desktop",
        maxHistory: 50,
      });
    });

    // ① 初始（静态）渲染：应含「图表数据」
    act(() => {
      root.render(React.createElement(EditorPropertyPanelContent));
    });
    expect(container.innerHTML).toContain("图表数据");

    // ② 用户点「接口读取」≈ 真实 store action 写回 dataMode（订阅会自动触发重渲染）
    act(() => {
      useEditorStore.getState().updateComponentConfig("c1", { dataMode: "api" });
    });

    // 验证 store 确实被改写（动作链路本身没失效）
    const afterCfg = useEditorStore.getState().components.find((c) => c.id === "c1")!.config;
    expect(afterCfg.dataMode).toBe("api");

    // ③ 订阅已重渲染：重新读取 DOM（live 中由 zustand 订阅触发，此处 act 已 flush）
    expect(container.innerHTML).not.toContain("图表数据");
  });
});
