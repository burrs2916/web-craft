/**
 * 特性清单共用裁决（刀 K · r235 · 三处同构的单一事实源）。
 * check-list 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / statBandShared / logoMarqueeShared /
 * testimonialWallShared / galleryGridShared 先例；parity 由测试锁（check-list.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）；
 *   标题/引导语槽键与 section-band / stat-band / logo-marquee / testimonial-wall /
 *   gallery-grid 同名（title/titleFontSize/lead/leadFontSize/titleColor/leadColor，
 *   字号夹取同 12–96 / 10–40）。⇒ 顶层 schema 键集与 testimonial-wall 逐字同名等值
 *   （锁测判据 = 谁偷加版式键当场红；band 族第九次复用）。
 * - items 每项**单文字槽 `{ text }`**（词表最薄条目，对账表 §4「list 变体 = 成本最低档」的兑现）：
 *   ① `text` = 条目原文（trim 后；发布态 pre-wrap 随原文换行）；空 ⇒ 整条诚实丢弃
 *      （幽灵行防线 = 幽灵证言/幽灵卡/幽灵链/幽灵图格同款 —— 空文本的 li 是假行）；
 *   ② **前置字形是 text 的组成部分**：参考站实测 `.feature-list` 的 DOM 终态 =
 *      `<li>✓ 智能终端</li>`（✓ 在文本节点内，biosphere-static prerendered 实证）
 *      ⇒ 原文直出零保真损失。**本件不立 icon/mark/done 键**：独立字形键与「glyph 在
 *      文本里」的真形必撞双字形（✓✓），而目标站字形为 SVG 时文本终态采不到字符 ⇒
 *      键无上游生产者（stat countUp / testimonial 星级同款判据）；done/checked =
 *      form-checkbox 的输入化词表，特性清单是展示文字不是表单状态，禁造第二套。
 *      真机撞到「SVG 字形清单」形态 ⇒ 连 icon 词表一起裁。
 * - **链接零携带**（本件 items 无 link/linkTarget）：特性清单条目不是入口语义 ——
 *   参考站 li 不包 `<a>`（DOM 终态实证）；立 link 契约 = 造无生产者词（testimonial/
 *   stat-band 零携带判据的又一兑现面，与 feature-cards/gallery「包链是终态稳定事实」
 *   相反两面）。入口由 section-band/feature-cards 位承接。
 * - 渐变零携带（刀 C/F/G/H/J 同判据：标题不做渐变字，携带 = 造第二语境）；
 *   hover 零携带（零链 ⇒ 零可点 ⇒ 零 hover，且禁第二套 box-shadow）；动画/datetime/
 *   星级零携带；**列宽/列数/格距/行面键零携带**（设计单 r220 的 columns/divider 字段
 *   本刀按裁决不立：轨道走常量单源（同 FOOTER/STAT/TESTIMONIAL/GALLERY 裁决），
 *   行间分隔不立 = band.divider 是底部分隔线语境，行分隔线是第二套 divider 词表；
 *   参考站 li 实为色块面板而非分隔线形态 ⇒ 行面走 testimonial 卡面同款「不铺底 +
 *   var(--wc-border) 描边」令牌串，撞了再开）。
 * - 行内恒左排 = 长文阅读方向（band align 只 govern 标题/引导语行；stat 格恒中 /
 *   footer 列恒左 / testimonial 卡恒左 / check 行恒左 = 族件恒定排向裁决的延续）。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────────── 条目解析（items 双形态先例） ─────────────────────────

export const CHECK_ITEM_LIMIT = 12;

export interface CheckListItem {
  /** 条目原文（含前置字形字符，若目标站终态有）；空 ⇒ 整条丢弃（幽灵行防线） */
  text: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（parseTestimonialWallItems / parseGalleryGridItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画清单，不造假条目）；text 为空的条目 ⇒ 丢弃；
 * text 取 trim 后原文（纯空白 = 无该行，不占假位；前导/内部字形字符不动 = 原文一部分）。
 */
export function parseCheckListItems(input: unknown): CheckListItem[] {
  let arr: unknown[] | null = null;
  if (Array.isArray(input)) {
    arr = input;
  } else if (typeof input === "string" && input.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = null;
    }
  }
  if (!arr) return [];
  const out: CheckListItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const text = String(item.text ?? "").trim();
    if (text === "") continue;
    out.push({ text });
  }
  return out;
}

// ───────────────────────── 外观裁决（band 族复用，零第二把尺） ─────────────────────────

export interface CheckListLook {
  /** 色带/限宽/对齐/padding = resolveBandLook 原样复用（本件 schema 不暴露
   *  radius/divider ⇒ 恒 0/""，不参与出码；同 stat-band/testimonial-wall 口径） */
  band: BandLook;
  /** 标题字号（与 band 族同尺 12–96，默认 30） */
  titleFontSize: number;
  /** 引导语字号（同尺 10–40，默认 15） */
  leadFontSize: number;
}

export function resolveCheckListLook(config: Record<string, unknown>): CheckListLook {
  const c = config ?? {};
  return {
    band: resolveBandLook(c),
    titleFontSize: bandClamp(c.titleFontSize, 12, 96, 30),
    leadFontSize: bandClamp(c.leadFontSize, 10, 40, 15),
  };
}

// ───────────────────────── 轨道/行面常量与 CSS（单源；行/列键不立，撞了再开） ─────────────────────────

/** 条目轨道：响应折行优先（常量单源，本刀不立列宽/列数键，照 STAT/TESTIMONIAL/GALLERY
 *  同款裁决；260/20 = feature-cards cardMinWidth/gap 缺省同值 = 内容网格惯例尺，零新数值尺；
 *  参考站 640 限宽容器里 auto-fit 自然落 2 列 = 文档流 2 列形态的响应式等价） */
export const CHECK_COL_MIN_WIDTH = 260;
export const CHECK_COL_GAP = 20;
export const CHECK_COL_TRACK_CSS = `repeat(auto-fit,minmax(${CHECK_COL_MIN_WIDTH}px,1fr))`;

/** ul 复位 + 轨道 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端）。
 *  list-style:none/padding:0/margin:0 = 语义列表去默认皮（参考站同款复位） */
export function checkUlCss(): string {
  return [
    "width:100%",
    "list-style:none",
    "margin:0",
    "padding:0",
    "display:grid",
    `grid-template-columns:${CHECK_COL_TRACK_CSS}`,
    `gap:${CHECK_COL_GAP}px`,
  ].join(";");
}

/** 行面 = 不铺底 + 中性描边（testimonial 卡面同款裁决与同款令牌串：目标站行面色来自
 *  accent color-mix 的派生色，我们无第二色板 ⇒ 描边在任何色带上读得清，零新颜色词汇） */
export const CHECK_ROW_BORDER = "1px solid var(--wc-border, rgba(255,255,255,0.14))";
/** 行面圆角/内距 = testimonial 卡面缺省同值（16/20，零新数值尺；键不立） */
export const CHECK_ROW_RADIUS = 16;
export const CHECK_ROW_PADDING = 20;

/** 行文字 = 正文刻度（15/body 令牌/1.7 行高/pre-wrap = testimonial 引文同尺同色，零新数值） */
export const CHECK_ROW_FONT_SIZE = 15;
export const CHECK_ROW_LINE_HEIGHT = 1.7;
export const CHECK_ROW_COLOR = BAND_TOKEN_COLORS.body;

/** 行 CSS（codegen 直出；渲染器同值走 sx）：格内恒左排（族件恒定排向裁决） */
export function checkRowCss(): string {
  return [
    "box-sizing:border-box",
    "min-width:0",
    "text-align:left",
    `border:${CHECK_ROW_BORDER}`,
    `border-radius:${CHECK_ROW_RADIUS}px`,
    `padding:${CHECK_ROW_PADDING}px`,
    `font-size:${CHECK_ROW_FONT_SIZE}px`,
    `line-height:${CHECK_ROW_LINE_HEIGHT}`,
    `color:${CHECK_ROW_COLOR}`,
    "white-space:pre-wrap",
    "word-break:break-word",
  ].join(";");
}
