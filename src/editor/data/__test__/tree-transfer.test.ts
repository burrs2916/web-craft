import { describe, test, expect } from "vitest";
import {
  appendNodes,
  extractSubtrees,
  splitTransfer,
  unselectedKeys,
  type TreeNodeModel,
} from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public", children: [{ label: "index.html" }] },
  { label: "docs" },
];

describe("穿梭框内核（tree-transfer 基石）", () => {
  test("摘出整棵子树（不是只摘叶子）", () => {
    // 摘走 "0"（src）→ 它的两个子节点必须跟着走
    const { rest, moved } = extractSubtrees(TREE, new Set(["0"]));
    expect(moved.map((n) => n.label)).toEqual(["src"]);
    // 子树要完整跟随
    expect(moved[0].children!.map((c) => c.label)).toEqual(["a.ts", "b.ts"]);
    expect(rest.map((n) => n.label)).toEqual(["public", "docs"]);
  });

  test("摘深层节点：父保留，其余兄弟不动", () => {
    const { rest, moved } = extractSubtrees(TREE, new Set(["0-1"]));
    expect(moved.map((n) => n.label)).toEqual(["b.ts"]);
    expect(rest[0].label).toBe("src");
    expect(rest[0].children!.map((c) => c.label), "只剩 a.ts").toEqual(["a.ts"]);
    expect(rest[1].label).toBe("public");
  });

  test("不可变：入参永不被改", () => {
    const before = JSON.stringify(TREE);
    extractSubtrees(TREE, new Set(["0", "1"]));
    expect(JSON.stringify(TREE)).toBe(before);
  });

  test("挂载去重（同 label 不重复进右栏）", () => {
    const left: TreeNodeModel[] = [{ label: "a" }];
    const out = appendNodes(left, [{ label: "a" }, { label: "b" }]);
    expect(out.map((n) => n.label), "已存在的 a 不该重复").toEqual(["a", "b"]);
    // 可关闭去重
    const noDedup = appendNodes(left, [{ label: "a" }], false);
    expect(noDedup).toHaveLength(2);
  });

  test("append 保持不可变", () => {
    const left: TreeNodeModel[] = [{ label: "a" }];
    appendNodes(left, [{ label: "b" }]);
    expect(left, "入参不该变").toHaveLength(1);
  });

  test("反选：未勾选的键集合", () => {
    // 全都不勾 → 有子节点的父入集（搬运时带子树），叶子各自入集
    const all = unselectedKeys(TREE, new Set());
    expect(all.has("0"), "src 整棵未勾 → 父入集").toBe(true);
    expect(all.has("0-0"), "父已入集，子不必重复入（搬运父即带走子树）").toBe(false);
    expect(all.has("2"), "叶子 docs 自己入集").toBe(true);

    // 勾了 src → src 及其子树都不算未勾选（父勾选即整棵子树已处理）
    const some = unselectedKeys(TREE, new Set(["0"]));
    expect(some.has("0"), "已勾选的父不该在反选集").toBe(false);
    expect(some.has("0-0"), "父勾选则子树也算已处理").toBe(false);
    expect(some.has("1"), "未勾的其他父仍要反选").toBe(true);

    // ⚠️ 子树部分勾选时父键**不入**反选集（否则搬父会重复搬运已勾的子）
    const partial = unselectedKeys(TREE, new Set(["0-0"]));
    expect(partial.has("0"), "src 自身未勾但子树有勾选 → 不入集").toBe(false);
    expect(partial.has("0-0"), "已勾的子不该入集").toBe(false);
    expect(partial.has("0-1"), "未勾的兄弟应入集（可单独反选）").toBe(true);
  });

  test("初始分配：源树按右栏键拆两栏", () => {
    const { left, right } = splitTransfer(TREE, new Set(["0", "2"]));
    expect(left.map((n) => n.label)).toEqual(["public"]);
    expect(right.map((n) => n.label)).toEqual(["src", "docs"]);
    expect(right[0].children!.map((c) => c.label)).toEqual(["a.ts", "b.ts"]);
  });

  test("往返不丢数据：左→右→左 节点全部回到左栏", () => {
    const { left, right } = splitTransfer(TREE, new Set(["0-0"]));
    // 右栏搬回左栏（不去重：子节点被摘出后已不在左栏）
    const back = appendNodes(left, right, false);
    const labels = back.map((n) => n.label).sort();
    // ⚠️ 深层子节点被单独摘出后会作为**独立顶层节点**回到左栏（正确语义：
    //   穿梭框搬运的是"选中项"，不重建父子关系）。
    expect(labels, "被搬走的 a.ts 应回到左栏（作为顶层）").toEqual(["a.ts", "docs", "public", "src"]);
    const src = back.find((n) => n.label === "src")!;
    expect(src.children!.map((c) => c.label), "src 剩余子节点").toEqual(["b.ts"]);
  });
});
