import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveCheckListLook,
  parseCheckListItems,
  CHECK_COL_TRACK_CSS,
  CHECK_COL_GAP,
  CHECK_ROW_BORDER,
  CHECK_ROW_RADIUS,
  CHECK_ROW_PADDING,
  CHECK_ROW_FONT_SIZE,
  CHECK_ROW_LINE_HEIGHT,
  CHECK_ROW_COLOR,
} from "./checkListShared";
import { bandTextColor } from "./sectionBandShared";

/**
 * 特性清单渲染器（刀 K · 与 codegen/components/checkList.ts 共用 checkListShared 裁决）。
 * 外观值全部来自 resolveCheckListLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 本件**无可点语义**（链接契约零携带，见 shared 头注裁决）⇒ 不需要画布禁导航那套分支，非省略
 * （与 testimonial 零链件同判据，与携链件 gallery-grid 相反相）；
 * 空 text 条目在解析层已丢（幽灵行防线）。条目行恒左排（长文阅读方向），标题/引导语行随 align。
 * 值单源、载体随端：sx 逐条与 checkUlCss/checkRowCss 同值。
 */
export function CheckListRenderer({ config }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveCheckListLook(c);
  const band = look.band;

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseCheckListItems(c.items);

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
            component="ul"
            sx={{
              width: "100%",
              listStyle: "none",
              m: 0,
              p: 0,
              display: "grid",
              gridTemplateColumns: CHECK_COL_TRACK_CSS,
              gap: `${CHECK_COL_GAP}px`,
            }}
          >
            {items.map((item, i) => (
              <Box
                key={`${item.text.slice(0, 12)}-${i}`}
                component="li"
                sx={{
                  boxSizing: "border-box",
                  minWidth: 0,
                  textAlign: "left",
                  border: CHECK_ROW_BORDER,
                  borderRadius: `${CHECK_ROW_RADIUS}px`,
                  padding: `${CHECK_ROW_PADDING}px`,
                  fontSize: `${CHECK_ROW_FONT_SIZE}px`,
                  lineHeight: CHECK_ROW_LINE_HEIGHT,
                  color: CHECK_ROW_COLOR,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {item.text}
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}
