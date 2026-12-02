import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useEditorStore } from "../../store/editorStore";
import { resolveIcon } from "../plugins/IconResolver";
import {
  resolveSiteFooterLook,
  resolveFooterGroupStyle,
  resolveFooterColHeadStyle,
  resolveFooterRowStyle,
  resolveFooterPeek,
  footerPeekJustify,
  resolveFooterCopyrightGap,
  footerCopyrightMarginTop,
  resolveFooterIconSize,
  resolveFooterBrandStyle,
  resolveFooterCopyrightStyle,
  resolveFooterColGap,
  resolveFooterLinkGap,
  footerColTrackCss,
  parseFooterColumnsFromConfig,
  FOOTER_ICON_GAP,
  FOOTER_LINK_FONT_SIZE,
  FOOTER_ROW_FONT_WEIGHT,
  FOOTER_LINK_COLOR,
} from "./siteFooterShared";

/**
 * 站点页脚渲染器（刀 E · 与 codegen/components/siteFooter.ts 共用 siteFooterShared 裁决）。
 * 外观值全部来自 resolveSiteFooterLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 画布禁导航点击照 image / hero-band / feature-cards 口径；预览态有链才出 <a>，
 * 无链诚实渲染不可点 <span>。链接列内容恒左排（brand/版权行随 align）。
 *
 * 展示方式的端上分工（2026-11-20 用户口径，回归锁在 site-footer.test.ts）：
 * - 编辑区/预览画布：**恒完整展开**——用户配的品牌/链接条目/版权必须全部可见可编辑。
 *   发布端的收起窄条（hover/on-scroll 失焦形态）会把链接条目裁掉、只露版权行，
 *   在画布上表现为「配的链接条目被版权行遮挡」——编辑视图不做运行时交互仿真。
 * - 发布端（codegen/components/siteFooter.ts）：reveal=hover/on-scroll 才收成窄条 +
 *   peek 层 + hover/focus-within / 滚动到底展开 —— 那是真实页面上的交互行为。
 * 收起态的全部裁决值单源在 siteFooterShared，由发布端消费；两端外观（色带/文字/分栏）
 * 仍走同一份 resolveSiteFooterLook，不漂移。
 */
export function SiteFooterRenderer({ config, mode, componentId, height }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveSiteFooterLook(c);
  const groupStyle = resolveFooterGroupStyle(c);
  const linkColor = FOOTER_LINK_COLOR;
  const isEdit = mode === "edit";
  // 版权行三端同尺：常驻底部、间距可调（copyrightGap）、对齐恒 = peekAlign（预览窄条同款）
  const peek = resolveFooterPeek(c);
  const copyrightGap = resolveFooterCopyrightGap(c);
  const copyrightMarginTop = footerCopyrightMarginTop(copyrightGap);
  // 图标尺寸继承链（2026-11-21 属性化）：组件级 iconSize 为基线，列/行条目 iconSize（0 = 继承）覆盖
  const baseIconSize = resolveFooterIconSize(c);
  // 品牌行/版权行文字样式 + 布局间距 + 分栏轨道（2026-11-21 属性化，缺省与历史产物逐字节等价）
  const brandStyle = resolveFooterBrandStyle(c);
  const copyrightStyle = resolveFooterCopyrightStyle(c);
  const colGap = resolveFooterColGap(c);
  const linkGap = resolveFooterLinkGap(c);
  const colTrack = footerColTrackCss(c);

  // ─── 编辑态内容高度自适应（2026-11-21 用户拍板的「动态计算」） ───
  // 组件盒高度写死（如 160px）而内容（品牌+列×行+版权）自然高度更大时，最后一行
  // 被裁在盒底、视觉上贴着版权行像被遮住。正确语义：贴底页脚高度 = 内容整体高度
  // （含上下 padding 与 14px 段间距），加行/删行/改字号都跟随 —— ResizeObserver 测
  // 内容盒 offsetHeight（布局像素，不受画布 fit 缩放影响），差值 >1px 才写回
  // updateComponentTransform，守卫防写回-重测循环收敛。minSize 兜底 120px。
  // 不限 mode：renderer 只活在编辑器画布（edit / 画布预览模式都应自适应）；
  // 发布端预览走 codegen HTML，不经过这里。
  const contentRef = useRef<HTMLDivElement | null>(null);
  const updateComponentTransform = useEditorStore((s) => s.updateComponentTransform);
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const h = Math.ceil(el.offsetHeight);
      if (!Number.isFinite(h) || h <= 0) return;
      const target = Math.max(120, h);
      const current = Math.round(Number(height ?? 0));
      if (Math.abs(target - current) <= 1) return;
      updateComponentTransform(componentId, { height: target });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [componentId, height, updateComponentTransform]);

  const brand = String(c.brand ?? "");
  const copyright = String(c.copyright ?? "");
  // 无有效行的列整列不渲染（宁缺勿假，与旧聚合语义对齐：解析层保留空列供编辑器回显，
  // 渲染层不画空列——页脚上孤零零的列标题 = 假内容）。
  const columns = parseFooterColumnsFromConfig(c).filter((col) => col.links.length > 0);

  return (
    <Box
      sx={{
        // shell 值单源 shared（resolveSiteFooterLook）；载体随端（渲染器 sx / codegen css 串）。
        // 锚底语义与 siteFooterShellCss 同尺：贴组件盒底部。
        // 编辑态=完整展开：顶对齐 + overflow-y:auto —— 品牌/链接条目/版权全部可见，
        // 内容超出组件盒时可在页脚内滚动看全，与发布端展开态（flex-start + overflow-y:auto）同尺。
        position: "absolute",
        bottom: 0,
        left: 0,
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        overflowY: "auto",
        background: look.band.background,
        borderTop: look.topBorder || undefined,
        display: "flex",
        alignItems: "flex-start",
      }}
    >
      <Box
        ref={contentRef}
        sx={{
          width: "100%",
          maxWidth: `${look.band.contentMaxWidth}px`,
          mx: "auto",
          px: `${look.band.paddingX}px`,
          py: `${look.band.paddingY}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: look.band.align === "center" ? "center" : "flex-start",
          textAlign: look.band.align,
          gap: "14px",
          userSelect: "none",
        }}
      >
        {brand !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${brandStyle.fontSize}px`,
              fontWeight: brandStyle.weight,
              lineHeight: 1.3,
              color: brandStyle.color,
            }}
          >
            {brand}
          </Box>
        )}
        {columns.length > 0 && (
          <Box
            sx={{
              width: "100%",
              display: "grid",
              gridTemplateColumns: colTrack,
              gap: `${colGap}px`,
              alignItems: "stretch",
              textAlign: "left", // 链接列恒左排（页脚惯例，随 shared 口径）
            }}
          >
            {columns.map((col, ci) => {
              const colIconSize = col.iconSize && col.iconSize > 0 ? col.iconSize : baseIconSize;
              const colIcon = col.icon ? resolveIcon(col.icon, "widgets", colIconSize) : null;
              const headStyle = resolveFooterColHeadStyle(col, groupStyle);
              return (
              <Box
                key={`${col.title || "—"}-${ci}`}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: `${linkGap}px`,
                  alignItems: "flex-start",
                  minWidth: 0,
                }}
              >
                {(col.title !== "" || colIcon) && (
                  <Box
                    component="div"
                    sx={{
                      margin: 0,
                      fontSize: `${headStyle.fontSize}px`,
                      fontWeight: headStyle.weight,
                      lineHeight: 1.4,
                      color: headStyle.color,
                      ...(colIcon
                        ? { display: "inline-flex", alignItems: "center", gap: `${FOOTER_ICON_GAP}px` }
                        : {}),
                    }}
                  >
                    {colIcon}
                    {col.title}
                  </Box>
                )}
                {col.links.map((item, li) => {
                  const clickable = !isEdit && item.link !== "";
                  const itemIconSize = item.iconSize && item.iconSize > 0 ? item.iconSize : baseIconSize;
                  const itemIcon = item.icon ? resolveIcon(item.icon, "widgets", itemIconSize) : null;
                  const rowStyle = resolveFooterRowStyle(item, { fontSize: FOOTER_LINK_FONT_SIZE, weight: FOOTER_ROW_FONT_WEIGHT, color: linkColor });
                  return (
                    <Box
                      key={`${item.text}-${li}`}
                      component={clickable ? "a" : "span"}
                      {...(clickable
                        ? {
                            href: item.link,
                            target: item.linkTarget,
                            rel: item.linkTarget === "_blank" ? "noopener noreferrer" : undefined,
                          }
                        : {})}
                      sx={{
                        fontSize: `${rowStyle.fontSize}px`,
                        fontWeight: rowStyle.weight,
                        lineHeight: 1.6,
                        color: rowStyle.color,
                        textDecoration: "none",
                        cursor: clickable ? "pointer" : "default",
                        ...(isEdit && item.link ? { pointerEvents: "none" } : {}),
                        ...(itemIcon
                          ? { display: "inline-flex", alignItems: "center", gap: `${FOOTER_ICON_GAP}px` }
                          : {}),
                      }}
                    >
                      {itemIcon}
                      {item.text}
                    </Box>
                  );
                })}
              </Box>
              );
            })}
          </Box>
        )}
        {copyright !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              // 与上方最后一行的间距（bottom 距离，用户可调；缺省 14 = 历史间距）
              marginTop: `${copyrightMarginTop}px`,
              // 版权行对齐恒 = peekAlign（与预览收起窄条所见即所得，三端一致）
              alignSelf: footerPeekJustify(peek.align),
              fontSize: `${copyrightStyle.fontSize}px`,
              lineHeight: 1.7,
              color: copyrightStyle.color,
            }}
          >
            {copyright}
          </Box>
        )}
      </Box>
    </Box>
  );
}
