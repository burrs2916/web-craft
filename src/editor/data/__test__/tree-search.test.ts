import { describe, test, expect } from "vitest";
import { filterTreeNodes, collectMatchedKeys, type TreeNodeModel } from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  {
    label: "src",
    children: [
      { label: "editor", children: [{ label: "TreeRenderer.tsx" }, { label: "registry.ts" }] },
      { label: "store" },
    ],
  },
  { label: "public", children: [{ label: "index.html" }] },
];

describe("搜索过滤内核（tree-search 基石）", () => {
  test("空关键字原样返回（不过滤）", () => {
    expect(filterTreeNodes(TREE, "")).toBe(TREE);
    expect(filterTreeNodes(TREE, "   ")).toBe(TREE);
  });

  test("命中节点保留整棵子树", () => {
    const out = filterTreeNodes(TREE, "editor");
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe("src");
    // editor 整棵子树都在（TreeRenderer.tsx / registry.ts 都保留）
    const editor = out[0].children![0];
    expect(editor.label).toBe("editor");
    expect(editor.children!.map((c) => c.label)).toEqual(["TreeRenderer.tsx", "registry.ts"]);
    // 不相关兄弟被剪掉（store 不含 editor）
    expect(out[0].children!.map((c) => c.label)).toEqual(["editor"]);
  });

  test("父链保留：命中项的祖先被保留，无关分支被剪掉", () => {
    const out = filterTreeNodes(TREE, "index.html");
    // index.html 挂在 public 下 → public 自身命中，整棵保留
    // src 子树里没有任何命中 → 应被剪掉（不是父链，别误留）
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe("public");
    expect(out[0].children!.map((c) => c.label)).toEqual(["index.html"]);
  });

  test("父链保留：命中在深层时，中间祖先全部保留", () => {
    // "TreeRenderer.tsx" 深埋：src → editor → TreeRenderer.tsx，三层祖先都该保留
    const out = filterTreeNodes(TREE, "TreeRenderer.tsx");
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe("src");
    // editor 作为父链保留，无关兄弟 store 被剪
    expect(out[0].children!.map((c) => c.label)).toEqual(["editor"]);
    // registry.ts 被剪
    expect(out[0].children![0].children!.map((c) => c.label)).toEqual(["TreeRenderer.tsx"]);
  });

  test("无命中 → 空树", () => {
    expect(filterTreeNodes(TREE, "zzz不存在")).toEqual([]);
  });

  test("大小写不敏感", () => {
    const out = filterTreeNodes(TREE, "REGISTRY");
    expect(out[0].children![0].children!.map((c) => c.label)).toContain("registry.ts");
  });

  test("collectMatchedKeys：返回命中项 + 其父链键", () => {
    // 命中 index.html（键 "1-0"）→ 父链 public（"1"）也应在列
    const keys = collectMatchedKeys(TREE, "index.html");
    expect(keys).toContain("1-0");
    expect(keys).toContain("1");
    // 命中 editor（"0-0"）
    expect(collectMatchedKeys(TREE, "editor")).toContain("0-0");
    expect(collectMatchedKeys(TREE, "zzz")).toEqual([]);
  });

  test("不修改入参（纯函数）", () => {
    const before = JSON.stringify(TREE);
    filterTreeNodes(TREE, "editor");
    collectMatchedKeys(TREE, "editor");
    expect(JSON.stringify(TREE)).toBe(before);
  });
});

/* ── 跨列搜索（2026-10-21 P1-搜索，tree-table 用）：fields 参数让命中判据含数据列字段 ── */
const TT: TreeNodeModel[] = [
  { label: "src", type: "目录", size: 40, children: [
    { label: "a.ts", type: "文件", size: 20 },
    { label: "b.ts", type: "文件", size: 30 },
  ] },
  { label: "docs", type: "目录", size: 4 },
];

describe("跨列搜索 filterTreeNodes/collectMatchedKeys（fields 参数）", () => {
  test("fields 缺省 → 仅 label 匹配（向后兼容 tree-search/select）", () => {
    // 不传 fields："文件" 只在 type 列值里，label 都不含 → 无命中
    expect(filterTreeNodes(TT, "文件")).toEqual([]);
    expect(collectMatchedKeys(TT, "文件")).toEqual([]);
  });

  test("传 fields → 数据列值参与命中（label 不含也能命中）", () => {
    const out = filterTreeNodes(TT, "文件", ["type"]);
    // a.ts/b.ts 的 type=文件命中；src 父链保留（含原子树）；docs(type=目录) 剪掉
    expect(out.map((n) => n.label)).toEqual(["src"]);
    expect(out[0].children!.map((c) => c.label)).toEqual(["a.ts", "b.ts"]);
    // 命中键：a.ts/b.ts + 父链 src
    expect(collectMatchedKeys(TT, "文件", ["type"]).sort()).toEqual(["0", "0-0", "0-1"]);
  });

  test("数值列值匹配（String 化后子串）", () => {
    // size=30 只命中 b.ts；size 需在 fields 里
    const out = filterTreeNodes(TT, "30", ["size"]);
    expect(out.map((n) => n.label)).toEqual(["src"]);
    expect(out[0].children!.map((c) => c.label)).toEqual(["b.ts"]);
  });

  test("未列入 fields 的字段不参与匹配", () => {
    // 只传 type：size 值"30" 不应命中
    expect(filterTreeNodes(TT, "30", ["type"])).toEqual([]);
    expect(collectMatchedKeys(TT, "30", ["type"])).toEqual([]);
  });
});
