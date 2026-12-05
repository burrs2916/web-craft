import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import type { MouseEvent } from "react";
import type { ComponentRendererProps } from "../../types/editor";
import { useEditorStore } from "../../store/editorStore";
import { resolveLinkButtonLook } from "./linkButtonShared";

/**
 * 链接按钮渲染器（刀 107 · 扩展 page 站内切换）。
 * - **编辑态一律不可点**：点击穿透到组件选中层 → 右侧属性面板映射该按钮，不执行任何导航。
 *   这是编辑器的基本心智（点组件=选中改属性），此前 page 链接在编辑态点一下就切视图/跳走，
 *   用户根本没法选中按钮改它的链接，属编辑态/预览态行为分叉。
 * - **仅预览态**链接才生效：page 切视图（发布态由 codegen 烘 `data-view-link` 交给运行时）、
 *   url 开外链、anchor 平滑滚动。
 * 外观裁决全部来自 linkButtonShared.resolveLinkButtonLook —— 渲染/codegen 单一事实源。
 */
export function LinkButtonRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveLinkButtonLook(c);
  const text = String(c.text ?? i18n.t("editor:LinkButtonRenderer.s_1"));
  const isEdit = mode === "edit";
  const isPage = look.linkType === "page";
  const isAnchor = look.linkType === "anchor";
  // 编辑态一律不可点（含 page）—— 先选中改属性，跳转只在预览态生效。
  const clickable = look.link !== "" && !isEdit;
  const switchView = useEditorStore((s) => s.switchView);

  const href = look.link === "" ? undefined : isPage || isAnchor ? `#${look.link}` : look.link;
  const target = !isPage && !isAnchor && look.linkTarget === "_blank" ? "_blank" : undefined;
  const rel = target === "_blank" ? "noopener noreferrer" : undefined;
  const extraAttrs: Record<string, string> = {};
  if (isPage && look.link) extraAttrs["data-view-link"] = look.link;
  if (isAnchor && look.link) extraAttrs["data-anchor"] = look.link;

  const handleClick = (e: MouseEvent) => {
    if (!clickable) return;
    if (isPage && look.link) {
      e.stopPropagation();
      switchView(look.link);
    } else if (isAnchor && look.link && !isEdit) {
      const el = document.getElementById(look.link);
      if (el) {
        e.preventDefault();
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  };

  return (
    <Box
      component={clickable ? "a" : "span"}
      {...(clickable && href ? { href, target, rel, onClick: handleClick } : {})}
      {...(Object.keys(extraAttrs).length ? extraAttrs : {})}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: look.align,
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        px: `${look.paddingX}px`,
        py: `${look.paddingY}px`,
        borderRadius: `${look.radius}px`,
        background: look.background,
        color: look.color,
        border: look.border,
        fontSize: `${look.fontSize}px`,
        fontWeight: look.fontWeight,
        lineHeight: 1.2,
        textDecoration: "none",
        whiteSpace: "nowrap",
        overflow: "hidden",
        userSelect: "none",
        cursor: clickable ? "pointer" : "default",
        // 编辑画布内一律禁用导航点击（含 page）：点击穿透到选中层 → 右侧属性映射，
        // 任何链接跳转只在预览态生效。
        ...(isEdit && !clickable ? { pointerEvents: "none" } : {}),
      }}
    >
      {text}
    </Box>
  );
}
