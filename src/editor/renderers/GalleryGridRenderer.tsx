import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveGalleryGridLook,
  parseGalleryGridItems,
  GALLERY_COL_TRACK_CSS,
  GALLERY_COL_GAP,
  GALLERY_CELL_INNER_GAP,
  GALLERY_IMG_ASPECT_RATIO,
  GALLERY_IMG_RADIUS,
  GALLERY_CAPTION_FONT_SIZE,
  GALLERY_CAPTION_COLOR,
} from "./galleryGridShared";
import { bandTextColor } from "./sectionBandShared";

/**
 * 图片画廊网格渲染器（刀 J · 与 codegen/components/galleryGrid.ts 共用 galleryGridShared 裁决）。
 * 外观值全部来自 resolveGalleryGridLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 画布禁导航点击照 article-list-card 口径：编辑态有链也不响应点击（pointerEvents:none）；
 * 预览态有链才出 <a>，无链诚实渲染不可点 div。双空条目在解析层已丢（幽灵图格防线）；
 * source 空但有 caption 的格只画图注行（终态有什么画什么，logo-marquee wordmark 同判据）。
 * 值单源、载体随端：sx 逐条与 galleryCellCss/galleryFigureCss/galleryImgCss 同值。
 */
export function GalleryGridRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveGalleryGridLook(c);
  const band = look.band;
  const isEdit = mode === "edit";

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseGalleryGridItems(c.items);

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
              gridTemplateColumns: GALLERY_COL_TRACK_CSS,
              gap: `${GALLERY_COL_GAP}px`,
              alignItems: "stretch",
            }}
          >
            {items.map((item, i) => {
              const clickable = !isEdit && item.link !== "";
              const figure = (
                <>
                  {item.source !== "" && (
                    <Box
                      component="img"
                      src={item.source}
                      alt={item.caption}
                      sx={{
                        width: "100%",
                        height: "auto",
                        aspectRatio: GALLERY_IMG_ASPECT_RATIO,
                        objectFit: "cover",
                        display: "block",
                        borderRadius: `${GALLERY_IMG_RADIUS}px`,
                      }}
                    />
                  )}
                  {item.caption !== "" && (
                    <Box
                      component="figcaption"
                      sx={{
                        fontSize: `${GALLERY_CAPTION_FONT_SIZE}px`,
                        lineHeight: 1.5,
                        color: GALLERY_CAPTION_COLOR,
                      }}
                    >
                      {item.caption}
                    </Box>
                  )}
                </>
              );
              return (
                <Box
                  key={`${item.source || item.caption}-${i}`}
                  component={clickable ? "a" : "div"}
                  {...(clickable
                    ? {
                        href: item.link,
                        target: item.linkTarget,
                        rel: item.linkTarget === "_blank" ? "noopener noreferrer" : undefined,
                      }
                    : {})}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: `${GALLERY_CELL_INNER_GAP}px`,
                    minWidth: 0,
                    textDecoration: "none",
                    color: "inherit",
                    cursor: clickable ? "pointer" : "default",
                    ...(isEdit && item.link ? { pointerEvents: "none" } : {}),
                  }}
                >
                  {item.caption !== "" ? (
                    <Box
                      component="figure"
                      sx={{
                        margin: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: `${GALLERY_CELL_INNER_GAP}px`,
                        minWidth: 0,
                      }}
                    >
                      {figure}
                    </Box>
                  ) : (
                    figure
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
