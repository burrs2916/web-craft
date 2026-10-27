// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-select 浮层 Portal 不得触发 "Invalid prop children" 警告（2026-10-23 回归锁）
 *
 * 根因：`createPortal(...)` 返回的是 portal 对象（`$$typeof = REACT_PORTAL_TYPE`）。
 *   它此前的代码里是根 `<Box>`（rootRef Box）的直接子节点，而 MUI Box 的
 *   `PropTypes.node` 只认 `REACT_ELEMENT_TYPE`（React.isValidElement）→ 对 portal
 *   对象判「非 ReactNode」→ 每次打开浮层都刷一条
 *   "Warning: Failed prop type: Invalid prop `children` supplied to ForwardRef(Box)"。
 *   （React reconciler 本身能正确渲染 portal，仅 dev 态 propTypes 误报。）
 * 修复：把 `createPortal(...)` 包一层 `<>{...}</>` Fragment，让 Box 收到合法元素，
 *   DOM/行为零变化。
 *
 * 独立成文件（而非并进 tree-select-editor.test.tsx）：React 对重复 warning 去重，
 * 只有在「本进程首次打开浮层」时装着 spy 才能稳定捕获回归——单独文件 = 干净进程。
 */
import { describe, test, expect, beforeAll, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeSelectRenderer } from "../renderers/TreeSelectRenderer";

const DATA = JSON.stringify([
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public" },
]);

let currentRoot: any = null;
const consoleErrors: string[] = [];

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // 首渲染前装 spy：捕获本进程第一条（也是唯一一条，React 去重）prop 警告
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    consoleErrors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(" "));
  });
});

afterEach(() => {
  if (currentRoot) { act(() => currentRoot.unmount()); currentRoot = null; }
  document.body.innerHTML = "";
});

function mount(config: Record<string, unknown>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeSelectRenderer, {
        config: { data: DATA, ...config },
        componentId: "c1", mode: "edit", width: 260, height: 40,
      } as any),
    );
  });
  const trigger = () => host.querySelector('[role="combobox"]') as HTMLElement;
  const panel = () => document.querySelector(".MuiPaper-root") as HTMLElement | null;
  const fire = (el: HTMLElement) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  return { host, trigger, panel, fire };
}

describe("tree-select 浮层 Portal prop 警告回归（2026-10-23）", () => {
  test("打开浮层（Portal 挂 body）不得产生 Invalid prop children 警告", () => {
    const { trigger, panel, fire } = mount({});
    fire(trigger());
    expect(panel(), "浮层应出现").toBeTruthy();
    const bad = consoleErrors.filter((e) => /Failed prop type|Invalid prop `children`/i.test(e));
    expect(bad, "Portal 作为 Box 子节点不得触发 Invalid children 警告").toEqual([]);
  });

  test("多选 + 复选框 + 连接线全开，打开浮层同样无警告", () => {
    const { trigger, panel, fire } = mount({ multiple: true, checkboxMode: true, showLine: true });
    fire(trigger());
    expect(panel(), "浮层应出现").toBeTruthy();
    const bad = consoleErrors.filter((e) => /Failed prop type|Invalid prop `children`/i.test(e));
    expect(bad, "全功能浮层不得触发 Invalid children 警告").toEqual([]);
  });
});
