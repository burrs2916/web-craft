/**
 * 悬浮按钮共用裁决（刀 L · r236 · 原子层 A1 首例 · 三处同构的单一事实源）。
 * float-button 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / backtopShared / checkListShared 先例；parity 由测试锁（float-button.test.ts）。
 *
 * 对标与判据（对账表 §3 A1 行 + §4 刀 L 裁决）：
 * - 官方词表 = antd FloatButton · MUI Fab · Semi FloatingPanel/Fab · Naive FloatingButton
 *   （四库有而我方无通用悬浮动作件；backtop 只回顶 = 行为件不是形态件）。
 * - **钮面外观复用 resolveLinkButtonLook 单源**（对账表「嵌钮外观可复用」成本判据的兑现）：
 *   background/color/border/hoverEffect/link/linkTarget/fontSize/fontWeight 全部取自
 *   link-button 裁决 —— 不立第二套钮面词表；渐变四键 = 与 link-button **同语境**
 *   （钮底渐变），非刀 C/F/G 判据点名的「第二语境」，携带合规。
 * - **面形三键 shape/size/borderRadius 逐字照 backtop 先例**（悬浮钮的尺在词表里已立过：
 *   size 32–80 默认 44、borderRadius 0–40、shape circle|square|rounded —— 枚举与夹取
 *   零漂移，锁测两头钉）；圆角裁决 circle⇒50% / square⇒0（「方形」字面本义直角；backtop
 *   的 size*0.12 公式写在既有件码内，复刻=第二把公式尺，禁）/ rounded⇒borderRadius 键。
 * - **阴影恒画、键不立**：无阴影的“悬浮钮”没有悬浮语义（形态本体不是装饰开关）；
 *   FLOAT_SHADOW 串 = backtop codegen 在码同值串（词表里唯一先例阴影尺，零新数值尺）。
 * - 缩放**复用 backtopScale**（backtopShared 单源第二使用方）：按钮收进组件框内，
 *   WYSIWYG 口径与 backtop 逐字同判据 —— 发布端**不出 fixed/sticky**（Affix 判据：
 *   sticky/scroll-follow 是文档流运行时行为，画布绝对定位与产物行为必撕裂；
 *   悬浮位置语义 = 画布框坐标本身，滚动跟随走 canvas_ops event_bind 修复通道，r228 口径）。
 * - text = 单内容槽原文直出（emoji/文字都走这里；**icon 键零立** = check-list「字形是
 *   文字组成部分」+ feature-cards「icon 即 text 录入」两先例合流：终态 SVG 字形采不到
 *   字符 ⇒ 键无上游生产者）；text 空 ⇒ 不出内文（钮壳随 size 仍在，人/LLM 后补文字）。
 * - 零携带（锁测判据）：scrollTarget、progressRing、ring 族、iconColor、hoverScale、
 *   bgColor 族、
 *   textColor（backtop 行为与配色词域，本件不抢）；sticky/fixed/position 键（上判据）；
 *   动画/@keyframes（非 marquee 件）；badge（pill-badge 地盘）；actions/SpeedDial 多钮组
 *   （运行时交互形态）；<script>（backtop 的行为 JS 是本件对照面 —— 本件零 JS，
 *   悬停走 linkButtonHoverCss 类规则，发布态纯 CSS）。
 */
import { resolveLinkButtonLook } from "./linkButtonShared";
import { bandClamp } from "./sectionBandShared";
import { backtopScale } from "./backtopShared";

/** 悬浮位置语义的裁决面：画布框坐标 = 唯一位置词（无 position 键，判据见头注） */
export const FLOAT_SHAPE_VALUES = ["circle", "square", "rounded"] as const;
export type FloatShape = (typeof FLOAT_SHAPE_VALUES)[number];

/** 钮面阴影：恒画（形态本体）；串 = backtop codegen 在码同值（词表唯一先例阴影尺） */
export const FLOAT_SHADOW = "0 4px 14px rgba(0,0,0,0.28)";

/** square 形态圆角 = 0（「方形」字面本义；不复刻 backtop 私有公式，判据见头注） */
export const FLOAT_SQUARE_RADIUS = 0;

export interface FloatButtonLook {
  /** circle|square|rounded（越界落回 circle，枚举闭合） */
  shape: FloatShape;
  /** 面径（32–80 默认 44 = backtop size 同尺同缺省） */
  size: number;
  /** CSS border-radius 值（circle⇒50% / square⇒0px / rounded⇒Npx 0–40 默认 16=卡族缺省同值） */
  radiusCss: string;
  /** 钮面背景（渐变优先，取 resolveLinkButtonLook） */
  background: string;
  /** 文字色（customColor 优先，其次风格预设，取 resolveLinkButtonLook） */
  color: string;
  /** CSS border 值（borderWidth=0 ⇒ none，取 resolveLinkButtonLook） */
  border: string;
  /** 字号/字重（link-button 同尺；fontWeight 键不暴露 ⇒ 恒取裁决缺省 600） */
  fontSize: number;
  fontWeight: number;
  /** 悬停效果（link-button 词表单源；类规则走 linkButtonHoverCss） */
  hoverEffect: "none" | "lift" | "glow" | "liftGlow";
  /** 链接契约（image 先例逐字同名 = 第七方旁证组） */
  link: string;
  linkTarget: "_self" | "_blank";
  /** 内容槽原文（trim；空 ⇒ 不出内文） */
  text: string;
}

/** 外观裁决唯一入口（渲染器/codegen 双端同函数） */
export function resolveFloatButtonLook(config: Record<string, unknown>): FloatButtonLook {
  const c = config ?? {};
  const base = resolveLinkButtonLook(c);

  const shapeRaw = String(c.shape ?? "circle");
  const shape = (FLOAT_SHAPE_VALUES as readonly string[]).includes(shapeRaw)
    ? (shapeRaw as FloatShape)
    : "circle";
  const size = bandClamp(c.size, 32, 80, 44);
  const radiusCss =
    shape === "circle"
      ? "50%"
      : shape === "square"
        ? `${FLOAT_SQUARE_RADIUS}px`
        : `${bandClamp(c.borderRadius, 0, 40, 16)}px`;

  return {
    shape,
    size,
    radiusCss,
    background: base.background,
    color: base.color,
    border: base.border,
    fontSize: base.fontSize,
    fontWeight: base.fontWeight,
    hoverEffect: base.hoverEffect,
    link: base.link,
    linkTarget: base.linkTarget,
    text: String(c.text ?? "").trim(),
  };
}

/** 框壳 CSS（codegen 直出；渲染器 sx 同值）：框内居中收进 = backtop WYSIWYG 口径同构 */
export function floatButtonShellCss(): string {
  return [
    "width:100%",
    "height:100%",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "box-sizing:border-box",
    "overflow:hidden",
    "position:relative",
  ].join(";");
}

/**
 * 钮面 CSS（codegen 直出；渲染器 sx 同值）：恒定居中（textAlign 键不立）、恒画阴影、
 * transform scale 收进框内（scaleFactor 由双端各自调 backtopScale 传入 —— 尺寸载体随端）。
 */
export function floatButtonFaceCss(look: FloatButtonLook, scaleFactor: number): string {
  return [
    `width:${look.size}px`,
    `height:${look.size}px`,
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "flex-shrink:0",
    "box-sizing:border-box",
    `border-radius:${look.radiusCss}`,
    `background:${look.background}`,
    `color:${look.color}`,
    `border:${look.border}`,
    `font-size:${look.fontSize}px`,
    `font-weight:${look.fontWeight}`,
    "line-height:1.2",
    "white-space:nowrap",
    "overflow:hidden",
    "text-decoration:none",
    `box-shadow:${FLOAT_SHADOW}`,
    "cursor:pointer",
    `transform:scale(${scaleFactor})`,
    "transform-origin:center",
    "user-select:none",
    "user-select:none",
  ].join(";");
}

/** 收进框内的缩放比（backtopScale 单源第二使用方；fullHeight=size —— 本件无 showText 叠高） */
export function floatButtonScale(
  boxWidth: number | undefined,
  boxHeight: number | undefined,
  size: number,
): number {
  return backtopScale(boxWidth, boxHeight, size, size);
}
