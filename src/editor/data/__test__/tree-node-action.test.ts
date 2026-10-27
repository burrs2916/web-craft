import { describe, test, expect } from "vitest";
import {
  NODE_CLICK_EVENT,
  resolveNodeLink,
  type TreeNodeModel,
} from "../tableData/tree";

describe("节点链接内核（tree 节点级声明 · 导航栏同款 linkType · 2026-10-09）", () => {
  test("未声明 linkType 时按 href 推断：#开头=anchor，否则=url（与导航栏 normalizeItem 同口径）", () => {
    const url = resolveNodeLink({ label: "a", href: "/users" });
    expect(url.actionable, "配了 href 就该可点").toBe(true);
    expect(url.linkType).toBe("url");
    expect(url.href).toBe("/users");
    expect(url.exclusive, "⚠️ 独占：不点折叠树").toBe(true);

    const anchor = resolveNodeLink({ label: "a", href: "#sect-1" });
    expect(anchor.actionable).toBe(true);
    expect(anchor.linkType).toBe("anchor");
    expect(anchor.href, "老数据 # 开头剥掉，不产出 ##sect-1").toBe("#sect-1");
  });

  test("显式 linkType 优先于 href 推断（六类白名单）", () => {
    const page = resolveNodeLink({ label: "a", linkType: "page", href: "view-1" });
    expect(page.actionable).toBe(true);
    expect(page.linkType).toBe("page");
    expect(page.href, "page 类型 href 留空，由渲染层解析文件名").toBe("");

    expect(resolveNodeLink({ label: "a", linkType: "pane", href: "p1" }).linkType).toBe("pane");
    expect(resolveNodeLink({ label: "a", linkType: "modal", href: "m1" }).linkType).toBe("modal");
    expect(resolveNodeLink({ label: "a", linkType: "drawer", href: "d1" }).linkType).toBe("drawer");
  });

  test("anchor 显式声明：href 规范为 #id；老数据带 # 也不产双井号", () => {
    expect(resolveNodeLink({ label: "a", linkType: "anchor", href: "sect-2" }).href).toBe("#sect-2");
    expect(resolveNodeLink({ label: "a", linkType: "anchor", href: "#sect-2" }).href).toBe("#sect-2");
  });

  test("什么都没配 = 只切高亮（保持老行为）", () => {
    const r = resolveNodeLink({ label: "a" });
    expect(r.actionable).toBe(false);
    expect(r.linkType).toBe("none");
    expect(r.exclusive, "普通节点不该独占（点击照常折叠）").toBe(false);
    expect(r.href).toBe("");
  });

  test("⚠️ 不存在'配了但不生效'的中间态", () => {
    expect(resolveNodeLink({ label: "a", href: "/x" }).actionable).toBe(true);
    // 空白值视为未配（不是"配了个空链接"）
    expect(resolveNodeLink({ label: "a", href: "  " }).actionable).toBe(false);
    // linkType 声明了但目标为空 = 未配（非法目标不存在中间态）
    expect(resolveNodeLink({ label: "a", linkType: "page", href: "" }).actionable).toBe(false);
    expect(resolveNodeLink({ label: "a", linkType: "page", href: "  " }).actionable).toBe(false);
    expect(resolveNodeLink({ label: "a", linkType: "pane" }).actionable).toBe(false);
  });

  test("disabled 节点不可点（优先级最高）", () => {
    const r = resolveNodeLink({ label: "a", href: "/x", disabled: true });
    expect(r.actionable).toBe(false);
    expect(r.exclusive).toBe(false);
  });

  test("新窗口打开以节点自己声明的 target 优先，未声明回落组件级默认；仅 url 型有 blank", () => {
    const n: TreeNodeModel = { label: "a", href: "/doc" };
    expect(resolveNodeLink(n, true).blank).toBe(true);
    expect(resolveNodeLink(n, false).blank).toBe(false);
    // 节点显式 _self → 即使组件级开了新窗口也当前页
    expect(resolveNodeLink({ label: "a", href: "/x", target: "_self" }, true).blank).toBe(false);
    // anchor/page/pane 等 blank 恒 false
    expect(resolveNodeLink({ label: "a", linkType: "anchor", href: "s" }, true).blank).toBe(false);
    expect(resolveNodeLink({ label: "a", linkType: "page", href: "v" }, true).blank).toBe(false);
  });

  test("非法/边界输入都安全", () => {
    expect(resolveNodeLink({ label: "a", href: null as unknown as string }).actionable).toBe(false);
    expect(resolveNodeLink({ label: "a", linkType: "refresh" as never }).actionable).toBe(false);
    expect(resolveNodeLink({ label: "a", href: 123 as unknown as string }).actionable).toBe(false);
  });

  test("节点点击是事件系统一等公民源事件（不再有裸前缀）", () => {
    expect(NODE_CLICK_EVENT).toBe("node-click");
  });
});
