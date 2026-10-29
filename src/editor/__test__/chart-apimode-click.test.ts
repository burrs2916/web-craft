/**
 * 真实点击链路锁：在 API 面板**真实渲染 ComponentApiSection**，找到「接口读取」芯片并派发
 * 真实 click 事件，验证① store 真的写入 dataMode=api、② 编辑区「图表数据」随之消失。
 *
 * 与 chart-apimode-live.test.ts 的区别：live 版直接调 `updateComponentConfig` 动作（绕过 UI），
 * 本文件走**真实点击芯片**——专门验证「点芯片 → compUpdate → 写回」这一段是否真通，
 * 是用户「点了没反应 / 编辑区没隐藏」的最忠实复现。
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
import { ComponentApiSection } from "../panels/EditorApiConfigPanel/ComponentApiSection";
import { EditorPropertyPanelContent } from "../panels/EditorPropertyPanel";

const TRANSFORM = { ...createDefaultTransform(), width: 280, height: 56 };

describe("柱状图：真实点击「接口读取」芯片 → 编辑区隐藏静态数据编辑器", () => {
  let apiContainer: HTMLDivElement;
  let propContainer: HTMLDivElement;
  let apiRoot: Root;
  let propRoot: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    registerChartComponents();
  }, 120_000);

  beforeEach(() => {
    apiContainer = document.createElement("div");
    propContainer = document.createElement("div");
    document.body.appendChild(apiContainer);
    document.body.appendChild(propContainer);
    apiRoot = createRoot(apiContainer);
    propRoot = createRoot(propContainer);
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
  });

  afterEach(() => {
    act(() => {
      apiRoot.unmount();
      propRoot.unmount();
    });
    apiContainer.remove();
    propContainer.remove();
  });

  test("点击「接口读取」芯片后，store 写入 dataMode=api 且编辑区「图表数据」消失", () => {
    act(() => {
      apiRoot.render(React.createElement(ComponentApiSection, { componentId: "c1" }));
    });
    act(() => {
      propRoot.render(React.createElement(EditorPropertyPanelContent));
    });

    expect(propContainer.innerHTML).toContain("图表数据");

    // 找到「接口读取」芯片并真实点击（派发会冒泡到 React 根容器的合成事件）
    const chips = Array.from(apiContainer.querySelectorAll(".MuiChip-root")) as HTMLElement[];
    const apiChip = chips.find((c) => (c.textContent ?? "").includes("接口读取"));
    expect(apiChip, "应在 API 面板找到「接口读取」芯片").toBeTruthy();

    act(() => {
      apiChip!.click();
    });

    // ① store 是否真的写入 dataMode=api
    const cfg = useEditorStore.getState().components.find((c) => c.id === "c1")!.config;
    expect(cfg.dataMode).toBe("api");

    // ② 编辑区「图表数据」是否消失
    expect(propContainer.innerHTML).not.toContain("图表数据");
  });
});
