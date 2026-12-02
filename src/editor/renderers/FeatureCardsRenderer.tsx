import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveFeatureCardsLook,
  parseFeatureCardItems,
  featureGridTemplateColumns,
  FEATURE_CARD_ICON_FONT_SIZE,
  FEATURE_CARD_TITLE_FONT_SIZE,
  FEATURE_CARD_DESC_FONT_SIZE,
  FEATURE_CARD_TITLE_COLOR,
  FEATURE_CARD_DESC_COLOR,
} from "./featureCardsShared";
import { bandTextColor, bandClamp } from "./sectionBandShared";
import { useEditorStore } from "../../store/editorStore";
import { normalizeCardLink, cardLinkEditorProps } from "../data/cardLink";

/**
 * 内容卡网格渲染器（刀 C · 与 codegen/components/featureCards.ts 共用 featureCardsShared 裁决）。
 * 外观值全部来自 resolveFeatureCardsLook / featureCardCss —— 渲染/codegen 单一事实源。
 * 画布禁导航点击照 image / hero-band CTA 口径；预览态有链才出 <a>，无链诚实渲染不可点 div。
 */
export function FeatureCardsRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveFeatureCardsLook(c);
  const isEdit = mode === "edit";
  // One store hook for the whole grid; every item's page link shares it.
  const switchView = useEditorStore((s) => s.switchView);

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);
  const items = parseFeatureCardItems(c.items);

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        display: "flex",
        alignItems: "flex-start",
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: `${look.contentMaxWidth}px`,
          mx: "auto",
          px: `${look.paddingX}px`,
          py: `${look.paddingY}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: look.align === "center" ? "center" : "flex-start",
          textAlign: look.align,
          gap: "18px",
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
              color: bandTextColor(c, "titleColor", "title"),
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
              color: bandTextColor(c, "leadColor", "body"),
              whiteSpace: "pre-wrap",
              maxWidth: "72ch",
            }}
          >
            {lead}
          </Box>
        )}
        {items.length > 0 && (
          <Box
            sx={{
              width: "100%",
              display: "grid",
              gridTemplateColumns: featureGridTemplateColumns(look),
              gap: `${look.gap}px`,
              alignItems: "stretch",
            }}
          >
            {items.map((item, i) => {
              // Whole-card link: SAME four-key contract as card / link-button.
              // page links stay clickable in edit mode (switchView), url/anchor
              // only in preview. Unsafe / empty links stay an honest <div>.
              const { clickable, ...domLinkProps } = cardLinkEditorProps(
                normalizeCardLink(item), isEdit, switchView,
              );
              return (
                <Box
                  key={`${item.title}-${i}`}
                  component={clickable ? "a" : "div"}
                  {...(clickable ? domLinkProps : {})}
                  sx={{
                    // 与 codegen 同一份卡片 CSS（值单源、载体随端）
                    background: look.cardBackground,
                    border: look.cardBorder,
                    borderRadius: `${look.cardRadius}px`,
                    padding: `${look.cardPadding}px`,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    alignItems: "flex-start",
                    textDecoration: "none",
                    color: "inherit",
                    cursor: clickable ? "pointer" : "default",
                    ...(isEdit && item.link && !clickable ? { pointerEvents: "none" } : {}),
                  }}
                >
                  {item.icon !== "" && (
                    <Box
                      component="span"
                      sx={{ fontSize: `${FEATURE_CARD_ICON_FONT_SIZE}px`, lineHeight: 1 }}
                    >
                      {item.icon}
                    </Box>
                  )}
                  <Box
                    component="span"
                    sx={{
                      fontSize: `${FEATURE_CARD_TITLE_FONT_SIZE}px`,
                      fontWeight: 700,
                      lineHeight: 1.3,
                      color: FEATURE_CARD_TITLE_COLOR,
                    }}
                  >
                    {item.title}
                  </Box>
                  {item.desc !== "" && (
                    <Box
                      component="span"
                      sx={{
                        fontSize: `${FEATURE_CARD_DESC_FONT_SIZE}px`,
                        lineHeight: 1.65,
                        color: FEATURE_CARD_DESC_COLOR,
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {item.desc}
                    </Box>
                  )}
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}
