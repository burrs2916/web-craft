import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveFloatButtonLook,
  floatButtonScale,
  FLOAT_SHADOW,
} from "./floatButtonShared";

/**
 * 悬浮按钮渲染器（刀 L · 与 codegen/components/floatButton.ts 共用 floatButtonShared 裁决）。
 * 外观值全部来自 resolveFloatButtonLook（钮面复用 resolveLinkButtonLook、
 * 收进框内缩放复用 backtopScale）—— 渲染/codegen 单一事实源，值单源、载体随端。
 * 画布（edit）禁导航点击照 link-button/image 口径（携链件 ⇒ 导航禁用分支必须在位，
 * 与零链件 check-list 相反相）；预览态渲染 <a href target rel> 与 codegen 同规则。
 * 位置语义 = 画布框坐标（发布端不出 fixed/sticky，判据见 shared 头注）；阴影恒画。
 */
export function FloatButtonRenderer({ config, mode, width, height }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveFloatButtonLook(c);
  const scale = floatButtonScale(width, height, look.size);
  const isEdit = mode === "edit";
  const clickable = !isEdit && look.link !== "";

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <Box
        component={clickable ? "a" : "span"}
        {...(clickable
          ? {
              href: look.link,
              target: look.linkTarget,
              rel: look.linkTarget === "_blank" ? "noopener noreferrer" : undefined,
            }
          : {})}
        sx={{
          width: `${look.size}px`,
          height: `${look.size}px`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          boxSizing: "border-box",
          borderRadius: look.radiusCss,
          background: look.background,
          color: look.color,
          border: look.border,
          fontSize: `${look.fontSize}px`,
          fontWeight: look.fontWeight,
          lineHeight: 1.2,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textDecoration: "none",
          boxShadow: FLOAT_SHADOW,
          cursor: "pointer",
          transform: `scale(${scale})`,
          transformOrigin: "center",
          userSelect: "none",
          // 编辑画布内禁导航点击（携链件判据，link-button 同口径）；发布态悬停见 linkButtonHoverCss
          ...(isEdit && look.link ? { pointerEvents: "none" } : {}),
        }}
      >
        {look.text !== "" ? look.text : null}
      </Box>
    </Box>
  );
}
