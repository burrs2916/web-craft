// @vitest-environment jsdom
/**
 * 树形表格 tree-table 展开/折叠全部工具条（P2-a）
 * 范式：eval 真实产物 + 派发真实 click（行为断言）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const DATA = JSON.stringify([
  { label: "src", type: "目录", size: 40, children: [
    { label: "a.ts", type: "文件", size: 20 },
    { label: "b.ts", type: "文件", size: 30 },
  ] },
  { label: "docs", type: "目录", size: 4 },
]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: DATA, columns: JSON.stringify([{ field: "type", header: "类型" }]), defaultExpandLevel: 0, virtual: false, ...config },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const rowLabels = () => rowEls().map((r) => (r.querySelector('[class$="-lbl"]')?.textContent ?? ""));
const btn = (act: string) => document.querySelector(`[data-act="${act}"]`) as HTMLElement | null;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; }, 30_000);
afterEach(() => { document.documentElement.innerHTML = ""; });

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) eval(s.textContent || "");
}

describe("tree-table 展开/折叠全部工具条（P2-a）", () => {
  test("① 老实例（无 showToolbar）→ 无工具条", () => {
    boot(render({}));
    expect(btn("expand-all"), "老实例不应有展开全部按钮").toBeNull();
    expect(btn("collapse-all"), "老实例不应有折叠全部按钮").toBeNull();
  });

  test("② 开启 → 展开全部 / 折叠全部 点击生效", () => {
    boot(render({ showToolbar: true }));
    expect(btn("expand-all"), "应有展开全部按钮").not.toBeNull();
    expect(rowLabels(), "初始折叠 2 行").toEqual(["src", "docs"]);
    // 展开全部 → src 展开露出 a.ts/b.ts
    btn("expand-all")!.click();
    expect(rowLabels(), "展开全部后 4 行").toEqual(["src", "a.ts", "b.ts", "docs"]);
    // 折叠全部 → 回到根层
    btn("collapse-all")!.click();
    expect(rowLabels(), "折叠全部后 2 行").toEqual(["src", "docs"]);
  });

  test("③ 只读态 → 工具条点击不生效", () => {
    boot(render({ showToolbar: true, disabled: true }));
    btn("expand-all")!.click();
    expect(rowLabels(), "只读态展开全部应无效").toEqual(["src", "docs"]);
  });
});
