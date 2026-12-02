// @vitest-environment jsdom
/**
 * text 组件 style 属性转义契约（2026-11-20 P0）
 *
 * 字体值自带双引号（如 '"PingFang SC", sans-serif'）时，若原样拼进双引号包裹的
 * style="..." 属性，HTML 解析器会在字体名的引号处提前闭合属性，其后 font-size /
 * letter-spacing / 渐变声明全部丢失 —— 编辑区走 DOM API 正常，预览与发布塌陷。
 *
 * 本测试用 jsdom 真实解析产物 HTML，锁住「浏览器实际算出的样式」而非仅字符串。
 */
import { describe, expect, it } from "vitest";
import { textCodegen } from "../components/text";
import type { CodegenContext } from "../types";
import type { SceneComponent } from "../../types/editor";
import { createDefaultTransform } from "../../types/editor";

const ctx = {} as CodegenContext;

function makeText(config: Record<string, unknown>): SceneComponent {
  return {
    id: "c-under-test",
    type: "text",
    name: "Title",
    transform: createDefaultTransform({ x: 0, y: 0, width: 900, height: 110 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

describe("textCodegen style attribute escaping", () => {
  it("带双引号的 font-family 必须转义，后续声明仍在 style 属性内", () => {
    const html = textCodegen(makeText({
      content: "博  斯",
      fontFamily: '"PingFang SC", sans-serif',
      fontSize: 80,
      letterSpacing: 8,
      gradientEnabled: true,
    }), ctx);

    // 字符串契约：字体双引号转义；裸双引号版本不得出现
    expect(html).toContain("font-family: &quot;PingFang SC&quot;, sans-serif");
    expect(html).not.toContain('font-family: "PingFang SC"');

    // 行为契约：真实 HTML 解析后浏览器算出的样式
    document.body.innerHTML = html;
    const container = document.querySelector('div[id^="txt-"]') as HTMLElement | null;
    expect(container).not.toBeNull();
    expect(container!.style.fontSize).toBe("80px");
    expect(container!.style.fontFamily).toContain("PingFang SC");
    expect(container!.style.letterSpacing).toBe("8px");
    // style 属性提前闭合会把后续声明泄漏成 HTML 属性；不应产生名为 PingFang 的属性
    expect(container!.hasAttribute("PingFang")).toBe(false);
  });

  it("单引号字体与无引号历史配置逐字节不变（零漂移）", () => {
    for (const fontFamily of ["inherit", "'Segoe UI', sans-serif", "system-ui"]) {
      const html = textCodegen(makeText({ content: "Hello", fontFamily, fontSize: 32 }), ctx);
      expect(html).toContain(`font-family: ${fontFamily}`);
      expect(html).not.toContain("&quot;");
    }
  });
});
