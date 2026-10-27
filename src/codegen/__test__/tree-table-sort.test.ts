// @vitest-environment jsdom
/**
 * 树形表格 tree-table 列排序行为测试（2026-10-20 P1-2）
 *
 * 范式：eval 真实产物 + 派发真实 click（字符串级 parity 断言不了行为）。
 * 与 tree-table-parity ⑰⑱（产物契约）互为两端：
 *  - 表头点击三态循环（asc → desc → none），行序实时跟随；
 *  - 排序为纯行视图操作：data-key 键集合不变 → 展开/选中/懒状态零漂移；
 *  - 深层级联：父行移动带动整棵子树（父恒先于子）；
 *  - sortable:false 列点击无效（不排序、指示器不动）；
 *  - 虚拟态下排序后窗口化正常（首行 = 排序首行）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/** 根层 src(40) > docs(4)，src 子层 b.ts(30) > a.ts(20) —— 排序后父子都动 */
const DATA = JSON.stringify([
  { label: "src", type: "目录", size: 40, children: [
    { label: "a.ts", type: "文件", size: 20 },
    { label: "b.ts", type: "文件", size: 30 },
  ] },
  { label: "docs", type: "目录", size: 4 },
]);
const SORTABLE_COLS = JSON.stringify([
  { field: "type", header: "类型", sortable: true },
  { field: "size", header: "大小", sortable: true },
]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: DATA,
      columns: SORTABLE_COLS,
      defaultExpandLevel: 99,
      virtual: false,
      ...config,
    },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

/** ⚠️ 行选择器必须用 role 属性：class*="-row" 会误匹配 -rows 容器 */
const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const rowLabels = () => rowEls().map((r) => (r.querySelector('[class$="-lbl"]')?.textContent ?? ""));
const rowKeys = () => rowEls().map((r) => r.getAttribute("data-key"));
const headEl = (field: string) =>
  document.querySelector(`[data-field="${field}"]`) as HTMLElement | null;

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
  return {
    clickHead: (field: string) => {
      const h = headEl(field);
      if (!h) throw new Error(`表头不存在: ${field}`);
      h.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    },
  };
}

describe("tree-table 列排序（发布端行为，P1-2）", () => {
  test("① 表头点击三态循环：asc → desc → none（行序实时跟随）", () => {
    const b = boot(render({}));
    expect(rowLabels(), "初始（全展开）：src 带两个子 + docs").toEqual(["src", "a.ts", "b.ts", "docs"]);

    // 第 1 击 → asc：根层 docs(4) < src(40)；src 子层 a.ts(20) < b.ts(30)
    b.clickHead("size");
    expect(rowLabels(), "asc：docs 跑到最前，src 子树跟随 src").toEqual(["docs", "src", "a.ts", "b.ts"]);

    // 第 2 击 → desc：根层 src(40) > docs(4)；子层 b.ts(30) > a.ts(20)
    b.clickHead("size");
    expect(rowLabels(), "desc：src 回最前且子层反转").toEqual(["src", "b.ts", "a.ts", "docs"]);

    // 第 3 击 → none：恢复 flatten 原序
    b.clickHead("size");
    expect(rowLabels(), "none：恢复原序").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });

  test("② 深层级联：父行移动带动整棵子树（父恒先于子）", () => {
    const b = boot(render({}));
    b.clickHead("size"); // asc
    const labels = rowLabels();
    expect(labels.indexOf("docs"), "docs 应跑到最前").toBe(0);
    // src 的两个子必须紧邻 src 之后（子树整体搬迁，不散架）
    const srcAt = labels.indexOf("src");
    expect(labels.slice(srcAt, srcAt + 3)).toEqual(["src", "a.ts", "b.ts"]);
  });

  test("③ 排序后键零漂移：data-key 集合不变 → 展开/选中状态不丢", () => {
    const b = boot(render({}));
    const keysBefore = rowKeys().slice().sort();
    b.clickHead("size"); // asc
    b.clickHead("size"); // desc
    expect(rowKeys().slice().sort(), "键集合必须完全一致").toEqual(keysBefore);
    // 展开态保留：desc 后 src 仍展开（a.ts/b.ts 可见）—— EXPAND 按原键命中
    expect(rowLabels(), "src 仍处于展开态").toContain("a.ts");
    // 排序后点 src（data-key=0）应折叠（点击按原键 toggle，不漂移）
    rowEls().find((r) => r.getAttribute("data-key") === "0")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(rowLabels(), "折叠后只剩 src/docs").toEqual(["src", "docs"]);
  });

  test("④ 指示器三态：▲ / ▼ / ⇅（激活列 opacity=1，未激活 0.3）", () => {
    const b = boot(render({}));
    const icon = () => headEl("size")?.querySelector("span")?.textContent ?? "";
    expect(icon(), "初始 ⇅").toBe("⇅");
    b.clickHead("size");
    expect(icon(), "asc ▲").toBe("▲");
    b.clickHead("size");
    expect(icon(), "desc ▼").toBe("▼");
    b.clickHead("size");
    expect(icon(), "none ⇅").toBe("⇅");
    // 未排序列 type 恒 ⇅
    expect(headEl("type")?.querySelector("span")?.textContent, "type 未排序恒 ⇅").toBe("⇅");
  });

  test("⑤ sortable:false 列点击无效（不排序、指示器不动）", () => {
    const b = boot(render({
      columns: JSON.stringify([
        { field: "type", header: "类型", sortable: true },
        { field: "size", header: "大小", sortable: false },
      ]),
    }));
    expect(headEl("size")?.getAttribute("data-sortable"), "size 列应标不可排序").toBe("false");
    expect(headEl("size")?.querySelector("span"), "不可排序列不产指示器").toBeNull();
    b.clickHead("size");
    expect(rowLabels(), "点不可排序列 → 行序不变").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });

  test("⑥ 切换排序列：旧列指示器复位、新列从 asc 起", () => {
    const b = boot(render({}));
    b.clickHead("size"); // size asc
    b.clickHead("type"); // type asc（根层与子层各自并列 → 稳定排序保持原序）
    expect(headEl("size")?.querySelector("span")?.textContent, "旧列应复位 ⇅").toBe("⇅");
    expect(headEl("type")?.querySelector("span")?.textContent, "新列 asc ▲").toBe("▲");
    b.clickHead("type");
    expect(headEl("type")?.querySelector("span")?.textContent, "新列 desc ▼").toBe("▼");
    expect(rowLabels(), "并列值稳定排序 → 行序不变").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });

  test("⑦ 虚拟态：排序后窗口化正常（首行 = 排序首行）", () => {
    const big = JSON.stringify(
      Array.from({ length: 50 }, (_, i) => ({ label: `行-${String(i).padStart(2, "0")}`, type: "文件", size: i })),
    );
    // ⚠️ 必须显式 type:"number"：不配 → compareFn 走 localeCompare 字符串排序
    // （"9" > "49" → desc 首行是 行-09），与面板列类型配置同理
    const b = boot(render({
      data: big,
      columns: JSON.stringify([{ field: "size", header: "大小", type: "number", sortable: true }]),
      virtual: true,
    }));
    expect(rowEls().length, "初始只渲染窗口行").toBeLessThan(50);
    b.clickHead("size"); // asc → 行-00 最小，仍在最前
    expect(rowLabels()[0], "asc 首行 = 行-00").toBe("行-00");
    b.clickHead("size"); // desc → 行-49 最大 → 首行
    expect(rowLabels()[0], "desc 首行 = 行-49").toBe("行-49");
  });

  test("⑧ 老实例（无 sortable 列）→ 表头无 data-sortable、点击无副作用", () => {
    boot(render({
      columns: JSON.stringify([{ field: "type", header: "类型" }, { field: "size", header: "大小" }]),
    }));
    expect(headEl("size"), "老实例表头不应带 data-sortable").toBeNull();
    // 无 data-field 锚点 → 无排序监听（点击容器不应抛）
    expect(() => {
      (document.querySelector('[role="tree"]') as HTMLElement)
        .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    }).not.toThrow();
    expect(rowLabels(), "行序不变").toEqual(["src", "a.ts", "b.ts", "docs"]);
  });
});
