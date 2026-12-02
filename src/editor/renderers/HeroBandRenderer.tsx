import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveBandLook,
  resolveBandTitleGradient,
  parseBandCtaItems,
  bandCtaLookInput,
  bandTextColor,
  bandClamp,
} from "./sectionBandShared";
import { resolveLinkButtonLook } from "./linkButtonShared";

/**
 * 主视觉段渲染器（刀 B · 与 SectionBandRenderer 共用 sectionBandShared 版式裁决）。
 * 槽位 = badge 胶囊 → 标题（渐变字开关，契约键顶层唯一语境）→ 副标题 → 描述 → CTA 行。
 * CTA 嵌卡外观逐条走 resolveLinkButtonLook（刀 107 单源）；画布禁导航点击照 image/link-button 口径，
 * 预览态有链才出 <a>，无链诚实渲染不可点 span。
 */
export function HeroBandRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const band = resolveBandLook(c);
  const tg = resolveBandTitleGradient(c);
  const isEdit = mode === "edit";

  const badgeText = String(c.badgeText ?? "").trim();
  const title = String(c.title ?? "");
  const subtitle = String(c.subtitle ?? "");
  const description = String(c.description ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 16, 120, 48);
  const subtitleFontSize = bandClamp(c.subtitleFontSize, 12, 64, 20);
  const descriptionFontSize = bandClamp(c.descriptionFontSize, 10, 40, 15);
  const ctaGap = bandClamp(c.ctaGap, 0, 64, 16);
  const ctas = parseBandCtaItems(c.ctaItems);

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        background: band.background,
        borderRadius: band.radius > 0 ? `${band.radius}px` : undefined,
        display: "flex",
        alignItems: "center",
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: `${band.contentMaxWidth}px`,
          mx: "auto",
          px: `${band.paddingX}px`,
          py: `${band.paddingY}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: band.align === "center" ? "center" : "flex-start",
          justifyContent: "center",
          textAlign: band.align,
          gap: "14px",
          userSelect: "none",
        }}
      >
        {badgeText !== "" && (
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              px: "14px",
              py: "6px",
              borderRadius: "999px",
              fontSize: "13px",
              fontWeight: 600,
              bgcolor: "rgba(59,130,255,0.14)",
              color: "var(--wc-primary, #3b82ff)",
            }}
          >
            {badgeText}
          </Box>
        )}
        {title !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${titleFontSize}px`,
              fontWeight: 800,
              lineHeight: 1.15,
              ...(tg.enabled
                ? {
                    background: tg.css,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }
                : { color: bandTextColor(c, "titleColor", "title") }),
            }}
          >
            {title}
          </Box>
        )}
        {subtitle !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${subtitleFontSize}px`,
              fontWeight: 600,
              lineHeight: 1.4,
              color: bandTextColor(c, "subtitleColor", "body"),
            }}
          >
            {subtitle}
          </Box>
        )}
        {description !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${descriptionFontSize}px`,
              lineHeight: 1.7,
              color: bandTextColor(c, "descriptionColor", "muted"),
              whiteSpace: "pre-wrap",
              maxWidth: "72ch",
            }}
          >
            {description}
          </Box>
        )}
        {ctas.length > 0 && (
          <Box
            sx={{
              display: "flex",
              gap: `${ctaGap}px`,
              flexWrap: "wrap",
              justifyContent: band.align === "center" ? "center" : "flex-start",
              mt: "6px",
            }}
          >
            {ctas.map((item, i) => {
              const look = resolveLinkButtonLook(bandCtaLookInput(item));
              const clickable = !isEdit && look.link !== "";
              return (
                <Box
                  key={`${item.text}-${i}`}
                  component={clickable ? "a" : "span"}
                  {...(clickable
                    ? {
                        href: look.link,
                        target: look.linkTarget,
                        rel: look.linkTarget === "_blank" ? "noopener noreferrer" : undefined,
                      }
                    : {})}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    px: `${look.paddingX}px`,
                    py: `${look.paddingY}px`,
                    borderRadius: `${look.radius}px`,
                    background: look.background,
                    color: look.color,
                    border: look.border,
                    fontSize: `${look.fontSize}px`,
                    fontWeight: look.fontWeight,
                    lineHeight: 1.2,
                    whiteSpace: "nowrap",
                    textDecoration: "none",
                    cursor: clickable ? "pointer" : "default",
                    ...(isEdit && look.link ? { pointerEvents: "none" } : {}),
                  }}
                >
                  {item.text}
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}
