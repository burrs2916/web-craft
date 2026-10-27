// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table 复选框多选编辑区行为测试（2026-10-20 P1-3）
 *
 * 与发布端 tree-table-checkbox.test.ts（eval 产物）互为两端：
 *  - 点复选框 → 级联勾选（cascadeCheck，勾父铺满全部后代）；
 *  - 半选派生（hasCheckedDescendant）；
 *  - 点复选框不触发行选中/展开；
 *  - 键盘 Space = 级联勾选，Enter 保持选中/展开；
 *  - 老实例（无 showCheckbox）→ 无复选框。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";

const DATA = JSON.stringify([
  { label: "src", type: "目录", size: 40, children: [
    { label: "a.ts", type: "文件", size: 20 },
    { label: "b.ts", type: "文件", size: 30 },
  ] },
  { label: "docs", type: "目录", size: 4 },
]);
const COLS = JSON.stringify([{ field: "type", header: "类型" }]);

let CLIENT_H = 0;
let currentRoot: any = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window.HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() { return CLIENT_H; },
  });
}, 30_000);

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot.unmount());
    currentRoot = null;
  }
  document.body.innerHTML = "";
  CLIENT_H = 0;
});

function mount(config: Record<string, unknown>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeTableRenderer, {
        config, componentId: "c1", mode: "edit", width: 520, height: 320,
      } as any),
    );
  });
  const rowEls = () => Array.from(host.querySelectorAll('[role="treeitem"]')) as any[];
  const rowByKey = (key: string) => rowEls().find((r) => r.getAttribute("data-key") === key);
  const boxOf = (key: string) => rowByKey(key)?.querySelector("[data-wc-box]") as HTMLElement | undefined;
  const labels = () => rowEls().map((r) => (r.querySelector("[data-wc-lbl]")?.textContent ?? ""));
  const fire = (el: HTMLElement | undefined, ev: "click" | "keydown", key = "") => {
    if (!el) throw new Error("元素不存在");
    act(() => {
      el.dispatchEvent(ev === "click"
        ? new MouseEvent("click", { bubbles: true, cancelable: true })
        : new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  };
  const aria = (key: string) => rowByKey(key)?.getAttribute("aria-checked");
  return { host, rowEls, rowByKey, boxOf, labels, fire, aria };
}

describe("树形表格复选框多选（编辑区，P1-3）", () => {
  test("① 点复选框 → 级联勾选（含折叠后代）+ aria 同步", () => {
    const { boxOf, fire, labels, aria } = mount({ data: DATA, columns: COLS, showCheckbox: true, defaultExpandLevel: 0 });
    expect(labels(), "折叠 2 行").toEqual(["src", "docs"]);
    fire(boxOf("0"), "click");
    expect(aria("0"), "勾选 aria=true").toBe("true");
    // 展开 src → 子行已被级联勾上（模型级联，非 DOM 可见性）
    const srcRow = (Array.from(document.querySelectorAll('[role="treeitem"]')) as any[]).find((r) => r.getAttribute("data-key") === "0");
    fire(srcRow, "click");
    expect(labels(), "展开 4 行").toEqual(["src", "a.ts", "b.ts", "docs"]);
    expect(aria("0-0"), "a.ts 被级联勾上").toBe("true");
    expect(aria("0-1"), "b.ts 被级联勾上").toBe("true");
  });

  test("② 半选派生：部分勾子 → 父 mixed", () => {
    const { boxOf, fire, aria } = mount({ data: DATA, columns: COLS, showCheckbox: true, defaultExpandLevel: 99 });
    fire(boxOf("0-0"), "click");
    expect(aria("0"), "父 mixed").toBe("mixed");
    fire(boxOf("0-1"), "click");
    expect(aria("0"), "子全勾 → 父 true").toBe("true");
    fire(boxOf("0-1"), "click");
    expect(aria("0"), "回 mixed").toBe("mixed");
  });

  test("③ 点复选框不触发行选中/展开", () => {
    const { boxOf, fire, labels, rowEls } = mount({ data: DATA, columns: COLS, showCheckbox: true, defaultExpandLevel: 99 });
    fire(boxOf("0"), "click");
    expect(labels(), "勾选不折叠").toEqual(["src", "a.ts", "b.ts", "docs"]);
    expect(rowEls().some((r: any) => r.className.includes("is-sel")), "勾选≠选中").toBe(false);
  });

  test("④ 键盘 Space = 级联勾选；Enter 保持选中/展开", () => {
    const { host, boxOf, fire, labels, aria } = mount({ data: DATA, columns: COLS, showCheckbox: true, defaultExpandLevel: 99 });
    const wrap = host.querySelector('[role="tree"]') as HTMLElement;
    fire(wrap, "keydown", "ArrowDown"); // 聚焦 src
    fire(wrap, "keydown", " "); // Space = 勾选
    expect(aria("0"), "Space 勾选当前行").toBe("true");
    expect(labels(), "Space 不展开").toEqual(["src", "a.ts", "b.ts", "docs"]);
    fire(wrap, "keydown", "Enter"); // Enter = 折叠
    expect(labels(), "Enter 折叠 src").toEqual(["src", "docs"]);
  });

  test("⑤ defaultCheckedKeys 预勾", () => {
    const { boxOf, fire, aria } = mount({ data: DATA, columns: COLS, showCheckbox: true, defaultExpandLevel: 99, defaultCheckedKeys: "0-0" });
    expect(aria("0-0"), "a.ts 预勾").toBe("true");
    expect(aria("0"), "父派生 mixed").toBe("mixed");
  });

  test("⑥ 老实例（无 showCheckbox）→ 无复选框、Space 原语义", () => {
    const { host, boxOf, labels, fire } = mount({ data: DATA, columns: COLS, defaultExpandLevel: 99 });
    expect(boxOf("0"), "老实例无复选框").toBeNull();
    const wrap = host.querySelector('[role="tree"]') as HTMLElement;
    fire(wrap, "keydown", "ArrowDown");
    fire(wrap, "keydown", " "); // 老语义：选中/展开
    expect(labels(), "Space 折叠 src").toEqual(["src", "docs"]);
  });
});
