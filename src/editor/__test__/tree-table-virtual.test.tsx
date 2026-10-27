// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table 虚拟滚动编辑区行为测试（2026-10-19 虚拟化下沉首个接入点）
 *
 * 锁五条：
 * ① virtual:true（新实例默认）→ 只渲染窗口内 12 行（rowH28/overscan3/视口未测出回落 6 行）；
 * ② 滚动后切片跟随（scrollTop=1400 → 第 47..58 行）；
 * ③ 真实视口（clientHeight=320）→ 18 行；
 * ④ 老实例（无 virtual 键）→ 全量渲染，行为零变化；
 * ⑤ 空数据 → 空态。
 *
 * 与 codegen 端契约（tree-table-parity ⑨⑩）互为两端：编辑器走 useTreeWindowing，
 * 产物走 vpaint，两者同口径（ROW_H*6 兜底 / 钳制 / 占位守恒）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";

const ROWS = 100;
const DATA = JSON.stringify(
  Array.from({ length: ROWS }, (_, i) => ({
    label: `行-${String(i).padStart(2, "0")}`,
    type: "文件",
    size: i,
  })),
);
const COLS = JSON.stringify([
  { field: "type", header: "类型", width: "100px", align: "left", visible: true },
]);

/** clientHeight 桩值（测试③ 改成 320 模拟真实视口） */
let CLIENT_H = 0;
/** scrollTop 桩存储（jsdom 无布局，原 setter 会把值钳回 0） */
const scrollTopStore = new WeakMap();
let currentRoot: any = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window.HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() { return CLIENT_H; },
  });
  Object.defineProperty(window.HTMLElement.prototype, "scrollTop", {
    configurable: true,
    get() { return scrollTopStore.get(this) ?? 0; },
    set(v) { scrollTopStore.set(this, v); },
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
    labels: () => (host.textContent || "").match(/行-\d\d/g) || [],
    scrollEl: () => host.querySelector('[data-tree-scroll="1"]') as HTMLElement,
  };
}

describe("树形表格虚拟滚动（编辑区，2026-10-19）", () => {
  test("① virtual:true → 只渲染窗口内 12 行", () => {
    // 视口未测出（clientHeight=0）→ 回落 rowH*6=168 → count = ceil(168/28) + 3*2 = 12
    const { host, labels } = mount({ data: DATA, columns: COLS, virtual: true });
    expect(labels().length, "只应渲染 12 行").toBe(12);
    expect(host.textContent, "首行应渲染").toContain("行-00");
    expect(host.textContent, "第 12 行不应渲染").not.toContain("行-12");
    expect(host.textContent, "中部落点不应渲染").not.toContain("行-50");
  });

  test("② 滚动后切片跟随", () => {
    const { host, labels, scrollEl } = mount({ data: DATA, columns: COLS, virtual: true });
    const el = scrollEl();
    expect(el, "滚动容器应挂 data-tree-scroll 锚点").toBeTruthy();
    act(() => {
      el.scrollTop = 1400; // 第 50 行顶 → first=47（overscan 3）→ end=59
      el.dispatchEvent(new window.Event("scroll", { bubbles: true }));
    });
    expect(host.textContent, "窗口首行应跟随").toContain("行-47");
    expect(host.textContent, "窗口末行应跟随").toContain("行-58");
    expect(host.textContent, "窗口上方不应渲染").not.toContain("行-46");
    expect(host.textContent, "窗口下方不应渲染").not.toContain("行-59");
    expect(labels().length, "仍只渲染 12 行").toBe(12);
  });

  test("③ 真实视口 clientHeight=320 → 18 行", () => {
    CLIENT_H = 320;
    // count = ceil(320/28) + 3*2 = 12 + 6 = 18
    const { labels } = mount({ data: DATA, columns: COLS, virtual: true });
    expect(labels().length, "真实视口应渲染 18 行").toBe(18);
  });

  test("④ 老实例（无 virtual 键）→ 全量渲染零变化", () => {
    const { labels } = mount({ data: DATA, columns: COLS });
    expect(labels().length, "老实例应全量渲染 100 行").toBe(ROWS);
  });

  test("⑤ 行数少于窗口 → 全渲染且切片不越界", () => {
    // 5 行 < 窗口 12 行：end 应钳到 rows.length，不出现负占位/undefined 行
    const small = JSON.stringify(
      Array.from({ length: 5 }, (_, i) => ({ label: `行-${String(i).padStart(2, "0")}`, type: "文件", size: i })),
    );
    const { host, labels } = mount({ data: small, columns: COLS, virtual: true });
    expect(labels().length, "少于窗口应全渲染").toBe(5);
    expect(host.textContent).toContain("行-04");
    // 空静态数据在静态模式刻意回落默认占位树（resolveTreeData 既有设计），
    // 空态只出现在接口模式空返回 —— 由 table-empty-text 契约覆盖，此处不重复。
  });

  test("⑥ 横向滚动结构：表头在滚动容器内 + sticky + inner max-content（P0-3）", () => {
    const { host, scrollEl } = mount({ data: DATA, columns: COLS });
    const scroller = scrollEl();
    expect(scroller, "滚动容器应挂 data-tree-scroll 锚点").toBeTruthy();
    // 表头必须是滚动容器的**后代**（sticky 常驻 + 横向同步的前提）
    const header = scroller.querySelector("div");
    expect(header, "滚动容器内应有内容层").toBeTruthy();
    // 表头 sticky：定位 + 不透明底色（行内容从底下过不能透）
    // ⚠️ MUI sx 经 emotion 走样式表（非 inline style）→ 断言必须走 getComputedStyle
    const head = scroller.firstElementChild?.firstElementChild as HTMLElement;
    expect(head, "inner 内首子节点应为表头").toBeTruthy();
    expect(getComputedStyle(head).position, "表头应 sticky").toBe("sticky");
    expect(getComputedStyle(head).backgroundColor, "表头应有底色").toBeTruthy();
    // inner：max-content + min-width:100%（窄铺满、宽整体横滚）
    const inner = scroller.firstElementChild as HTMLElement;
    expect(getComputedStyle(inner).width).toBe("max-content");
    expect(getComputedStyle(inner).minWidth).toBe("100%");
  });
});
