import { describe, test, expect } from "vitest";
import {
  buildLazyUrl,
  isTreeExpandable,
  mergeLazyChildren,
  needsLazyLoad,
  normalizeTreePayload,
  type TreeNodeModel,
} from "../tableData/tree";

describe("异步懒加载内核（tree-async 基石）", () => {
  test("isLeaf 决定是否可展开（服务端声明的叶子不显示箭头）", () => {
    expect(isTreeExpandable({ label: "a", isLeaf: true })).toBe(false);
    expect(isTreeExpandable({ label: "a", children: [{ label: "c" }] })).toBe(true);
    // 无子节点也可能是懒加载入口 → 可展开（去请求）
    expect(isTreeExpandable({ label: "a" })).toBe(true);
  });

  test("needsLazyLoad：仅对「无子 + 非叶子 + 未加载」发请求", () => {
    expect(needsLazyLoad({ label: "a" })).toBe(true);
    expect(needsLazyLoad({ label: "a", isLeaf: true })).toBe(false);
    expect(needsLazyLoad({ label: "a", children: [{ label: "c" }] })).toBe(false);
    // 已加载过 → 不再发
    expect(needsLazyLoad({ label: "a", loaded: true })).toBe(false);
  });

  test("合并子节点：写入 children 并标记已加载", () => {
    const tree: TreeNodeModel[] = [{ label: "src" }, { label: "public" }];
    const out = mergeLazyChildren(tree, "0", [{ label: "a.ts" }]);
    expect(out[0].children!.map((c) => c.label)).toEqual(["a.ts"]);
    expect(out[0].loaded).toBe(true);
    // 入参不可变
    expect(tree[0].children).toBeUndefined();
  });

  test("请求回空数组也要标记已加载（否则会反复发同一请求）", () => {
    const tree: TreeNodeModel[] = [{ label: "src" }];
    const out = mergeLazyChildren(tree, "0", []);
    expect(out[0].loaded, "空结果也算已加载").toBe(true);
    expect(out[0].isLeaf, "空结果应认定为叶子").toBe(true);
    expect(needsLazyLoad(out[0]), "不该再发请求").toBe(false);
  });

  test("合并深层节点", () => {
    const tree: TreeNodeModel[] = [
      { label: "src", children: [{ label: "editor" }, { label: "store" }] },
    ];
    const out = mergeLazyChildren(tree, "0-1", [{ label: "x.ts" }]);
    expect(out[0].children![1].children!.map((c) => c.label)).toEqual(["x.ts"]);
    //兄弟未受影响
    expect(out[0].children![0].label).toBe("editor");
    expect(tree[0].children![1].children).toBeUndefined();
  });

  test("归一化透传 isLeaf / loaded（不丢服务端标记）", () => {
    const out = normalizeTreePayload([
      { label: "a", isLeaf: true },
      { label: "b", loaded: true },
    ]);
    expect(out[0].isLeaf).toBe(true);
    expect(out[1].loaded).toBe(true);
  });

  test("URL 模板占位替换 + 编码", () => {
    const node: TreeNodeModel = { label: "目录 A/B", value: "42" };
    expect(buildLazyUrl("/api/children?key={key}", node, "0-1")).toBe("/api/children?key=0-1");
    expect(buildLazyUrl("/api?value={value}", node, "0")).toBe("/api?value=42");
    // 特殊字符要编码
    expect(buildLazyUrl("/api?label={label}", node, "0")).toBe("/api?label=%E7%9B%AE%E5%BD%95%20A%2FB");
  });
});
