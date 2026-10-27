// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-select 编辑区（TreeSelectRenderer）行为契约（2026-10-21 方案 A）
 *
 * 与发布端 tree-select-runtime.test.ts 互为两端。锁：
 *   - 触发器开浮层 → 选项渲染
 *   - P0-3 两端同构：点箭头（data-wc-exp）= 纯展开（不选中、不关浮层）；
 *     点行 = 选中（单选关浮层）
 *   - 点根节点 → 触发器显示根标签（编辑端 treeKeyToLabel 本无 bug，锁住防漂移）
 *   - defaultValue 预选显示
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeSelectRenderer } from "../renderers/TreeSelectRenderer";

const DATA = JSON.stringify([
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public" },
]);

let currentRoot: any = null;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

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
  // 浮层是 Portal（挂 document.body，逃出画布 overflow:hidden 裁剪）→ 全局查
  const panel = () => document.querySelector(".MuiPaper-root") as HTMLElement | null;
  const fire = (el: HTMLElement | undefined | null, ev: "click" | "mousedown") => {
    if (!el) throw new Error("元素不存在");
    act(() => {
      el.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true }));
    });
  };
  return { host, trigger, panel, fire };
}

const labelOf = (host: HTMLElement) =>
  host.querySelector('[role="combobox"] span')?.textContent ?? "";
const rows = (host: HTMLElement) =>
  Array.from(host.querySelectorAll(".MuiPaper-root span")) as HTMLElement[];

describe("tree-select 编辑区行为（方案 A）", () => {
  test("① 触发器点击 → 浮层出现 + 选项渲染", () => {
    const { host, trigger, panel, fire } = mount({});
    fire(trigger(), "click");
    expect(panel(), "浮层应出现").toBeTruthy();
    expect(panel()!.textContent).toContain("src");
    expect(panel()!.textContent).toContain("public");
    void host;
  });

  test("② P0-3：点箭头 → 纯展开（不选中、不关浮层）", () => {
    const { host, trigger, panel, fire } = mount({ defaultExpandLevel: 0 });
    fire(trigger(), "click");
    const rowsAll = () => Array.from(panel()!.querySelectorAll("[data-wc-exp='1']")) as HTMLElement[];
    expect(rowsAll().length, "折叠态应有分支箭头").toBeGreaterThan(0);
    // 第一根箭头 = src 行的箭头
    fire(rowsAll()[0], "click");
    expect(panel()!.textContent, "点箭头应展开出 a.ts").toContain("a.ts");
    expect(labelOf(host), "点箭头不应改变选中").toBe("请选择");
    expect(panel(), "点箭头不应关浮层").toBeTruthy();
  });

  test("③ P0-3：点行（叶子）→ 选中 + 关浮层", () => {
    const { host, trigger, panel, fire } = mount({ defaultExpandLevel: 0 });
    fire(trigger(), "click");
    const arrow = (panel()!.querySelector("[data-wc-exp='1']") as HTMLElement);
    fire(arrow, "click"); // 展开 src
    const leafRow = (Array.from(panel()!.querySelectorAll("span")) as HTMLElement[])
      .find((s) => s.textContent === "a.ts" && !s.getAttribute("data-wc-exp"));
    fire(leafRow, "click");
    expect(labelOf(host), "点行应选中").toBe("a.ts");
    expect(panel(), "单选点行应关浮层").toBeNull();
  });

  test("④ P0-1 防漂移：点根节点 → 触发器显示根标签", () => {
    const { host, trigger, panel, fire } = mount({});
    fire(trigger(), "click");
    const publicRow = (Array.from(panel()!.querySelectorAll("span")) as HTMLElement[])
      .find((s) => s.textContent === "public" && !s.getAttribute("data-wc-exp"));
    fire(publicRow, "click");
    expect(labelOf(host), "根节点选中应显示自身标签（编辑端语义真源）").toBe("public");
  });

  test("⑤ defaultValue 预选 → 初始显示", () => {
    const { host } = mount({ defaultValue: "0-0" });
    expect(labelOf(host), "预选 0-0 应显示 a.ts").toBe("a.ts");
  });

  /* ── P0-4 键盘导航（2026-10-21，与发布端 runtime ⑬⑭⑰ 互为两端）─── */
  const key = (el: HTMLElement, k: string) => {
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    });
  };

  test("⑥ P0-4：打开 → ↓ 移动高亮 → Enter 选中（单选关浮层）", () => {
    const { host, trigger, panel } = mount({ defaultExpandLevel: 0 });
    key(trigger(), "ArrowDown"); // 未打开 → 打开（ACT 初始化到首行 src）
    expect(panel(), "浮层应出现").toBeTruthy();
    key(trigger(), "ArrowDown"); // ACT: src → public
    key(trigger(), "Enter");
    expect(labelOf(host), "Enter 应落选中").toBe("public");
    expect(panel(), "单选 Enter 应关浮层").toBeNull();
  });

  test("⑦ P0-4：→ 展开分支（高亮不动）→ ↓ 进子行 → Enter 选中", () => {
    const { host, trigger, panel } = mount({ defaultExpandLevel: 0 });
    key(trigger(), "ArrowDown"); // ACT=0(src)
    key(trigger(), "ArrowRight"); // 展开 src
    expect(panel()!.textContent, "→ 应展开出子行").toContain("a.ts");
    key(trigger(), "ArrowDown"); // ACT=0-0(a.ts)
    key(trigger(), "Enter");
    expect(labelOf(host), "Enter 应选中子行").toBe("a.ts");
    expect(panel(), "单选 Enter 应关浮层").toBeNull();
  });

  test("⑧ P0-4：← 折叠/回父 + Esc 关闭", () => {
    const { trigger, panel } = mount({ defaultExpandLevel: 0 });
    key(trigger(), "ArrowDown"); // ACT=0(src)
    key(trigger(), "ArrowRight"); // 展开
    expect(panel()!.textContent).toContain("a.ts");
    key(trigger(), "ArrowLeft"); // 折叠
    expect(panel()!.textContent, "← 应折叠子树").not.toContain("a.ts");
    key(trigger(), "Escape");
    expect(panel(), "Esc 应关浮层").toBeNull();
  });

  test("⑨ P0-4：多选折叠分支 Enter = 先展开（不勾选）；已展开再 Enter = toggle 勾选", () => {
    const { host, trigger, panel } = mount({ multiple: true, defaultExpandLevel: 0 });
    key(trigger(), "ArrowDown"); // ACT=0(src)
    key(trigger(), "Enter"); // 2026-10-23 契约：折叠分支 Enter = 只展开（不勾选，与发布端「先展开再选中」同口径）
    expect(panel(), "多选 Enter 不应关浮层").toBeTruthy();
    expect(panel()!.textContent, "多选点分支应展开").toContain("a.ts");
    expect(labelOf(host), "折叠分支 Enter 只展开、不勾选").toBe("请选择");
    key(trigger(), "ArrowDown"); // ACT=0-0
    key(trigger(), "Enter");
    expect(labelOf(host), "叶子 Enter 直接勾选").toBe("a.ts");
    key(trigger(), "ArrowUp"); // ACT 回到 src（已展开）
    key(trigger(), "Enter"); // 已展开分支再 Enter = toggle 勾选
    expect(labelOf(host), "应有两项（按勾选插入序）").toBe("a.ts、src");
    expect(panel()!.textContent, "确定按钮应带计数").toContain("已选 2 项");
  });

  /* ── P1-1 复选框模式（2026-10-21，与发布端 runtime ⑲⑳ 互为两端）─── */
  const rowOf = (panel: HTMLElement, text: string) =>
    (Array.from(panel.querySelectorAll("span")) as HTMLElement[])
      .find((s) => s.textContent === text && !s.getAttribute("data-wc-exp"))!;

  test("⑩ P1-1：勾父 → 后代全勾（is-on）+ 叶子值 + 计数；再勾父 → 全清", () => {
    const { host, trigger, panel, fire } = mount({ multiple: true, checkboxMode: true });
    fire(trigger(), "click");
    const box0 = panel()!.querySelector('[data-wc-box]') as HTMLElement;
    expect(box0, "checkbox 模式行首应有勾框").toBeTruthy();
    fire(rowOf(panel()!, "src"), "click"); // 点父行 = 级联勾选
    const boxes = Array.from(panel()!.querySelectorAll('[data-wc-box]')) as HTMLElement[];
    expect(boxes.length, "每行都有勾框").toBeGreaterThanOrEqual(4);
    // 编辑区走 emotion（element.style 恒空）→ 视觉量值用 getComputedStyle
    expect(getComputedStyle(boxes[0]).backgroundColor, "父框应为选中色").not.toBe("rgba(0, 0, 0, 0)");
    // 选中值 = 叶子（父子不重复计数）
    expect(labelOf(host), "勾父后值应为叶子").toBe("a.ts、b.ts");
    expect(panel()!.textContent, "确定按钮应计叶子键").toContain("已选 2 项");
    fire(rowOf(panel()!, "src"), "click"); // 再点父 = 取消全部
    expect(labelOf(host), "取消父应清空").toBe("请选择");
  });

  test("⑪ P1-1：只勾子 → 父半选 + 点箭头纯展开（不勾选）", () => {
    const { host, trigger, panel, fire } = mount({ multiple: true, checkboxMode: true });
    fire(trigger(), "click");
    fire(rowOf(panel()!, "a.ts"), "click");
    expect(labelOf(host), "只勾子时值为该叶子").toBe("a.ts");
    // 半选：父框底色非透明（emotion class，getComputedStyle 读）
    const boxes = Array.from(panel()!.querySelectorAll('[data-wc-box]')) as HTMLElement[];
    expect(getComputedStyle(boxes[0]).backgroundColor, "父框应为半选色").not.toBe("rgba(0, 0, 0, 0)");
    // 点箭头 = 纯展开（checkbox 模式不因点行展开，箭头才展开）
    fire(panel()!.querySelector("[data-wc-exp='1']") as HTMLElement, "click");
    expect(labelOf(host), "点箭头不改变勾选").toBe("a.ts");
    expect(panel()!.textContent, "子树应折叠").not.toContain("b.ts");
    fire(panel()!.querySelector("[data-wc-exp='1']") as HTMLElement, "click"); // 再点 = 展开
    expect(panel()!.textContent, "子树应展开").toContain("b.ts");
    expect(labelOf(host), "展开仍不改变勾选").toBe("a.ts");
  });

  /* ── P1-2 树连接线（2026-10-22，与发布端 runtime ㉓ / parity ㉔ 互为两端）─── */
  test("⑫ P1-2：连接线（子行 is-sub/末行 is-last + stub 短轨）", () => {
    const { trigger, panel, fire } = mount({ showLine: true, defaultExpandLevel: 0 });
    fire(trigger(), "click");
    // 折叠态：只有根行（层级 0 不画线，与发布端 is-sub 门控同口径）
    expect(panel()!.querySelectorAll(".is-sub").length, "折叠态不应有连接线").toBe(0);
    // 展开 src → 子行带 is-sub；末子行带 is-last
    fire(panel()!.querySelector("[data-wc-exp='1']") as HTMLElement, "click");
    expect(panel()!.querySelectorAll(".is-sub").length, "两个子行都应带连接线").toBe(2);
    // is-last：b.ts（src 的末子）+ public（根的末项）；发布端同口径（is-last 不限层级，竖线段由 is-sub 门控）
    expect(panel()!.querySelectorAll(".is-last").length, "末行应带 is-last").toBe(2);
    // stub：展开的分支行从行心到行底的短轨（i 元素，仅 showLine 渲染）
    expect(panel()!.querySelectorAll("i").length, "展开的支行应渲染 stub").toBeGreaterThanOrEqual(1);
  });

  test("⑬ P1-2：默认关连接线（无 is-sub/is-last/stub，老实例零回归）", () => {
    const { trigger, panel, fire } = mount({ defaultExpandLevel: 0 });
    fire(trigger(), "click");
    fire(panel()!.querySelector("[data-wc-exp='1']") as HTMLElement, "click"); // 展开 src
    expect(panel()!.querySelectorAll(".is-sub").length, "默认不开连接线").toBe(0);
    expect(panel()!.querySelectorAll(".is-last").length, "默认不开连接线").toBe(0);
    expect(panel()!.querySelectorAll("i").length, "默认不开连接线应无 stub").toBe(0);
  });
});
