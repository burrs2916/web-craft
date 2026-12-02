import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveTestimonialWallLook,
  parseTestimonialWallItems,
  testimonialCardCss,
  testimonialAuthorCss,
  testimonialAvatarCss,
  TESTIMONIAL_COL_TRACK_CSS,
  TESTIMONIAL_COL_GAP,
  TESTIMONIAL_QUOTE_FONT_SIZE,
  TESTIMONIAL_QUOTE_COLOR,
  TESTIMONIAL_NAME_FONT_SIZE,
  TESTIMONIAL_NAME_FONT_WEIGHT,
  TESTIMONIAL_NAME_COLOR,
  TESTIMONIAL_ROLE_FONT_SIZE,
  TESTIMONIAL_ROLE_COLOR,
  TESTIMONIAL_NAME_ROLE_GAP,
} from "../../editor/renderers/testimonialWallShared";
import { bandShellCss, bandInnerCss, bandTextColor } from "../../editor/renderers/sectionBandShared";

/**
 * 证言墙 → HTML（刀 H · 三处同构的第三处，与画布渲染共用 testimonialWallShared）。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   外壳/内容层直用 bandShellCss/bandInnerCss（与 section-band/stat-band/logo-marquee
 *   同一对函数，零第二把尺）。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、空引文条目解析层已丢（幽灵证言防线）、
 *   空姓名/身份/头像各不出子行（署名三者全空 ⇒ 署名行整体不出）；
 *   本件无可点语义 ⇒ 零 <a>/href（词表没立就不造）。
 * - 零 hover / 零星级 / 零动画 ⇒ 不出 <style>、不注 pageScripts（裁决见 shared 头注）。
 * - 引文出语义化 <blockquote>（margin 归零随卡版式）；全部文字/属性值 escapeHTML。
 */
export const testimonialWallCodegen: ComponentCodegenFn = (component) => {
  const c = component.config ?? {};
  const look = resolveTestimonialWallLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseTestimonialWallItems(c.items);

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
        const quoteHtml = `<blockquote style="margin:0;font-size:${TESTIMONIAL_QUOTE_FONT_SIZE}px;line-height:1.7;white-space:pre-wrap;word-break:break-word;color:${TESTIMONIAL_QUOTE_COLOR}">${escapeHTML(item.text)}</blockquote>`;
        const nameHtml =
          item.name !== ""
            ? `<span style="margin:0;font-size:${TESTIMONIAL_NAME_FONT_SIZE}px;font-weight:${TESTIMONIAL_NAME_FONT_WEIGHT};line-height:1.4;color:${TESTIMONIAL_NAME_COLOR}">${escapeHTML(item.name)}</span>`
            : "";
        const roleHtml =
          item.role !== ""
            ? `<span style="margin:0;font-size:${TESTIMONIAL_ROLE_FONT_SIZE}px;line-height:1.5;color:${TESTIMONIAL_ROLE_COLOR}">${escapeHTML(item.role)}</span>`
            : "";
        const nameRoleHtml =
          nameHtml !== "" || roleHtml !== ""
            ? `<div style="display:flex;flex-direction:column;gap:${TESTIMONIAL_NAME_ROLE_GAP}px;min-width:0">${nameHtml}${roleHtml}</div>`
            : "";
        const avatarHtml =
          item.source !== ""
            ? `<img src="${escapeHTML(item.source)}" alt="${escapeHTML(item.name)}" style="${testimonialAvatarCss()}" />`
            : "";
        const authorHtml =
          avatarHtml !== "" || nameRoleHtml !== ""
            ? `<div style="${testimonialAuthorCss()}">${avatarHtml}${nameRoleHtml}</div>`
            : "";
        return `<div style="${testimonialCardCss()}">${quoteHtml}${authorHtml}</div>`;
      })
      .join("");
    parts.push(
      `<div style="width:100%;display:grid;grid-template-columns:${TESTIMONIAL_COL_TRACK_CSS};gap:${TESTIMONIAL_COL_GAP}px;align-items:stretch">${cells}</div>`,
    );
  }

  return `<div style="${bandShellCss(look.band, { verticalCenter: false })}"><div style="${bandInnerCss(look.band)}">${parts.join("")}</div></div>`;
};
