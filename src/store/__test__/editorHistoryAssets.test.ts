/**
 * P1-2 / P1-12 契约锁：编辑器撤销栈的快照面 + 挪层的父子同层。
 *
 * P1-2 的缺陷形态很阴险：theme_set / api_set / datasource_* / event_* 这些动作
 * **会调 pushHistory**（占了一格栈），但快照里只有 components / layers /
 * canvasConfig ⇒ Ctrl+Z **什么也没恢复**。用户看到的是「按了 Ctrl+Z 没反应」，
 * 而且第一次按是**空按**（把 redo 栈也清空了）。
 *
 * P1-12 的缺陷形态是数据丢失：挪层只改父件的 layerId，子件留在旧层；而
 * removeLayer 是按 layerId 连带删组件的 ⇒ 日后删旧层会把子件一起删掉，
 * 父件的孩子凭空消失。
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useEditorStore } from "../editorStore";
import { createInitialState } from "../editorStore/initialState";
import { createDefaultLayer } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

function resetStore() {
  // 注意：replace 必须为 false —— 整体替换会把 store 的 **actions** 一起冲掉
  // （getState().pushHistory 直接变 undefined）。合并才是"重置数据面、留动作面"。
  useEditorStore.setState(createInitialState() as never);
}

function comp(id: string, over: Partial<SceneComponent> = {}): SceneComponent {
  return {
    id,
    type: "text",
    name: id,
    transform: { x: 0, y: 0, width: 100, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
    layerId: "L1",
    parentId: null,
    children: [],
    visible: true,
    locked: false,
    zIndex: 1,
    config: { content: id },
    ...over,
  } as SceneComponent;
}

beforeEach(() => {
  resetStore();
});

describe("editorStore 撤销栈 · 资产面入快照（P1-2）", () => {
  it("改数据源 → Ctrl+Z 真的撤得回来（不再空按）", () => {
    useEditorStore.getState().addDataSource({ name: "指标", dataMode: "static" } as never);
    const created = useEditorStore.getState().dataSources[0];
    expect(created).toBeTruthy();

    expect(useEditorStore.getState().canUndo()).toBe(true);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().dataSources).toHaveLength(0);
  });

  it("改全局 API 配置 → Ctrl+Z 撤得回来", () => {
    useEditorStore.getState().setApiConfig({ baseUrl: "https://api.x.test" });
    expect(useEditorStore.getState().apiConfig.baseUrl).toBe("https://api.x.test");
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().apiConfig.baseUrl).toBe("");
  });

  it("加事件绑定 → Ctrl+Z 撤得回来", () => {
    useEditorStore.getState().addEventBinding({
      targetAction: "navigate",
      sourceComponentId: "c1",
      sourceEvent: "click",
      targetComponentId: "c2",
      params: { url: "/x" },
    } as never);
    expect(useEditorStore.getState().eventBindings).toHaveLength(1);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().eventBindings).toHaveLength(0);
  });

  it("加站点事件定义 → Ctrl+Z / redo 都覆盖第五个资产面", () => {
    const created = useEditorStore.getState().addEventDefinition({ name: "隐藏卡片", sourceEvent: "onClick" });
    expect(useEditorStore.getState().eventDefinitions).toHaveLength(1);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().eventDefinitions).toHaveLength(0);
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().eventDefinitions[0]?.id).toBe(created.id);
  });

  it("改主题 → Ctrl+Z 撤得回来（含「主题从无到有」这一侧）", () => {
    useEditorStore.getState().setSceneTheme({ color: { primary: "#f00" } } as never);
    expect(useEditorStore.getState().theme).toBeTruthy();
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().theme).toBeNull();
  });

  it("redo 也把四个资产面带回去（不是只回组件）", () => {
    useEditorStore.getState().setApiConfig({ baseUrl: "https://api.x.test" });
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().apiConfig.baseUrl).toBe("");
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().apiConfig.baseUrl).toBe("https://api.x.test");
  });

  it("快照是拷贝不是引用：改完资产后，before 面必须还是旧值", () => {
    useEditorStore.getState().pushHistory("update");
    const entry = useEditorStore.getState().history[0]; // 手动推的一格，专测「快照是拷贝」
    useEditorStore.getState().setApiConfig({ baseUrl: "https://api.x.test" });
    expect((entry.apiConfigBefore as { baseUrl: string }).baseUrl).toBe("");
  });

  it("旧快照（没有资产面键）undo 时不许把资产回退成空态", () => {
    // setApiConfig 自己会 pushHistory 一格；把这格改造成「旧格式」（没有四个资产面的键）
    useEditorStore.getState().setApiConfig({ baseUrl: "https://api.x.test" });
    // （走 setState 而非直接赋值 —— immer middleware 会 freeze state，直接改会抛只读错误）
    useEditorStore.setState((s) => ({
      history: s.history.map((e, i) =>
        i === s.history.length - 1
          ? { ...e, apiConfigBefore: undefined, dataSourcesBefore: undefined, eventBindingsBefore: undefined, eventDefinitionsBefore: undefined, themeBefore: undefined }
          : e,
      ),
    }) as never);
    useEditorStore.getState().undo();
    // 旧快照撤不回来是已知的，但**不能把资产清空**
    expect(useEditorStore.getState().apiConfig.baseUrl).toBe("https://api.x.test");
  });
});

describe("editorStore 挪层 · 父子必须同层（P1-12）", () => {
  it("挪父件 → 整棵子树的 layerId 跟着走（否则删旧层会连带删掉子件）", () => {
    const layers = [createDefaultLayer("默认图层", "layer", null, true), createDefaultLayer("内容层", "layer", null, false)];
    useEditorStore.setState({
      layers,
      components: [
        comp("p", { layerId: layers[0].id, children: ["kid"] }),
        comp("kid", { layerId: layers[0].id, parentId: "p" }),
        comp("grandkid", { layerId: layers[0].id, parentId: "kid" }),
      ],
    } as never);

    useEditorStore.getState().moveComponentToLayer("p", layers[1].id);

    const byId = new Map(useEditorStore.getState().components.map((c) => [c.id, c.layerId]));
    expect(byId.get("p")).toBe(layers[1].id);
    expect(byId.get("kid")).toBe(layers[1].id);
    expect(byId.get("grandkid")).toBe(layers[1].id);
  });

  it("删旧层不再连带删掉已经挪走的子件（数据丢失的那条链断掉了）", () => {
    const layers = [createDefaultLayer("默认图层", "layer", null, true), createDefaultLayer("内容层", "layer", null, false)];
    useEditorStore.setState({
      layers,
      components: [
        comp("p", { layerId: layers[0].id, children: ["kid"] }),
        comp("kid", { layerId: layers[0].id, parentId: "p" }),
      ],
    } as never);

    useEditorStore.getState().moveComponentToLayer("p", layers[1].id);
    useEditorStore.getState().removeLayer(layers[0].id);

    const ids = useEditorStore.getState().components.map((c) => c.id);
    expect(ids).toContain("p");
    expect(ids).toContain("kid"); // 修前：子件留在旧层 ⇒ 删旧层时被连带删掉
  });
});
