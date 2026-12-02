/**
 * 2026-11-16 黑盒复检 · card 作为容器的两端回归锁。
 *
 * 现场：外部 Agent 用 `component_add {parentId:"<card id>"}` 在两张产品卡里各挂
 * 两个 link-button，回包 ok:true、parentId 也对，但 `preview_open` 重新出码后
 * 按钮一个都不出现。根因是 `cardCodegen` 完全不读 `ctx.childrenByParent`
 * （engine 只渲染顶层组件，子件必须由父容器自己递归渲染），而注册表又把
 * card 标成 embeddable:false，Agent API 也没把容器能力交出去。
 *
 * 本文件锁四件事：
 *   ① 无子件：产物逐字保持历史形态（div / <a> 都不新增任何声明）；
 *   ② 有子件：发布端真的把子件 HTML 递归写进卡片，且坐标基准是卡片内容盒；
 *   ③ 整卡有链接 + 有子件：改用覆盖层 <a>，绝不产 `<a>` 套 `<a>`；
 *   ④ 子件压在覆盖层之上（z-index: 1 > 0），按钮自己的链接照常可点。
 */
import { describe, expect, it, beforeAll } from "vitest";

import { generateHTML } from "../engine";
import { getCodegen, initBuiltinCodegens } from "../components";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { componentRegistry } from "../../editor/registryCore";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform, type SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

initBuiltinCodegens();
beforeAll(() => {
  registerLayoutComponents();
  registerBasicComponents();
});

const STORE_LINK = "https://apps.microsoft.com/detail/9NN9316C8F8K";

function comp(over: Partial<SceneComponent> & { id: string; type: string }): SceneComponent {
  return {
    name: over.id,
    transform: createDefaultTransform({ x: 0, y: 0, width: 320, height: 360 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {},
    children: [],
    parentId: null,
    ...over,
  } as SceneComponent;
}

function sceneOf(cardLink: string | null, withChild: boolean): SceneDSL {
  const card = comp({
    id: "card_1",
    type: "card",
    config: {
      title: "Biosphere Terminal",
      subtitle: "现已提供 · Microsoft Store",
      content: "远程桌面与 AI 接管",
      ...(cardLink ? { link: cardLink, linkType: "url", linkTarget: "_blank" } : {}),
    },
  });
  const button = comp({
    id: "cta_store",
    type: "link-button",
    parentId: "card_1",
    transform: createDefaultTransform({ x: 16, y: 280, width: 168, height: 44 }),
    config: { text: "⬇️ 在商店下载", link: STORE_LINK, linkType: "url", linkTarget: "_blank" },
  });
  return {
    id: "card-nest",
    name: "Card Nest",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
    views: [{
      id: "view_home",
      name: "Home",
      layers: [{
        id: "l1", name: "Layer", type: "layer", parentId: null, isDefault: true,
        children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
      }],
      components: withChild ? [card, button] : [card],
    }],
  } as SceneDSL;
}

function htmlOf(cardLink: string | null, withChild: boolean): string {
  return generateHTML(sceneOf(cardLink, withChild), { framework: "static-html", preview: false })[0].html;
}

describe("card 作为容器 · 发布端递归渲染子件", () => {
  it("注册表 card.embeddable 已打开（拖拽 hit-test 与 Agent API 同一真源）", () => {
    expect(componentRegistry.get("card")?.capabilities?.embeddable).toBe(true);
  });

  it("无子件 · 无链接：card 片段不加 position:relative / z-index，仍是历史 <div>", () => {
    const fn = getCodegen("card")!;
    const ctx = { scene: { views: [] }, preview: false, pageStyles: [], pageScripts: [] } as never;
    const a = fn(comp({ id: "c", type: "card", config: { title: "T" } }), ctx) as string;
    const b = fn(comp({ id: "c", type: "card", config: { title: "T" } }), { ...(ctx as object), childrenByParent: new Map() } as never) as string;
    expect(b).toBe(a);
    expect(a.startsWith("<div style=")).toBe(true);
    expect(a).not.toContain("position: relative");
    expect(a).not.toContain("z-index");
  });

  it("无子件 · 有链接：card 片段仍是历史整卡 <a href>（覆盖层只在有子件时启用）", () => {
    const fn = getCodegen("card")!;
    const ctx = { scene: { views: [] }, preview: false, pageStyles: [], pageScripts: [], childrenByParent: new Map() } as never;
    const a = fn(comp({ id: "c", type: "card", config: { title: "T", link: STORE_LINK, linkType: "url", linkTarget: "_blank" } }), ctx) as string;
    expect(a.startsWith(`<a href="${STORE_LINK}"`)).toBe(true);
    expect(a).not.toContain("position:absolute;left:0;top:0;right:0;bottom:0");
    expect(a).not.toContain("z-index");
  });

  it("有子件 · 无链接：子件真的进产物，卡片提供定位上下文", () => {
    const html = htmlOf(null, true);
    expect(html).toContain("data-component-id=\"cta_store\"");
    expect(html).toContain("⬇️ 在商店下载");
    expect(html).toContain("position: relative");
    expect(html).not.toContain("position:absolute;left:0;top:0;right:0;bottom:0");
  });

  it("有子件 · 整卡也有链接：覆盖层 <a> + 子件 z-index:1，绝不 <a> 套 <a>", () => {
    const html = htmlOf(STORE_LINK, true);
    // 外层是 div，覆盖层是独立的空 <a>，子件不在 <a> 内部
    expect(html).toContain("position:absolute;left:0;top:0;right:0;bottom:0;z-index:0");
    expect(html).toContain(`href="${STORE_LINK}"`);
    expect(html).toContain("data-component-id=\"cta_store\"");
    expect(html).toContain("z-index: 1");
    // 子件自己的 href 与整卡 href 各一份，互不吞掉
    expect(html).toContain("⬇️ 在商店下载");
    expect((html.match(/href="https:\/\/apps\.microsoft\.com/g) ?? []).length).toBeGreaterThanOrEqual(2);
    // 卡片外层的 <a ...> 不再包裹内容：覆盖层 <a> 必须是自闭合空标签
    expect(html).toMatch(/<a href="https:\/\/apps\.microsoft\.com[^"]*"[^>]* style="position:absolute[^"]*"><\/a>/);
  });
});
