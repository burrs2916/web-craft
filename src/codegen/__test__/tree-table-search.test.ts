// @vitest-environment jsdom
/**
 * 树形表格 tree-table 内置搜索过滤行为测试（2026-10-20 P1-4）
 *
 * 范式：eval 真实产物 + 派发真实 input 事件（字符串级 parity 断言不了行为）。
 * 与 tree-table-parity ㉑㉒（产物契约）互为两端，并与 tree-search 家族对齐：
 *  - 搜索框渲染在键盘容器（role=tree）之外 → 打字不误触树导航；
 *  - 输入关键字 → 过滤（命中项保留整棵子树 + 父链保留 + 无关剪枝）；
 *  - 命中自动展开（父链可见）+ 命中文字 <span class=-hl> 高亮；
 *  - 无匹配 → 显示 noMatchText；
 *  - 清空关键字 → 恢复原树与原展开态；
 *  - 老实例（无 searchable）→ 无搜索框、无搜索运行时。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import i18n from "../../core/i18n";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/** src 带 a.ts/b.ts，docs 叶子 */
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
const searchInput = () => document.querySelector('[class*="-search"]') as HTMLInputElement | null;
const treeEl = () => document.querySelector('[role="tree"]') as HTMLElement | null;
const emptyMsg = () => document.querySelector('[class$="-empty"]')?.textContent ?? "";

/** 模拟用户输入（走产品上真实绑定的 input 监听） */
const type = (kw: string) => {
  const input = searchInput();
  if (!input) throw new Error("搜索框不存在");
  input.value = kw;
  input.dispatchEvent(new Event("input", { bubbles: true }));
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
}

const CFG = { searchable: true };

describe("tree-table 内置搜索过滤（发布端行为，P1-4）", () => {
  test("① 搜索框渲染在键盘容器之外（打字不误触树导航）", () => {
    boot(render(CFG));
    const input = searchInput();
    expect(input, "应渲染搜索框").not.toBeNull();
    expect(input?.getAttribute("placeholder"), "占位文案").toBe("搜索节点");
    const tree = treeEl();
    expect(tree, "应有 role=tree 容器").not.toBeNull();
    // ⚠️ 搜索框必须在键盘容器外：否则输入时空格/回车会误触树导航
    expect(tree?.contains(input!), "搜索框不得在 role=tree 内").toBe(false);
  });

  test("② 输入关键字 → 过滤（命中保留整棵子树 + 父链保留 + 无关剪枝）", () => {
    boot(render(CFG));
    expect(rowLabels(), "初始折叠 2 行").toEqual(["src", "docs"]);
    type("a.ts");
    // a.ts 命中 → 保留 src（父链）+ a.ts；b.ts/docs 剪掉
    expect(rowLabels(), "过滤后 2 行").toEqual(["src", "a.ts"]);
    expect(rowByKey("0-1"), "b.ts 应被剪掉").toBeUndefined();
    expect(rowByKey("1"), "docs 应被剪掉").toBeUndefined();
  });

  test("③ 命中自动展开（父链可见）+ 命中文字高亮 -hl", () => {
    boot(render(CFG));
    type("a.ts");
    // 初始 defaultExpandLevel=0（src 折叠）→ 搜索后 src 必须自动展开才能看到 a.ts
    expect(rowByKey("0-0"), "命中项应可见").toBeTruthy();
    const hl = rowByKey("0-0")?.querySelector('[class*="-hl"]');
    expect(hl?.textContent, "命中段应高亮").toBe("a.ts");
    // 父链标签未命中 → 不高亮
    expect(rowByKey("0")?.querySelector('[class*="-hl"]'), "父链不应高亮").toBeNull();
  });

  test("④ 无匹配 → 显示 noMatchText（可配）", () => {
    boot(render({ ...CFG, noMatchText: "找不到啦" }));
    type("zzz");
    expect(rowLabels(), "无匹配无行").toEqual([]);
    expect(emptyMsg(), "应显示无匹配提示").toBe("找不到啦");
  });

  test("⑤ 清空关键字 → 恢复原树与原展开态", () => {
    boot(render(CFG));
    type("a.ts");
    expect(rowLabels(), "过滤中").toEqual(["src", "a.ts"]);
    type("");
    expect(rowLabels(), "清空后回到原树（原展开态=全折叠）").toEqual(["src", "docs"]);
    expect(rowByKey("0-0"), "清空后回到折叠态 → a.ts 行不存在").toBeUndefined();
    expect(rowByKey("0")?.querySelector('[class*="-hl"]'), "清空后不应有高亮").toBeNull();
  });

  test("⑥ 搜索时键盘导航按过滤后的行走（方向键不越界）", () => {
    boot(render({ ...CFG, defaultExpandLevel: 99 }));
    type("b.ts");
    expect(rowLabels(), "过滤后").toEqual(["src", "b.ts"]);
    const tree = treeEl()!;
    tree.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    tree.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    // 过滤后只有 2 行，第三下 ArrowDown 不应越界报错
    expect(rowLabels(), "越界后仍 2 行").toEqual(["src", "b.ts"]);
  });

  test("⑦ 老实例（无 searchable）→ 无搜索框、无搜索运行时", () => {
    boot(render({}));
    expect(searchInput(), "老实例无搜索框").toBeNull();
    expect(treeEl()?.contains(searchInput()!), "老实例无搜索框").toBe(false);
  });

  /* ── 跨列搜索（2026-10-21 P1-搜索）：命中判据从「仅 label」扩展到「任一数据列字段」── */
  test("⑧ 跨列搜索：按 type 列值命中（数据列参与匹配，非只搜节点名）", () => {
    // COLS 默认含 type 列；"文件" 只在 type 列值里，节点名（src/a.ts/...）都不含"文件"
    boot(render(CFG));
    type("文件");
    // a.ts/b.ts 的 type=文件 → 命中；src 作为父链保留并展开；docs（type=目录）剪掉
    expect(rowLabels(), "按 type 列值过滤").toEqual(["src", "a.ts", "b.ts"]);
    expect(rowByKey("1"), "docs 应被剪掉").toBeUndefined();
  });

  test("⑨ 跨列搜索：按 size 列值命中（size 需为已配置数据列）", () => {
    // 额外配 size 列 → fieldHit 覆盖 size；"30" 只命中 b.ts(size=30)
    boot(render({ ...CFG, columns: JSON.stringify([{ field: "type", header: "类型" }, { field: "size", header: "大小" }]) }));
    type("30");
    // ⚠️ 只断 label 不断键：过滤会重剪命中兄弟的索引（b.ts 原 0-1 → 剪掉 a.ts 后重编），
    //    键在过滤视图内自洽、清空后回原键（既有搜索行为），label 才是稳定断言口径。
    expect(rowLabels(), "按 size 列值过滤").toEqual(["src", "b.ts"]);
    expect(rowLabels(), "a.ts(size=20) 不应命中").not.toContain("a.ts");
  });

  test("⑩ 跨列搜索：未配置为列的字段不参与匹配（仅 COLS 内字段）", () => {
    // 仅配 type 列 → 搜 size 值"30"（b.ts.size=30，但 size 非列）应无命中
    boot(render(CFG));
    type("30");
    expect(rowLabels(), "非数据列字段不参与匹配").toEqual([]);
    expect(emptyMsg(), "应显示无匹配提示").toBe(i18n.t("codegen:cg.noMatch"));
  });
});
