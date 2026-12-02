import type { ComponentCodegenFn } from "../../types";
import { generateChildHTML, generateFlowChildHTML } from "../../engine";
import { escapeHTML } from "../../layout";
import { applyOpacity } from "./shared";
import { resolveCardLink } from "../cardLinkCodegen";

/**
 * container 组件 → HTML
 * 配置：backgroundEnabled/backgroundColor/backgroundOpacity,
 *       borderEnabled/borderColor/borderWidth/borderStyle,
 *       borderRadius, paddingX/paddingY,
 *       shadowEnabled/shadowOffsetX/shadowOffsetY/shadowBlur/shadowSpread/shadowColor,
 *       overflow, showLabel/labelText
 */
export const containerCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;

  // 随框等比缩放：基准 400×300，与编辑端 ContainerRenderer 一致（scaleFit 关闭则为 1）
  const tf = component.transform as { width?: number; height?: number } | undefined;
  const cw = typeof tf?.width === "number" ? tf.width : 0;
  const ch = typeof tf?.height === "number" ? tf.height : 0;
  const scaleFit = c.scaleFit !== false;
  const fit =
    scaleFit && cw > 0 && ch > 0
      ? Math.min(Math.max(Math.min(cw / 400, ch / 300), 0.4), 4)
      : 1;
  const s = cw > 0 && ch > 0 ? (v: number) => v * fit : (v: number) => v;

  const styles: string[] = [
    "width: 100%",
    "height: 100%",
    "box-sizing: border-box",
  ];

  if (c.backgroundEnabled) {
    const opacity = c.backgroundOpacity ?? 100;
    styles.push(`background: ${applyOpacity(String(c.backgroundColor ?? "rgba(255,255,255,0.05)"), Number(opacity))}`);
  }

  if (c.borderEnabled) {
    styles.push(`border: ${s(Number(c.borderWidth ?? 1))}px ${c.borderStyle ?? "solid"} ${c.borderColor ?? "#3a3a5c"}`);
  }

  if (c.borderRadius !== undefined) {
    styles.push(`border-radius: ${s(Number(c.borderRadius))}px`);
  }

  // 内边距：优先使用新的 paddingX/paddingY，兼容旧的 padding
  if (c.paddingX !== undefined || c.paddingY !== undefined) {
    const py = s(Number(c.paddingY ?? 16));
    const px = s(Number(c.paddingX ?? 16));
    styles.push(`padding: ${py}px ${px}px`);
  } else if (c.padding !== undefined) {
    styles.push(`padding: ${c.padding}px`);
  }

  if (c.shadowEnabled) {
    const offsetX = s(Number(c.shadowOffsetX ?? 0));
    const offsetY = s(Number(c.shadowOffsetY ?? 0));
    const blur = s(Number(c.shadowBlur ?? 12));
    const spread = s(Number(c.shadowSpread ?? 0));
    const color = c.shadowColor ?? "rgba(0,0,0,0.3)";
    styles.push(`box-shadow: ${offsetX}px ${offsetY}px ${blur}px ${spread}px ${color}`);
  }

  if (c.overflow !== undefined) {
    styles.push(`overflow: ${c.overflow}`);
  } else {
    styles.push("overflow: hidden");
  }

  const children = ctx.childrenByParent?.get(component.id) ?? [];
  const labelHTML = c.showLabel && c.labelText
    ? `<span style="position:absolute;top:4px;left:8px;font-size:11px;color:rgba(255,255,255,0.35);pointer-events:none;user-select:none">${escapeHTML(String(c.labelText))}</span>`
    : "";
  const childrenHTML = children.map((ch) => generateChildHTML(ch, ctx)).join("\n");

  // 路线 C · 流式栅格：子件不绝对定位，改由 CSS grid 自动换列（auto-fit），
  // 窄屏自动减列、宽屏自动增列，根治采集像素绝对定位不响应式。
  // 发布端=编辑区：EditorCanvasComponent 对 layout:grid 容器同样按 grid 重排。
  const isGrid = c.layout === "grid";
  if (isGrid) {
    const minCol = Math.max(20, Number(c.gridMinColWidth ?? 240));
    const rowH = Math.max(20, Number(c.gridRowHeight ?? 200));
    const gap = Math.max(0, Number(c.gridGap ?? 16));
    const gridStyles: string[] = [
      ...styles.filter((s) => !s.startsWith("overflow:")),
      "display: grid",
      `grid-template-columns: repeat(auto-fit, minmax(${minCol}px, 1fr))`,
      `grid-auto-rows: ${rowH}px`,
      `gap: ${gap}px`,
      "overflow: visible",
    ];
    const gridInner = `${labelHTML}${children.map((ch) => generateFlowChildHTML(ch, ctx)).join("\n")}`;
    const gridDiv = `<div style="${gridStyles.join("; ")}">${gridInner}</div>`;
    // 与普通布局分支共用同一个四键解析器（_blank / 死链兜底 / 协议白名单同源）。
    // grid 子件是流式布局（generateFlowChildHTML 无 z-index 参数），保持既有 <a> 包裹结构。
    const link = resolveCardLink(c, ctx.scene?.views ?? [], !!ctx.preview);
    if (!link.clickable) return gridDiv;
    return `<a href="${link.href}"${link.attrs} style="${gridStyles.join("; ")}; display: block; text-decoration: none; color: inherit; cursor: pointer">${gridDiv}</a>`;
  }

  const styleAttr = `${styles.join("; ")}; position: relative`;

  // No link: byte-identical to the historical <div> shell. Every existing
  // container (142 components, hand-built sites) keeps its old output.
  const link = resolveCardLink(c, ctx.scene?.views ?? [], !!ctx.preview);
  if (!link.clickable) {
    const inner = `${labelHTML}${childrenHTML}`;
    return `<div style="${styleAttr}">${inner}</div>`;
  }

  // Whole-card link, resolved through the SAME resolver as card / feature-cards /
  // article-list-card (one four-key contract: link/linkType/linkTarget/sourceUrl).
  // Previously this emitted `<a>${children}</a>`: a child that is itself an
  // <a> produces illegal nested anchors — the browser closes the outer one early
  // and BOTH links break. Mirror card.ts: when there are children, keep the
  // outer <div> and lay an empty overlay <a> (z-index:0) over it, with children
  // lifted to z-index:1 so their own links keep working.
  const hasChildren = children.length > 0;
  if (hasChildren) {
    const overlay = `<a href="${link.href}"${link.attrs} style="position:absolute;left:0;top:0;right:0;bottom:0;z-index:0;cursor:pointer"></a>`;
    const lifted = children.map((ch) => generateChildHTML(ch, ctx, "z-index: 1")).join("\n");
    return `<div style="${styleAttr}">${labelHTML}${overlay}${lifted}</div>`;
  }
  // No children: whole shell is the link. <a> is inline by default; these three
  // declarations keep it shape-identical to the <div> it replaces.
  return `<a href="${link.href}"${link.attrs} style="${styleAttr}; display: block; text-decoration: none; color: inherit; cursor: pointer">${labelHTML}</a>`;
};

