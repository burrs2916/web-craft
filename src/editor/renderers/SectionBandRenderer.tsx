import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveBandLook,
  resolveBandTitleGradient,
  bandTextColor,
  bandClamp,
} from "./sectionBandShared";

/**
 * 通栏版式段渲染器（刀 B · 与 HeroBandRenderer 共用 sectionBandShared 裁决）。
 * 内容站骨架 = section-band × N 纵堆：通栏背景 + 内容居中限宽 + 内建 title/lead 槽。
 * 外观值全部来自 resolveBandLook / resolveBandTitleGradient —— 渲染/codegen 单一事实源。
 */
export function SectionBandRenderer({ config }: ComponentRendererProps) {
  const c = config ?? {};
  const band = resolveBandLook(c);
  const tg = resolveBandTitleGradient(c);
  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);
  const titleColor = bandTextColor(c, "titleColor", "title");
  const leadColor = bandTextColor(c, "leadColor", "body");

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        background: band.background,
        borderRadius: band.radius > 0 ? `${band.radius}px` : undefined,
        borderBottom: band.divider || undefined,
        display: "flex",
        alignItems: "flex-start",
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
          textAlign: band.align,
          gap: "14px",
          userSelect: "none",
        }}
      >
        {title !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${titleFontSize}px`,
              fontWeight: 700,
              lineHeight: 1.2,
              ...(tg.enabled
                ? {
                    background: tg.css,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }
                : { color: titleColor }),
            }}
          >
            {title}
          </Box>
        )}
        {lead !== "" && (
          <Box
            component="div"
            sx={{
              margin: 0,
              fontSize: `${leadFontSize}px`,
              lineHeight: 1.7,
              color: leadColor,
              whiteSpace: "pre-wrap",
              maxWidth: "72ch",
            }}
          >
            {lead}
          </Box>
        )}
      </Box>
    </Box>
  );
}
