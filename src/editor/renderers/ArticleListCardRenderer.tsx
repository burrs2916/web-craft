import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveFeatureCardsLook,
  featureGridTemplateColumns,
  FEATURE_CARD_TITLE_FONT_SIZE,
  FEATURE_CARD_DESC_FONT_SIZE,
  FEATURE_CARD_TITLE_COLOR,
  FEATURE_CARD_DESC_COLOR,
} from "./featureCardsShared";
import {
  parseArticleListItems,
  ARTICLE_META_FONT_SIZE,
  ARTICLE_META_COLOR,
  ARTICLE_META_GAP,
} from "./articleListShared";
import { bandTextColor, bandClamp } from "./sectionBandShared";
import { useEditorStore } from "../../store/editorStore";
import { normalizeCardLink, cardLinkEditorProps } from "../data/cardLink";

/**
 * 文章列表卡渲染器（刀 I · 与 codegen/components/articleListCard.ts 共用
 * featureCardsShared + articleListShared 裁决）。
 * 外观值全部来自 resolveFeatureCardsLook / featureCardCss —— 渲染/codegen 单一事实源
 * （与 feature-cards 同一把尺，零第二处版式计算）。
 * 画布禁导航点击照 feature-cards 口径：编辑态有链也不响应点击；预览态有链才出 <a>，
 * 无链诚实渲染不可点 div。格内恒左排（band align 只 govern 标题/引导语行）。
 */
export function ArticleListCardRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveFeatureCardsLook(c);
  const isEdit = mode === "edit";
  // One store hook for the whole grid; every item's page link shares it.
  const switchView = useEditorStore((s) => s.switchView);

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const titleFontSize = bandClamp(c.titleFontSize, 12, 96, 30);
  const leadFontSize = bandClamp(c.leadFontSize, 10, 40, 15);
  const items = parseArticleListItems(c.items);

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
              // Whole-card link: SAME four-key contract as card / feature-cards.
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
                    // 与 codegen 同一份卡片 CSS（值单源、载体随端）+ 格内恒左排
                    background: look.cardBackground,
                    border: look.cardBorder,
                    borderRadius: `${look.cardRadius}px`,
                    padding: `${look.cardPadding}px`,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    alignItems: "flex-start",
                    textAlign: "left",
                    textDecoration: "none",
                    color: "inherit",
                    cursor: clickable ? "pointer" : "default",
                    ...(isEdit && item.link && !clickable ? { pointerEvents: "none" } : {}),
                  }}
                >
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
                  {item.excerpt !== "" && (
                    <Box
                      component="span"
                      sx={{
                        fontSize: `${FEATURE_CARD_DESC_FONT_SIZE}px`,
                        lineHeight: 1.65,
                        color: FEATURE_CARD_DESC_COLOR,
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {item.excerpt}
                    </Box>
                  )}
                  {(item.tag !== "" || item.date !== "") && (
                    <Box
                      component="span"
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: `${ARTICLE_META_GAP}px`,
                        minWidth: 0,
                        fontSize: `${ARTICLE_META_FONT_SIZE}px`,
                        lineHeight: 1.5,
                        color: ARTICLE_META_COLOR,
                      }}
                    >
                      {item.tag !== "" && <span>{item.tag}</span>}
                      {item.date !== "" && <span>{item.date}</span>}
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
