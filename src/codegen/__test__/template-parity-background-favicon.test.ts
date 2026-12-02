/**
 * 模板一致性回归锁（2026-11-16）。
 *
 * 事故 A：react/vue/angular 三套 assemble 模板把 body 背景写死 `background:#1a1a2e`，
 *         无视 canvasConfig 真背景（.canvas-bg 类定义了却无元素使用）→ 预览/发布露深色，
 *         与编辑区画布色差；static-html 走 engine 内置 assemble（用 bodyBackground）正常。
 * 事故 B：static-html 多页路径自己拼 <head>，绕过 engine 的 favicon 注入 →
 *         真正发布的多页 HTML（index/zh-*.html）全无 <link rel=icon>，只有 preview.html 有。
 *
 * 锁两件事（四套模板同口径）：
 *   ① react/vue/angular/static-html 单页 body 背景 = canvasConfig 真背景，不是兜底深色；
 *   ② static-html 多页每个页面 HTML 都带视图级 favicon（data URI 原样内联）。
 */
import { describe, expect, it, beforeAll } from "vitest";

import { generateHTML } from "../engine";
import { generateProjectScaffold } from "../scaffold";
import { initBuiltinCodegens } from "../components";
import { registerBuiltinComponents } from "../../editor/registry";
import type { SceneDSL } from "../../types/scene";

initBuiltinCodegens();
beforeAll(() => {
  registerBuiltinComponents();
}, 30000);

const GRADIENT = "linear-gradient(to bottom, #FFFFFF, #E8EFF8)";
const FAVICON = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=";

function sceneOf(): SceneDSL {
  return {
    id: "scene_parity",
    name: "Parity",
    activeViewId: "v_home",
    views: [
      {
        id: "v_home",
        name: "首页",
        components: [],
        layers: [],
        canvasConfig: {
          background: {
            type: "gradient",
            color: "#FFFFFF",
            gradient: { colors: ["#FFFFFF", "#E8EFF8"], direction: "to-bottom" },
          },
          metadata: { title: "", description: "", keywords: [], favicon: FAVICON },
        },
      },
      {
        id: "v_about",
        name: "关于",
        path: "/zh/about",
        components: [],
        layers: [],
        canvasConfig: {
          background: {
            type: "gradient",
            color: "#FFFFFF",
            gradient: { colors: ["#FFFFFF", "#E8EFF8"], direction: "to-bottom" },
          },
          metadata: { title: "", description: "", keywords: [], favicon: FAVICON },
        },
      },
    ],
  } as unknown as SceneDSL;
}

describe("四模板背景一致性", () => {
  for (const fw of ["static-html", "react", "vue", "angular"] as const) {
    it(`${fw} 单页 body 背景用真背景，不是兜底 #1a1a2e`, () => {
      const pages = generateHTML(sceneOf(), { framework: fw, preview: false });
      expect(pages.length).toBeGreaterThan(0);
      const html = pages[0].html;
      const bodyRule = html.match(/body\s*\{[^}]*\}/i)?.[0] ?? "";
      expect(bodyRule).toContain(GRADIENT);
      expect(bodyRule).not.toContain("#1a1a2e");
    });
  }
});

describe("所见即所得：发布产物定位 1:1 还原 transform（无发布端专属定位语义）", () => {
  it("组件即便携带 anchorBottom 残留键，产物仍按 transform 输出 top:y、不得改用 bottom", () => {
    // 2026-11-16 事故：曾引入 anchorBottom 让发布端把 top:y 换成 bottom:N，
    // 但编辑区不消费 → 同一组件编辑区/预览/发布三处视觉不一致。能力已从 codegen 删除。
    // 此锁确保：即使历史数据里残留 anchorBottom，也不再影响产物定位。
    const scene = sceneOf();
    const home = scene.views![0];
    (home.components as unknown[]).push({
      id: "footer_parity", type: "text", name: "footer",
      transform: { x: 560, y: 940, width: 800, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
      layerId: "l1", zIndex: 1, locked: false, visible: true,
      config: { content: "© 2026", anchorBottom: 12 }, // 残留键必须被忽略
    });
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    const html = pages.map((f) => f.html).join("\n");
    const i = html.indexOf('data-component-id="footer_parity"');
    expect(i).toBeGreaterThan(-1);
    const seg = html.slice(Math.max(0, i - 320), i);
    expect(seg).toContain("top: 940px");
    expect(seg).not.toContain("bottom:");
  });
});

describe("static-html 多页 favicon 一致性", () => {
  it("每个发布页面 HTML 都带视图级 favicon（与单页 assemble 同口径）", () => {
    const files = generateProjectScaffold(sceneOf(), "static-html");
    const pages = files.filter((f) => f.path.endsWith(".html") && f.path !== "preview.html");
    expect(pages.length).toBeGreaterThanOrEqual(2);
    for (const page of pages) {
      expect(page.content, `${page.path} 应带 <link rel=icon>`).toMatch(/<link rel="icon" href="/);
      expect(page.content, `${page.path} favicon 应为 data URI 原样内联`).toContain(FAVICON);
    }
  });
});
