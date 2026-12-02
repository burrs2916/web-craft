/**
 * 编辑态 link-button 不跳转（2026-11-16）。
 *
 * 事故：linkType=page 的链接按钮（如首页「浏览项目」「关于我」CTA）在**编辑态**
 * 一点就 switchView 切走视图，用户根本选不中按钮改它的属性（右侧面板不映射）。
 * url/anchor 编辑态本就禁用点击（选中组件），唯独 page 被设计成编辑态可点 —— 分叉。
 *
 * 契约：编辑态任何链接按钮都渲染成不可点的 span（pointer-events:none），点击穿透到
 * 选中层 → 右侧属性映射；只有预览态才渲染成可点 <a href> 执行导航。
 * 外观裁决仍来自 linkButtonShared，本测试只锁「可点性 / 标签 / href」三件事。
 */
import { describe, test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { LinkButtonRenderer } from "../renderers/LinkButtonRenderer";

function render(config: Record<string, unknown>, mode: "edit" | "preview") {
  return renderToStaticMarkup(
    <LinkButtonRenderer config={config} mode={mode} componentId="cta" width={200} height={54} />,
  );
}

const pageCfg = {
  text: "浏览项目",
  link: "view-1794121147242-ef1s5d",
  linkType: "page",
  linkTarget: "_self",
  sourceUrl: "/zh/projects",
};

describe("LinkButtonRenderer 编辑态点击不跳转", () => {
  test("编辑态 page 按钮 → span，无 href，pointer-events:none（点击选中组件映射属性）", () => {
    const html = render(pageCfg, "edit");
    expect(html).not.toContain("<a ");
    expect(html).toContain("<span");
    expect(html).not.toContain("href=");
    expect(html).toContain("pointer-events:none");
  });

  test("编辑态 url 按钮同样不可点（回归：原有行为不变）", () => {
    const html = render({ ...pageCfg, linkType: "url", link: "https://example.com" }, "edit");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).toContain("pointer-events:none");
  });

  test("预览态 page 按钮 → 可点 a[href]，导航生效", () => {
    const html = render(pageCfg, "preview");
    expect(html).toContain("<a ");
    expect(html).toContain('href="#view-1794121147242-ef1s5d"');
    expect(html).toContain('data-view-link="view-1794121147242-ef1s5d"');
    expect(html).not.toContain("pointer-events:none");
  });

  test("预览态 url 按钮 → 外链 a[href]（原有行为不变）", () => {
    const html = render({ ...pageCfg, linkType: "url", link: "https://example.com", linkTarget: "_blank" }, "preview");
    expect(html).toContain("<a ");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
  });
});
