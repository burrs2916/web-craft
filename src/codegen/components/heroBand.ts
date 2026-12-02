import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveBandLook,
  bandShellCss,
  bandInnerCss,
  resolveBandTitleGradient,
  parseBandCtaItems,
  bandCtaLookInput,
  resolveBandCtaHover,
  bandTextColor,
  bandClamp,
} from "../../editor/renderers/sectionBandShared";
import { resolveLinkButtonLook, linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";
import { resolveCardLink } from "./cardLinkCodegen";

/**
 * 主视觉段 → HTML（刀 B · 三处同构的第三处）。
 * - 版式与画布共用 sectionBandShared；CTA 外观逐条共用 resolveLinkButtonLook（刀 107 单源）。
 * - 诚实渲染：空槽不出标签；CTA 无链 ⇒ <span> 不造假 href；_blank 必带 rel=noopener noreferrer；
 *   悬停走类规则 <style>（linkButtonHoverCss），不写 inline。
 * - 全部文字/属性值 escapeHTML。
 */
export const heroBandCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const band = resolveBandLook(c);
  const tg = resolveBandTitleGradient(c);
  const badge = String(c.badgeText ?? "").trim();
  const title = String(c.title ?? "");
  const subtitle = String(c.subtitle ?? "");
  const description = String(c.description ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 16, 120, 48);
  const subtitleFontSize = bandClamp(c.subtitleFontSize, 12, 64, 20);
  const descriptionFontSize = bandClamp(c.descriptionFontSize, 10, 40, 15);
  const ctaGap = bandClamp(c.ctaGap, 0, 64, 16);
  const ctas = parseBandCtaItems(c.ctaItems);
  const hover = resolveBandCtaHover(c);

  const parts: string[] = [];
  const hoverCss: string[] = [];

  if (badge !== "") {
    parts.push(
      `<span style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:999px;font-size:13px;font-weight:600;background:rgba(59,130,255,0.14);color:var(--wc-primary, #3b82ff)">${escapeHTML(badge)}</span>`,
    );
  }
  if (title !== "") {
    const style =
      `margin:0;font-size:${titleFontSize}px;font-weight:800;line-height:1.15;` +
      (tg.enabled
        ? `background:${tg.css};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent`
        : `color:${bandTextColor(c, "titleColor", "title")}`);
    parts.push(`<h2 style="${style}">${escapeHTML(title)}</h2>`);
  }
  if (subtitle !== "") {
    parts.push(
      `<p style="margin:0;font-size:${subtitleFontSize}px;font-weight:600;line-height:1.4;color:${bandTextColor(c, "subtitleColor", "body")}">${escapeHTML(subtitle)}</p>`,
    );
  }
  if (description !== "") {
    parts.push(
      `<p style="margin:0;font-size:${descriptionFontSize}px;line-height:1.7;white-space:pre-wrap;max-width:72ch;color:${bandTextColor(c, "descriptionColor", "muted")}">${escapeHTML(description)}</p>`,
    );
  }
  if (ctas.length > 0) {
    const btns = ctas
      .map((item, i) => {
        const look = resolveLinkButtonLook(bandCtaLookInput(item));
        const uid = `hbcta${i}-${Math.random().toString(36).slice(2, 9)}`;
        const css =
          `display:inline-flex;align-items:center;gap:8px;padding:${look.paddingY}px ${look.paddingX}px;` +
          `border-radius:${look.radius}px;background:${look.background};color:${look.color};border:${look.border};` +
          `font-size:${look.fontSize}px;font-weight:${look.fontWeight};line-height:1.2;white-space:nowrap;` +
          `text-decoration:none;box-sizing:border-box`;
        const inner = `<span style="overflow:hidden;text-overflow:ellipsis">${escapeHTML(item.text)}</span>`;
        hoverCss.push(linkButtonHoverCss(uid, hover));
        // 站内页面/锚点链接走 resolveCardLink 单源（与 card/link-button 同一四键契约）：
        // page 解析成真实视图文件（预览态 data-view-link 切视图），未采集视图回退 sourceUrl。
        const resolved =
          item.linkType === "page" || item.linkType === "anchor"
            ? resolveCardLink(item, ctx?.scene?.views ?? [], !!ctx?.preview)
            : null;
        const href = resolved ? (resolved.clickable ? resolved.href : "") : escapeHTML(look.link);
        const attrs = resolved
          ? resolved.attrs
          : look.linkTarget === "_blank"
            ? ' target="_blank" rel="noopener noreferrer"'
            : "";
        return href !== ""
          ? `<a class="${uid}" href="${href}"${attrs} style="${css}">${inner}</a>`
          : `<span class="${uid}" style="${css}">${inner}</span>`;
      })
      .join("");
    parts.push(
      `<div style="display:flex;gap:${ctaGap}px;flex-wrap:wrap;justify-content:${band.align === "center" ? "center" : "flex-start"};margin-top:6px">${btns}</div>`,
    );
  }

  const styleTag = hoverCss.filter(Boolean).length > 0 ? `<style>${hoverCss.filter(Boolean).join("")}</style>` : "";
  return `<div style="${bandShellCss(band, { verticalCenter: true })}"><div style="${bandInnerCss(band)}">${parts.join("")}</div></div>${styleTag}`;
};
