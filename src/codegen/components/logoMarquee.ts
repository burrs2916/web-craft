import type { ComponentCodegenFn } from "../types";
import type { ViewFileRef } from "../../shared/viewFile";
import { resolveCardLink } from "./cardLinkCodegen";
import { escapeHTML } from "../layout";
import {
  resolveLogoMarqueeLook,
  parseLogoMarqueeItems,
  logoMarqueeStyleCss,
  logoMarqueeTrackCss,
  logoMarqueeCellCss,
  logoMarqueeImgCss,
  LOGO_MARQUEE_VIEWPORT_CSS,
  LOGO_MARQUEE_VIEWPORT_CLASS,
  LOGO_MARQUEE_TRACK_CLASS,
  LOGO_MARQUEE_TEXT_FONT_SIZE,
  LOGO_MARQUEE_TEXT_FONT_WEIGHT,
  LOGO_MARQUEE_TEXT_COLOR,
  type LogoMarqueeItem,
  type LogoMarqueeLook,
} from "../../editor/renderers/logoMarqueeShared";
import { bandShellCss, bandInnerCss, bandTextColor } from "../../editor/renderers/sectionBandShared";

/** 一格出码：有链 <a>（_blank 必带 rel）/ 无链诚实 <span> 不造假 href；
 *  有图 <img src alt>（source 与 image 同口径原文直出）/ 无图 wordmark 文本；
 *  无缝循环的第二份拷贝 aria-hidden，其链 tabindex=-1（不进 Tab 序，防双份焦点） */
function marqueeCellHtml(
  item: LogoMarqueeItem,
  look: LogoMarqueeLook,
  hiddenCopy: boolean,
  views: ViewFileRef[],
  preview: boolean,
): string {
  const inner =
    item.source !== ""
      ? `<img src="${escapeHTML(item.source)}" alt="${escapeHTML(item.name)}" style="${logoMarqueeImgCss(look)}" />`
      : `<span style="font-size:${LOGO_MARQUEE_TEXT_FONT_SIZE}px;font-weight:${LOGO_MARQUEE_TEXT_FONT_WEIGHT};line-height:1.4;white-space:nowrap;color:${LOGO_MARQUEE_TEXT_COLOR}">${escapeHTML(item.name)}</span>`;
  const a11y = hiddenCopy ? ` aria-hidden="true"${item.link ? ' tabindex="-1"' : ""}` : "";
  // 站内页面/锚点走 resolveCardLink 单源（四键契约同 card/link-button）；
  // url 链接与历史逐字节一致；不可解析的 page 链接诚实落 <span>。
  const resolved =
    item.linkType === "page" || item.linkType === "anchor"
      ? resolveCardLink(item, views, preview)
      : null;
  const href = resolved ? (resolved.clickable ? resolved.href : "") : escapeHTML(item.link);
  const attrs = resolved
    ? resolved.attrs
    : item.linkTarget === "_blank"
      ? ' target="_blank" rel="noopener noreferrer"'
      : "";
  return href !== ""
    ? `<a href="${href}"${attrs}${a11y} style="${logoMarqueeCellCss(look)};text-decoration:none;color:inherit">${inner}</a>`
    : `<span${a11y} style="${logoMarqueeCellCss(look)}">${inner}</span>`;
}

/**
 * 品牌跑马灯 → HTML（刀 G · 三处同构的第三处，与画布渲染共用 logoMarqueeShared）。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   外壳/内容层直用 bandShellCss/bandInnerCss（与 section-band/stat-band 同一对函数，零第二把尺）。
 * - **动画出码口径先例（词表第一枚「动画即终态」件）**：items>0 ⇒ 必出 @keyframes <style>
 *   （不跑 = 没复现，与 stat-band「零 <style>」判据相反；裁决见对账表 r231）。
 *   载体 = 纯 CSS 无缝循环（双份拷贝 + -50% 位移，格距落 margin-right 保证两份等宽），
 *   零 JS 零 pageScripts；悬停暂停走类规则不写 inline（hover 状态属性走类 = linkButton 先例）。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、name+source 双空条目解析层已丢（幽灵
 *   logo 防线）、无链不出 <a>/href；items 解析不出 ⇒ 整条带不画 ⇒ 样式表也不出（零假动画）。
 * - 渐变 / BAND_CTA_HOVERS 词表零携带（刀 C 同判据，锁测有零命中判据）。
 * - 全部文字/属性值 escapeHTML。
 */
export const logoMarqueeCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveLogoMarqueeLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseLogoMarqueeItems(c.items);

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
    const views = ctx?.scene?.views ?? [];
    const preview = !!ctx?.preview;
    const cells = items.map((item) => marqueeCellHtml(item, look, false, views, preview)).join("");
    const cellsDup = items.map((item) => marqueeCellHtml(item, look, true, views, preview)).join("");
    parts.push(
      `<div class="${LOGO_MARQUEE_VIEWPORT_CLASS}" style="${LOGO_MARQUEE_VIEWPORT_CSS}"><div class="${LOGO_MARQUEE_TRACK_CLASS}" style="${logoMarqueeTrackCss(look)}">${cells}${cellsDup}</div></div>`,
    );
  }

  const styleTag = items.length > 0 ? `<style>${logoMarqueeStyleCss(look)}</style>` : "";
  return `<div style="${bandShellCss(look.band, { verticalCenter: false })}"><div style="${bandInnerCss(look.band)}">${parts.join("")}</div></div>${styleTag}`;
};
