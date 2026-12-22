import i18n from "../../core/i18n";
import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { resolveMenuLink } from "./layout/shared";
import type { MenuItem } from "../../editor/utils/menuItems";
import { resolveLinkButtonLook, linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";

/**
 * 链接按钮 -> HTML（刀 107 · 三处同构的第三处）。
 * 外观裁决与画布渲染共用 linkButtonShared（禁止第二套账）：
 * 有 link ⇒ <a href target rel>；无 link ⇒ <span>（纯外观，诚实不可点）。
 * 悬停走类规则 <style>（media.ts hoverZoomCss 同口径），不写 inline。
 */
export const linkButtonCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveLinkButtonLook(c);
  const text = String(c.text ?? i18n.t("codegen:cg.s_59"));
  const uid = "lbtn-" + Math.random().toString(36).slice(2, 9);

  const style = [
    "display:flex",
    "align-items:center",
    `justify-content:${look.align === "flex-start" ? "flex-start" : look.align === "flex-end" ? "flex-end" : "center"}`,
    "width:100%",
    "height:100%",
    "box-sizing:border-box",
    `padding:${look.paddingY}px ${look.paddingX}px`,
    `border-radius:${look.radius}px`,
    `background:${look.background}`,
    `color:${look.color}`,
    `border:${look.border}`,
    `font-size:${look.fontSize}px`,
    `font-weight:${look.fontWeight}`,
    "line-height:1.2",
    "white-space:nowrap",
    "overflow:hidden",
    "text-decoration:none",
  ].join(";");

  const inner = `<span style="overflow:hidden;text-overflow:ellipsis">${escapeHTML(text)}</span>`;
  let body: string;
  if (!look.link) {
    body = `<span class="${uid}" style="${style}">${inner}</span>`;
  } else if (look.linkType === "page") {
    // 站内视图：与导航栏同口径（预览态 data-view-link，发布态解析为视图文件链接）
    const r = resolveMenuLink(
      { label: text, linkType: "page", href: look.link, sourceUrl: String(c.sourceUrl ?? "") } as MenuItem,
      ctx.scene?.views ?? [],
      !!ctx.preview,
    );
    const href = r.href || `#${look.link}`;
    body = `<a class="${uid}" href="${escapeHTML(href)}"${r.extraAttrs} style="${style}">${inner}</a>`;
  } else if (look.linkType === "anchor") {
    body = `<a class="${uid}" href="#${escapeHTML(look.link)}" data-anchor="${escapeHTML(look.link)}" style="${style}">${inner}</a>`;
  } else {
    const targetAttr = look.linkTarget === "_blank" ? ' target="_blank" rel="noopener noreferrer"' : "";
    body = `<a class="${uid}" href="${escapeHTML(look.link)}"${targetAttr} style="${style}">${inner}</a>`;
  }

  const hoverCss = linkButtonHoverCss(uid, look.hoverEffect, {
    hoverBg: look.hoverBg,
    hoverBorderColor: look.hoverBorderColor,
    hoverColor: look.hoverColor,
  });
  return body + (hoverCss ? `<style>${hoverCss}</style>` : "");
};
