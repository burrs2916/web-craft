/**
 * 路径读写原语的契约锁（2026-11-10 · 全量打通 · 层 2）
 *
 * 这层是「Agent 改结构化字段」的底座：路径解析、越界判定、数组/对象的不同删法。
 * 判据只有一条：**不许替调用方猜结构** —— 中间层不存在就报错，不自动创建；
 * 数组下标越界就报错，不补空位。
 */
import { describe, expect, it } from "vitest";
import {
  deleteAtPath,
  getAtPath,
  hasAtPath,
  parseFieldPath,
  setAtPath,
} from "../fieldPath";

describe("层 2 · 路径解析", () => {
  it("接受 a.b[0].c / 0.href / a[0][1] / children.0.label", () => {
    expect(parseFieldPath("a.b[0].c").segments).toEqual(["a", "b", "0", "c"]);
    expect(parseFieldPath("0.href").segments).toEqual(["0", "href"]);
    expect(parseFieldPath("a[0][1]").segments).toEqual(["a", "0", "1"]);
    expect(parseFieldPath("children.0.label").segments).toEqual(["children", "0", "label"]);
  });

  it("拒绝空路径 / 空段 / 非数字下标 / 非法键名", () => {
    expect(parseFieldPath("").ok).toBe(false);
    expect(parseFieldPath("a..b").ok).toBe(false);
    expect(parseFieldPath("a[x]").ok).toBe(false);
    expect(parseFieldPath("a b").ok).toBe(false);
    expect(parseFieldPath(".a").ok).toBe(false);
  });
});

describe("层 2 · 路径读写", () => {
  const menu = [
    { label: "首页", linkType: "page", href: "v_home" },
    { label: "关于", linkType: "url", href: "https://example.com" },
  ];

  it("getAtPath 读到值；路径不存在返回 undefined（不抛）", () => {
    expect(getAtPath(menu, ["1", "href"])).toBe("https://example.com");
    expect(getAtPath(menu, ["9", "href"])).toBeUndefined();
    expect(getAtPath(menu, ["1", "nope"])).toBeUndefined();
  });

  it("setAtPath 改已有值；对象末段可新建键", () => {
    const root = JSON.parse(JSON.stringify(menu));
    expect(setAtPath(root, ["1", "href"], "https://new.example.com").ok).toBe(true);
    expect(root[1].href).toBe("https://new.example.com");
    expect(setAtPath(root, ["0", "badge"], "New").ok).toBe(true);
    expect((root[0] as Record<string, unknown>).badge).toBe("New");
  });

  it("setAtPath 数组末段：下标 == 长度则追加整个元素，更大则报错", () => {
    const root = JSON.parse(JSON.stringify(menu));
    // 路径 "2" = 第 3 个元素（数组长度 2 ⇒ 追加）
    expect(setAtPath(root, ["2"], { label: "新项" }).ok).toBe(true);
    expect(root).toHaveLength(3);
    expect(root[2].label).toBe("新项");
    const r = setAtPath(root, ["9"], { label: "越界" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("越界");
  });

  it("setAtPath 中间层不存在 ⇒ 报错，不自动创建", () => {
    const root = JSON.parse(JSON.stringify(menu));
    const r = setAtPath(root, ["0", "children", "0", "label"], "子项");
    expect(r.ok).toBe(false);
    expect(r.error).toContain("中间层");
    // 原结构没被动过
    expect(root[0]).not.toHaveProperty("children");
  });

  it("deleteAtPath：对象删键、数组 splice", () => {
    const root = JSON.parse(JSON.stringify(menu));
    expect(deleteAtPath(root, ["1", "href"]).ok).toBe(true);
    expect(root[1]).not.toHaveProperty("href");
    expect(deleteAtPath(root, ["0"]).ok).toBe(true);
    expect(root).toHaveLength(1);
    expect(root[0].label).toBe("关于");
  });

  it("deleteAtPath 删不存在的键 ⇒ 报错（没有可删的东西）", () => {
    const root = JSON.parse(JSON.stringify(menu));
    const r = deleteAtPath(root, ["1", "nope"]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("不存在");
  });

  it("hasAtPath 判存在", () => {
    expect(hasAtPath(menu, ["1", "href"])).toBe(true);
    expect(hasAtPath(menu, ["1", "nope"])).toBe(false);
    expect(hasAtPath(menu, ["7"])).toBe(false);
  });
});
