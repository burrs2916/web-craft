/**
 * 链接按钮的共享裁决（刀 107 · 三处同构的单一事实源）。
 * 渲染器（画布/预览）与 codegen（发布）都必须从这里取外观，禁止各自再算一套
 * —— 同 tagShared 的先例；parity 由测试锁（link-button.test.ts）。
 */

export interface LinkButtonLook {
  /** CSS background 值（渐变优先，其次 customBg，最后风格预设） */
  background: string;
  color: string;
  /** CSS border 值 */
  border: string;
  radius: number;
  paddingX: number;
  paddingY: number;
  fontSize: number;
  fontWeight: number;
  hoverEffect: "none" | "lift" | "glow" | "liftGlow";
  /** 悬停换底色（CSS background 值）；空 = 不换，历史产物零漂移 */
  hoverBg: string;
  /** 悬停描边色；空 = 不换 */
  hoverBorderColor: string;
  /** 悬停文字色；空 = 不换 */
  hoverColor: string;
  align: string;
  link: string;
  /** 链接类型：与导航栏同词汇。url=外链/原样；page=站内视图切换；anchor=锚点滚动 */
  linkType: "url" | "page" | "anchor";
  linkTarget: "_self" | "_blank";
}

const VARIANT_PRESET: Record<string, { bg: string; color: string; outlined: boolean }> = {
  primary: { bg: "#3b82ff", color: "#ffffff", outlined: false },
  secondary: { bg: "rgba(59,130,255,0.14)", color: "#7eb0ff", outlined: false },
  outline: { bg: "transparent", color: "#e5e7eb", outlined: true },
  ghost: { bg: "transparent", color: "#e5e7eb", outlined: false },
};

export function resolveLinkButtonLook(config: Record<string, unknown>): LinkButtonLook {
  const c = config ?? {};
  const variant = String(c.variant ?? "primary");
  const preset = VARIANT_PRESET[variant] ?? VARIANT_PRESET.primary;

  const gradientEnabled = c.gradientEnabled === true;
  const gFrom = String(c.gradientFrom ?? "#fbbf24");
  const gTo = String(c.gradientTo ?? "#ef9f27");
  const gDir = String(c.gradientDirection ?? "135deg");
  const customBg = String(c.customBg ?? "").trim();
  const background = gradientEnabled
    ? `linear-gradient(${gDir}, ${gFrom}, ${gTo})`
    : customBg || preset.bg;

  const color = String(c.customColor ?? "").trim() || preset.color;

  // 边框单一词表：borderColor + borderWidth（渲染/codegen 共用，不留第二套键名）
  const borderColor = String(c.borderColor ?? "").trim() || "rgba(255,255,255,0.28)";
  const borderWidth = Number(c.borderWidth ?? (preset.outlined ? 1 : 0));
  const border = borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : "none";

  const hover = String(c.hoverEffect ?? "liftGlow");
  const hoverEffect = (["none", "lift", "glow", "liftGlow"].includes(hover) ? hover : "liftGlow") as LinkButtonLook["hoverEffect"];
  // 悬停换色：三个独立可空键，留空 = 不换（历史按钮产物逐字不变）。
  // 换色与 hoverEffect 正交：hoverEffect="none" + hoverBgColor 即「仅换底色、无位移无辉光」。
  const hoverBg = String(c.hoverBgColor ?? "").trim();
  const hoverBorderColor = String(c.hoverBorderColor ?? "").trim();
  const hoverColor = String(c.hoverTextColor ?? "").trim();
  const alignRaw = String(c.textAlign ?? "center");
  const align = alignRaw === "left" ? "flex-start" : alignRaw === "right" ? "flex-end" : alignRaw;

  return {
    background,
    color,
    border,
    radius: Number(c.radius ?? 12),
    paddingX: Number(c.paddingX ?? 28),
    paddingY: Number(c.paddingY ?? 14),
    fontSize: Number(c.fontSize ?? 16),
    fontWeight: Number(c.fontWeight ?? 600),
    hoverEffect,
    hoverBg,
    hoverBorderColor,
    hoverColor,
    align,
    link: String(c.link ?? "").trim(),
    linkType: (["url", "page", "anchor"].includes(String(c.linkType ?? "url")) ? String(c.linkType) : "url") as LinkButtonLook["linkType"],
    linkTarget: String(c.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
  };
}

/** 悬停换色入参（可选，向后兼容：老调用只传 effect 字符串） */
export interface HoverColors {
  hoverBg?: string;
  hoverBorderColor?: string;
  hoverColor?: string;
}

/**
 * 悬停 CSS（发布态类规则；状态属性走类不写 inline —— media.ts hoverZoomCss 同口径）。
 *
 * `colors` 可选：只给 effect 时行为与历史逐字一致；link-button 传入三个换色键后，
 * :hover 额外带 background / border-color / color。6 个复用组件（feature-cards /
 * article-list-card / hero-band / float-button 等）不传 colors，产物零漂移。
 * 换色与 effect 正交：effect="none" + hoverBgColor = 仅换底色、无位移无辉光。
 */
export function linkButtonHoverCss(
  uid: string,
  effect: LinkButtonLook["hoverEffect"],
  colors?: HoverColors,
): string {
  const bg = String(colors?.hoverBg ?? "").trim();
  const border = String(colors?.hoverBorderColor ?? "").trim();
  const text = String(colors?.hoverColor ?? "").trim();
  const colorDecls = [
    bg ? `background:${bg};` : "",
    border ? `border-color:${border};` : "",
    text ? `color:${text};` : "",
  ].join("");

  const lift = effect === "lift" || effect === "liftGlow" ? "transform:translateY(-2px);" : "";
  const glow = effect === "glow" || effect === "liftGlow" ? "box-shadow:0 8px 24px rgba(0,0,0,0.35);" : "";
  if (!lift && !glow && !colorDecls) return "";
  // 无换色时 transition 逐字保持历史（transform + box-shadow）；有换色才追加色彩过渡。
  const baseTransition = "transform .25s ease, box-shadow .25s ease";
  const transition = colorDecls
    ? `${baseTransition}, background .25s ease, border-color .25s ease, color .25s ease`
    : baseTransition;
  return `.${uid}{transition:${transition}}.${uid}:hover{${lift}${glow}${colorDecls}}`;
}
