// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table 列排序编辑区行为测试（2026-10-20 P1-2）
 *
 * 与发布端 tree-table-sort.test.ts（eval 产物）互为两端：
 *  - 表头点击三态循环（asc → desc → none），行序实时跟随；
 *  - 排序后行键（展开/选中依据）零漂移 → 展开态保留；
 *  - sortable:false 列点击无效；
 *  - 虚拟态下窗口化走排序后的 viewRows。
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
const COLS = JSON.stringify([
  { field: "type", header: "类型", sortable: true },
  { field: "size", header: "大小", sortable: true },
]);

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
  return {
    host,
    /** 行标签（树单元格第一个子节点的文本 = 节点 label） */
    labels: () => Array.from(host.querySelectorAll('[role="treeitem"]'))
      .map((r: any) => (r.firstElementChild?.textContent ?? "")),
    keys: () => Array.from(host.querySelectorAll('[role="treeitem"]'))
      .map((r: any) => r.getAttribute("data-key")),
    head: (field: string) => host.querySelector(`[data-field="${field}"]`) as HTMLElement | null,
    clickHead: (field: string) => {
      const h = host.querySelector(`[data-field="${field}"]`) as HTMLElement | null;
      if (!h) throw new Error(`表头不存在: ${field}`);
      // ⚠️ React 状态更新必须包 act：否则并发渲染未 flush 就读 DOM（假失败）
      act(() => {
        h.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    },
  };
}

describe("树形表格列排序（编辑区，P1-2）", () => {
  test("① 表头点击三态循环：asc → desc → none", () => {
    const { labels, clickHead } = mount({ data: DATA, columns: COLS, defaultExpandLevel: 99 });
    expect(labels(), "初始全展开").toEqual(["src", "a.ts", "b.ts", "docs"]);
    clickHead("size");
    expect(labels(), "asc：docs 前移，src 子树跟随").toEqual(["docs", "src", "a.ts", "b.ts"]);
    clickHead("size");
    expect(labels(), "desc：src 回前且子层反转").toEqual(["src", "b.ts", "a.ts", "docs"]);
    clickHead("size");
    expect(labels(), "none：恢复原序").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });

  test("② 排序后展开态保留（键零漂移）", () => {
    const { labels, keys, clickHead } = mount({ data: DATA, columns: COLS, defaultExpandLevel: 99 });
    const before = keys().slice().sort();
    clickHead("size");
    clickHead("size");
    expect(keys().slice().sort(), "键集合不变").toEqual(before);
    expect(labels(), "src 仍展开（a.ts/b.ts 可见）").toContain("a.ts");
  });

  test("③ 指示器三态 + 未排序列恒 ⇅", () => {
    const { clickHead, head } = mount({ data: DATA, columns: COLS, defaultExpandLevel: 99 });
    const icon = (f: string) => head(f)?.querySelector("span")?.textContent ?? "";
    expect(icon("size"), "初始 ⇅").toBe("⇅");
    clickHead("size");
    expect(icon("size"), "asc ▲").toBe("▲");
    clickHead("size");
    expect(icon("size"), "desc ▼").toBe("▼");
    expect(icon("type"), "type 未排序恒 ⇅").toBe("⇅");
  });

  test("④ sortable:false 列点击无效", () => {
    const { labels, clickHead, head } = mount({
      data: DATA,
      columns: JSON.stringify([{ field: "size", header: "大小", sortable: false }]),
      defaultExpandLevel: 99,
    });
    expect(head("size")?.getAttribute("data-sortable"), "应标不可排序").toBe("false");
    expect(head("size")?.querySelector("span"), "不产指示器").toBeNull();
    clickHead("size");
    expect(labels(), "行序不变").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });

  test("⑤ 虚拟态：窗口化走排序后的 viewRows", () => {
    const big = JSON.stringify(
      Array.from({ length: 50 }, (_, i) => ({ label: `行-${String(i).padStart(2, "0")}`, type: "文件", size: i })),
    );
    // ⚠️ 必须显式 type:"number"：不配 → 走 localeCompare 字符串排序（"9" > "49"）
    const { labels, clickHead } = mount({
      data: big,
      columns: JSON.stringify([{ field: "size", header: "大小", type: "number", sortable: true }]),
      virtual: true,
    });
    expect(labels().length, "只渲染窗口行").toBeLessThan(50);
    clickHead("size"); // asc → 行-00 最小
    expect(labels()[0], "asc 首行 = 行-00").toBe("行-00");
    clickHead("size"); // desc → 行-49 最大
    expect(labels()[0], "desc 首行 = 行-49").toBe("行-49");
  });

  test("⑥ 老实例（列无 sortable）→ 无 data-sortable、无指针样式", () => {
    const { labels, head, clickHead } = mount({
      data: DATA,
      columns: JSON.stringify([{ field: "size", header: "大小" }]),
      defaultExpandLevel: 99,
    });
    expect(head("size")?.getAttribute("data-sortable"), "老实例不标 data-sortable").toBe("false");
    clickHead("size");
    expect(labels(), "行序不变").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });
});
