import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveBandLook,
  bandShellCss,
  bandInnerCss,
  resolveBandTitleGradient,
  bandTextColor,
  bandClamp,
} from "../../editor/renderers/sectionBandShared";

/**
 * 通栏版式段 → HTML（刀 B · 三处同构的第三处，与画布渲染共用 sectionBandShared）。
 * 诚实渲染：空标题不出 <h2>、空引导语不出 <p>；渐变未开启绝不写 linear-gradient；
 * 分隔线未开启不出 border-bottom。文字全量 escapeHTML。
 */
export const sectionBandCodegen: ComponentCodegenFn = (component) => {
  const c = component.config ?? {};
  const band = resolveBandLook(c);
  const tg = resolveBandTitleGradient(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);

  const titleStyle =
    `margin:0;font-size:${titleFontSize}px;font-weight:700;line-height:1.2;` +
    (tg.enabled
      ? `background:${tg.css};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent`
      : `color:${bandTextColor(c, "titleColor", "title")}`);
  const leadStyle =
    `margin:0;font-size:${leadFontSize}px;line-height:1.7;white-space:pre-wrap;max-width:72ch;` +
    `color:${bandTextColor(c, "leadColor", "body")}`;

  const inner =
    (title !== "" ? `<h2 style="${titleStyle}">${escapeHTML(title)}</h2>` : "") +
    (lead !== "" ? `<p style="${leadStyle}">${escapeHTML(lead)}</p>` : "");

  return `<div style="${bandShellCss(band, { verticalCenter: false })}"><div style="${bandInnerCss(band)}">${inner}</div></div>`;
};
