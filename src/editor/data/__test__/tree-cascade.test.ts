import { describe, test, expect } from "vitest";
import {
  cascadeCheck,
  hasCheckedDescendant,
  DEFAULT_TREE_DATA,
} from "../tableData/tree";

describe("勾选级联内核（复选框树基石）", () => {
  test("勾父铺满全部后代（含叶子），取消删干净——两侧口径一致", () => {
    // DEFAULT: 0=src → 0-0=editor → 0-0-0=renderers → 0-0-0-0=TreeRenderer.tsx
    const checked = cascadeCheck(DEFAULT_TREE_DATA, "0-0", true, new Set());
    // src>editor 勾上 → 其子树全勾
    expect(checked.has("0-0")).toBe(true);
    expect(checked.has("0-0-0")).toBe(true);
    expect(checked.has("0-0-0-0")).toBe(true); // 深层叶子也要勾上
    expect(checked.has("0-0-1")).toBe(true); // registry.ts 叶子
    // 未波及兄弟
    expect(checked.has("0-1")).toBe(false);

    // 取消同一节点 → 全部后代一并清除（不能有残留）
    const cleared = cascadeCheck(DEFAULT_TREE_DATA, "0-0", false, checked);
    expect(cleared.has("0-0")).toBe(false);
    expect(cleared.has("0-0-0")).toBe(false);
    expect(cleared.has("0-0-0-0")).toBe(false);
    expect(cleared.has("0-0-1")).toBe(false);
    expect(cleared.size, "取消后不应残留任何键").toBe(0);
  });

  test("半选判定：有后代被勾选但自身未勾", () => {
    const checked = new Set(["0-0-0"]);
    expect(hasCheckedDescendant(checked, "0-0"), "editor 未勾但有后代被勾").toBe(true);
    expect(hasCheckedDescendant(checked, "0"), "src 有更深后代被勾").toBe(true);
    expect(hasCheckedDescendant(checked, "1"), "public 无后代被勾").toBe(false);
  });

  test("非法 key 不崩、原集合不被改（纯函数）", () => {
    const orig = new Set(["0"]);
    const r = cascadeCheck(DEFAULT_TREE_DATA, "999", true, orig);
    // 找不到节点 → 原样内容返回（新集合，纯函数不返回入参本身）
    expect([...r].sort(), "内容应与入参一致").toEqual([...orig].sort());
    expect(orig.has("0"), "入参集合未被修改").toBe(true);
  });
});
