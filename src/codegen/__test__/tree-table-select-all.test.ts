// @vitest-environment jsdom
/**
 * 树形表格 tree-table 表头全选复选框（P2-b）
 * 范式：eval 真实产物 + 派发真实 click。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const DATA = JSON.stringify([
  { label: "src", type: "目录", children: [
    { label: "a.ts", type: "文件" },
    { label: "b.ts", type: "文件" },
  ] },
  { label: "docs", type: "目录" },
]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: DATA, columns: JSON.stringify([{ field: "type", header: "类型" }]), defaultExpandLevel: 99, virtual: false, ...config },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const allRowsChecked = () => rowEls().length > 0 && rowEls().every((r) => r.getAttribute("aria-checked") === "true");
const noneRowsChecked = () => rowEls().every((r) => r.getAttribute("aria-checked") !== "true");
const selectAllBox = () => document.querySelector('[data-act="select-all"]') as HTMLElement | null;
// 表头全选框的态（is-checked / is-half 挂在 headbox 内的 box span 上）
const headBoxCls = () => (selectAllBox()?.firstElementChild as HTMLElement | null)?.className ?? "";

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; }, 30_000);
afterEach(() => { document.documentElement.innerHTML = ""; });

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) eval(s.textContent || "");
}

const CFG = { showCheckbox: true };

describe("tree-table 表头全选复选框（P2-b）", () => {
  test("① 非复选模式 → 无表头全选框", () => {
    boot(render({}));
    expect(selectAllBox(), "无 showCheckbox 不应有全选框").toBeNull();
  });

  test("② 点击全选 → 所有可见行勾选；再点 → 全部取消", () => {
    boot(render(CFG));
    expect(selectAllBox(), "应有全选框").not.toBeNull();
    expect(noneRowsChecked(), "初始全未勾").toBe(true);
    selectAllBox()!.click();
    expect(allRowsChecked(), "全选后所有行勾选").toBe(true);
    expect(headBoxCls(), "全选框应显示全勾态").toContain("is-checked");
    selectAllBox()!.click();
    expect(noneRowsChecked(), "再点全部取消").toBe(true);
    expect(headBoxCls(), "全选框应回到未勾态").not.toContain("is-checked");
  });

  test("③ 部分勾选 → 全选框显示半选；点全选补全", () => {
    boot(render(CFG));
    // 点行内复选框（不是行本身——行点击只选中）勾一个叶子 → 该行 checked，其父 src 派生半选
    const leaf = rowEls().find((r) => r.getAttribute("data-key") === "0-0")!;
    (leaf.querySelector('[class*="-box"]') as HTMLElement).click();
    expect(headBoxCls(), "部分勾选应显示半选态").toContain("is-half");
    selectAllBox()!.click();
    expect(allRowsChecked(), "点全选补全所有行").toBe(true);
    expect(headBoxCls(), "补全后全选框全勾态").toContain("is-checked");
  });
});
