import type { ComponentCodegenFn } from "../types";
import { resolveCardLink } from "./cardLinkCodegen";
import { escapeHTML } from "../layout";
import { renderMenuIcon } from "../iconPipeline";
import {
  resolveSiteFooterLook,
  resolveFooterGroupStyle,
  resolveFooterColHeadStyle,
  resolveFooterRowStyle,
  resolveFooterPeek,
  footerPeekJustify,
  resolveFooterCopyrightGap,
  footerCopyrightMarginTop,
  resolveFooterReveal,
  resolveFooterIconSize,
  resolveFooterBrandStyle,
  resolveFooterCopyrightStyle,
  resolveFooterColGap,
  resolveFooterLinkGap,
  footerColTrackCss,
  siteFooterShellCss,
  footerPeekLayerCss,
  parseFooterColumnsFromConfig,
  FOOTER_HOVER_PEEK,
  FOOTER_ICON_GAP,
  FOOTER_LINK_FONT_SIZE,
  FOOTER_ROW_FONT_WEIGHT,
  FOOTER_LINK_COLOR,
} from "../../editor/renderers/siteFooterShared";
import { bandInnerCss } from "../../editor/renderers/sectionBandShared";

/**
 * 站点页脚 → HTML（刀 E · 三处同构的第三处，与画布渲染共用 siteFooterShared）。
 * - 列×行结构（2026-11-20 底层重构）：config.columns 为准；缺省时从旧扁平 links 迁移
 *   （parseFooterColumnsFromConfig 兼容闭环），产物与旧渲染逐字节等价。
 * - 图标（2026-11-20）：列头 icon + 行 icon 可选；renderMenuIcon 单源（material 内联 SVG /
 *   custom 走 ctx.iconData / emoji 文本），icon 为空 ⇒ 不出图标节点，产物与无图标形态逐字节一致。
 * - 版式与画布共用裁决层：色带/限宽/padding = resolveBandLook（band 族同尺），
 *   顶分隔线 = topBorderColor/topBorderWidth 单字词表。
 * - 诚实渲染：brand/copyright/列标题空槽不出标签；链接无链 ⇒ <span> 不造假 href；
 *   _blank 必带 rel=noopener noreferrer；空文字行解析层已丢（幽灵链接防线）。
 * - 零 hover 词汇 ⇒ 不出 <style>（本刀不立文字链变色词表，见 shared 头注裁决）。
 * - 全部文字/属性值 escapeHTML。
 */
export const siteFooterCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveSiteFooterLook(c);
  const band = look.band;
  const groupStyle = resolveFooterGroupStyle(c);
  const brand = String(c.brand ?? "");
  const copyright = String(c.copyright ?? "");
  // 无有效行的列整列不渲染（宁缺勿假；解析层保留空列供编辑器回显，渲染层不画空列）
  const columns = parseFooterColumnsFromConfig(c).filter((col) => col.links.length > 0);
  const linkColor = FOOTER_LINK_COLOR;
  // 图标尺寸继承链（2026-11-21 属性化）：组件级 iconSize 为基线（缺省 16 = 历史硬编码值），
  // 列/行条目 iconSize（0 = 继承哨兵）覆盖 —— 缺省产物逐字节等价。
  const baseIconSize = resolveFooterIconSize(c);
  // 品牌行/版权行文字样式 + 布局间距 + 分栏轨道（2026-11-21 属性化，缺省与历史产物逐字节等价）
  const brandStyle = resolveFooterBrandStyle(c);
  const copyrightStyle = resolveFooterCopyrightStyle(c);
  const colGap = resolveFooterColGap(c);
  const linkGap = resolveFooterLinkGap(c);
  const colTrack = footerColTrackCss(c);

  /** 图标节点（renderMenuIcon 单源；空值/解析失败 ⇒ ""，零携带）。 */
  const iconNode = (icon: string, size: number): string => {
    if (!icon) return "";
    const html = renderMenuIcon(icon, size, ctx);
    return html
      ? `<span style="display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;line-height:1">${html}</span>`
      : "";
  };
  /** 有图标时行内 flex 布局后缀（图文间距随 FOOTER_ICON_GAP）；无图标 = 历史产物逐字节一致。 */
  const iconFlexCss = (icon: string): string =>
    icon ? `;display:inline-flex;align-items:center;gap:${FOOTER_ICON_GAP}px` : "";

  const parts: string[] = [];

  if (brand !== "") {
    parts.push(
      `<div style="margin:0;font-size:${brandStyle.fontSize}px;font-weight:${brandStyle.weight};line-height:1.3;color:${brandStyle.color}">${escapeHTML(brand)}</div>`,
    );
  }
  if (columns.length > 0) {
    const colsHtml = columns
      .map((col) => {
        const colIconSize = col.iconSize && col.iconSize > 0 ? col.iconSize : baseIconSize;
        const colIconHtml = iconNode(col.icon, colIconSize);
        const headStyle = resolveFooterColHeadStyle(col, groupStyle);
        const head =
          col.title !== "" || colIconHtml
            ? `<div style="margin:0;font-size:${headStyle.fontSize}px;font-weight:${headStyle.weight};line-height:1.4;color:${headStyle.color}${iconFlexCss(col.icon)}">${colIconHtml}${escapeHTML(col.title)}</div>`
            : "";
        const linksHtml = col.links
          .map((item) => {
            const rowStyle = resolveFooterRowStyle(item, { fontSize: FOOTER_LINK_FONT_SIZE, weight: FOOTER_ROW_FONT_WEIGHT, color: linkColor });
            // 行字重（2026-11-21 属性化）：缺省 400 = 浏览器默认 ⇒ 不出 font-weight（历史产物逐字节等价）
            const rowWeightCss = rowStyle.weight !== FOOTER_ROW_FONT_WEIGHT ? `font-weight:${rowStyle.weight};` : "";
            const css = `font-size:${rowStyle.fontSize}px;${rowWeightCss}line-height:1.6;color:${rowStyle.color};text-decoration:none${iconFlexCss(item.icon)}`;
            const rowIconSize = item.iconSize && item.iconSize > 0 ? item.iconSize : baseIconSize;
            const itemIconHtml = iconNode(item.icon, rowIconSize);
            // 站内页面/锚点走 resolveCardLink 单源（四键契约同 card/link-button）：
            // page 解析真实视图文件（预览态 data-view-link 切视图），未采集视图回退 sourceUrl；
            // url 链接行为与历史逐字节一致（href/attrs 同形）。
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
              ? `<a href="${href}"${attrs} style="${css}">${itemIconHtml}${escapeHTML(item.text)}</a>`
              : `<span style="${css}">${itemIconHtml}${escapeHTML(item.text)}</span>`;
          })
          .join("");
        return `<div style="display:flex;flex-direction:column;gap:${linkGap}px;align-items:flex-start;min-width:0">${head}${linksHtml}</div>`;
      })
      .join("");
    parts.push(
      `<div style="width:100%;display:grid;grid-template-columns:${colTrack};gap:${colGap}px;align-items:stretch;text-align:left">${colsHtml}</div>`,
    );
  }
  if (copyright !== "") {
    // 版权行三端同尺（2026-11-21）：常驻底部；与上方最后一行的间距可调（copyrightGap，
    // 缺省 14 = 历史间距字节等价）；对齐恒 = peekAlign（与预览收起窄条所见即所得）。
    const peekAlign = footerPeekJustify(resolveFooterPeek(c).align);
    const copyMarginTop = footerCopyrightMarginTop(resolveFooterCopyrightGap(c));
    const copyAlignCss = peekAlign === "center"
      ? "margin:0 auto"
      : peekAlign === "flex-end"
        ? "margin:0 0 0 auto"
        : "margin:0";
    parts.push(
      `<div class="wc-footer-copy" style="${copyAlignCss};margin-top:${copyMarginTop}px;font-size:${copyrightStyle.fontSize}px;line-height:1.7;color:${copyrightStyle.color}">${escapeHTML(copyright)}</div>`,
    );
  }

  // 展示方式（三端同尺裁决）：always 常驻；hover 收成窄条、移入展开；on-scroll 滚到底展开。
  // always 零 style/零 script，存量产物逐字节零变化。
  const reveal = resolveFooterReveal(c);
  const inner = `<div style="${bandInnerCss(band)}">${parts.join("")}</div>`;

  if (reveal === "always") {
    return `<div style="${siteFooterShellCss(look)}">${inner}</div>`;
  }

  // 收起窄条层（公用属性 peekMode/peekLinkIndex/peekAlign，裁决单源 resolveFooterPeek）：
  // 贴底、垂直居中、水平对齐随 peekAlign（左/中/右，不写死）；展开态由 CSS 隐藏。
  // none = 纯色空白窄条。版权行（wc-footer-copy）在展开态也随 CSS 隐藏 —— 它只活在
  // 收起窄条里，不占展开内容的空间、不遮上方链接条目（用户验收口径）。
  const peek = resolveFooterPeek(c);
  // 收起窄条文字 = 版权行样式同源（字号/颜色随 copyrightFontSize/copyrightColor，2026-11-21 属性化）
  const peekTextCss = `font-size:${copyrightStyle.fontSize}px;line-height:1.5;color:${copyrightStyle.color};text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92%`;
  const peekResolved =
    peek.linkType === "page" || peek.linkType === "anchor"
      ? resolveCardLink(peek, ctx?.scene?.views ?? [], !!ctx?.preview)
      : null;
  const peekHref = peekResolved ? (peekResolved.clickable ? peekResolved.href : "") : escapeHTML(peek.link);
  const peekAttrs = peekResolved
    ? peekResolved.attrs
    : peek.linkTarget === "_blank"
      ? ' target="_blank" rel="noopener noreferrer"'
      : "";
  const peekInner = peek.text
    ? peekHref !== ""
      ? `<a href="${peekHref}"${peekAttrs} style="${peekTextCss}">${escapeHTML(peek.text)}</a>`
      : `<span style="${peekTextCss}">${escapeHTML(peek.text)}</span>`
    : "";
  const peekLayer = `<div class="wc-footer-peek" style="${footerPeekLayerCss(look, peek.align)}">${peekInner}</div>`;

  const uid = `wcf-${Math.random().toString(36).slice(2, 9)}`;
  const cls = `data-wc-footer="${uid}"`;

  if (reveal === "hover") {
    // 纯 CSS：默认只露 FOOTER_HOVER_PEEK 高的窄条，移入整个页脚区展开完整内容。
    // 用 max-height 过渡而非 transform，避免收起时内容溢出；overflow:hidden 已在 shell。
    // wrapper 透传：收起态组件盒上半段透明，pointer-events:none 防止挡住下方内容点击。
    // 展开态（2026-11-21 显示不全修复）：height:auto!important 解除组件盒封顶 ——
    // shell inline height:100%（=组件盒高，用户实例 160px）会裁掉超出内容（定价/博客
    // 被版权行遮住的事故根因）；改 auto 后按内容自然高度向上生长，不管加多少列/行
    // 都显示全；overflow-y:auto 保留作极端兜底（理论用不上）。
    // 版权行（wc-footer-copy）与 peek 层在展开态随 CSS 隐藏（2026-11-21 用户口径）。
    // ⚠️ 必须带 !important：peek 层 inline style 自带 display:flex（footerPeekLayerStyle），
    // 样式表无 important 的 display:none 压不过 inline —— 曾致 hover 展开时窄条仍显示、
    // 33px 不透明条盖住最后一行链接（「最后一行被版权行遮住」的真凶）。
    const css = `[data-component-type="site-footer"]{pointer-events:none}`
      + `[data-component-type="site-footer"] [${cls}]{pointer-events:auto}`
      + `[${cls}]{max-height:${FOOTER_HOVER_PEEK}px;transition:max-height .28s ease;cursor:pointer}`
      + `[${cls}]:hover,[${cls}]:focus-within{height:auto!important;max-height:none!important;align-items:flex-start!important;overflow-y:auto}`
      + `[${cls}]:hover .wc-footer-peek,[${cls}]:focus-within .wc-footer-peek{display:none!important}`
      + `[${cls}]:hover .wc-footer-copy,[${cls}]:focus-within .wc-footer-copy{display:none!important}`;
    return `<div ${cls} style="${siteFooterShellCss(look)}">${inner}${peekLayer}</div><style>${css}</style>`;
  }

  // on-scroll：未滚到底时收起窄条，滚到页面底部（余量 24px）自动展开。
  // width-fill 文档滚动在 window；contain 无滚动条 → 始终展开（等价 always）。
  const css = `[data-component-type="site-footer"]{pointer-events:none}`
    + `[data-component-type="site-footer"] [${cls}]{pointer-events:auto}`
    + `[${cls}]{max-height:${FOOTER_HOVER_PEEK}px;transition:max-height .28s ease}`
    + `[${cls}][data-wc-footer-open="1"]{height:auto!important;max-height:none!important;align-items:flex-start!important;overflow-y:auto}`
    + `[${cls}][data-wc-footer-open="1"] .wc-footer-peek{display:none!important}`
    + `[${cls}][data-wc-footer-open="1"] .wc-footer-copy{display:none!important}`;
  const script = `<script>(function(){
var f=document.querySelector('[${cls}]');if(!f)return;
function u(){var d=document.documentElement,b=document.body;
var sh=Math.max(d.scrollHeight,b?b.scrollHeight:0),ch=d.clientHeight||window.innerHeight||1;
var y=window.pageYOffset||d.scrollTop||0;
if(y+ch>=sh-24){f.setAttribute('data-wc-footer-open','1');}else{f.removeAttribute('data-wc-footer-open');}}
window.addEventListener('scroll',u,{passive:true});window.addEventListener('resize',u);u();})();</script>`;
  return `<div ${cls} style="${siteFooterShellCss(look)}">${inner}${peekLayer}</div><style>${css}</style>${script}`;
};
