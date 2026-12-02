/**
 * 衔接契约：link-button 同时承载「渐变外观」与「站内 page 跳转」两套能力。
 *
 * 两批改动在同一份组件 config 上交汇：
 * - 渐变承接：mapper 从源站 `.btn-primary` 的 backgroundImage 写出
 *   `gradientEnabled/From/To/Direction` + customColor（琥珀渐变底 + 深字）；
 * - 站内路由：`linkButtonLinkConfig` / `upgradeInternalNavLinks` 把同源链接升级成
 *   `linkType:"page"` + `view_<slug>`，两端渲染器据此切视图。
 *
 * 锁两件事（防止任一批后续改动把另一批冲掉）：
 * ① 链接升级只准动 link/linkType，渐变等外观键一个不许丢，作者文件不回写；
 * ② 发布/预览出码里，渐变底与可点的 <a> 必须同时存在（同一枚按钮）。
 */
import { beforeAll, describe, expect, it } from "vitest";
import { upgradeInternalNavLinks } from "../mapper/projectedUrls";
import type { BlocksMap, SiteIR } from "../siteIr";
import { initBuiltinCodegens, getCodegen } from "../../codegen/components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();
beforeAll(() => registerBasicComponents());

/** 源站 CTA 的实测外观（.btn-primary: 135deg 琥珀渐变 + #1a1406 深字 + 12px 圆角 + 16/32 内边距） */
const CTA_LOOK = {
  gradientEnabled: true,
  gradientFrom: "#fbbf24",
  gradientTo: "#ef9f27",
  gradientDirection: "135deg",
  customColor: "#1a1406",
  radius: 12,
  paddingX: 32,
  paddingY: 16,
} as const;

const BASE = "http://127.0.0.1:58823";

function irWithProjectsPage(): SiteIR {
  return {
    siteMap: {
      pages: [
        { url: BASE + "/en", viewSlug: "en", status: "captured" },
        { url: BASE + "/en/projects", viewSlug: "en-projects", status: "skipped" },
      ],
    },
    pages: [],
  } as unknown as SiteIR;
}

/** 盘上作者文件形态：LLM/外部 Agent 把站内 CTA 写成 url + 相对路径，外观键由规则版承接 */
function authorMap(): BlocksMap {
  return {
    version: 1,
    jobId: "j-grad-page",
    source: "llm",
    proposals: [
      {
        blockId: "cta1",
        componentType: "link-button",
        config: {
          text: "Browse Projects",
          link: "/en/projects",
          linkType: "url",
          linkTarget: "_self",
          variant: "primary",
          hoverEffect: "none",
          ...CTA_LOOK,
        },
        confidence: 0.85,
        unresolved: [],
      },
    ],
  } as unknown as BlocksMap;
}

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "cta1",
    type: "link-button",
    name: "链接按钮",
    transform: createDefaultTransform({ x: 0, y: 0, width: 168, height: 48 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

function render(config: Record<string, unknown>, preview: boolean): string {
  const fn = getCodegen("link-button");
  expect(fn, "缺少 link-button 的 codegen").toBeTruthy();
  const ctx = {
    pageScripts: [],
    pageStyles: [],
    preview,
    scene: {
      views: [
        { id: "view_en", name: "Home", path: "/en" },
        { id: "view_en-projects", name: "Projects", path: "/en/projects" },
      ],
    },
  } as never;
  return fn!(comp(config), ctx) ?? "";
}

describe("衔接：CTA 渐变外观 × 站内 page 跳转", () => {
  it("upgradeInternalNavLinks 只改 link/linkType，渐变等外观键逐项保留", () => {
    const before = authorMap();
    const after = upgradeInternalNavLinks(before, irWithProjectsPage());
    expect(after.upgraded).toBe(1);

    const cfg = after.map.proposals[0].config as Record<string, unknown>;
    expect(cfg.linkType).toBe("page");
    expect(cfg.link).toBe("view_en-projects");
    for (const [key, value] of Object.entries(CTA_LOOK)) {
      expect(cfg[key], `升级把外观键 ${key} 冲掉了`).toEqual(value);
    }
    // 只动内存合并结果，绝不回写作者文件
    expect((before.proposals[0].config as Record<string, unknown>).linkType).toBe("url");
  });

  it("发布态：同一枚按钮既有琥珀渐变底，又是可点的 <a href>", () => {
    const after = upgradeInternalNavLinks(authorMap(), irWithProjectsPage());
    const html = render(after.map.proposals[0].config as Record<string, unknown>, false);
    expect(html).toContain("linear-gradient(135deg, #fbbf24, #ef9f27)");
    expect(html).toContain("color:#1a1406");
    expect(html).toContain("<a ");
    expect(html).toContain('href="en-projects.html"');
    expect(html).toContain("Browse Projects");
  });

  it("预览态：渐变底与 data-view-link 并存（按钮外观不因切视图而退化）", () => {
    const after = upgradeInternalNavLinks(authorMap(), irWithProjectsPage());
    const html = render(after.map.proposals[0].config as Record<string, unknown>, true);
    expect(html).toContain("linear-gradient(135deg, #fbbf24, #ef9f27)");
    expect(html).toContain('data-view-link="view_en-projects"');
    expect(html).toContain('href="#view_en-projects"');
  });
});
