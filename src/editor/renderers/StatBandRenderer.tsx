import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveStatBandLook,
  parseStatBandItems,
  STAT_COL_TRACK_CSS,
  STAT_COL_GAP,
  STAT_VALUE_FONT_SIZE,
  STAT_LABEL_FONT_SIZE,
  STAT_CELL_GAP,
  STAT_VALUE_COLOR,
  STAT_LABEL_COLOR,
} from "./statBandShared";
import { bandTextColor } from "./sectionBandShared";

/**
 * 数据统计带渲染器（刀 F · 与 codegen/components/statBand.ts 共用 statBandShared 裁决）。
 * 外观值全部来自 resolveStatBandLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 本件**无可点语义**（链接契约零携带，见 shared 头注裁决）⇒ 不需要画布禁导航那套分支；
 * 空数字条目在解析层已丢（幽灵统计防线）。数字格内容恒居中，标题/引导语行随 align。
 */
export function StatBandRenderer({ config }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveStatBandLook(c);
  const band = look.band;

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseStatBandItems(c.items);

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
              gridTemplateColumns: STAT_COL_TRACK_CSS,
              gap: `${STAT_COL_GAP}px`,
              alignItems: "stretch",
            }}
          >
            {items.map((item, i) => {
              // 格/数字/标签三组外观值与 codegen 同源（shared 常量 + statCellCss 同值）
              return (
                <Box
                  key={`${item.value}-${i}`}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: `${STAT_CELL_GAP}px`,
                    minWidth: 0,
                  }}
                >
                  <Box
                    component="div"
                    sx={{
                      margin: 0,
                      fontSize: `${STAT_VALUE_FONT_SIZE}px`,
                      fontWeight: 800,
                      lineHeight: 1.15,
                      color: STAT_VALUE_COLOR,
                      wordBreak: "break-word",
                    }}
                  >
                    {item.value}
                  </Box>
                  {item.label !== "" && (
                    <Box
                      component="div"
                      sx={{
                        margin: 0,
                        fontSize: `${STAT_LABEL_FONT_SIZE}px`,
                        lineHeight: 1.6,
                        color: STAT_LABEL_COLOR,
                      }}
                    >
                      {item.label}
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
