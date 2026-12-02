/**
 * 整卡链接族（card / feature-cards / article-list-card）的契约锁。
 *
 * 背景（2026-11-14）：参考站 ProjectCard.svelte 整张卡是 `<a href>`，而编辑器
 * 基础 card 完全无链接键；两个卡组虽有 items[].link，却只能出裸 URL，不认
 * linkType/sourceUrl，也没有协议白名单。反推把源站整卡 <a> 落到 container 壳，
 * 所以外部 Agent 看到「卡片没有链接能力」。
 *
 * 方案 A：新建 cardLink.ts（属性/编辑端单源）+ cardLinkCodegen.ts（发布端单源），
 * 三型 card 共用 link-button 的四键词汇：link / linkType / linkTarget / sourceUrl。
 * 本文件锁五层：注册词汇 / 纯函数裁决 / 三型发布出码 / 两端同源 / 交互模块登记。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { generateHTML } from "../engine";
import { getCodegen, initBuiltinCodegens } from "../components";
import { resolveCardLink } from "../components/cardLinkCodegen";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { componentRegistry } from "../../editor/registryCore";
import {
  CARD_LINK_TYPES,
  DEFAULT_CARD_LINK,
  cardLinkEditorProps,
  normalizeCardLink,
  safeCardHref,
} from "../../editor/data/cardLink";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { PUBLISHED_INTERACTION_MODULES } from "../../canvasops/parityFacts";
import type { ViewFileRef } from "../../shared/viewFile";

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents();
});

const CARD_TYPES = ["card", "feature-cards", "article-list-card"] as const;
const LINK_KEYS = ["link", "linkType", "linkTarget", "sourceUrl"] as const;
const TARGET_VIEW = "view_projects";
const SOURCE_URL = "/en/projects/";
const VIEWS: ViewFileRef[] = [
  { id: "view_home", name: "Home", path: "/" },
  { id: TARGET_VIEW, name: "Projects", path: "/en/projects/" },
];

function schemaOf(type: string) {
  const def = componentRegistry.get(type);
  expect(def, `${type} 未注册`).toBeTruthy();
  return (def!.configSchema ?? []) as unknown as Array<Record<string, any>>;
}
function itemFieldsOf(type: string) {
  const f = schemaOf(type).find((x) => x.key === "items");
  expect(f, `${type} 缺 items 字段`).toBeTruthy();
  return (f!.itemFields ?? []) as Array<Record<string, any>>;
}
function defaultsOf(type: string) {
  return { ...(componentRegistry.get(type)!.defaultConfig ?? {}) } as Record<string, unknown>;
}

function comp(type: string, config: Record<string, unknown>): SceneComponent {
  return {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 480, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
}

function ctxOf(views: ViewFileRef[] = [], preview = false) {
  return { pageScripts: [], pageStyles: [], scene: { views }, preview } as never;
}
function render(type: string, config: Record<string, unknown>, views: ViewFileRef[] = [], preview = false) {
  const fn = getCodegen(type);
  expect(fn, `缺 ${type} codegen`).toBeTruthy();
  return fn!(comp(type, config), ctxOf(views, preview)) ?? "";
}

// ───────────────────────── ① 注册词汇：与 link-button 逐字同名 ─────────────────────────

describe("整卡链接 · 四键词汇三型同源", () => {
  it("CARD_LINK_TYPES 闭合 = link-button.configSchema.linkType.options", () => {
    const lb = schemaOf("link-button").find((f) => f.key === "linkType")!;
    expect([...CARD_LINK_TYPES]).toEqual((lb.options ?? []).map((o: any) => o.value));
  });

  it("link-button 自身四键在位（词汇真源，不是我们造的第二套）", () => {
    const keys = schemaOf("link-button").map((f) => f.key);
    for (const k of LINK_KEYS) expect(keys).toContain(k);
  });

  it("card 顶层 defaultConfig + configSchema 都带四键，且归到「链接」组", () => {
    const def = defaultsOf("card");
    for (const k of LINK_KEYS) {
      expect(def, `defaultConfig 缺 ${k}`).toHaveProperty(k);
      expect(def[k]).toBe((DEFAULT_CARD_LINK as unknown as Record<string, unknown>)[k]);
    }
    for (const k of LINK_KEYS) {
      const f = schemaOf("card").find((x) => x.key === k);
      expect(f, `configSchema 缺 ${k}`).toBeTruthy();
      expect(f!.group).toBe("链接");
    }
  });

  it("两个卡组 items.itemFields 都带四键，缺省示例条目 ⊆ itemFields", () => {
    for (const type of ["feature-cards", "article-list-card"] as const) {
      const keys = itemFieldsOf(type).map((f) => f.key);
      for (const k of LINK_KEYS) expect(keys, `${type} items 缺 ${k}`).toContain(k);
      for (const item of defaultsOf(type).items as Array<Record<string, unknown>>) {
        for (const k of Object.keys(item)) expect(keys, `${type} 缺省条目键 ${k} 未登记`).toContain(k);
      }
    }
  });

  it("sourceUrl 面板恒隐藏（反推溯源字段，不冒充用户能力）", () => {
    const hiddenFns = [
      schemaOf("card").find((f) => f.key === "sourceUrl")!.hidden,
      itemFieldsOf("feature-cards").find((f) => f.key === "sourceUrl")!.hidden,
      itemFieldsOf("article-list-card").find((f) => f.key === "sourceUrl")!.hidden,
    ];
    for (const fn of hiddenFns) expect(fn({})).toBe(true);
  });
});

// ───────────────────────── ② 纯函数：解析 / 白名单 / 发布裁决 ─────────────────────────

describe("整卡链接 · 纯函数裁决", () => {
  it("normalizeCardLink 脏值兜底：空/数组/越界 linkType/越界 linkTarget 一律落默认值", () => {
    expect(normalizeCardLink(undefined)).toEqual(DEFAULT_CARD_LINK);
    expect(normalizeCardLink([])).toEqual(DEFAULT_CARD_LINK);
    expect(normalizeCardLink({ link: " /x ", linkType: "bogus", linkTarget: "_top" })).toEqual({
      link: "/x", linkType: "url", linkTarget: "_self", sourceUrl: "",
    });
  });

  it("safeCardHref 协议白名单：javascript: 拒收，http/https/mailto/tel/data 与相对路径放行", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "vbscript:x", "file:///etc/passwd"]) {
      expect(safeCardHref(bad), `${bad} 不该放行`).toBe("");
    }
    for (const ok of ["https://x.com/a?b=1&c=2", "http://x.com", "mailto:a@b.com", "tel:123", "data:image/png;base64,AA", "/en/projects", "#sec", "index.html"]) {
      expect(safeCardHref(ok), `${ok} 不该被误杀`).toBe(ok);
    }
  });

  it("空链 / 不安全协议 ⇒ clickable:false（宁可出诚实 <div>，不造假 href）", () => {
    expect(resolveCardLink({}, VIEWS, false)).toMatchObject({ clickable: false });
    expect(resolveCardLink({ link: "", linkType: "page" }, VIEWS, false).clickable).toBe(false);
    expect(resolveCardLink({ link: "javascript:alert(1)" }, VIEWS, false).clickable).toBe(false);
  });

  it("url 链接：href 转义、_blank 必带 rel=noopener noreferrer、_self 不带 target", () => {
    const blank = resolveCardLink({ link: "https://x.com/?a=1&b=2", linkTarget: "_blank" }, VIEWS, false);
    expect(blank.clickable).toBe(true);
    expect(blank.href).toBe("https://x.com/?a=1&amp;b=2");
    expect(blank.attrs).toContain('rel="noopener noreferrer"');
    expect(resolveCardLink({ link: "/en/projects" }, VIEWS, false).attrs).toBe("");
  });

  it("page 预览：#view_ 锚 + data-view-link（导航栏 / link-button 同款委托）", () => {
    const r = resolveCardLink({ link: TARGET_VIEW, linkType: "page" }, VIEWS, true);
    expect(r).toMatchObject({ clickable: true, href: `#${TARGET_VIEW}` });
    expect(r.attrs).toContain(`data-view-link="${TARGET_VIEW}"`);
  });

  it("page 发布：解析成目标视图真实 HTML 文件名，不回退、不带 data-view-link", () => {
    const r = resolveCardLink({ link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }, VIEWS, false);
    expect(r.clickable).toBe(true);
    expect(r.href).toMatch(/\.html$/);
    expect(r.href).not.toBe(SOURCE_URL);
    expect(r.attrs).toBe("");
  });

  it("page 目标视图缺失：有 sourceUrl 回退真实地址 + missing-view；viewPageHref 返回 # 时拒绝出死链", () => {
    const withSource = resolveCardLink(
      { link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }, [], false,
    );
    expect(withSource.clickable).toBe(true);
    expect(withSource.href).toBe(SOURCE_URL);
    expect(withSource.attrs).toContain(`data-wc-missing-view="${TARGET_VIEW}"`);
    expect(withSource.attrs).not.toContain('href="#"');
    // 视图表为空 ⇒ resolveHref 返回 null ⇒ 与 container / link-button 同款 #view_ 锚，
    // 不是 href="#" 死链（两端口径一致，别把这里改成不可点）
    const noViews = resolveCardLink({ link: TARGET_VIEW, linkType: "page" }, [], false);
    expect(noViews.clickable).toBe(true);
    expect(noViews.href).toBe(`#${TARGET_VIEW}`);
    // 视图表非空但目标视图根本不存在 ⇒ viewPageHref 返回 "#" ⇒ 诚实不可点
    const ghost = resolveCardLink({ link: "view_ghost", linkType: "page" }, VIEWS, false);
    expect(ghost.clickable).toBe(false);
  });

  it("anchor：#id + data-anchor；page/anchor 中的属性注入字符直接拒收", () => {
    const a = resolveCardLink({ link: "sec-2", linkType: "anchor" }, VIEWS, false);
    expect(a.href).toBe("#sec-2");
    expect(a.attrs).toContain('data-anchor="sec-2"');
    expect(resolveCardLink({ link: 'x" onclick="evil()', linkType: "page" }, VIEWS, true).clickable).toBe(false);
    expect(resolveCardLink({ link: "a&b", linkType: "anchor" }, VIEWS, false).clickable).toBe(false);
  });

  it("cardLinkEditorProps：page 编辑态仍可点且切视图；url 编辑态禁点；数据属性与 link-button 同形", () => {
    const calls: string[] = [];
    const switchView = (id: string) => calls.push(id);
    const page = cardLinkEditorProps(
      normalizeCardLink({ link: TARGET_VIEW, linkType: "page" }), true, switchView,
    );
    expect(page.clickable).toBe(true);
    expect(page.href).toBe(`#${TARGET_VIEW}`);
    expect(page["data-view-link"]).toBe(TARGET_VIEW);
    page.onClick?.({ stopPropagation() {}, preventDefault() {} } as never);
    expect(calls).toEqual([TARGET_VIEW]);
    const url = cardLinkEditorProps(
      normalizeCardLink({ link: "https://x.com", linkTarget: "_blank" }), true, switchView,
    );
    expect(url.clickable).toBe(false);
    const urlPreview = cardLinkEditorProps(
      normalizeCardLink({ link: "https://x.com", linkTarget: "_blank" }), false, switchView,
    );
    expect(urlPreview).toMatchObject({ clickable: true, target: "_blank", rel: "noopener noreferrer" });
  });
});

// ───────────────────────── ③ 三型发布出码：同一把尺 ─────────────────────────

/** 三型统一的链接配置投递：card 走顶层，两个卡组走 items[0]。 */
function cfg(type: string, link: Record<string, unknown>): Record<string, unknown> {
  const base = defaultsOf(type);
  if (type === "card") return { ...base, ...link };
  const items = JSON.parse(JSON.stringify(base.items)) as Array<Record<string, unknown>>;
  items[0] = { ...items[0], ...link };
  return { ...base, items };
}

describe("整卡链接 · 三型 codegen 端到端", () => {
  it("无链：三型都出诚实 <div>，零 <a href>（老产物零漂移）", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, {}));
      expect(html, `${type} 不该凭空造 <a>`).not.toContain("<a ");
      expect(html, `${type} 不该凭空造 href`).not.toContain("href=");
    }
  });

  it("url：三型都产 <a href> + _blank 安全词", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, { link: "https://example.com/p", linkType: "url", linkTarget: "_blank" }));
      expect(html, `${type} 缺整卡 <a>`).toContain("<a ");
      expect(html).toContain('href="https://example.com/p"');
      expect(html).toContain('rel="noopener noreferrer"');
    }
  });

  it("javascript: 链接三型都被拦下，绝不进产物（XSS 面收口）", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, { link: "javascript:alert(1)", linkType: "url" }));
      expect(html, `${type} 放行了危险协议`).not.toContain("javascript:");
      expect(html).not.toContain("<a ");
    }
  });

  it("page 预览：三型都烘 data-view-link + #view_（与 container 同款运行时委托）", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, { link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }), VIEWS, true);
      expect(html, `${type} 缺 data-view-link`).toContain(`data-view-link="${TARGET_VIEW}"`);
      expect(html).toContain(`href="#${TARGET_VIEW}"`);
    }
  });

  it("page 发布：三型都解析成目标视图的 HTML 文件名", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, { link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }), VIEWS, false);
      expect(html, `${type} 未解析视图文件`).toMatch(/href="[^"]+\.html"/);
      expect(html).not.toContain("data-view-link");
      expect(html).not.toContain(`href="${SOURCE_URL}"`);
    }
  });

  it("page 视图缺失 + sourceUrl：三型都回退源站真实地址并标记 missing-view", () => {
    for (const type of CARD_TYPES) {
      const html = render(type, cfg(type, { link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }), [], false);
      expect(html, `${type} 未回退真实地址`).toContain(`href="${SOURCE_URL}"`);
      expect(html).toContain(`data-wc-missing-view="${TARGET_VIEW}"`);
      expect(html).not.toContain('href="#"');
    }
  });

  it("真实 generateHTML 链路（非裸 codegen）：card 的 page 链接拿到真实 ctx.scene.views", () => {
    const layer = {
      id: "l1", name: "l1", type: "layer" as const, parentId: null, isDefault: true,
      children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
    };
    const scene: SceneDSL = {
      id: "card-link-e2e", name: "Card Link E2E", status: "draft", tags: [],
      metadata: { localWorkDir: "/tmp/web-craft-card-link" }, createdAt: 0, updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
      views: [
        { id: "view_home", name: "Home", path: "/", layers: [layer],
          components: [comp("card", cfg("card", { link: TARGET_VIEW, linkType: "page", sourceUrl: SOURCE_URL }))] },
        { id: TARGET_VIEW, name: "Projects", path: "/en/projects/", layers: [{ ...layer, id: "l2" }], components: [] },
      ],
    };
    const published = generateHTML(scene, { framework: "static-html", preview: false })[0].html;
    expect(published).toMatch(/href="[^"]+\.html"/);
    expect(published).not.toContain("data-view-link");
    const preview = generateHTML(scene, { framework: "static-html", preview: true })[0].html;
    expect(preview).toContain(`data-view-link="${TARGET_VIEW}"`);
  });
});

// ───────────────────────── ④ 两端同源 + 外部 Agent 可见 ─────────────────────────

describe("整卡链接 · 两端同源与交互登记", () => {
  it("三型 codegen 源码都走 resolveCardLink（禁各自再解析链接）", () => {
    for (const rel of [
      "components/layout/card.ts", "components/featureCards.ts", "components/articleListCard.ts",
    ]) {
      const src = readFileSync(resolve(process.cwd(), "src/codegen", rel), "utf8");
      expect(src, `${rel} 未走共享发布裁决`).toContain("resolveCardLink");
    }
  });

  it("三型 Renderer 源码都走 cardLinkEditorProps（编辑/预览行为同源）", () => {
    for (const rel of [
      "CardRenderer.tsx", "FeatureCardsRenderer.tsx", "ArticleListCardRenderer.tsx",
    ]) {
      const src = readFileSync(resolve(process.cwd(), "src/editor/renderers", rel), "utf8");
      expect(src, `${rel} 未走共享编辑端裁决`).toContain("cardLinkEditorProps");
    }
  });

  it("四个发布端交互模块都登记给外部 Agent（parityFacts 不自称未实现的链接能力）", () => {
    for (const rel of [
      "src/codegen/components/cardLinkCodegen.ts",
      "src/codegen/components/featureCards.ts",
      "src/codegen/components/articleListCard.ts",
      "src/codegen/components/layout/card.ts",
    ]) {
      expect(PUBLISHED_INTERACTION_MODULES, `${rel} 未登记`).toContain(rel);
    }
  });
});
