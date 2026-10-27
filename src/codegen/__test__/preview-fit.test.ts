import { describe, test, expect } from "vitest";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

/**
 * 预览适配契约（2026-10-26 用户报障：预览右侧滚动条 / 高度偏差 / 背景色差）：
 *  1. preview 产物 → contain 适配：画布完整可见居中、html/body overflow hidden、无滚动条；
 *  2. 发布产物 → 保持「宽度铺满」既有行为（可纵向滚动），不受 contain 影响；
 *  3. body 背景与画布一致（solid/gradient/image），不再硬编码 #1a1a2e；video 背景跳过。
 */

const mkScene = (bg: Record<string, unknown>): SceneDSL => ({
  id: "fit-s", name: "Fit", status: "draft", tags: [], metadata: {},
  createdAt: 0, updatedAt: 0,
  canvasConfig: {
    ...DEFAULT_CANVAS_CONFIG,
    width: 1920, height: 1080,
    background: bg as never,
  },
  views: [{
    id: "v1", name: "Home",
    components: [{
      id: "c1", type: "text", name: "T",
      transform: createDefaultTransform({ x: 100, y: 100, width: 400, height: 80 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config: { content: "Hi", fontSize: 32 },
      children: [], parentId: null,
    }],
    layers: [],
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1920, height: 1080, background: bg as never },
  }],
});

function page(bg: Record<string, unknown>, preview: boolean): string {
  initBuiltinCodegens();
  return generateHTML(mkScene(bg), { framework: "static-html", preview })[0]!.html;
}

describe("预览适配：contain 模式 + body 背景同画布", () => {
  test("① preview 产物用 contain：min(宽比,高比) + overflow hidden + body 锁 100vh", () => {
    const html = page({ type: "solid", color: "#0f172a" }, true);
    expect(html).toContain("Math.min(vw/dw, vh/dh)");
    expect(html).toContain("html.style.overflow='hidden'");
    expect(html).toContain("b.style.height='100vh'");
    expect(html).toContain("b.style.overflow='hidden'");
  });

  test("② 发布产物与预览统一 contain（2026-10-26 用户定案：预览=真实网站，一份适配逻辑）", () => {
    const html = page({ type: "solid", color: "#0f172a" }, false);
    expect(html).toContain("Math.min(vw/dw, vh/dh)");
    expect(html).toContain("html.style.overflow='hidden'");
    expect(html).not.toContain("var s=vw/dw;");
  });

  test("③ body 背景与画布 solid 背景一致，不再硬编码 #1a1a2e", () => {
    const html = page({ type: "solid", color: "#0f172a" }, true);
    expect(html).toContain("background-color: #0f172a; }");
    expect(html).not.toContain("#1a1a2e");
  });

  test("④ gradient / image 背景同样落到 body；video 背景跳过（回退色）", () => {
    const g = page(
      { type: "gradient", gradient: { direction: "toBottom", colors: ["#111", "#222"] } }, true,
    );
    expect(g).toContain("linear-gradient");
    const img = page({ type: "image", imageUrl: "https://x/y.png", imageFit: "cover" }, true);
    expect(img).toContain("url(https://x/y.png)");
    const v = page({ type: "video", videoUrl: "https://x/v.mp4" }, true);
    expect(v).toContain("background: #1a1a2e");
  });
});
