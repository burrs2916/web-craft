// @vitest-environment jsdom
/**
 * 树形表格 tree-table 复选框多选行为测试（2026-10-20 P1-3）
 *
 * 范式：eval 真实产物 + 派发真实 click/keydown（字符串级 parity 断言不了行为）。
 * 与 tree-table-parity ⑲⑳（产物契约）互为两端，并与 tree-checkbox 家族对齐：
 *  - 点击复选框 → 级联勾选（勾父铺满**全部后代**，含折叠子树 —— 走树模型不走 DOM）；
 *  - 半选派生：部分勾子 → 父 is-half + aria-checked=mixed；
 *  - 取消父 → 清空全部后代；
 *  - 点复选框不触发行选中/展开（独占语义）；
 *  - 键盘 Space = 级联勾选，Enter 保持选中/展开；
 *  - defaultCheckedKeys 预勾 + 老实例无复选框。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/** src(展开) 带 a.ts/b.ts，docs 叶子；默认全折叠（defaultExpandLevel:0）验折叠态级联 */
const DATA = JSON.stringify([
  { label: "src", type: "目录", size: 40, children: [
    { label: "a.ts", type: "文件", size: 20 },
    { label: "b.ts", type: "文件", size: 30 },
  ] },
  { label: "docs", type: "目录", size: 4 },
]);
const COLS = JSON.stringify([{ field: "type", header: "类型" }]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: DATA,
      columns: COLS,
      defaultExpandLevel: 0,
      virtual: false,
      ...config,
    },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

/** ⚠️ 行选择器必须用 role 属性：class*="-row" 会误匹配 -rows 容器 */
const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const rowLabels = () => rowEls().map((r) => (r.querySelector('[class$="-lbl"]')?.textContent ?? ""));
const rowByKey = (key: string) => rowEls().find((r) => r.getAttribute("data-key") === key) as HTMLElement | undefined;
const boxOf = (key: string) => rowByKey(key)?.querySelector('[class*="-box"]') as HTMLElement | undefined;
const click = (el: HTMLElement | undefined) => {
  if (!el) throw new Error("元素不存在");
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
/** 行状态快照：class + aria-checked */
const stateOf = (key: string) => {
  const r = rowByKey(key);
  return {
    cls: r?.className ?? "",
    aria: r?.getAttribute("aria-checked"),
    boxCls: boxOf(key)?.className ?? "",
  };
};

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
  return {
    wrap,
    key: (k: string) => wrap.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })),
  };
}

const CFG = { showCheckbox: true };

describe("tree-table 复选框多选（发布端行为，P1-3）", () => {
  test("① 点击复选框 → 勾选（box/行 is-checked + aria-checked=true）", () => {
    boot(render(CFG));
    expect(stateOf("0").aria, "初始未勾").toBe("false");
    click(boxOf("0"));
    expect(stateOf("0").boxCls, "盒应勾选").toContain("is-checked");
    expect(stateOf("0").cls, "行应勾选").toContain("is-checked");
    expect(stateOf("0").aria, "aria 同步").toBe("true");
    // 再点取消
    click(boxOf("0"));
    expect(stateOf("0").boxCls, "再点取消").not.toContain("is-checked");
    expect(stateOf("0").aria).toBe("false");
  });

  test("② 级联：勾父铺满全部后代（含折叠子树 —— 走模型不走 DOM）", () => {
    boot(render(CFG));
    expect(rowLabels(), "默认全折叠只有 2 行").toEqual(["src", "docs"]);
    click(boxOf("0")); // 折叠态勾 src → 后代 a.ts/b.ts 也必须勾上（DOM 里不可见）
    // 点复选框不触发行选中（独占语义）
    expect(rowEls().some((r) => r.className.includes("is-sel")), "勾选不等于选中").toBe(false);
    // 展开 src → 子行应已是勾选态（CHECKED 模型里有它们的键）
    click(rowByKey("0")); // 点行展开（不是 box）
    expect(rowLabels(), "展开后 4 行").toEqual(["src", "a.ts", "b.ts", "docs"]);
    expect(stateOf("0-0").boxCls, "a.ts 应被级联勾上").toContain("is-checked");
    expect(stateOf("0-1").boxCls, "b.ts 应被级联勾上").toContain("is-checked");
    // 取消 src → 全部后代清空
    click(boxOf("0"));
    expect(stateOf("0-0").boxCls, "a.ts 应被清空").not.toContain("is-checked");
    expect(stateOf("0-1").boxCls, "b.ts 应被清空").not.toContain("is-checked");
  });

  test("③ 半选派生：勾一个子 → 父 is-half + aria-checked=mixed", () => {
    boot(render({ ...CFG, defaultExpandLevel: 99 }));
    expect(rowLabels(), "全展开 4 行").toEqual(["src", "a.ts", "b.ts", "docs"]);
    click(boxOf("0-0")); // 只勾 a.ts
    expect(stateOf("0").boxCls, "父盒应半选").toContain("is-half");
    expect(stateOf("0").cls, "父行应半选").toContain("is-half");
    expect(stateOf("0").aria, "半选 aria=mixed").toBe("mixed");
    // 再勾 b.ts → 父变全勾
    click(boxOf("0-1"));
    expect(stateOf("0").boxCls, "子全勾 → 父全勾").toContain("is-checked");
    expect(stateOf("0").aria).toBe("true");
    // 取消一个子 → 父回半选
    click(boxOf("0-1"));
    expect(stateOf("0").aria, "回半选").toBe("mixed");
  });

  test("④ 键盘 Space = 级联勾选；Enter 保持选中/展开", () => {
    const b = boot(render({ ...CFG, defaultExpandLevel: 99 }));
    // 键盘 Space 只勾选不展开；Enter 才折叠/展开
    b.key("ArrowDown"); // 聚焦 src
    b.key(" "); // Space = 级联勾选
    expect(stateOf("0").boxCls, "Space 勾选当前行").toContain("is-checked");
    expect(rowLabels(), "Space 不展开").toEqual(["src", "a.ts", "b.ts", "docs"]);
    b.key("Enter"); // Enter = 折叠
    expect(rowLabels(), "Enter 折叠 src").toEqual(["src", "docs"]);
    // 再展开验证 Space 勾选态保留（不是展开副作用清掉的）
    b.key("ArrowDown");
    b.key("Enter");
    expect(stateOf("0").boxCls, "展开后勾选态保留").toContain("is-checked");
  });

  test("⑤ defaultCheckedKeys 预勾（含半选派生态）", () => {
    boot(render({ ...CFG, defaultCheckedKeys: "0-0", defaultExpandLevel: 99 }));
    expect(stateOf("0-0").boxCls, "a.ts 预勾").toContain("is-checked");
    expect(stateOf("0").aria, "父派生半选").toBe("mixed");
  });

  test("⑥ 只读态：复选框不渲染点击效果（DISABLED 短路 bind）", () => {
    boot(render({ ...CFG, disabled: true }));
    click(boxOf("0"));
    expect(stateOf("0").boxCls, "只读勾不动").not.toContain("is-checked");
  });

  test("⑦ 老实例（无 showCheckbox）→ 无复选框、键盘 Enter/Space 原语义", () => {
    const b = boot(render({}));
    expect(boxOf("0"), "老实例无复选框").toBeNull();
    b.key("ArrowDown");
    b.key(" "); // 老语义：Space = 选中/展开
    expect(rowLabels(), "Space 应展开 src").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });
});
