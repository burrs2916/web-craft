import { describe, test, expect } from "vitest";
import { resolveFieldStyle } from "../fieldStyle";

/**
 * 表单字段样式口径（编辑区渲染器与发布端 codegen 共用同一份取值函数）。
 * 这里只锁**徽章底色**这条与「白底/透明面板漏色」直接相关的口径，其余取值由各组件产物测试覆盖。
 */

describe("resolveFieldStyle：悬浮徽章底色只认可解析的颜色", () => {
  test("留空 / 未设置 → 跟随控件底色（form-file 灰底 → 灰徽章）", () => {
    const s = resolveFieldStyle({ label: "上传文件" }, { bgColor: "#f5f5f5", radius: 8 });
    expect(s.labelBgColor).toBe("#f5f5f5");
    expect(s.labelBgColor).toBe(s.bgColor);
  });

  test("合法颜色原样采纳（面板显式指定时不被覆盖）", () => {
    expect(resolveFieldStyle({ labelBgColor: "#101820" }).labelBgColor).toBe("#101820");
    expect(resolveFieldStyle({ labelBgColor: "rgba(16, 24, 32, .5)" }).labelBgColor).toBe("rgba(16, 24, 32, .5)");
    expect(resolveFieldStyle({ labelBgColor: "#fff" }).labelBgColor).toBe("#fff");
  });

  test("transparent 回落控件底色：徽章绝不透明（否则底色从标签背后穿出来）", () => {
    for (const bad of ["transparent", "TRANSPARENT", "none", "   ", "rgba(", "blur"]) {
      const s = resolveFieldStyle({ labelBgColor: bad, bgColor: "#f5f5f5" }, { bgColor: "#f5f5f5" });
      expect(s.labelBgColor, `bad=${bad}`).toBe("#f5f5f5");
      // 结果必须是可解析的（不透明），否则等于把"遮不住"的窟窿再放回去
      expect(s.labelBgColor === "transparent" || s.labelBgColor === "none").toBe(false);
    }
  });

  test("未设置且控件底色也未设置 → 回落默认白（不产生空底色）", () => {
    expect(resolveFieldStyle({}).labelBgColor).toBe("#ffffff");
  });

  test("非法徽章底色不影响其它取值（不被静默改写成别的语义）", () => {
    const s = resolveFieldStyle({ bgColor: "#f5f5f5", labelBgColor: "transparent" }, { bgColor: "#f5f5f5", radius: 8 });
    expect(s.bgColor).toBe("#f5f5f5");
    expect(s.radius).toBe(8);
    expect(s.label).toBe("");
  });
});
