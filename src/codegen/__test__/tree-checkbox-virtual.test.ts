// @vitest-environment jsdom
import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/** 20 个根，每根 5 子 → 展开后 120 个可见节点（远超窗口，逼出切片） */
function bigTree() {
  const roots: Array<{ label: string; children: Array<{ label: string }> }> = [];
  for (let i = 0; i < 20; i++) {
    const children = [];
    for (let j = 0; j < 5; j++) children.push({ label: `r${i}-c${j}` });
    roots.push({ label: `root${i}`, children });
  }
  return roots;
}

const TOTAL_NODES = 20 + 20 * 5; // 120

const renderStatic = (config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [], pageStyles: [] };
  const comp: any = {
    id: "c1", type: "tree-checkbox", name: "cb",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      virtual: true,
      virtualRowHeight: 28,
      overscan: 3,
      defaultExpandLevel: 99,
      data: JSON.stringify(bigTree()),
      ...config,
    },
  };
  return getCodegen("tree-checkbox")!(comp, sink as never);
};

/** 把静态虚拟产物挂载进 jsdom 并执行内联脚本（<script> 经 innerHTML 不自动执行，手动跑） */
const runStatic = (html: string): string => {
  const noStyle = html.replace(/<style[\s\S]*?<\/style>/g, "");
  const scripts = [...noStyle.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const markup = noStyle.replace(/<script>[\s\S]*?<\/script>/g, "");
  document.body.innerHTML = markup;
  for (const s of scripts) new Function(s)();
  const m = html.match(/id="([^"]+)"/)!;
  return m[1];
};

const clickEl = (el: Element) => {
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
};

describe("复选框树 虚拟滚动（codegen 产物实证 · 2026-10-20）", () => {
  test("① 静态虚拟产物含窗口化内核 + 首渲只渲染切片（非全量 120 行）", () => {
    const html = renderStatic({});
    expect(html, "应含虚拟开关 VIRTUAL").toContain("var VIRTUAL = true;");
    expect(html, "应含窗口化 paintRows").toContain("paintRows");
    expect(html, "应含首渲 cbRender").toContain("cbRender(CB_TREE)");
    expect(html, "应含键映射级联 toggleCheck").toContain("toggleCheck");
    expect(html, "应含容器级点选委托哨兵 __cbclick").toContain("__cbclick");

    const uid = runStatic(html);
    const root = document.getElementById(uid)!;
    const rendered = root.querySelectorAll(`.${uid}-lbl`).length;
    // jsdom 无布局 → clientHeight 回落 200，可见 ~7 行 + overscan 3 → 远少于 120
    expect(rendered, `窗口化应只渲染切片而非全量 120 行（实渲 ${rendered}）`).toBeLessThan(TOTAL_NODES);
    expect(rendered, "窗口化至少应渲染若干行").toBeGreaterThan(0);
    // 应出现 padTop/padBot 占位（窗口化特征）
    const pads = root.querySelectorAll("div").length;
    expect(pads, "应有 padTop/padBot 占位 div").toBeGreaterThan(rendered);
  });

  test("② 级联勾选：点击父 box → 父与全部后代 box 标 is-checked", () => {
    const html = renderStatic({});
    const uid = runStatic(html);
    const root = document.getElementById(uid)!;
    // 首窗口含 root0(idx0) 与其子 0-0..0-4(idx1-5)
    const parentLbl = root.querySelector(`.${uid}-lbl[data-key="0"]`)!;
    const parentBox = parentLbl.querySelector(`.${uid}-box`)!;
    clickEl(parentBox);
    // 重渲后父与后代均勾上
    const p = root.querySelector(`.${uid}-lbl[data-key="0"]`)!;
    const c = root.querySelector(`.${uid}-lbl[data-key="0-2"]`)!;
    expect(p.querySelector(`.${uid}-box`)!.classList.contains("is-checked"), "父节点应 is-checked").toBe(true);
    expect(c.querySelector(`.${uid}-box`)!.classList.contains("is-checked"), "后代 0-2 应 is-checked（级联铺满）").toBe(true);
    expect(p.classList.contains("is-checked"), "父 lbl 应 is-checked").toBe(true);
  });

  test("③ 半选推导：级联勾选后再取消某子 → 父转 is-half", () => {
    const html = renderStatic({});
    const uid = runStatic(html);
    const root = document.getElementById(uid)!;
    const parentBox = root.querySelector(`.${uid}-lbl[data-key="0"] .${uid}-box`)!;
    clickEl(parentBox); // 全勾 root0
    const childBox = root.querySelector(`.${uid}-lbl[data-key="0-2"] .${uid}-box`)!;
    clickEl(childBox); // 取消 0-2
    const p = root.querySelector(`.${uid}-lbl[data-key="0"]`)!;
    expect(p.querySelector(`.${uid}-box`)!.classList.contains("is-half"), "父应转 is-half").toBe(true);
    expect(p.querySelector(`.${uid}-box`)!.classList.contains("is-checked"), "父不应再 is-checked").toBe(false);
  });

  test("④ 键盘：方向键移焦点 + Enter 级联勾选焦点节点", () => {
    const html = renderStatic({});
    const uid = runStatic(html);
    const root = document.getElementById(uid)!;
    const fireKey = (key: string) => {
      root.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
    };
    fireKey("ArrowDown"); // 焦点 → root0
    expect(root.getAttribute("aria-activedescendant"), "焦点应落到 root0").toBe(`${uid}-node-0`);
    fireKey("Enter"); // 级联勾选 root0
    const p = root.querySelector(`.${uid}-lbl[data-key="0"]`)!;
    expect(p.querySelector(`.${uid}-box`)!.classList.contains("is-checked"), "Enter 应级联勾选焦点节点").toBe(true);
    // 焦点与勾选分离：仅方向键不应勾选
    fireKey("ArrowDown");
    const next = root.querySelector(`.${uid}-lbl[data-key="1"]`)!;
    expect(next.querySelector(`.${uid}-box`)!.classList.contains("is-checked"), "仅移焦点不应勾选下一节点").toBe(false);
  });

  test("⑤ 接口模式虚拟产物：root=el 别名 + CB_TREE 赋值 + 窗口化内核齐备（不崩语法）", () => {
    const sink: any = { pageScripts: [], pageStyles: [] };
    const comp: any = {
      id: "c1", type: "tree-checkbox", name: "cb",
      transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 400 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
      config: {
        virtual: true, virtualRowHeight: 28, overscan: 3,
        apiUrl: "/api/tree", dataMode: "api",
        data: JSON.stringify(bigTree()),
      },
    };
    const html = getCodegen("tree-checkbox")!(comp, sink as never);
    expect(html, "API 虚拟应含 root=el 别名").toContain("var root = el;");
    expect(html, "API 虚拟应含 CB_TREE=nodes 赋值").toContain("CB_TREE = nodes;");
    expect(html, "API 虚拟应含窗口化 VIRTUAL").toContain("var VIRTUAL = true;");
  });
});
