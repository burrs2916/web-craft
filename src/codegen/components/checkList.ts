import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import {
  resolveCheckListLook,
  parseCheckListItems,
  checkUlCss,
  checkRowCss,
} from "../../editor/renderers/checkListShared";
import { bandShellCss, bandInnerCss, bandTextColor } from "../../editor/renderers/sectionBandShared";

/**
 * 特性清单 → HTML（刀 K · 三处同构的第三处，与画布渲染共用 checkListShared）。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   外壳/内容层直用 bandShellCss/bandInnerCss（与 section-band/stat-band/logo-marquee/
 *   testimonial-wall/gallery-grid 同一对函数，零第二把尺）。
 * - 语义出码：条目阵列出 `<ul><li>`（list-style 复位进 ul 样式，与目标站
 *   `.feature-list` 同构）；**前置字形是 text 的组成部分，原文直出不加戏**。
 * - 诚实渲染：空标题不出 <h2>、空引导语不出 <p>、空 text 条目解析层已丢（幽灵行防线）；
 *   items 解析不出 ⇒ 不出 <ul>（宁缺勿假）；本件零链接 ⇒ 零 <a>/href。
 * - 零 hover / 零动画 ⇒ 不出 <style>、不注 pageScripts（裁决见 shared 头注）。
 * - 全部文字 escapeHTML。
 */
export const checkListCodegen: ComponentCodegenFn = (component) => {
  const c = component.config ?? {};
  const look = resolveCheckListLook(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseCheckListItems(c.items);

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
    const rows = items
      .map((item) => `<li style="${checkRowCss()}">${escapeHTML(item.text)}</li>`)
      .join("");
    parts.push(`<ul style="${checkUlCss()}">${rows}</ul>`);
  }

  return `<div style="${bandShellCss(look.band, { verticalCenter: false })}"><div style="${bandInnerCss(look.band)}">${parts.join("")}</div></div>`;
};
