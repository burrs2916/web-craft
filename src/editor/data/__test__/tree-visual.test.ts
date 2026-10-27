import { describe, test, expect } from "vitest";
import {
  nodeBadgeColor,
  nodeBadgeCount,
  nodeBadgeText,
  nodeIconName,
  nodeRichDescs,
  type TreeNodeModel,
} from "../tableData/tree";

describe("视觉增强内核（tree-icon/badge/rich 基石）", () => {
  test("图标名：icon 优先于 menuIcon", () => {
    expect(nodeIconName({ label: "a", icon: "person" })).toBe("person");
    expect(nodeIconName({ label: "a", menuIcon: "m", icon: "person" })).toBe("person");
    expect(nodeIconName({ label: "a", menuIcon: "m" })).toBe("m");
    expect(nodeIconName({ label: "a" })).toBe("");
    expect(nodeIconName({ label: "a", icon: "  " }), "空白应视为无图标").toBe("");
  });

  test("徽标计数：字符串数字也能解析", () => {
    expect(nodeBadgeCount({ label: "a", badge: 3 })).toBe(3);
    expect(nodeBadgeCount({ label: "a", badge: "5" })).toBe(5);
    expect(nodeBadgeCount({ label: "a", count: 2 })).toBe(2);
    expect(nodeBadgeCount({ label: "a" })).toBeNull();
    expect(nodeBadgeCount({ label: "a", badge: "abc" })).toBeNull();
  });

  test("徽标文本：超阈值 99+、负数归零", () => {
    expect(nodeBadgeText({ label: "a", badge: 5 })).toBe("5");
    expect(nodeBadgeText({ label: "a", badge: 120 })).toBe("99+");
    expect(nodeBadgeText({ label: "a", badge: -3 })).toBe("0");
    expect(nodeBadgeText({ label: "a" }), "无徽标返回空串").toBe("");
  });

  test("徽标色：显式优先，超阈值走告警色", () => {
    expect(nodeBadgeColor({ label: "a", badge: 1 }, 10, "#F00", "#0F0")).toBe("#0F0");
    expect(nodeBadgeColor({ label: "a", badge: 10 }, 10, "#F00", "#0F0")).toBe("#F00");
    expect(nodeBadgeColor({ label: "a", badge: 1, badgeColor: "#123" }, 10, "#F00", "#0F0")).toBe("#123");
  });

  test("富文本描述项：字符串与对象两种形态", () => {
    const n: TreeNodeModel = {
      label: "src",
      descs: ["纯文本", { label: "大小", value: "1.2MB" }, { title: "时间", text: "今天" }],
    };
    const out = nodeRichDescs(n);
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({ label: "", value: "纯文本" });
    expect(out[1]).toEqual({ label: "大小", value: "1.2MB" });
    expect(out[2], "title/text 也要兜底").toEqual({ label: "时间", value: "今天" });
  });

  test("富文本描述项：兼容 descriptions/extra 键", () => {
    expect(nodeRichDescs({ label: "a", descriptions: ["x"] })).toHaveLength(1);
    expect(nodeRichDescs({ label: "a", extra: ["y"] })).toHaveLength(1);
    expect(nodeRichDescs({ label: "a" })).toEqual([]);
  });

  test("富文本描述项：缺 value 的对象被跳过（不出 [object Object]）", () => {
    const out = nodeRichDescs({ label: "a", descs: [{ label: "只有标签" }, { label: "ok", value: 1 }] });
    expect(out).toHaveLength(1);
    expect(out[0].value).toBe("1");
  });
});
