// @vitest-environment jsdom
/**
 * P1-10 甲 · 层 3 组件级动作「产物级」契约锁。
 *
 * 与 componentActions.test.ts 的区别：那个文件锁的是**源码接线**（词表 / case 集合 /
 * 全局入口字符串），这个文件锁的是**生成出来的脚本真的能在 DOM 里跑通**。
 * 源码有 case 不等于产物有行为 —— switcher 脚本是否注入、幂等守卫是否挡住、
 * execAction 传的 targetId 是否是组件 id、动作序列 steps 是否走同一条执行链，
 * 只有把 inlineScript + pageScripts 一起塞进 DOM 并派发真实事件才验得出来。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { generateEventsScript } from "../../codegen/scaffold/events";
import { buildModalSwitcherScript } from "../../editor/utils/modalSwitcher";
import { buildDrawerSwitcherScript } from "../../editor/utils/drawerSwitcher";
import { buildTabSwitcherScript } from "../../editor/utils/tabSwitcher";
import type { EventBinding } from "../../types/editor";

const IDS = ["__wcModalInit", "__wcDrawerInit", "__wcTabSwitcherInit",
  "__wcOpenModal", "__wcCloseModal", "__wcOpenDrawer", "__wcCloseDrawer", "__wcSwitchTab"];

const DOM = `
  <button data-component-id="btn1" id="btn1">go</button>
  <button data-component-id="btn2" id="btn2">go2</button>
  <div data-component-id="modal1" data-modal-id="m1" data-modal-open="false">
    <div data-modal-overlay style="display:none"></div>
    <div data-modal-content style="display:none"></div>
  </div>
  <div data-component-id="drawer1" data-drawer-id="d1" data-drawer-open="false" data-drawer-direction="right">
    <div data-drawer-overlay style="display:none"></div>
    <div data-drawer-content style="display:none"></div>
  </div>
  <div data-component-id="tabs1" data-tabs-id="tabs1" data-active-tab="0" data-active-tab-id="t1">
    <div data-tabs-content="true">
      <div data-tab-pane data-tab-pane-id="t1" style="display:block">A</div>
      <div data-tab-pane data-tab-pane-id="t2" style="display:none">B</div>
    </div>
    <button data-tab-link data-tab-id="t1" data-tab-active="true"><span>1</span></button>
    <button data-tab-link data-tab-id="t2" data-tab-active="false"><span>2</span></button>
  </div>`;

function binding(over: Partial<EventBinding>): EventBinding {
  return {
    id: "b1",
    enabled: true,
    triggerSource: "interaction",
    sourceComponentId: "btn1",
    sourceEvent: "click",
    targetComponentId: "modal1",
    targetAction: "openModal",
    params: {},
    ...over,
  } as unknown as EventBinding;
}

/** 把生成的脚本按发布页的真实装载方式执行：pageScripts 先落，事件脚本后落。 */
function boot(bindings: EventBinding[], withSwitchers = true): void {
  document.body.innerHTML = DOM;
  if (withSwitchers) {
    for (const src of [buildModalSwitcherScript(), buildDrawerSwitcherScript(), buildTabSwitcherScript()]) {
      new Function(src)();
    }
  }
  const inline = generateEventsScript(bindings).inlineScript;
  new Function(inline)();
}

function click(id = "btn1"): void {
  document.getElementById(id)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

beforeEach(() => {
  for (const k of IDS) delete (window as unknown as Record<string, unknown>)[k];
  document.body.innerHTML = "";
  // jsdom 默认没有 rAF（drawer 的展开动画要用），给个同步 stub 不影响状态断言
  if (typeof window.requestAnimationFrame !== "function") {
    (window as unknown as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => { cb(); return 1; };
  }
  vi.restoreAllMocks();
});

describe("组件级动作 · 发布产物运行时", () => {
  it("openModal / closeModal：点击后 data-modal-open 真的翻转，overlay/content 真的显示", () => {
    boot([binding({ targetAction: "openModal", params: { modalId: "m1" } })]);
    const modal = document.querySelector('[data-modal-id="m1"]')!;
    expect(modal.getAttribute("data-modal-open")).toBe("false");

    click();
    expect(modal.getAttribute("data-modal-open")).toBe("true");
    expect((modal.querySelector("[data-modal-overlay]") as HTMLElement).style.display).toBe("block");
    expect((modal.querySelector("[data-modal-content]") as HTMLElement).style.display).toBe("flex");

    boot([
      binding({ targetAction: "closeModal", params: { modalId: "m1" } }),
    ]);
    // 重新 boot 会重建 DOM，改成同一页内先开再关：用第二个按钮绑关闭动作
    boot([
      binding({ targetAction: "openModal", params: { modalId: "m1" } }),
      binding({ id: "b2", sourceComponentId: "btn2", targetAction: "closeModal", params: { modalId: "m1" } }),
    ]);
    click();
    expect(document.querySelector('[data-modal-id="m1"]')!.getAttribute("data-modal-open")).toBe("true");
    click("btn2");
    expect(document.querySelector('[data-modal-id="m1"]')!.getAttribute("data-modal-open")).toBe("false");
  });

  it("openDrawer / closeDrawer：点击后 data-drawer-open 真的翻转", () => {
    boot([
      binding({ targetAction: "openDrawer", params: { drawerId: "d1" } }),
      binding({ id: "b2", sourceComponentId: "btn2", targetAction: "closeDrawer", params: { drawerId: "d1" } }),
    ]);
    const drawer = () => document.querySelector('[data-drawer-id="d1"]')!;
    expect(drawer().getAttribute("data-drawer-open")).toBe("false");
    click();
    expect(drawer().getAttribute("data-drawer-open")).toBe("true");
    expect((drawer().querySelector("[data-drawer-overlay]") as HTMLElement).style.display).toBe("block");
    click("btn2");
    expect(drawer().getAttribute("data-drawer-open")).toBe("false");
  });

  it("switchTab：targetComponentId 作为 tabsId 定位到容器，pane/button 状态一起切", () => {
    boot([binding({
      targetComponentId: "tabs1",
      targetAction: "switchTab",
      params: { tabId: "t2" },
    })]);
    const root = document.querySelector('[data-tabs-id="tabs1"]')!;
    expect(root.getAttribute("data-active-tab-id")).toBe("t1");
    click();
    expect(root.getAttribute("data-active-tab-id")).toBe("t2");
    const p1 = root.querySelector('[data-tab-pane-id="t1"]') as HTMLElement;
    const p2 = root.querySelector('[data-tab-pane-id="t2"]') as HTMLElement;
    expect(p1.style.display).toBe("none");
    expect(p2.style.display).toBe("block");
    expect(root.querySelector('[data-tab-id="t2"]')!.getAttribute("data-tab-active")).toBe("true");
    expect(root.querySelector('[data-tab-id="t1"]')!.getAttribute("data-tab-active")).toBe("false");
  });

  it("动作序列 steps 里的组件动作同样走 execAction（不是只有单动作路径通）", () => {
    boot([binding({
      targetAction: "openModal",
      params: {},
      actions: [
        { targetComponentId: "modal1", targetAction: "openModal", params: { modalId: "m1" } },
        { targetComponentId: "tabs1", targetAction: "switchTab", params: { tabId: "t2" } },
      ],
    } as unknown as Partial<EventBinding>)]);
    click();
    expect(document.querySelector('[data-modal-id="m1"]')!.getAttribute("data-modal-open")).toBe("true");
    expect(document.querySelector('[data-tabs-id="tabs1"]')!.getAttribute("data-active-tab-id")).toBe("t2");
  });

  it("场景没有 switcher 脚本时诚实 warn，且绝不伪造成功（DOM 原地不动）", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    boot([binding({ targetAction: "openModal", params: { modalId: "m1" } })], false);
    click();
    expect(document.querySelector('[data-modal-id="m1"]')!.getAttribute("data-modal-open")).toBe("false");
    expect(warn.mock.calls.some((c) => String(c[0]).includes("组件动作不可用"))).toBe(true);
  });

  it("条目 id 参数为空时诚实 warn，不拿 undefined 去 querySelector", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    boot([binding({ targetAction: "openModal", params: {} })]);
    click();
    expect(document.querySelector('[data-modal-id="m1"]')!.getAttribute("data-modal-open")).toBe("false");
    expect(warn.mock.calls.some((c) => String(c[0]).includes("组件动作缺参数"))).toBe(true);
  });
});
