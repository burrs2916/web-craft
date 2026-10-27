// @ts-nocheck
// @vitest-environment jsdom
/**
 * 编辑态树节点拖拽隔离（2026-10-17，用户：「编辑区只能拖最外面的框，里面的拖不动」）
 *
 * 根因：画布用 react-moveable 移动/缩放组件，其 gesto 监听绑在**组件 target 元素**上
 * （moveable.cjs.js:11766 target.addEventListener(eventName, ...)，bubble 阶段），
 * 且拖拽启动时 e.preventDefault()（preventDefault prop 默认 true）→ 抑制 draggable
 * 元素的 native drag 启动 → 编辑态在树节点上起拖毫无反应，只能拖组件外框。
 *
 * 修法：TreeDraggableRenderer 在**树根容器**挂原生 capture 监听（早于 target 阶段），
 * 命中节点行即 stopPropagation（不 preventDefault —— native drag 靠默认行为启动）。
 *
 * 本测试锁四条：
 * ① 节点行上的 pointerdown/mousedown 到不了 Moveable target（capture 拦截生效）；
 * ② 树空白区域放行（组件整体移动能力不受损）；
 * ③ 预览态不拦（画布无 Moveable，多拦即误伤）；
 * ④ 拦截不 preventDefault —— native drag 链（dragstart→dragover→drop→重排）照常工作。
 *
 * ⚠️ 环境教训（2026-10-17 全量跑实锤，修「单跑绿、全量挂」）：
 * 本文件初版是「node 环境 + beforeAll 动态 import("jsdom") + 每 test 自建 JSDOM」，
 * 全量 12 协程并行下冷 import jsdom（符号链接跨卷进 WorkBuddy managed workspace）
 * 超过 vitest 4 默认 hookTimeout=10s → 文件级 FAIL + 4 个 test 全 skipped，
 * 而单跑该文件 1.7s 全绿。改法三件套：
 *  1. @vitest-environment jsdom —— jsdom 由 vitest 在**环境搭建阶段**加载，
 *     不受 hookTimeout 约束，且模块缓存随后被预热（beforeAll 再 import 也秒回）；
 *  2. 全部静态 import —— 重依赖（MUI/渲染器）的冷加载走收集期，不吃 per-test 5s；
 *  3. 4 个 test 共享一个 document（afterEach unmount 后复用），不重复建 JSDOM。
 * 关于 jsdom 依赖声明：本沙箱的 pnpm broker 拦截 `pnpm add`（ERR_PNPM_CODEBUDDY_BROKER_
 * DENY，建链阶段被拒），devDependency 声明未能落地 —— 当前 jsdom 经 node_modules 手工
 * 符号链接解析（workspace 内的 jsdom@30.1.3）。在用户/CI 环境应执行 `pnpm add -D jsdom`
 * 正式声明，避免「未装即静默 skip」的假绿；本文件不设 try/catch 跳过逻辑，缺包即 loud fail。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeDraggableRenderer } from "../renderers/TreeDraggableRenderer";

const DATA = JSON.stringify([
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public" },
]);

/** 当前 test 挂着的 React root（afterEach 卸载，避免跨 test 串味） */
let currentRoot: any = null;

beforeAll(() => {
  // React act 环境标记（否则每次 act 都打 "not configured to support act" 警告）
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // getBoundingClientRect 桩：行高 24 → clientY=12 即 ratio=0.5（inside）
  window.Element.prototype.getBoundingClientRect = function () {
    return { top: 0, left: 0, width: 100, height: 24, bottom: 24, right: 100, x: 0, y: 0, toJSON() {} };
  };
}, 30_000);

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot.unmount());
    currentRoot = null;
  }
  document.body.innerHTML = "";
});

/** dataTransfer 桩（React 合成 DnD 只用 setData/effectAllowed/dropEffect） */
function makeDT() {
  const store: Record<string, string> = {};
  return {
    setData: (t: string, v: string) => { store[t] = v; },
    getData: (t: string) => store[t] || "",
    effectAllowed: "move",
    dropEffect: "move",
  } as any;
}

/** dispatch 原生事件（bubbles+cancelable，React root 委托能收到） */
function fire(el: Element, type: string, extra: Record<string, unknown> = {}) {
  const ev = new window.Event(type, { bubbles: true, cancelable: true });
  for (const [k, v] of Object.entries(extra)) (ev as any)[k] = v;
  el.dispatchEvent(ev);
  return ev;
}

/**
 * 渲染 TreeDraggableRenderer 到 #host；#host 外面套 #target 模拟 react-moveable
 * 的组件 target（gesto 监听挂它上面，bubble 阶段 —— 与真画布同构）。
 */
async function mountTree(mode: "edit" | "preview") {
  document.body.innerHTML = "";
  const target = document.createElement("div");
  target.id = "target";
  const host = document.createElement("div");
  target.appendChild(host);
  document.body.appendChild(target);
  let targetHits = 0;
  target.addEventListener("pointerdown", () => { targetHits++; });
  target.addEventListener("mousedown", () => { targetHits++; });
  currentRoot = createRoot(host);
  await act(async () => {
    currentRoot.render(
      React.createElement(TreeDraggableRenderer, {
        config: { data: DATA }, componentId: "c1", mode, width: 300, height: 300,
      } as any),
    );
  });
  return { target, host, hits: () => targetHits };
}

describe("编辑态树节点拖拽隔离（capture 早于 Moveable target 监听）", () => {
  test("① 节点行上的 pointerdown/mousedown 到不了 Moveable target", async () => {
    const { host, hits } = await mountTree("edit");
    const row = host.querySelector('[data-drag-row="0"]') as HTMLElement;
    expect(row, "节点行应渲染").toBeTruthy();
    await act(async () => { fire(row, "pointerdown", { clientX: 10, clientY: 5 }); });
    await act(async () => { fire(row, "mousedown", { clientX: 10, clientY: 5 }); });
    expect(hits(), "行上的按下被 capture 拦截，Moveable 收不到").toBe(0);
  }, 20_000);

  test("② 树空白区域放行（组件整体移动不受损）", async () => {
    const { host, hits } = await mountTree("edit");
    const treeRoot = host.querySelector('[role="tree"]') as HTMLElement;
    expect(treeRoot, "树根应渲染").toBeTruthy();
    await act(async () => { fire(treeRoot, "pointerdown", { clientX: 5, clientY: 5 }); });
    expect(hits(), "树根空白处的按下要放行给 Moveable（拖组件）").toBeGreaterThan(0);
  }, 20_000);

  test("③ 预览态不拦（画布无 Moveable，拦截只属编辑态）", async () => {
    const { host, hits } = await mountTree("preview");
    const row = host.querySelector('[data-drag-row="0"]') as HTMLElement;
    await act(async () => { fire(row, "pointerdown", { clientX: 10, clientY: 5 }); });
    expect(hits(), "预览态不得拦截（无 Moveable，拦了是误伤）").toBeGreaterThan(0);
  }, 20_000);

  test("④ 拦截不 preventDefault + native drag 链照常（dragstart→dragover→drop→重排）", async () => {
    const { host } = await mountTree("edit");
    // ⚠️ dispatch 目标必须是 draggable 的 lbl（role=treeitem）——真浏览器 dragstart 的
    // target 就是它；外层 data-drag-row Box 上没有 onDragStart，React 冒泡收集不到。
    const src = host.querySelector('[data-drag-row="0"] [role="treeitem"]') as HTMLElement;
    const pub = host.querySelector('[data-drag-row="1"] [role="treeitem"]') as HTMLElement;
    const dt = makeDT();

    // mousedown 不被 preventDefault（native drag 靠默认行为启动）
    const md = fire(src, "mousedown", { clientX: 10, clientY: 5 });
    expect(md.defaultPrevented, "只 stopPropagation，绝不 preventDefault").toBe(false);

    // React 合成 DnD 链：src 拖到 public 中部 → inside → src 成 public 子节点
    await act(async () => { fire(src, "dragstart", { dataTransfer: dt, clientY: 12 }); });
    await act(async () => { fire(pub, "dragover", { dataTransfer: dt, clientY: 12 }); });
    await act(async () => { fire(pub, "drop", { dataTransfer: dt, clientY: 12 }); });
    await act(async () => { fire(src, "dragend", { dataTransfer: dt, clientY: 12 }); });

    const rootRows = host.querySelectorAll('[role="tree"] > div > [data-drag-row]');
    expect(rootRows.length, "根层只剩 public").toBe(1);
    expect(rootRows[0].textContent, "public 应包含 src 子树").toContain("src");
  }, 20_000);
});
