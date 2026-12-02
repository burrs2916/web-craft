import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveFeatureCardsLook,
  parseFeatureCardItems,
  featureGridTemplateColumns,
  featureCardCss,
  featureCardsShellCss,
  featureCardsInnerCss,
  FEATURE_CARD_ICON_FONT_SIZE,
  FEATURE_CARD_TITLE_FONT_SIZE,
  FEATURE_CARD_DESC_FONT_SIZE,
  FEATURE_CARD_TITLE_COLOR,
  FEATURE_CARD_DESC_COLOR,
} from "../../editor/renderers/featureCardsShared";
import { bandTextColor, bandClamp } from "../../editor/renderers/sectionBandShared";
import { linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";
import { resolveCardLink } from "./cardLinkCodegen";

/**
 * 内容卡网格 → HTML（刀 C · 三处同构的第三处，与画布渲染共用 featureCardsShared）。
 * - 版式/卡片外观与画布共用裁决层；卡悬停类规则复用 linkButtonHoverCss（刀 107 单源）。
 * - 诚实渲染：空槽不出标签；卡片无链 ⇒ <div> 不造假 href；_blank 必带 rel=noopener noreferrer；
 *   悬停走类规则 <style>（hover=none 不出 <style>），不写 inline。
 * - 全部文字/属性值 escapeHTML。
 */
export const featureCardsCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveFeatureCardsLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);
  const items = parseFeatureCardItems(c.items);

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
        const uid = `fccard${i}-${Math.random().toString(36).slice(2, 9)}`;
        hoverCss.push(linkButtonHoverCss(uid, look.hover));
        const css = `${featureCardCss(look)};text-decoration:none;color:inherit`;
        const inner =
          (item.icon !== ""
            ? `<span style="font-size:${FEATURE_CARD_ICON_FONT_SIZE}px;line-height:1">${escapeHTML(item.icon)}</span>`
            : "") +
          `<span style="font-size:${FEATURE_CARD_TITLE_FONT_SIZE}px;font-weight:700;line-height:1.3;color:${FEATURE_CARD_TITLE_COLOR}">${escapeHTML(item.title)}</span>` +
          (item.desc !== ""
            ? `<span style="font-size:${FEATURE_CARD_DESC_FONT_SIZE}px;line-height:1.65;white-space:pre-wrap;color:${FEATURE_CARD_DESC_COLOR}">${escapeHTML(item.desc)}</span>`
            : "");
        // Whole-card link goes through the shared resolver: page/anchor use
        // resolveMenuLink (data-view-link in preview, real view file on publish),
        // url uses a protocol allow-list. Empty/unsafe ⇒ honest <div>.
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
