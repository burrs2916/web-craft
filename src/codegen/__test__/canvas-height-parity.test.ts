/**
 * Canvas height decoupling (2026-11-14, plan B).
 *
 * The editor's `canvasConfig.height` is a GROWABLE design work-area floor.
 * It must not be emitted as the browser document's fixed `.page` min-height
 * for `width-fill` long pages — otherwise giving yourself layout headroom in
 * the editor silently inflates the published page and leaves an empty band at
 * the bottom. The page height belongs to the browser: real scrollHeight plus
 * a one-viewport floor, computed by the single shared fit script.
 *
 * `contain` is the frozen 2026-10-26 behaviour and stays byte-identical.
 */
import { describe, expect, it, vi } from "vitest";

import { generateHTML } from "../engine";
import { buildViewportFitScript } from "../viewport";
import { DEFAULT_CANVAS_CONFIG } from "../../types/canvasConfig";
import { createDefaultTransform, type SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

type FitMode = "contain" | "width-fill";

function text(): SceneComponent {
  return {
    id: "t1",
    type: "text",
    name: "正文",
    transform: createDefaultTransform({ x: 40, y: 200, width: 600, height: 40 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: { content: "hello" },
  };
}

function makeScene(opts: {
  fitMode?: FitMode;
  height?: number;
  multiLayer?: boolean;
  video?: boolean;
} = {}): SceneDSL {
  const height = opts.height ?? 1080;
  const layers = [
    { id: "l1", name: "默认图层", type: "layer" as const, parentId: null, children: [], order: 0, visible: true, locked: false, opacity: 1, isDefault: true, expanded: true },
    ...(opts.multiLayer
      ? [{ id: "l2", name: "图层2", type: "layer" as const, parentId: null, children: [], order: 1, visible: true, locked: false, opacity: 1, isDefault: false, expanded: true }]
      : []),
  ];
  return {
    id: "scene-height",
    name: "画布高度契约",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    activeViewId: "v1",
    canvasConfig: {
      ...DEFAULT_CANVAS_CONFIG,
      width: 1440,
      height,
      ...(opts.fitMode ? { fitMode: opts.fitMode } : {}),
      ...(opts.video
        ? { background: { ...DEFAULT_CANVAS_CONFIG.background, type: "video" as const, videoUrl: "https://example.com/bg.mp4" } }
        : {}),
    },
    views: [{ id: "v1", name: "首页", path: "/", components: [text()], layers }],
  };
}

function pageHtml(opts: Parameters<typeof makeScene>[0] = {}): string {
  return generateHTML(makeScene(opts), { framework: "static-html", preview: false })[0].html;
}

/** Codegen uids come from Math.random(); freeze it before byte-comparing output. */
function withFixedUid<T>(fn: () => T): T {
  const spy = vi.spyOn(Math, "random").mockReturnValue(0.42);
  try {
    return fn();
  } finally {
    spy.mockRestore();
  }
}

describe("width-fill：浏览器页面高与编辑区设计稿高解耦", () => {
  it("contain 保持历史行为：min-height 就是 canvasConfig.height", () => {
    expect(pageHtml({ height: 1080 })).toContain("min-height: 1080px");
    expect(pageHtml({ fitMode: "contain", height: 1080 })).toContain("min-height: 1080px");
    expect(pageHtml({ fitMode: "contain", height: 4000 })).toContain("min-height: 4000px");
  });

  it("width-fill 不再把设计稿高写成 .page min-height", () => {
    const html = pageHtml({ fitMode: "width-fill", height: 4000 });
    expect(html).not.toContain("min-height: 4000px");
    expect(html).toContain("min-height: 0");
    // data-design-height stays as metadata (contain still needs it).
    expect(html).toContain('data-design-height="4000"');
  });

  it("编辑区把画布加高到 4000 不会改变 width-fill 产物的页面高口径", () => {
    withFixedUid(() => {
      const short = pageHtml({ fitMode: "width-fill", height: 1080 });
      const tall = pageHtml({ fitMode: "width-fill", height: 4000 });
      const stripDesignAttr = (s: string) => s.replace(/data-design-height="\d+"/g, 'data-design-height="X"');
      // Apart from the metadata attribute, the whole published page is identical.
      expect(stripDesignAttr(tall)).toBe(stripDesignAttr(short));
    });
  });

  it("四条 codegen 路径（单层 / 多层 / video 背景）都不漏旧 min-height", () => {
    for (const opts of [
      { fitMode: "width-fill" as FitMode, height: 4000 },
      { fitMode: "width-fill" as FitMode, height: 4000, multiLayer: true },
      { fitMode: "width-fill" as FitMode, height: 4000, video: true },
      { fitMode: "width-fill" as FitMode, height: 4000, multiLayer: true, video: true },
    ]) {
      const html = pageHtml(opts);
      expect(html, JSON.stringify(opts)).not.toContain("min-height: 4000px");
      expect(html, JSON.stringify(opts)).toContain("min-height: 0");
    }
  });

  it("产物内联的 fit 脚本按 scrollHeight + 视口复算，contain 脚本不受污染", () => {
    const fillHtml = pageHtml({ fitMode: "width-fill" });
    expect(fillHtml).toContain("var h=p.scrollHeight||0;");
    expect(fillHtml).toContain("var minH=Math.ceil(fvh/(fs||1));");
    expect(buildViewportFitScript("", "width-fill")).not.toContain("var h=dh;");

    const containHtml = pageHtml({ fitMode: "contain" });
    expect(containHtml).not.toContain("var h=p.scrollHeight||0;");
    expect(containHtml).toContain("var s=Math.min(vw/dw, vh/dh);");
  });

  it("确定性：同一场景两次生成逐字节一致", () => {
    withFixedUid(() => {
      expect(pageHtml({ fitMode: "width-fill", height: 1676 })).toBe(
        pageHtml({ fitMode: "width-fill", height: 1676 }),
      );
    });
  });
});
