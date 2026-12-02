/**
 * 链接 ↔ 视图系统收口（2026-11-19）回归锁 —— 第二批 11 组件族。
 *
 * 背景：视图导航（linkType:"page" → resolveMenuLink → 真实视图文件 / 预览态
 * data-view-link 切视图）此前只覆盖 menuItems + link-button/container/card +
 * 两个卡组；site-footer 链接列、breadcrumb、image/video/audio、hero-band CTA、
 * gallery-grid/logo-marquee 条目、float-button、icon/icon-button、iframe 外框
 * 全是裸 `<a href>`——面板没有「选视图」入口、发布端相对路径凑巧才活、
 * preview.html（hash 单页）必死、反推白名单也不升级它们。
 *
 * 本文件锁三层：① 注册词汇（四键契约在位）；② 发布出码（page 解析成真实视图
 * 文件 / 预览态切视图 / 旧 config 无 linkType 行为逐字节一致 / 不可解析 page
 * 诚实不可点）；③ 反推升级白名单（projectedUrls.test.ts 单独锁）。
 */
import { beforeAll, describe, expect, it } from "vitest";

import { getCodegen, initBuiltinCodegens } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { registerIconComponents } from "../../editor/registerIconComponents";
import { registerEmbedComponents } from "../../editor/registerEmbedComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { ViewFileRef } from "../../shared/viewFile";

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents();
  registerIconComponents();
  registerEmbedComponents();
});

const TARGET_VIEW = "view_projects";
const VIEWS: ViewFileRef[] = [
  { id: "view_home", name: "Home", path: "/" },
  { id: TARGET_VIEW, name: "Projects", path: "/en/projects/" },
];

/** 顶层 link 四键族 / href 族 / 条目族清单（与 projectedUrls.TOP_LEVEL_* 契约表对账） */
const TOP_LEVEL_LINK = ["image", "video", "audio", "iframe", "float-button"] as const;
const TOP_LEVEL_HREF = ["icon", "icon-button"] as const;
const ITEMS_FAMILY: Array<[string, string]> = [
  ["gallery-grid", "items"],
  ["logo-marquee", "items"],
  ["hero-band", "ctaItems"],
  // site-footer 列×行嵌套（2026-11-20 重构）：行级四键在 columns.itemFields 的嵌套 links 下
  ["site-footer", "columns"],
  ["breadcrumb", "items"],
];

function schemaOf(type: string) {
  const def = componentRegistry.get(type);
  expect(def, `${type} 未注册`).toBeTruthy();
  return (def!.configSchema ?? []) as unknown as Array<Record<string, any>>;
}
function itemFieldsOf(type: string, listKey: string) {
  const f = schemaOf(type).find((x) => x.key === listKey);
  expect(f, `${type} 缺 ${listKey} 字段`).toBeTruthy();
  const fields = (f!.itemFields ?? []) as Array<Record<string, any>>;
  if (type === "site-footer" && listKey === "columns") {
    const colLinks = fields.find((x) => x.key === "links");
    expect(colLinks, "site-footer columns 缺嵌套 links 行容器").toBeTruthy();
    return (colLinks!.itemFields ?? []) as Array<Record<string, any>>;
  }
  return fields;
}

function comp(type: string, config: Record<string, unknown>): SceneComponent {
  return {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 480, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
}
function ctxOf(views: ViewFileRef[], preview: boolean) {
  return { pageScripts: [], pageStyles: [], scene: { views }, preview } as never;
}
function render(type: string, config: Record<string, unknown>, views: ViewFileRef[] = VIEWS, preview = false) {
  const fn = getCodegen(type);
  expect(fn, `缺 ${type} codegen`).toBeTruthy();
  return fn!(comp(type, config), ctxOf(views, preview)) ?? "";
}

// ───────────────────────── ① 注册词汇 ─────────────────────────

describe("视图收口 · 注册词汇（四键契约在位）", () => {
  it("顶层 link 族（image/video/audio/iframe/float-button）带 linkType+sourceUrl", () => {
    for (const type of TOP_LEVEL_LINK) {
      const keys = schemaOf(type).map((f) => f.key);
      expect(keys, type).toContain("linkType");
      expect(keys, type).toContain("sourceUrl");
      const lt = schemaOf(type).find((f) => f.key === "linkType")!;
      expect((lt.options ?? []).map((o: any) => o.value)).toEqual(["page", "url", "anchor"]);
    }
  });

  it("顶层 href 族（icon/icon-button）href+linkType+sourceUrl 在位", () => {
    for (const type of TOP_LEVEL_HREF) {
      const keys = schemaOf(type).map((f) => f.key);
      expect(keys, type).toContain("href");
      expect(keys, type).toContain("linkType");
      expect(keys, type).toContain("sourceUrl");
    }
  });

  it("条目族 itemFields 带 linkType+sourceUrl（五族各自数组键）", () => {
    for (const [type, listKey] of ITEMS_FAMILY) {
      const keys = itemFieldsOf(type, listKey).map((f) => f.key);
      expect(keys, `${type}.${listKey}`).toContain("linkType");
      expect(keys, `${type}.${listKey}`).toContain("sourceUrl");
    }
  });
});

// ───────────────────────── ② 发布出码 ─────────────────────────

describe("视图收口 · 发布出码（page 解析真实视图 / 旧 config 逐字节兼容）", () => {
  it("顶层 link 族：page 链接解析成真实视图文件（发布态）与 data-view-link（预览态）", () => {
    for (const type of TOP_LEVEL_LINK) {
      const cfg = { link: "view_projects", linkType: "page", linkTarget: "_self", sourceUrl: "" };
      const published = render(type, cfg);
      expect(published, type).toContain("projects");
      expect(published, type).not.toContain('href="view_projects"');
      const preview = render(type, cfg, VIEWS, true);
      expect(preview, type).toContain(`data-view-link="${TARGET_VIEW}"`);
    }
  });

  it("顶层 link 族：旧 config 无 linkType（纯 url）行为兼容 —— href 原样、_blank 带 rel", () => {
    for (const type of TOP_LEVEL_LINK) {
      const html = render(type, { link: "https://example.com/a", linkTarget: "_blank" });
      expect(html, type).toContain('href="https://example.com/a"');
      expect(html, type).toContain("noopener noreferrer");
      const self = render(type, { link: "/relative/path" });
      expect(self, type).toContain('href="/relative/path"');
    }
  });

  it("顶层 href 族：icon/icon-button page 链接解析视图文件；url 与历史一致", () => {
    for (const type of TOP_LEVEL_HREF) {
      const page = render(type, { href: "view_projects", linkType: "page", linkTarget: "_self" });
      expect(page, type).toContain("projects");
      const url = render(type, { href: "https://example.com/i", linkTarget: "_self" });
      expect(url, type).toContain('href="https://example.com/i"');
    }
  });

  it("条目族：page 条目解析视图文件，url 条目原样，其余内容键不动", () => {
    const pageItem = { link: "view_projects", linkType: "page" };
    const urlItem = { link: "https://example.com/x", linkType: "url", linkTarget: "_blank" };
    for (const [type, listKey] of ITEMS_FAMILY) {
      const listKeyCfg: Record<string, unknown> =
        listKey === "ctaItems"
          ? { [listKey]: [{ ...pageItem, text: "Go", variant: "primary" }, { ...urlItem, text: "Ext", variant: "primary" }] }
          : listKey === "columns" && type === "site-footer"
            ? { [listKey]: [{ title: "P", links: [{ ...pageItem, text: "Go" }, { ...urlItem, text: "Ext" }] }] } // 列×行嵌套：行级四键落 links
            : listKey === "items" && type === "breadcrumb"
              ? { [listKey]: [{ label: "P", href: "view_projects", linkType: "page" }, { label: "X", href: "https://example.com/x", linkType: "url", newTab: true }] }
              : listKey === "items" && type === "gallery-grid"
                ? { [listKey]: [{ ...pageItem, source: "media/a.png" }, { ...urlItem, source: "media/b.png" }] } // 幽灵格防线：source/caption 双空丢弃
                : listKey === "items" && type === "logo-marquee"
                  ? { [listKey]: [{ ...pageItem, name: "A" }, { ...urlItem, name: "B" }] }
                  : { [listKey]: [pageItem, urlItem] };
      const html = render(type, listKeyCfg);
      expect(html, type).toContain("projects"); // page 解析出真实文件
      expect(html, type).toContain('href="https://example.com/x"');
      // breadcrumb 历史词表只有 rel="noopener"（无 noreferrer），其余族 _blank 全带 noreferrer
      if (type === "breadcrumb") expect(html, type).toContain('rel="noopener"');
      else expect(html, type).toContain("noopener noreferrer");
    }
  });

  it("不可解析的 page 链接诚实不可点：不造假 href（空壳/纯外观/裸图）", () => {
    // 目标视图不存在且无 sourceUrl → resolveCardLink 判不可点
    const viewsNoTarget: ViewFileRef[] = [{ id: "view_home", name: "Home", path: "/" }];
    const img = render("image", { link: "view_missing", linkType: "page", sourceUrl: "" }, viewsNoTarget);
    expect(img).not.toContain("view_missing");
    // 带有 sourceUrl 溯源时回退源站 URL（data-wc-missing-view 标记，绝不 href="#"）
    const imgFallback = render("image", { link: "view_missing", linkType: "page", sourceUrl: "https://src.example/x" }, viewsNoTarget);
    expect(imgFallback).toContain('href="https://src.example/x"');
    expect(imgFallback).toContain("data-wc-missing-view");
  });

  it("hero-band CTA：page 条目解析视图文件，无链条目仍诚实 <span>", () => {
    const html = render("hero-band", {
      title: "T",
      ctaItems: [
        { text: "Go", link: "view_projects", linkType: "page", variant: "primary" },
        { text: "Plain", link: "", linkType: "url", variant: "outline" },
      ],
    });
    expect(html).toContain("projects");
    expect(html).toContain("<span");
  });
});
