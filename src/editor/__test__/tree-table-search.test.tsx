// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table 内置搜索过滤编辑区行为测试（2026-10-20 P1-4）
 *
 * 与发布端 tree-table-search.test.ts（eval 产物）互为两端：
 *  - 搜索框渲染在 role=tree 键盘容器之外；
 *  - 输入关键字 → 过滤（filterTreeNodes 同口径）+ 命中自动展开（collectMatchedKeys）；
 *  - 命中文字高亮；
 *  - 无匹配 → 显示 noMatchText；
 *  - 清空 → 恢复原树与原展开态；
 *  - 老实例（无 searchable）→ 无搜索框。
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
  const labels = () => rowEls().map((r) => (r.querySelector("[data-wc-lbl]")?.textContent ?? ""));
  const searchInput = () => (host.querySelector("input[type=text]") as HTMLInputElement) ?? null;
  const treeEl = () => host.querySelector('[role="tree"]') as HTMLElement | null;
  const emptyText = () => (host.querySelector("[class*='MuiBox-root']") ? "" : "");
  /** 模拟用户打字（走 React 受控通道：原生 setter + input 事件） */
  const type = (kw: string) => {
    const input = searchInput();
    if (!input) throw new Error("搜索框不存在");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, kw);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const hlOf = (key: string) => rowByKey(key)?.querySelector("[data-wc-lbl] span")?.textContent ?? null;
  return { host, rowEls, rowByKey, labels, searchInput, treeEl, type, hlOf };
}

const CFG = { data: DATA, columns: COLS, searchable: true, defaultExpandLevel: 0 };

describe("树形表格内置搜索过滤（编辑区，P1-4）", () => {
  test("① 搜索框渲染在键盘容器之外", () => {
    const { searchInput, treeEl } = mount(CFG);
    const input = searchInput();
    expect(input, "应渲染搜索框").not.toBeNull();
    expect(input?.getAttribute("placeholder"), "占位文案").toBe("搜索节点");
    expect(treeEl()?.contains(input!), "搜索框不得在 role=tree 内").toBe(false);
  });

  test("② 输入关键字 → 过滤（父链保留 + 无关剪枝）", () => {
    const { labels, type, rowByKey } = mount(CFG);
    expect(labels(), "初始折叠 2 行").toEqual(["src", "docs"]);
    type("a.ts");
    expect(labels(), "过滤后 2 行").toEqual(["src", "a.ts"]);
    expect(rowByKey("0-1"), "b.ts 应被剪掉").toBeUndefined();
    expect(rowByKey("1"), "docs 应被剪掉").toBeUndefined();
  });

  test("③ 命中自动展开 + 命中文字高亮", () => {
    const { type, rowByKey, hlOf } = mount(CFG);
    type("a.ts");
    expect(rowByKey("0-0"), "命中项应可见").toBeTruthy();
    expect(hlOf("0-0"), "命中段应高亮").toBe("a.ts");
    expect(hlOf("0"), "父链不应高亮").toBeNull();
  });

  test("④ 无匹配 → 显示 noMatchText（可配）", () => {
    const { type, labels, host } = mount({ ...CFG, noMatchText: "找不到啦" });
    type("zzz");
    expect(labels(), "无匹配无行").toEqual([]);
    expect(host.textContent, "应显示无匹配提示").toContain("找不到啦");
  });

  test("⑤ 清空关键字 → 恢复原树与原展开态", () => {
    const { type, labels } = mount(CFG);
    type("a.ts");
    expect(labels(), "过滤中").toEqual(["src", "a.ts"]);
    type("");
    expect(labels(), "清空后回到原树（全折叠）").toEqual(["src", "docs"]);
  });

  test("⑥ 老实例（无 searchable）→ 无搜索框", () => {
    const { searchInput } = mount({ data: DATA, columns: COLS, defaultExpandLevel: 0 });
    expect(searchInput(), "老实例无搜索框").toBeNull();
  });
});
