import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveStatBandLook,
  parseStatBandItems,
  statCellCss,
  STAT_COL_TRACK_CSS,
  STAT_COL_GAP,
  STAT_VALUE_FONT_SIZE,
  STAT_LABEL_FONT_SIZE,
  STAT_VALUE_COLOR,
  STAT_LABEL_COLOR,
} from "../../editor/renderers/statBandShared";
import { bandShellCss, bandInnerCss, bandTextColor } from "../../editor/renderers/sectionBandShared";

/**
 * 数据统计带 → HTML（刀 F · 三处同构的第三处，与画布渲染共用 statBandShared）。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   外壳/内容层直用 bandShellCss/bandInnerCss（与 section-band 同一对函数，零第二把尺）。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、空数字条目解析层已丢（幽灵统计防线）、
 *   空标签不出标签行；本件无可点语义 ⇒ 零 <a>/href（词表没立就不造）。
 * - 零 hover / 零 countUp ⇒ 不出 <style>、不注 pageScripts（裁决见 shared 头注）。
 * - 全部文字/属性值 escapeHTML。
 */
export const statBandCodegen: ComponentCodegenFn = (component) => {
  const c = component.config ?? {};
  const look = resolveStatBandLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseStatBandItems(c.items);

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
        const valueHtml = `<span style="margin:0;font-size:${STAT_VALUE_FONT_SIZE}px;font-weight:800;line-height:1.15;word-break:break-word;color:${STAT_VALUE_COLOR}">${escapeHTML(item.value)}</span>`;
        const labelHtml =
          item.label !== ""
            ? `<span style="margin:0;font-size:${STAT_LABEL_FONT_SIZE}px;line-height:1.6;color:${STAT_LABEL_COLOR}">${escapeHTML(item.label)}</span>`
            : "";
        return `<div style="${statCellCss()}">${valueHtml}${labelHtml}</div>`;
      })
      .join("");
    parts.push(
      `<div style="width:100%;display:grid;grid-template-columns:${STAT_COL_TRACK_CSS};gap:${STAT_COL_GAP}px;align-items:stretch">${cells}</div>`,
    );
  }

  return `<div style="${bandShellCss(look.band, { verticalCenter: false })}"><div style="${bandInnerCss(look.band)}">${parts.join("")}</div></div>`;
};
