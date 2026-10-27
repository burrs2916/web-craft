// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table 富渲染列编辑区行为测试（2026-10-21 P2-c）
 *
 * 与发布端 tree-table-rich.test.ts（eval 产物）互为两端：
 *  - link 列 → <a>（activeColor + hover 下划线；openNewTab → target=_blank）；
 *  - image 列 → <img>（1.4em 高）；非法协议（javascript:）→ 不渲染；
 *  - status 列 → 徽标 span（headerBg 底）；
 *  - 点链接不连带选中/展开；编辑态阻断原生跳转（defaultPrevented）；
 *  - 富类型列 + number 格式列混排 → 格式列仍走 treeCellText 格式化（不绕过 P0）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";

const DATA = JSON.stringify([
  { label: "src", size: 1280, url: "https://example.com/src", status: "active", children: [
    { label: "a.ts", size: 512, url: "https://example.com/a", status: "error" },
  ] },
  { label: "docs", size: 64, url: "https://example.com/docs", status: "done" },
]);

let currentRoot: any = null;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; }, 30_000);

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot.unmount());
    currentRoot = null;
  }
  document.body.innerHTML = "";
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
  const click = (el: HTMLElement | undefined) => {
    if (!el) throw new Error("元素不存在");
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => { el.dispatchEvent(ev); });
    return ev;
  };
  return { host, rowEls, rowByKey, labels, click };
}

const base = { data: DATA, defaultExpandLevel: 0, virtual: false };

describe("树形表格富渲染列（编辑区，P2-c）", () => {
  test("① link 列 → <a>（href=值）；非法协议 → #unsafe", () => {
    const { rowByKey } = mount({ ...base, columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]) });
    const link = rowByKey("0")?.querySelector("a") as HTMLElement;
    expect(link, "link 列应渲染 <a>").toBeTruthy();
    expect(link.getAttribute("href")).toBe("https://example.com/src");
    expect(link.textContent).toBe("https://example.com/src");
    // 非法协议 → #unsafe 占位（与发布端 safeUrl 同口径）
    const bad = mount({
      ...base,
      data: JSON.stringify([{ label: "x", url: "javascript:alert(1)" }]),
      columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]),
    });
    const badLink = bad.rowByKey("0")?.querySelector("a") as HTMLElement;
    expect(badLink.getAttribute("href")).toBe("#unsafe");
  });

  test("② image 列 → <img>；非法协议 → 不渲染", () => {
    const { rowByKey } = mount({ ...base, columns: JSON.stringify([{ field: "url", header: "图", type: "image" }]) });
    const img = rowByKey("0")?.querySelector("img") as HTMLElement;
    expect(img, "image 列应渲染 <img>").toBeTruthy();
    expect(img.getAttribute("src")).toBe("https://example.com/src");
    const bad = mount({
      ...base,
      data: JSON.stringify([{ label: "x", url: "javascript:alert(1)" }]),
      columns: JSON.stringify([{ field: "url", header: "图", type: "image" }]),
    });
    expect(bad.rowByKey("0")?.querySelector("img"), "非法协议不应渲染图片").toBeFalsy();
  });

  test("③ status 列 → 徽标 span（文案=值）", () => {
    const { rowByKey } = mount({ ...base, columns: JSON.stringify([{ field: "status", header: "状态", type: "status" }]) });
    // ⚠️ 不得用 row.querySelector("span")——树格里的箭头/标签 span 排在前面；
    // 行子元素序 = [树格, ...数据列格] → 取第 2 个子元素内的 span
    const cells = Array.from(rowByKey("0").children) as HTMLElement[];
    const badge = cells[1].querySelector("span") as HTMLElement;
    expect(badge, "status 列应渲染徽标").toBeTruthy();
    expect(badge.textContent).toBe("active");
  });

  test("④ openNewTab → target=_blank", () => {
    const { rowByKey } = mount({
      ...base, openNewTab: true,
      columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]),
    });
    const link = rowByKey("0")?.querySelector("a") as HTMLElement;
    expect(link.getAttribute("target")).toBe("_blank");
  });

  test("⑤ 点链接 → 不选中/不展开 + 编辑态阻断跳转；点树格照常选中/展开", () => {
    const { rowByKey, labels, click } = mount({
      ...base,
      columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]),
    });
    expect(labels(), "初始折叠 2 行").toEqual(["src", "docs"]);
    const link = rowByKey("0")?.querySelector("a") as HTMLElement;
    const ev = click(link);
    expect(ev.defaultPrevented, "编辑态点链接应阻断原生跳转").toBe(true);
    expect(rowByKey("0").getAttribute("aria-selected"), "点链接不应选中行").toBe("false");
    // ⚠️ 不断 aria-expanded：编辑端该属性语义是「可展开」（expandable）而非「已展开」，
    //    分支行恒 true → 展开态一律用 labels()（子行可见性）断言
    expect(labels(), "点链接不应展开出子行").toEqual(["src", "docs"]);
    // 点树格（非链接区）→ 照常选中 + 展开
    click(rowByKey("0")?.querySelector("[data-wc-tree]"));
    expect(rowByKey("0").getAttribute("aria-selected"), "点树格应选中").toBe("true");
    expect(labels(), "点树格后应展开出子行").toEqual(["src", "a.ts", "docs"]);
  });

  test("⑥ 富类型列 + number 格式列混排 → 格式列仍格式化（不绕过 P0）", () => {
    const { rowByKey } = mount({
      ...base,
      columns: JSON.stringify([
        { field: "size", header: "大小", type: "number", format: "2" },
        { field: "url", header: "链接", type: "link" },
      ]),
    });
    const cells = Array.from(rowByKey("0").children) as HTMLElement[];
    // 行子元素：[树格, size 格, url 格] → size 格应显示 1280.00（treeCellText 带 col 格式化）
    expect(cells[1].textContent, "number 格式列应显示 1280.00").toBe("1280.00");
    expect(cells[2].querySelector("a"), "link 列仍富渲染").toBeTruthy();
    expect(cells[2].querySelector("a").textContent).toBe("https://example.com/src");
  });
});
