// @vitest-environment jsdom
/**
 * 树形表格 tree-table 键盘导航行为测试（2026-10-20 P0-4）
 *
 * 范式：eval 真实产物 + 派发真实键盘事件（字符串级 parity 断言不了行为）。
 * 与 tree-keyboard.test.ts（tree/tree-menu 契约）互为家族：
 *  - 焦点恒在容器（role="tree" tabindex=0），行 role="treeitem" + aria-expanded/aria-selected；
 *  - ArrowDown/Up 移动、ArrowRight 展开/进入、ArrowLeft 折叠/回退、Home/End 跳首尾；
 *  - Enter/Space 与点击同判据（SEL 为唯一真源，重吐 is-sel / aria-selected）；
 *  - 虚拟态滚动跟随（__ensureVisible 读 .-body）；只读态全屏蔽。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const DATA = JSON.stringify([
  { label: "src", type: "目录", size: 1, children: [
    { label: "a.ts", type: "文件", size: 2 },
    { label: "b.ts", type: "文件", size: 3 },
  ] },
  { label: "docs", type: "目录", size: 4 },
]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: DATA,
      columns: JSON.stringify([{ field: "type", header: "类型" }]),
      defaultExpandLevel: 0,
      ...config,
    },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

/** ⚠️ 行选择器必须用 role 属性：class*="-row" 会误匹配 -rows 容器 */
const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const selIdx = () => rowEls().findIndex((r) => r.className.includes("is-sel"));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

afterEach(() => {
  document.documentElement.innerHTML = "";
});

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) {
    eval(s.textContent || "");
  }
  const wrap = document.querySelector('[role="tree"]') as HTMLElement;
  const body = document.querySelector('[class$="-body"]') as HTMLElement;
  return {
    wrap,
    body,
    key: (k: string) => wrap.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })),
    /** 模拟浏览器：程序设 scrollTop 后异步派发 scroll（VSCROLL 只在 scroll 监听里更新） */
    flushScroll: () => body.dispatchEvent(new Event("scroll")),
  };
}

describe("tree-table 键盘导航（发布端行为，P0-4）", () => {
  test("① 容器 ARIA + 初始折叠", () => {
    const { wrap } = boot(render({}));
    expect(wrap.getAttribute("role")).toBe("tree");
    expect(wrap.getAttribute("tabindex")).toBe("0");
    expect(rowEls().length, "defaultExpandLevel:0 → 全折叠 2 行").toBe(2);
    expect(rowEls()[0].getAttribute("role")).toBe("treeitem");
  });

  test("② ArrowDown/Up 移动选中（SEL 唯一真源 → is-sel + aria-selected 同步）", () => {
    const { key } = boot(render({}));
    key("ArrowDown");
    expect(selIdx(), "首个 Down 落到第 0 行").toBe(0);
    expect(rowEls()[0].getAttribute("aria-selected")).toBe("true");
    key("ArrowDown");
    expect(selIdx(), "再 Down 落到第 1 行").toBe(1);
    expect(rowEls()[0].getAttribute("aria-selected"), "旧行 aria 应清除").toBe("false");
    key("ArrowUp");
    expect(selIdx(), "Up 回第 0 行").toBe(0);
  });

  test("③ ArrowRight 展开 / ArrowLeft 折叠", () => {
    const b = boot(render({}));
    b.key("ArrowDown"); // 先聚焦首行（src，分支）——无焦点时 ArrowRight 按 ARIA 家族口径只聚焦不展开
    b.key("ArrowRight"); // → 展开
    expect(rowEls().length, "展开 src 后 4 行").toBe(4);
    expect(rowEls()[0].className.includes("is-open"), "src 应 is-open").toBe(true);
    expect(rowEls()[0].getAttribute("aria-expanded"), "aria-expanded 同步").toBe("true");
    b.key("ArrowLeft"); // 折叠
    expect(rowEls().length, "折叠后回 2 行").toBe(2);
    expect(rowEls()[0].getAttribute("aria-expanded")).toBe("false");
  });

  test("③b 无焦点时 ArrowRight 只聚焦首行（ARIA 家族口径）", () => {
    const b = boot(render({}));
    b.key("ArrowRight");
    expect(selIdx(), "无焦点 ArrowRight → 聚焦首行").toBe(0);
    expect(rowEls().length, "不展开").toBe(2);
  });

  test("④ Enter 与点击同判据（分支 toggle）", () => {
    const b = boot(render({}));
    b.key("ArrowDown"); // 选中 src
    b.key("Enter");
    expect(rowEls().length, "Enter 展开 src").toBe(4);
    b.key("Enter");
    expect(rowEls().length, "再 Enter 折叠").toBe(2);
  });

  test("⑤ Home/End 跳首尾", () => {
    const b = boot(render({}));
    b.key("End");
    expect(selIdx(), "End 落末行").toBe(1);
    b.key("Home");
    expect(selIdx(), "Home 回首行").toBe(0);
  });

  test("⑥ 虚拟态：滚动跟随（ensureVisible 读 .-body）", () => {
    const big = JSON.stringify(
      Array.from({ length: 50 }, (_, i) => ({ label: `行-${String(i).padStart(2, "0")}`, type: "文件" })),
    );
    const b = boot(render({ virtual: true, data: big }));
    expect(rowEls().length, "初始只渲染窗口行").toBeLessThan(50);
    for (let i = 0; i < 20; i++) b.key("ArrowDown");
    b.flushScroll(); // 模拟浏览器 scroll 事件
    const sel = document.querySelector(".is-sel") as HTMLElement | null;
    expect(sel, "第 19 行应被选中且滚入视口").toBeTruthy();
    expect(sel!.textContent, "选中行应为 行-19").toContain("行-19");
    expect(b.body.scrollTop, "应发生滚动跟随").toBeGreaterThan(0);
  });

  test("⑦ 只读态：键盘全屏蔽", () => {
    const b = boot(render({ disabled: true }));
    b.key("ArrowDown");
    expect(selIdx(), "只读不产生选中").toBe(-1);
  });

  test("⑧ 非虚拟态无 ROW_H 也不抛（ensureVisible 按 virtual 门控）", () => {
    const b = boot(render({ virtual: false }));
    expect(() => {
      b.key("ArrowDown");
      b.key("ArrowDown");
      b.key("End");
    }).not.toThrow();
    expect(selIdx(), "非虚拟态键盘仍可用").toBeGreaterThanOrEqual(0);
  });
});
