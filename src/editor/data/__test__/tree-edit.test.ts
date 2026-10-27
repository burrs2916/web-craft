import { describe, test, expect } from "vitest";
import {
  addTreeChild,
  getTreeNodeAt,
  removeTreeNode,
  renameTreeNode,
  type TreeNodeModel,
} from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public" },
];

describe("树编辑内核（tree-editable 基石）", () => {
  test("按键路径取节点", () => {
    expect(getTreeNodeAt(TREE, "0")!.label).toBe("src");
    expect(getTreeNodeAt(TREE, "0-1")!.label).toBe("b.ts");
    expect(getTreeNodeAt(TREE, "1")!.label).toBe("public");
    expect(getTreeNodeAt(TREE, "9-9")).toBeNull();
    expect(getTreeNodeAt(TREE, "0-9")).toBeNull();
  });

  test("重命名：只改标签，结构与兄弟不变", () => {
    const out = renameTreeNode(TREE, "0-1", "renamed.ts");
    expect(out[0].children![1].label).toBe("renamed.ts");
    // 兄弟不受影响
    expect(out[0].children![0].label).toBe("a.ts");
    expect(out[1].label).toBe("public");
    // 入参不可变
    expect(TREE[0].children![1].label).toBe("b.ts");
  });

  test("重命名根节点 / 不存在的 key", () => {
    expect(renameTreeNode(TREE, "1", "assets")[1].label).toBe("assets");
    // 消息参数只能传给 expect()，不能传给 toBe()
    expect(renameTreeNode(TREE, "9-9", "x"), "找不到节点原样返回").toBe(TREE);
  });

  test("追加子节点：挂到指定父下", () => {
    const out = addTreeChild(TREE, "1", "index.html");
    // public 原本是叶子 → 应先补children 再挂
    expect(out[1].children!.map((c) => c.label)).toEqual(["index.html"]);
    expect(TREE[1].children).toBeUndefined(); // 入参不可变
  });

  test("追加子节点：挂到根", () => {
    const out = addTreeChild(TREE, "", "root-level");
    expect(out).toHaveLength(3);
    expect(out[2].label).toBe("root-level");
    expect(TREE).toHaveLength(2);
  });

  test("删除节点及其子树，兄弟上移", () => {
    const out = removeTreeNode(TREE, "0-0");
    expect(out[0].children!.map((c) => c.label)).toEqual(["b.ts"]);
    expect(TREE[0].children, "入参不可变").toHaveLength(2);
  });

  test("删除整棵子树（根级）", () => {
    const out = removeTreeNode(TREE, "0");
    expect(out.map((n) => n.label)).toEqual(["public"]);
    expect(TREE).toHaveLength(2);
  });

  test("删除不存在的 key 原样返回", () => {
    expect(removeTreeNode(TREE, "9-9")).toBe(TREE);
  });

  test("连续操作不互相污染（链式编辑）", () => {
    let t = TREE;
    t = addTreeChild(t, "1", "a.txt");
    t = addTreeChild(t, "1", "b.txt");
    t = renameTreeNode(t, "1-1", "bb.txt");
    t = removeTreeNode(t, "1-0");
    expect(t[1].children!.map((c) => c.label)).toEqual(["bb.txt"]);
    expect(TREE[1].children, "原始树始终未被改动").toBeUndefined();
  });
});
