/**
 * container 整卡链接的发布端契约（2026-11-13）。
 *
 * 源站 Projects 卡片整体是 `<a href>`，此前反推落成的 container 是无链接的
 * `<div>`，整卡不可点。修复后：容器 config 有 link ⇒ 产 `<a>`，复用
 * resolveMenuLink 与 link-button / navbar 同一份站内路由口径；无 link ⇒
 * 逐字保持历史 `<div>` 产物（既有 142 组件零漂移）。
 *
 * 编辑区：画布态 ContainerRenderer 刻意保持 `<div>`，与 link-button 编辑态
 * 用 `<span>` 而非 `<a>` 同款 —— 编辑态禁用导航是既有设计，用户预览看的是
 * 发布端产物本身。这条锁保证「不破坏拖动/选中」不被后续改动悄悄推翻。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import { PUBLISHED_INTERACTION_MODULES } from "../../canvasops/parityFacts";

const TARGET_VIEW = "view_en_projects_terminal";
const SOURCE_URL = "/en/projects/terminal";

function layer(id: string) {
  return {
    id, name: id, type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
}

function buildHtml(config: Record<string, unknown>, opts: { includeTargetView?: boolean; preview?: boolean } = {}): string {
  initBuiltinCodegens();
  const container = {
    id: "card1",
    type: "container",
    name: "项目卡片",
    transform: createDefaultTransform({ x: 0, y: 0, width: 560, height: 320 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {
      backgroundEnabled: false,
      borderEnabled: false,
      paddingX: 0,
      paddingY: 0,
      borderRadius: 16,
      overflow: "hidden",
      scaleFit: true,
      ...config,
    },
  };
  const views: SceneDSL["views"] = [{
    id: "view_projects",
    name: "Projects",
    path: "/en/projects/",
    layers: [layer("l1")],
    components: [container],
  }];
  if (opts.includeTargetView) {
    views.push({
      id: TARGET_VIEW,
      name: "Terminal",
      path: "/en/projects/terminal/",
      layers: [layer("l2")],
      components: [],
    });
  }
  const scene: SceneDSL = {
    id: "card-link-test",
    name: "Card Link Test",
    status: "draft",
    tags: [],
    metadata: { localWorkDir: "/tmp/web-craft-card-link" },
    createdAt: 0,
    updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
    views,
  };
  return generateHTML(scene, { framework: "static-html", preview: !!opts.preview })[0].html;
}

/**
 * 截出 containerCodegen **自身**产的开标签。engine 会先包一层绝对定位的
 * `<div data-component-id="card1">`，所以要从这个标记之后再取第一个 div/a。
 */
function cardTag(html: string): string {
  const marker = 'data-component-id="card1"';
  const i = html.indexOf(marker);
  if (i < 0) return "";
  const m = html.slice(i + marker.length).match(/<(?:div|a)\s[^>]*>/);
  return m?.[0] ?? "";
}

describe("container 整卡链接 — 发布端契约与老产物零漂移", () => {
  it("无 link：历史 <div> 产物逐字不变，绝不凭空造 <a>", () => {
    const html = buildHtml({});
    const tag = cardTag(html);
    // 逐字锁：scaleFit 把 16px 圆角按 560×320 缩放成 17.0666…，这是改前就有的
    // 历史输出。新增链接能力不得让无 link 的容器多/少任何一个字符。
    expect(tag).toBe(
      '<div style="width: 100%; height: 100%; box-sizing: border-box; border-radius: 17.066666666666666px; padding: 0px 0px; overflow: hidden; position: relative">',
    );
    expect(tag).not.toContain("href=");
    expect(tag).not.toContain("data-view-link");
  });

  it("page + 目标视图缺失：回退到源站真实 URL 并打 data-wc-missing-view（不产 href=\"#\" 死链）", () => {
    const html = buildHtml({ link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL });
    const tag = cardTag(html);
    expect(tag.startsWith("<a ")).toBe(true);
    expect(tag).toContain(`href="${SOURCE_URL}"`);
    expect(tag).toContain(`data-wc-missing-view="${TARGET_VIEW}"`);
    expect(tag).not.toContain('href="#"');
    expect(tag).toContain("display: block");
    expect(tag).toContain("text-decoration: none");
  });

  it("page + 目标视图存在：解析成该视图的 HTML 文件，不回退", () => {
    const html = buildHtml({ link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }, { includeTargetView: true });
    const tag = cardTag(html);
    expect(tag.startsWith("<a ")).toBe(true);
    expect(tag).not.toContain("data-wc-missing-view");
    expect(tag).not.toContain(`href="${SOURCE_URL}"`);
    expect(tag).toMatch(/href="[^"]+\.html"/);
  });

  it("预览态：与导航栏同款 data-view-link + #view_ 锚（切视图由运行时委托）", () => {
    const html = buildHtml({ link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }, { preview: true });
    const tag = cardTag(html);
    expect(tag).toContain(`data-view-link="${TARGET_VIEW}"`);
    expect(tag).toContain(`href="#${TARGET_VIEW}"`);
  });

  it("url / anchor 两档诚实兜底", () => {
    const url = cardTag(buildHtml({ link: "https://other.example.com/x", linkType: "url" }));
    expect(url).toContain('href="https://other.example.com/x"');
    expect(url).not.toContain("data-view-link");
    const anchor = cardTag(buildHtml({ link: "section-2", linkType: "anchor" }));
    expect(anchor).toContain('href="#section-2"');
    expect(anchor).toContain('data-anchor="section-2"');
  });

  it("有子件 + 整卡链接：覆盖层 <a> + 子件 z-index:1，绝不 <a> 套 <a>（card-link-shell 降级根因）", () => {
    initBuiltinCodegens();
    const STORE_LINK = "https://apps.microsoft.com/detail/9NN9316C8F8K";
    const shell = {
      id: "card1", type: "container" as const, name: "整卡链接容器",
      transform: createDefaultTransform({ x: 0, y: 0, width: 560, height: 320 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config: { backgroundEnabled: false, borderEnabled: false, paddingX: 0, paddingY: 0, scaleFit: true, link: STORE_LINK, linkType: "url", linkTarget: "_blank" },
    };
    // 子件自带同域链接：若用旧的 <a>${children}</a> 会产非法嵌套锚点
    const child = {
      id: "cta", type: "link-button" as const, name: "CTA", parentId: "card1",
      transform: createDefaultTransform({ x: 16, y: 200, width: 160, height: 44 }),
      layerId: "l1", zIndex: 1, locked: false, visible: true,
      config: { text: "下载", link: STORE_LINK, linkType: "url", linkTarget: "_blank" },
    };
    const scene: SceneDSL = {
      id: "card-shell-nest", name: "Nest", status: "draft", tags: [], metadata: {},
      createdAt: 0, updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
      views: [{ id: "view_home", name: "Home", path: "/", layers: [layer("l1")], components: [shell, child] }],
    };
    const html = generateHTML(scene, { framework: "static-html", preview: false })[0].html;
    // 外层是 div + 空覆盖层 <a>，子件不在 <a> 内部
    expect(html).toMatch(/<a href="https:\/\/apps\.microsoft\.com[^"]*"[^>]* style="position:absolute[^"]*z-index:0[^"]*"><\/a>/);
    expect(html).toContain('data-component-id="cta"');
    expect(html).toContain('z-index: 1');
    // 整卡 href 与子件 href 各一份，互不吞掉
    expect((html.match(/href="https:\/\/apps\.microsoft\.com/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("编辑区画布态零改动：ContainerRenderer 仍是纯 div，不接管点击（拖动/选中不被破坏）", () => {
    const src = readFileSync(resolve(process.cwd(), "src/editor/renderers/ContainerRenderer.tsx"), "utf8");
    expect(src).not.toContain("component=");
    expect(src).not.toContain("onClick");
    expect(src).not.toContain("href");
    // 发布端确实产了运行时链接接线 → 必须登记给外部 Agent
    expect(PUBLISHED_INTERACTION_MODULES).toContain("src/codegen/components/layout/container.ts");
  });
});
