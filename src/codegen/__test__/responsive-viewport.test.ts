import { describe, test, expect } from "vitest";
import { generateProjectScaffold } from "../scaffold";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import { createDefaultTransform } from "../../types/editor";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

initBuiltinCodegens();

/**
 * 发布页面"等比铺满视口"适配契约：
 * 所有发布产物页面是固定像素画布（绝对定位组件无法流式重排），必须在浏览器端
 * 按 scale = 视口宽/设计宽 双向等比缩放（窄屏缩小、宽屏放大铺满），而非只在窄屏收窄。
 * 页面容器需带 data-design-width/height，并注入包含 scale 脚本的适配脚本。
 */
const scene: SceneDSL = {
  id: "rsp",
  name: "Resp",
  status: "draft",
  tags: [],
  metadata: {},
  createdAt: 0,
  updatedAt: 0,
  canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
  views: [
    {
      id: "v1",
      name: "Home",
      layers: [],
      components: [
        {
          id: "c1",
          type: "text",
          name: "Title",
          transform: createDefaultTransform({ x: 100, y: 50, width: 400, height: 80 }),
          layerId: "l1",
          zIndex: 0,
          locked: false,
          visible: true,
          config: { content: "Hello" },
          children: [],
          parentId: null,
        },
      ],
    },
  ],
};

function file(files: { path: string; content: string }[], name: string): string {
  const f = files.find((x) => x.path === name);
  if (!f) throw new Error(`missing file: ${name}`);
  return f.content;
}

function findContaining(files: { path: string; content: string }[], needle: string): string[] {
  return files.filter((x) => x.content.includes(needle)).map((x) => x.path);
}

describe("static-html 脚手架：统一 contain 适配（预览=发布，2026-10-26 定案）", () => {
  const files = generateProjectScaffold(scene, "static-html", {});
  const mainJs = file(files, "assets/js/main.js");
  const indexHtml = file(files, "index.html");

  test("main.js 含 contain 缩放（min(宽比,高比)）+ overflow hidden + body 背景同画布", () => {
    expect(mainJs).toContain("Math.min(vw/dw, vh/dh)");
    expect(mainJs).toContain("html.style.overflow='hidden'");
    expect(mainJs).toContain("b.style.height='100vh'");
    expect(mainJs).not.toContain("var s=vw/dw;");
    // body 背景落到 fit 脚本（getGlobalCanvasConfig().background，未配置时为空不设置）
    expect(mainJs).toMatch(/b\.style\.background=|无画布背景配置/);
  });

  test("页面容器带 data-design-width/height", () => {
    expect(indexHtml).toContain('data-design-width="800"');
    expect(indexHtml).toContain('data-design-height="600"');
  });
});

describe("engine 直出 HTML：统一 contain（预览=发布，2026-10-26 定案）", () => {
  const pages = generateHTML(scene, { framework: "static-html", preview: true });
  const html = pages[0]!.html;

  test("HTML 内含 .page 容器与 data-design attrs", () => {
    expect(html).toContain("class=\"page\"");
    expect(html).toContain('data-design-width="800"');
    expect(html).toContain('data-design-height="600"');
  });

  test("预览产物 contain：画布完整可见居中、无滚动条", () => {
    expect(html).toContain("Math.min(vw/dw, vh/dh)");
    expect(html).toContain("html.style.overflow='hidden'");
    expect(html).not.toContain("var s=vw/dw;");
  });

  test("发布产物（preview:false）同款 contain —— 两端一份适配逻辑", () => {
    const pub = generateHTML(scene, { framework: "static-html", preview: false })[0]!.html;
    expect(pub).toContain("Math.min(vw/dw, vh/dh)");
    expect(pub).toContain("html.style.overflow='hidden'");
  });
});

describe("vue/react/angular 脚手架：注入适配脚本 + 页面容器属性", () => {
  for (const fw of ["vue", "react", "angular"] as const) {
    test(`${fw}：入口 HTML 注入等比缩放脚本`, () => {
      const files = generateProjectScaffold(scene, fw, {});
      const entry = fw === "angular"
        ? file(files, "src/index.html")
        : file(files, "index.html");
      expect(entry).toContain("scale('+s+')");
      expect(entry).toContain("var vw=window.innerWidth");
    });

    test(`${fw}：业务页面 .page 容器带 data-design-width/height`, () => {
      const files = generateProjectScaffold(scene, fw, {});
      const hits = findContaining(files, "data-design-width=\"800\"");
      expect(hits.length).toBeGreaterThan(0);
      const page = hits[0]!;
      expect(files.find((x) => x.path === page)!.content).toContain('data-design-height="600"');
    });
  }
});