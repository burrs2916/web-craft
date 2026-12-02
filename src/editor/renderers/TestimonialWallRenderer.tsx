import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveTestimonialWallLook,
  parseTestimonialWallItems,
  TESTIMONIAL_COL_TRACK_CSS,
  TESTIMONIAL_COL_GAP,
  TESTIMONIAL_CARD_PADDING,
  TESTIMONIAL_CARD_RADIUS,
  TESTIMONIAL_CARD_INNER_GAP,
  TESTIMONIAL_CARD_BORDER,
  TESTIMONIAL_QUOTE_FONT_SIZE,
  TESTIMONIAL_QUOTE_COLOR,
  TESTIMONIAL_NAME_FONT_SIZE,
  TESTIMONIAL_NAME_FONT_WEIGHT,
  TESTIMONIAL_NAME_COLOR,
  TESTIMONIAL_ROLE_FONT_SIZE,
  TESTIMONIAL_ROLE_COLOR,
  TESTIMONIAL_NAME_ROLE_GAP,
  TESTIMONIAL_AVATAR_SIZE,
  TESTIMONIAL_AUTHOR_GAP,
} from "./testimonialWallShared";
import { bandTextColor } from "./sectionBandShared";

/**
 * 证言墙渲染器（刀 H · 与 codegen/components/testimonialWall.ts 共用 testimonialWallShared 裁决）。
 * 外观值全部来自 resolveTestimonialWallLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 本件**无可点语义**（链接契约零携带，见 shared 头注裁决）⇒ 不需要画布禁导航那套分支，非省略；
 * 空引文条目在解析层已丢（幽灵证言防线）。卡内恒左排（长文阅读方向），标题/引导语行随 align。
 */
export function TestimonialWallRenderer({ config }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveTestimonialWallLook(c);
  const band = look.band;

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseTestimonialWallItems(c.items);

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        background: band.background,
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
              fontSize: `${look.titleFontSize}px`,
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
              fontSize: `${look.leadFontSize}px`,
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
              gridTemplateColumns: TESTIMONIAL_COL_TRACK_CSS,
              gap: `${TESTIMONIAL_COL_GAP}px`,
              alignItems: "stretch",
            }}
          >
            {items.map((item, i) => {
              // 卡/引文/署名三组外观值与 codegen 同源（shared 常量 + testimonialCardCss 等同值）
              const hasAuthor = item.name !== "" || item.role !== "" || item.source !== "";
              return (
                <Box
                  key={`${item.name || item.text.slice(0, 12)}-${i}`}
                  sx={{
                    border: TESTIMONIAL_CARD_BORDER,
                    borderRadius: `${TESTIMONIAL_CARD_RADIUS}px`,
                    padding: `${TESTIMONIAL_CARD_PADDING}px`,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    gap: `${TESTIMONIAL_CARD_INNER_GAP}px`,
                    alignItems: "flex-start",
                    textAlign: "left",
                    minWidth: 0,
                  }}
                >
                  <Box
                    component="blockquote"
                    sx={{
                      margin: 0,
                      fontSize: `${TESTIMONIAL_QUOTE_FONT_SIZE}px`,
                      lineHeight: 1.7,
                      color: TESTIMONIAL_QUOTE_COLOR,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                      width: "100%",
                    }}
                  >
                    {item.text}
                  </Box>
                  {hasAuthor && (
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: `${TESTIMONIAL_AUTHOR_GAP}px`,
                        minWidth: 0,
                        maxWidth: "100%",
                      }}
                    >
                      {item.source !== "" && (
                        <Box
                          component="img"
                          src={item.source}
                          alt={item.name}
                          sx={{
                            width: `${TESTIMONIAL_AVATAR_SIZE}px`,
                            height: `${TESTIMONIAL_AVATAR_SIZE}px`,
                            borderRadius: "50%",
                            objectFit: "cover",
                            display: "block",
                            flexShrink: 0,
                          }}
                        />
                      )}
                      {(item.name !== "" || item.role !== "") && (
                        <Box
                          sx={{
                            display: "flex",
                            flexDirection: "column",
                            gap: `${TESTIMONIAL_NAME_ROLE_GAP}px`,
                            minWidth: 0,
                          }}
                        >
                          {item.name !== "" && (
                            <Box
                              component="span"
                              sx={{
                                margin: 0,
                                fontSize: `${TESTIMONIAL_NAME_FONT_SIZE}px`,
                                fontWeight: TESTIMONIAL_NAME_FONT_WEIGHT,
                                lineHeight: 1.4,
                                color: TESTIMONIAL_NAME_COLOR,
                              }}
                            >
                              {item.name}
                            </Box>
                          )}
                          {item.role !== "" && (
                            <Box
                              component="span"
                              sx={{
                                margin: 0,
                                fontSize: `${TESTIMONIAL_ROLE_FONT_SIZE}px`,
                                lineHeight: 1.5,
                                color: TESTIMONIAL_ROLE_COLOR,
                              }}
                            >
                              {item.role}
                            </Box>
                          )}
                        </Box>
                      )}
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
