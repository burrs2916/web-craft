import { describe, test, expect } from "vitest";
import {
  isMenuActionable,
  isOnSelectedPath,
  menuHref,
  normalizeTreePayload,
  selectedPathKeys,
  type MenuItem,
} from "../tableData/tree";

describe("导航菜单内核（tree-menu 基石）", () => {
  test("选中路径高亮：祖先链都算在路径上", () => {
    // 选中 "0-1-2" → 祖先 "0"、"0-1"、自身 "0-1-2" 都应高亮
    expect(isOnSelectedPath("0", "0-1-2")).toBe(true);
    expect(isOnSelectedPath("0-1", "0-1-2")).toBe(true);
    expect(isOnSelectedPath("0-1-2", "0-1-2"), "自身也要高亮").toBe(true);
    expect(isOnSelectedPath("0-2", "0-1-2"), "非祖先应 false").toBe(false);
    expect(isOnSelectedPath("1", "0-1-2")).toBe(false);
  });

  test("⚠️ 前缀相同但非层级（1 vs 10）不得误判为祖先", () => {
    // 键是层级索引："1"是顶层第2个，"10"是顶层第11个 —— 字符串上以 1 开头但无祖先关系
    expect(isOnSelectedPath("1", "10-0"), "1 不是 10-0 的祖先").toBe(false);
    expect(isOnSelectedPath("10", "10-0")).toBe(true);
    expect(isOnSelectedPath("1-0", "1-0-2")).toBe(true);
  });

  test("无选中时不高亮任何项", () => {
    expect(isOnSelectedPath("0", "")).toBe(false);
    expect(selectedPathKeys("")).toEqual([]);
  });

  test("祖先链键集合逐级向上", () => {
    expect(selectedPathKeys("0-1-2")).toEqual(["0", "0-1", "0-1-2"]);
    expect(selectedPathKeys("0")).toEqual(["0"]);
  });

  test("菜单链接取值与可操作性", () => {
    const withHref: MenuItem = { label: "a", href: "/x" };
    const withKids: MenuItem = { label: "b", children: [{ label: "c" }] };
    const plain: MenuItem = { label: "c" };
    expect(menuHref(withHref)).toBe("/x");
    expect(menuHref(plain)).toBe("");
    expect(isMenuActionable(withHref), "有链接可点").toBe(true);
    expect(isMenuActionable(withKids), "有子项可展开").toBe(true);
    expect(isMenuActionable(plain), "既无链接也无子项 → 不可操作").toBe(false);
  });

  test("归一化必须透传菜单字段（href 丢失 = 链接静默失效）", () => {
    const out = normalizeTreePayload([
      { label: "用户", href: "/users", icon: "person", menuIcon: "m", target: "_blank" },
      { label: "组", href: "/groups", children: [{ label: "子", href: "/groups/1" }] },
    ]);
    //⚠️ 这类"字段丢失"不报任何错，只是链接点了没反应 —— 必须锁死
    expect(out[0].href, "href 不能丢").toBe("/users");
    expect(out[0].icon).toBe("person");
    expect(out[0].menuIcon).toBe("m");
    expect(out[0].target).toBe("_blank");
    // 子节点同样要透传
    expect(out[1].href).toBe("/groups");
    expect(out[1].children![0].href, "深层子节点 href 也不能丢").toBe("/groups/1");
  });

  test("归一化保留任意业务字段（tree-table 依赖）", () => {
    const out = normalizeTreePayload([{ label: "src", size: 1280, type: "目录", meta: { a: 1 } }]);
    expect(out[0].size).toBe(1280);
    expect(out[0].type).toBe("目录");
    expect(out[0].meta).toEqual({ a: 1 });
  });
});
