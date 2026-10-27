// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格 tree-table「树的基本形态」编辑区行为测试（2026-10-20 P2 视觉同构）
 *
 * 与发布端 tree-table-tree.test.ts（eval 产物）互为两端：
 *  - 默认配置（拖到画布的初始状态）就得是一棵有层级的树（分支/箭头/图标/缩进齐备）；
 *  - 点击行可展开/折叠；
 *  - 箭头 16×16 / 叶子圆点 6×6（tree 家族统一视觉）；
 *  - 选中行标签文字转 activeColor；
 *  - showLine 连接线：子层级树列带 is-sub；
 *  - 老实例（无 showLine）→ 无连接线。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";
import { registerTableComponents } from "../registerTableComponents";
import { componentRegistry } from "../registry";

registerTableComponents();

const NESTED = JSON.stringify([
  { label: "src", icon: "folder", type: "目录", size: 1280, children: [
    { label: "a.ts", icon: "description", type: "文件", size: 512 },
    { label: "b.ts", icon: "description", type: "文件", size: 256 },
  ] },
  { label: "docs", icon: "folder", type: "目录", size: 64 },
]);
const COLS = JSON.stringify([{ field: "type", header: "类型" }]);

let currentRoot: any = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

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
  const treeCellOf = (key: string) => rowByKey(key)?.querySelector("[data-wc-tree]") as HTMLElement | undefined;
  const fire = (el: HTMLElement | undefined, ev: "click" | "keydown", key = "") => {
    if (!el) throw new Error("元素不存在");
    act(() => {
      el.dispatchEvent(ev === "click"
        ? new MouseEvent("click", { bubbles: true, cancelable: true })
        : new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  };
  return { host, rowEls, rowByKey, labels, treeCellOf, fire };
}

/** 注册表里的 defaultConfig（= 用户拖到画布上的初始状态） */
const registeredDefault = () => JSON.parse(JSON.stringify(componentRegistry.get("tree-table")!.defaultConfig ?? {}));

describe("树形表格树的基本形态（编辑区）", () => {
  test("① 默认配置就得是一棵有层级的树（分支/箭头/图标/缩进齐备）", () => {
    const { rowEls, rowByKey } = mount(registeredDefault());
    const rows = rowEls();
    expect(rows.length, "默认数据应有多行").toBeGreaterThan(3);
    // 箭头：分支节点有 16×16 展开箭头
    const arrow = rowByKey("0")?.querySelector("svg");
    expect(arrow?.getAttribute("width"), "箭头应 16×16").toBe("16");
    // 节点图标：默认数据配了 icon → 渲染 MUI 图标
    expect(rowByKey("0")?.querySelector("svg[data-testid]"), "应渲染节点图标").toBeTruthy();
    // 层级缩进：子行的树列 padding-left 更大（编辑区走 sx → emotion 注入样式，需读计算值）
    const padOf = (k: string) => {
      const el = rowByKey(k)?.querySelector("[data-wc-tree]") as HTMLElement | undefined;
      return el ? getComputedStyle(el).paddingLeft : "";
    };
    expect(padOf("0"), "根层缩进").toBe("6px");
    expect(padOf("0-0"), "子层缩进应更大").not.toBe("6px");
  });

  test("② 点击行 → 展开 / 折叠", () => {
    const { rowByKey, labels, fire } = mount({ data: NESTED, columns: COLS, defaultExpandLevel: 0, virtual: false });
    expect(labels(), "默认全折叠").toEqual(["src", "docs"]);
    fire(rowByKey("0"), "click");
    expect(labels(), "点击 src 应展开子层").toEqual(["src", "a.ts", "b.ts", "docs"]);
    fire(rowByKey("0"), "click");
    expect(labels(), "再点应折叠").toEqual(["src", "docs"]);
  });

  test("③ 叶子圆点 6×6（tree 家族统一视觉）", () => {
    const { rowByKey } = mount({ data: NESTED, columns: COLS, defaultExpandLevel: 99, virtual: false });
    // 叶子行的圆点（docs 是根层叶子）
    const dot = rowByKey("1")?.querySelector("svg");
    expect(dot?.getAttribute("width"), "叶子圆点应 6×6").toBe("6");
  });

  test("④ 选中行标签文字转 activeColor（tree 家族同口径）", () => {
    const { rowByKey, fire } = mount({ data: NESTED, columns: COLS, defaultExpandLevel: 99, virtual: false });
    const lbl = () => rowByKey("0")?.querySelector("[data-wc-lbl]") as HTMLElement;
    fire(rowByKey("0"), "click");
    const color = getComputedStyle(lbl()).color;
    // activeColor 默认 #2196F3 → rgb(33, 150, 243)
    expect(color, "选中后标签应为主色").toBe("rgb(33, 150, 243)");
  });

  test("⑤ showLine → 子层级树列带 is-sub（连接线判据）", () => {
    const { rowByKey, treeCellOf } = mount({ data: NESTED, columns: COLS, showLine: true, defaultExpandLevel: 99, virtual: false });
    expect(treeCellOf("0-0")?.className, "子行树列应带 is-sub").toContain("is-sub");
    expect(treeCellOf("0")?.className, "根行树列不应带 is-sub").not.toContain("is-sub");
  });

  test("⑥ 老实例（无 showLine）→ 无连接线", () => {
    const { rowByKey, treeCellOf } = mount({ data: NESTED, columns: COLS, defaultExpandLevel: 99, virtual: false });
    expect(treeCellOf("0-0")?.className, "老实例无 is-sub").not.toContain("is-sub");
  });

  test("⑦ showIcon=false → 分支节点不画叶子圆点（与发布端同口径）", () => {
    const { rowByKey, treeCellOf } = mount({ data: NESTED, columns: COLS, showIcon: false, defaultExpandLevel: 99, virtual: false });
    // 箭头/叶子圆点是「带 width 属性的内联 svg」；节点图标是 MUI svg（无 width、带 data-testid）→ 用 width 区分
    const markerSvgs = (key: string) =>
      Array.from(treeCellOf(key)?.querySelectorAll("svg") ?? []).filter((s) => s.getAttribute("width"));
    // 分支节点（src）：发布端 showIcon 关 → 箭头位什么都不画 → 编辑端也不能多画叶子圆点
    expect(markerSvgs("0").length, "分支节点在 showIcon 关闭时不应有任何标记").toBe(0);
    // 叶子节点（docs）：仍应有 6×6 圆点
    expect(markerSvgs("1").length, "叶子节点应有 1 个圆点").toBe(1);
    expect(markerSvgs("1")[0]?.getAttribute("width"), "叶子圆点仍应 6×6").toBe("6");
  });

  test("⑧ 加载失败文案取自配置（与发布端 LAZY_ERROR_TEXT 同源）", () => {
    // 编辑端硬编码「加载失败」→ 发布端是「加载失败，点击重试」→ 两端漂移。
    // 现在编辑端读 s.errorText（面板可配，默认与发布端一致）。
    const def = componentRegistry.get("tree-table")!;
    const fields = (def.configSchema ?? []) as any[];
    const errField = fields.find((f) => f.key === "errorText");
    expect(errField, "面板应暴露 errorText").toBeTruthy();
    expect(errField.label, "label 与 tree-async 同名同义").toBe("加载失败文案");
    expect(errField.group, "组与 tree-async 同名同义").toBe("加载态");
    expect(errField.defaultValue, "默认文案与发布端一致").toBe("加载失败，点击重试");
    const loadField = fields.find((f) => f.key === "loadingText");
    expect(loadField?.defaultValue, "默认加载文案与发布端一致").toBe("加载中…");
  });
});
