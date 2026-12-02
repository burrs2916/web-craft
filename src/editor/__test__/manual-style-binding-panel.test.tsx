// @ts-nocheck
// @vitest-environment jsdom
/**
 * 刀 94（㉑ 第二段）人手面板契约锁：人改得了 AI 写的件级样式与件级数据绑定。
 *
 * 锁的是"人手与 AI 同一把尺、同一层、同一半边"这套契约在 UI 落点上成立：
 *  ① 写值 → 落到 desktop 基线，撤销一格退回（store 先 pushHistory 再写的承诺）；
 *  ② 布局键/chrome 键人手也拒（理由原样点名），且拒收 = 零写入；
 *  ③ 删到空 ⇒ 字段整个清掉（⑰"删不掉"那本账不许在人手面板重演）；
 *  ④ 平板/手机断点只写覆盖层的 style 半边，transform 半边与桌面基线零触碰（⑳ 的地盘）；
 *  ⑤ 覆盖段"与基线同值"被拦并点名（同 AI 门 redundant-override）；
 *  ⑥ 绑定：新增走 upsert 生 id、同 targetProperty 人手加也是替换、删空清字段；
 *  ⑦ 人手独有的自由度只有 transform（闸门注释承诺的落点），编辑 = 指哪改哪保留原 id；
 *  ⑧ AI 门拒的 innerHTML，面板同样拒。
 *
 * 注：画布"当拍可见"（sx 展开真落 DOM）jsdom 测不到，仍挂在接手卡 §3 真机账。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useEditorStore } from "../../store/editorStore";
import { EditorPropertyPanelContent } from "../panels/EditorPropertyPanel";

let currentRoot = null;

beforeAll(() => {
  (globalThis).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot.unmount());
    currentRoot = null;
  }
  document.body.innerHTML = "";
  useEditorStore.setState({ components: [], selection: { selectedIds: [] }, activeBreakpoint: "desktop", dataSources: [] });
});

function baseComp(patch = {}) {
  return {
    id: "c1", type: "text", name: "文本", layerId: "l1", zIndex: 1, locked: false, visible: true,
    transform: { x: 0, y: 0, width: 100, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
    config: {},
    ...patch,
  };
}

function mount(compPatch = {}, extraState = {}) {
  useEditorStore.setState({
    components: [baseComp(compPatch)],
    selection: { selectedIds: ["c1"] },
    activeBreakpoint: "desktop",
    dataSources: [
      { id: "ds1", name: "源一", dataMode: "static", staticData: [] },
      { id: "ds2", name: "源二", dataMode: "api", apiUrl: "https://x.test/y" },
    ],
    ...extraState,
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(React.createElement(EditorPropertyPanelContent));
  });
  return host;
}

const stored = () => useEditorStore.getState().components.find((c) => c.id === "c1");

/** 两个新区默认折叠 —— 点开它（同时兑现"不扰既有布局"这条红线的存在性检查） */
function expand(host, titleStart) {
  const titles = [...host.querySelectorAll(".pp-section-title")];
  const t = titles.find((el) => (el.textContent || "").startsWith(titleStart));
  expect(t, `应存在分组「${titleStart}」`).toBeTruthy();
  act(() => { t.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
}

function setInput(host, testId, value) {
  const el = host.querySelector(`[data-testid="${testId}"]`);
  expect(el, `应存在输入 ${testId}`).toBeTruthy();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return el;
}

function blur(el) {
  act(() => { el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
}

function click(host, testId) {
  const el = host.querySelector(`[data-testid="${testId}"]`);
  expect(el, `应存在按钮 ${testId}`).toBeTruthy();
  act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
}

const errText = (host, id) => host.querySelector(`[data-testid="${id}"]`)?.textContent || "";

describe("刀 94 · 件级样式人手面板", () => {
  test("① 改值落基线 + 撤销一格退回（写值与 Ctrl+Z 同账）", () => {
    const host = mount({ style: { opacity: "0.4" } });
    expand(host, "件级样式");
    const input = host.querySelector('[data-testid="style-value-opacity"]');
    expect(input.value).toBe("0.4");
    blur(setInput(host, "style-value-opacity", "0.6"));
    expect(stored().style.opacity).toBe("0.6");
    const st = useEditorStore.getState();
    expect(st.undo, "undo 应存在").toBeTypeOf("function");
    act(() => st.undo());
    expect(stored().style.opacity, "一次撤销就该退回 AI/人手写的上一值").toBe("0.4");
  });

  test("② 布局键与 chrome 键人手也拒，且零写入", () => {
    const host = mount();
    expand(host, "件级样式");
    setInput(host, "style-new-key", "width");
    setInput(host, "style-new-val", "300px");
    click(host, "style-add");
    expect(errText(host, "style-error")).toContain("几何事实");
    expect(stored().style ?? {}, "拒收必须零写入").toEqual({});
    setInput(host, "style-new-key", "outline");
    setInput(host, "style-new-val", "none");
    click(host, "style-add");
    expect(errText(host, "style-error")).toContain("选择框");
    expect(stored().style ?? {}).toEqual({});
  });

  test("③ 删掉最后一键 ⇒ style 字段整个清掉（不留空对象）", () => {
    const host = mount({ style: { opacity: "0.5" } });
    expand(host, "件级样式");
    click(host, "style-del-opacity");
    expect(stored().style).toBeUndefined();
  });

  test("④ 平板断点只写覆盖层 style 半边：transform 半边与桌面基线零触碰", () => {
    const host = mount(
      { style: { color: "#111" }, responsiveOverrides: { tablet: { transform: { x: 9 } } } },
      { activeBreakpoint: "tablet" },
    );
    expand(host, "件级样式");
    expect(host.textContent).toContain("平板覆盖");
    setInput(host, "style-new-key", "opacity");
    setInput(host, "style-new-val", "0.8");
    click(host, "style-add");
    const c = stored();
    expect(c.responsiveOverrides.tablet.style.opacity).toBe("0.8");
    expect(c.responsiveOverrides.tablet.transform.x, "⑳ 的地盘不许碰").toBe(9);
    expect(c.style.color, "桌面基线不许被动").toBe("#111");
    // 删掉覆盖键 ⇒ 回到基线（键整个退掉，transform 半边仍在）
    click(host, "style-del-opacity");
    expect(stored().responsiveOverrides.tablet.style).toBeUndefined();
    expect(stored().responsiveOverrides.tablet.transform.x).toBe(9);
  });

  test("⑤ 覆盖值与桌面基线同值 ⇒ 拦下并点名（同 AI 门 redundant-override）", () => {
    const host = mount({ style: { color: "#111" } }, { activeBreakpoint: "tablet" });
    expand(host, "件级样式");
    setInput(host, "style-new-key", "color");
    setInput(host, "style-new-val", "#111");
    click(host, "style-add");
    expect(errText(host, "style-error")).toContain("与桌面基线同值");
    expect(stored().responsiveOverrides?.tablet?.style).toBeUndefined();
  });
});

describe("刀 94 · 件级数据绑人手面板", () => {
  test("⑥a 列表看得见：AI 写的绑定用人话展示（源名 + 字段）", () => {
    const host = mount({ bindings: [{ id: "b1", sourceId: "ds1", field: "title", targetProperty: "textContent", type: "value" }] });
    expand(host, "数据绑定");
    expect(host.textContent).toContain("textContent ← 源一.title");
  });

  test("⑥b 新增走 upsert 生 id；⑥c 删空 ⇒ bindings 字段清掉", () => {
    const host = mount();
    expand(host, "数据绑定");
    click(host, "binding-add-open");
    setInput(host, "binding-source", "ds1");
    setInput(host, "binding-field", "num");
    setInput(host, "binding-target", "value");
    click(host, "binding-save");
    expect(stored().bindings.length).toBe(1);
    expect(stored().bindings[0].id).toBe("c1-bind-1");
    expect(stored().bindings[0].sourceId).toBe("ds1");
    click(host, "binding-del-c1-bind-1");
    expect(stored().bindings, "删空要清字段（⑰ 不重演）").toBeUndefined();
  });

  test("⑥d 同 targetProperty 人手加 = 替换（与 AI 门同一语义，不留两条打架）", () => {
    const host = mount({ bindings: [{ id: "b-old", sourceId: "ds1", field: "a", targetProperty: "textContent", type: "value" }] });
    expand(host, "数据绑定");
    click(host, "binding-add-open");
    setInput(host, "binding-source", "ds2");
    setInput(host, "binding-target", "textContent");
    click(host, "binding-save");
    expect(stored().bindings.length).toBe(1);
    expect(stored().bindings[0].sourceId).toBe("ds2");
  });

  test("⑦ 编辑 = 指哪改哪：保留原 id；人手独有自由度 = transform 可填", () => {
    const host = mount({ bindings: [{ id: "b1", sourceId: "ds1", field: "t", targetProperty: "textContent", type: "value" }] });
    expand(host, "数据绑定");
    click(host, "binding-edit-b1");
    expect(host.querySelector('[data-testid="binding-source"]').value).toBe("ds1");
    setInput(host, "binding-transform", "Number(value) * 2");
    click(host, "binding-save");
    const c = stored();
    expect(c.bindings.length).toBe(1);
    expect(c.bindings[0].id, "编辑不许造第二条").toBe("b1");
    expect(c.bindings[0].transform, "闸门给 AI 拒的 transform，人手面板按承诺可写").toBe("Number(value) * 2");
  });

  test("⑧ AI 门拒的 innerHTML，面板同样拒且零写入", () => {
    const host = mount();
    expand(host, "数据绑定");
    click(host, "binding-add-open");
    setInput(host, "binding-source", "ds1");
    setInput(host, "binding-target", "innerHTML");
    click(host, "binding-save");
    expect(errText(host, "binding-error")).toContain("innerHTML");
    expect(stored().bindings ?? [], "拒收必须零写入").toEqual([]);
  });
});
