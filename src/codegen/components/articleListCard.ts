import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveFeatureCardsLook,
  featureGridTemplateColumns,
  featureCardCss,
  featureCardsShellCss,
  featureCardsInnerCss,
  FEATURE_CARD_TITLE_FONT_SIZE,
  FEATURE_CARD_DESC_FONT_SIZE,
  FEATURE_CARD_TITLE_COLOR,
  FEATURE_CARD_DESC_COLOR,
} from "../../editor/renderers/featureCardsShared";
import {
  parseArticleListItems,
  articleMetaCss,
  ARTICLE_META_FONT_SIZE,
  ARTICLE_META_COLOR,
} from "../../editor/renderers/articleListShared";
import { bandTextColor, bandClamp } from "../../editor/renderers/sectionBandShared";
import { linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";
import { resolveCardLink } from "./cardLinkCodegen";

/**
 * 文章列表卡 → HTML（刀 I · 三处同构的第三处，与画布渲染共用 featureCardsShared + articleListShared）。
 * - 版式/卡片外观与画布共用裁决层（feature-cards 同一把尺）；卡悬停类规则复用
 *   linkButtonHoverCss（刀 107 单源，BAND_CTA_HOVERS 词表不立第二套）。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、空 title 条目解析层已丢（幽灵卡防线）、
 *   空摘要/标签/日期各不出段（两者全空 ⇒ meta 行整体不出）；
 *   无链 ⇒ <div> 不造假 href；_blank 必带 rel=noopener noreferrer；悬停走类规则 <style>
 *   （hover=none 不出 <style>），不写 inline。
 * - date 原文直出：不装 <time>、不造 datetime（反推不产机器可读语义，假造属性违诚实口径）。
 * - 全部文字/属性值 escapeHTML。
 */
export const articleListCardCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveFeatureCardsLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);
  const items = parseArticleListItems(c.items);

  const parts: string[] = [];
  const hoverCss: string[] = [];

  if (title !== "") {
    parts.push(
      `<h2 style="margin:0;font-size:${titleFontSize}px;font-weight:700;line-height:1.2;color:${bandTextColor(c, "titleColor", "title")}">${escapeHTML(title)}</h2>`,
    );
  }
  if (lead !== "") {
    parts.push(
      `<p style="margin:0;font-size:${leadFontSize}px;line-height:1.7;white-space:pre-wrap;max-width:72ch;color:${bandTextColor(c, "leadColor", "body")}">${escapeHTML(lead)}</p>`,
    );
  }
  if (items.length > 0) {
    const cards = items
      .map((item, i) => {
        const uid = `alccard${i}-${Math.random().toString(36).slice(2, 9)}`;
        hoverCss.push(linkButtonHoverCss(uid, look.hover));
        const css = `${featureCardCss(look)};text-align:left;text-decoration:none;color:inherit`;
        const tagHtml =
          item.tag !== ""
            ? `<span>${escapeHTML(item.tag)}</span>`
            : "";
        const dateHtml =
          item.date !== ""
            ? `<span>${escapeHTML(item.date)}</span>`
            : "";
        const metaHtml =
          tagHtml !== "" || dateHtml !== ""
            ? `<div style="${articleMetaCss()};font-size:${ARTICLE_META_FONT_SIZE}px;line-height:1.5;color:${ARTICLE_META_COLOR}">${tagHtml}${dateHtml}</div>`
            : "";
        const inner =
          `<span style="font-size:${FEATURE_CARD_TITLE_FONT_SIZE}px;font-weight:700;line-height:1.3;color:${FEATURE_CARD_TITLE_COLOR}">${escapeHTML(item.title)}</span>` +
          (item.excerpt !== ""
            ? `<span style="font-size:${FEATURE_CARD_DESC_FONT_SIZE}px;line-height:1.65;white-space:pre-wrap;color:${FEATURE_CARD_DESC_COLOR}">${escapeHTML(item.excerpt)}</span>`
            : "") +
          metaHtml;
        // Whole-card link goes through the shared resolver (same contract as
        // card / feature-cards / container / link-button). Empty/unsafe ⇒ <div>.
        const link = resolveCardLink(item, ctx?.scene?.views ?? [], !!ctx?.preview);
        return link.clickable
          ? `<a class="${uid}" href="${link.href}"${link.attrs} style="${css}">${inner}</a>`
          : `<div class="${uid}" style="${css}">${inner}</div>`;
      })
      .join("");
    parts.push(
      `<div style="width:100%;display:grid;grid-template-columns:${featureGridTemplateColumns(look)};gap:${look.gap}px;align-items:stretch">${cards}</div>`,
    );
  }

  const styleTag = hoverCss.filter(Boolean).length > 0 ? `<style>${hoverCss.filter(Boolean).join("")}</style>` : "";
  return `<div style="${featureCardsShellCss()}"><div style="${featureCardsInnerCss(look)}">${parts.join("")}</div></div>${styleTag}`;
};
