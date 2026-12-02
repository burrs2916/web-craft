/**
 * 共享样式架构 · 生成器
 *
 * 让四种发布模板（static-html / vue / react / angular）产出遵循"CSS/JS/HTML 分离"的
 * 统一样式：页面级画布样式抽成独立 .css 类，而非内联在组件模板里。
 *
 * 架构分层（与编辑器四大工具映射）：
 *   画布 canvas  → 站点主题令牌（:root --wc-*，单一词表在 src/shared/themeVars.ts）
 *   视图 view     → .page/.page-{name} 页面画布样式类
 *   图层/组件     → 由各组件自己的 html + 事件/数据模块承载（引擎 codegen 生成）
 *
 * S2 定案（第十六轮）：原 buildGlobalCSSTokens / buildGlobalResetCSS 为零调用方
 * 死代码（其 --wc-canvas-* 四变量全 codegen 零消费者），已按账本要求删除，
 * 主题令牌唯一入口 = buildSceneThemeCSS（复用 shared 词表），不留第三份副本。
 */

/** 站点主题 → `:root{--wc-*}` 块；无主题/残破主题 = 空串（调用方跳过注入，老产物零变） */
export { buildSceneThemeCSS } from "../../shared/themeVars";

/** 页面级画布样式：视图维度 → .page-{name} 类。返回独立 CSS 片段 */
export function buildPageCSS(opts: {
  name: string;
  width: number;
  height: number;
  background: string;
}): string {
  return [
    `/* ${opts.name} 页面画布（视图级样式，从组件模板内联样式抽离） */`,
    `.page-${opts.name} {`,
    `  position: relative;`,
    `  width: ${opts.width}px;`,
    `  height: ${opts.height}px;`,
    `  background: ${opts.background};`,
    `  overflow: hidden;`,
    `  transform-origin: top left;`,
    `}`,
  ].join("\n");
}

/** 通用 .page 缩放/定位样式（配合 viewport 等比适配脚本） */
export function buildPageBaseCSS(): string {
  return [
    `.page {`,
    `  position: relative;`,
    `  margin: 0 auto;`,
    `  transform-origin: top center;`,
    `}`,
  ].join("\n");
}

/** 图层容器样式：图层维度 → .layer-{name} 类 */
export function buildLayerCSS(opts: { name: string; opacity: number }): string {
  const lines: string[] = [
    `/* 图层 ${opts.name}（图层维度样式，从组件内联抽离） */`,
    `.layer-${opts.name} {`,
    `  position: absolute;`,
    `  inset: 0;`,
    `  pointer-events: none;`,
  ];
  if (opts.opacity !== 1) lines.push(`  opacity: ${opts.opacity};`);
  lines.push(`}`, ``);
  return lines.join("\n");
}