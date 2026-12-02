import type { ComponentCodegenFn } from "../types";
import { resolveCardLink } from "./cardLinkCodegen";
import { escapeHTML } from "../layout";
import {
  resolveGalleryGridLook,
  parseGalleryGridItems,
  galleryCellCss,
  galleryFigureCss,
  galleryImgCss,
  GALLERY_COL_TRACK_CSS,
  GALLERY_COL_GAP,
  GALLERY_CAPTION_FONT_SIZE,
  GALLERY_CAPTION_COLOR,
} from "../../editor/renderers/galleryGridShared";
import { bandShellCss, bandInnerCss, bandTextColor } from "../../editor/renderers/sectionBandShared";

/**
 * 图片画廊网格 → HTML（刀 J · 三处同构的第三处，与画布渲染共用 galleryGridShared）。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   外壳/内容层直用 bandShellCss/bandInnerCss（与 section-band/stat-band/logo-marquee/
 *   testimonial-wall 同一对函数，零第二把尺）。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、source+caption 双空条目解析层已丢
 *   （幽灵图格防线）；图注空 ⇒ 不出 figcaption、不套 figure 假壳（图直出）；
 *   source 空 ⇒ 不出 <img>（只画图注行，零假图零假路径）；
 *   无链 ⇒ <div> 不造假 href；_blank 必带 rel=noopener noreferrer。
 * - 图出 <img src alt>：alt = 图注原文（无图注 ⇒ alt="" 装饰性口径，testimonial 头像先例）；
 *   有图注 ⇒ 语义化 <figure>+<figcaption>（blockquote 先例的图注版）。
 * - 零 hover / 零动画 / 零灯箱 ⇒ 不出 <style>、不注 pageScripts（裁决见 shared 头注）。
 * - 全部文字/属性值 escapeHTML。
 */
export const galleryGridCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveGalleryGridLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseGalleryGridItems(c.items);

  const parts: string[] = [];

  if (title !== "") {
    parts.push(
      `<h2 style="margin:0;font-size:${look.titleFontSize}px;font-weight:700;line-height:1.2;color:${bandTextColor(c, "titleColor", "title")}">${escapeHTML(title)}</h2>`,
    );
  }
  if (lead !== "") {
    parts.push(
      `<p style="margin:0;font-size:${look.leadFontSize}px;line-height:1.7;white-space:pre-wrap;max-width:72ch;color:${bandTextColor(c, "leadColor", "body")}">${escapeHTML(lead)}</p>`,
    );
  }
  if (items.length > 0) {
    const cells = items
      .map((item) => {
        const imgHtml =
          item.source !== ""
            ? `<img src="${escapeHTML(item.source)}" alt="${escapeHTML(item.caption)}" style="${galleryImgCss()}" />`
            : "";
        const captionHtml =
          item.caption !== ""
            ? `<figcaption style="font-size:${GALLERY_CAPTION_FONT_SIZE}px;line-height:1.5;color:${GALLERY_CAPTION_COLOR}">${escapeHTML(item.caption)}</figcaption>`
            : "";
        // 有图注 ⇒ 语义化 figure 壳（图+图注）；无图注 ⇒ 图直出，不套假壳
        const inner =
          captionHtml !== ""
            ? `<figure style="${galleryFigureCss()}">${imgHtml}${captionHtml}</figure>`
            : imgHtml;
        // 站内页面/锚点走 resolveCardLink 单源（四键契约同 card/link-button）；
        // url 链接与历史逐字节一致；不可解析的 page 链接诚实落 <div>。
        const resolved =
          item.linkType === "page" || item.linkType === "anchor"
            ? resolveCardLink(item, ctx?.scene?.views ?? [], !!ctx?.preview)
            : null;
        const href = resolved ? (resolved.clickable ? resolved.href : "") : escapeHTML(item.link);
        const attrs = resolved
          ? resolved.attrs
          : item.linkTarget === "_blank"
            ? ' target="_blank" rel="noopener noreferrer"'
            : "";
        return href !== ""
          ? `<a href="${href}"${attrs} style="${galleryCellCss()};text-decoration:none;color:inherit">${inner}</a>`
          : `<div style="${galleryCellCss()}">${inner}</div>`;
      })
      .join("");
    parts.push(
      `<div style="width:100%;display:grid;grid-template-columns:${GALLERY_COL_TRACK_CSS};gap:${GALLERY_COL_GAP}px;align-items:stretch">${cells}</div>`,
    );
  }

  return `<div style="${bandShellCss(look.band, { verticalCenter: false })}"><div style="${bandInnerCss(look.band)}">${parts.join("")}</div></div>`;
};
