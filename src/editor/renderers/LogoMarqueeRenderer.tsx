import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import {
  resolveLogoMarqueeLook,
  parseLogoMarqueeItems,
  logoMarqueeStyleCss,
  logoMarqueeAnimationValue,
  LOGO_MARQUEE_VIEWPORT_CLASS,
  LOGO_MARQUEE_TRACK_CLASS,
  LOGO_MARQUEE_TEXT_FONT_SIZE,
  LOGO_MARQUEE_TEXT_FONT_WEIGHT,
  LOGO_MARQUEE_TEXT_COLOR,
  type LogoMarqueeItem,
  type LogoMarqueeLook,
} from "./logoMarqueeShared";
import { bandTextColor } from "./sectionBandShared";

/** 一格 = logo 图（有 source）或品牌名 wordmark（source 空）；有链出 <a>（画布禁导航照
 *  feature-cards 口径：component 落 div + pointerEvents:none，预览态才真可点） */
function MarqueeCell({
  item,
  look,
  isEdit,
  hiddenFromA11y,
}: {
  item: LogoMarqueeItem;
  look: LogoMarqueeLook;
  isEdit: boolean;
  hiddenFromA11y?: boolean;
}) {
  const clickable = !isEdit && item.link !== "";
  return (
    <Box
      component={clickable ? "a" : "span"}
      {...(clickable
        ? {
            href: item.link,
            target: item.linkTarget,
            rel: item.linkTarget === "_blank" ? "noopener noreferrer" : undefined,
          }
        : {})}
      {...(hiddenFromA11y
        ? { "aria-hidden": true, ...(item.link ? { tabIndex: -1 } : {}) }
        : {})}
      sx={{
        // 与 codegen 同一份格 CSS（值单源随 look：logoMarqueeCellCss 同值走 sx）
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        marginRight: `${look.gap}px`,
        textDecoration: "none",
        color: "inherit",
        cursor: clickable ? "pointer" : "default",
        ...(isEdit && item.link ? { pointerEvents: "none" } : {}),
      }}
    >
      {item.source !== "" ? (
        <Box
          component="img"
          src={item.source}
          alt={item.name}
          sx={{
            height: `${look.logoHeight}px`,
            width: "auto",
            display: "block",
          }}
        />
      ) : (
        <Box
          component="span"
          sx={{
            fontSize: `${LOGO_MARQUEE_TEXT_FONT_SIZE}px`,
            fontWeight: LOGO_MARQUEE_TEXT_FONT_WEIGHT,
            lineHeight: 1.4,
            whiteSpace: "nowrap",
            color: LOGO_MARQUEE_TEXT_COLOR,
          }}
        >
          {item.name}
        </Box>
      )}
    </Box>
  );
}

/**
 * 品牌跑马灯渲染器（刀 G · 与 codegen/components/logoMarquee.ts 共用 logoMarqueeShared 裁决）。
 * 外观值全部来自 resolveLogoMarqueeLook（版式复用 resolveBandLook）—— 渲染/codegen 单一事实源。
 * 动画 = 本件终态组成部分（词表首枚动画件）：@keyframes 与悬停暂停类规则走
 * logoMarqueeStyleCss() 单源 <style>（SpinRenderer/SkeletonRenderer 先例），两端同一份样式文本。
 * 无缝循环 = track 渲染两份拷贝 + -50% 位移；第二份 aria-hidden（与 codegen 同口径）。
 */
export function LogoMarqueeRenderer({ config, mode }: ComponentRendererProps) {
  const c = config ?? {};
  const look = resolveLogoMarqueeLook(c);
  const band = look.band;
  const isEdit = mode === "edit";

  const title = String(c.title ?? "");
  const lead = String(c.lead ?? "");
  const items = parseLogoMarqueeItems(c.items);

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
      {items.length > 0 && <style>{logoMarqueeStyleCss(look)}</style>}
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
            className={LOGO_MARQUEE_VIEWPORT_CLASS}
            sx={{ width: "100%", overflow: "hidden" }}
          >
            <Box
              className={LOGO_MARQUEE_TRACK_CLASS}
              sx={{
                display: "flex",
                alignItems: "center",
                width: "max-content",
                // animation 值单源（logoMarqueeAnimationValue）：keyframes 名/时长/方向零第二处
                animation: logoMarqueeAnimationValue(look),
              }}
            >
              {items.map((item, i) => (
                <MarqueeCell key={`${item.name || item.source}-${i}`} item={item} look={look} isEdit={isEdit} />
              ))}
              {items.map((item, i) => (
                <MarqueeCell
                  key={`dup-${item.name || item.source}-${i}`}
                  item={item}
                  look={look}
                  isEdit={isEdit}
                  hiddenFromA11y
                />
              ))}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}
