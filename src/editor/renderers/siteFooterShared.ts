/**
 * 页脚共用裁决（刀 E · r229 · 三处同构的单一事实源）。
 * site-footer 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / featureCardsShared 先例；
 * parity 由测试锁（site-footer.test.ts）。
 *
 * 契约口径：
 * - **列×行嵌套结构（2026-11-20 底层重构，用户拍板）**：页脚链接区 = `columns`
 *   `[{ title, icon, fontSize, fontWeight, color, links: [{ text, icon, fontSize, fontWeight,
 *   color, link, linkType, linkTarget, sourceUrl }] }]`。
 *   每列有列标题（title）+ 可选列图标（icon，列标题前小图标），列下挂各自的链接行，
 *   行带可选行图标（icon，链接文字前小图标）—— 编辑器行×列视图与渲染形态一一对应。
 *   旧版扁平 `links: [{ group, text, ... }]`（按 group 首现聚合）在读取时自动迁移
 *   （migrateFooterColumnsFromFlat）：列 = group 首现序聚合，列内序不变，产物逐字节等价。
 * - 每行携带 `link` + `linkTarget(_self|_blank)`（照 image / hero-band ctaItems /
 *   feature-cards items 先例），有链 ⇒ <a> 可点，无链 ⇒ 诚实 <span>/<div> 不造假 href。
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）。
 * - 顶分隔线 = `topBorderColor/topBorderWidth` 单字词表（cardBorderColor/cardBorderWidth
 *   先例同款模式；宽 0 ⇒ 不画）。
 * - 本件**不携渐变键 / 不携 hover 词表 / 不立 logo 媒体槽**（宁缺勿造）：
 *   ①渐变四键唯一语境 = 标题渐变字，页脚无标题渐变（锁有 /gradient/ 零命中判据）；
 *   ②BAND_CTA_HOVERS 是卡/钮上浮词表，文字链硬塞 = 误用；变色 hover 是新词汇 ⇒ 等真机撞；
 *   ③logo 槽会带第二套媒体路径解析（刀 B「hero 右图槽不入」同判据）；
 *   ④层级样式键已属性化（2026-11-21 用户拍板）：组件级 groupFontSize/groupFontWeight/groupColor
 *   定基调，列级/行级条目 fontSize/fontWeight/color 逐条覆盖（0/空 = 继承上级），缺省与历史产物逐字节等价。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────── 列×行结构解析（2026-11-20 底层重构） ─────────────────────

/** 全部链接行的总上限（跨列累计；列数另有 FOOTER_COLUMN_LIMIT） */
export const FOOTER_LINK_ITEM_LIMIT = 24;
/** 列数上限（页脚分栏常规 2~5 列，夹取防失控） */
export const FOOTER_COLUMN_LIMIT = 8;

export interface FooterLinkItem {
  /** 链接文字（空 ⇒ 整行丢弃 —— 幽灵链接 = 假可点，诚实防线） */
  text: string;
  /** 行图标（链接文字前小图标；"" = 不显示 —— 编辑器 icon-picker 值，material:/custom-/emoji 全形态） */
  icon: string;
  link: string;
  /**
   * 行字号（2026-11-21 行级样式属性；可选，0/缺省 = 继承组件默认 13px）。
   * 行 = 分类下子项，视觉应弱于列头 —— 用户可逐行覆盖。
   */
  fontSize?: number;
  /**
   * 行字重（2026-11-21 行级样式属性；可选，0/缺省 = 继承默认 400 常规）。
   * 100–900 标准 CSS 字重；行通常不比列头粗。
   */
  fontWeight?: number;
  /**
   * 行图标尺寸（2026-11-21 行级样式属性；可选，0/缺省 = 继承组件级 iconSize 默认 16）。
   * 12–48px；随文字字号微调时用。
   */
  iconSize?: number;
  /** 行颜色（可选；""/缺省 = 继承主题令牌 muted） */
  color?: string;
  /**
   * 链接类型（2026-11-19 视图收口）：与 cardLink.ts 四键契约同词汇；
   * "page" = 站内切视图（发布端 resolveCardLink 解析真实视图文件）；
   * 缺省/非法值归一 "url"。
   */
  linkType: "page" | "url" | "anchor";
  linkTarget: "_self" | "_blank";
  /** 反推溯源：目标视图未生成时发布端回退源站 URL */
  sourceUrl: string;
}

export interface FooterColumn {
  /** 列标题（"" = 无题列，渲染时不画列头） */
  title: string;
  /** 列图标（列标题前小图标；"" = 不显示） */
  icon: string;
  /**
   * 列标题字号（2026-11-21 列级样式属性；可选，0/缺省 = 继承组件级 groupFontSize）。
   * 列 = 分类、行 = 分类下子项 —— 列头可逐列放大/变色与行区分。
   */
  fontSize?: number;
  /**
   * 列标题字重（2026-11-21 列级样式属性；可选，0/缺省 = 继承组件级 groupFontWeight）。
   * 100–900 标准 CSS 字重；列头默认比行粗（700）以拉开层级。
   */
  fontWeight?: number;
  /**
   * 列图标尺寸（2026-11-21 列级样式属性；可选，0/缺省 = 继承组件级 iconSize 默认 16）。
   * 12–48px。
   */
  iconSize?: number;
  /** 列标题颜色（可选；""/缺省 = 继承组件级 groupColor → 主题令牌 body） */
  color?: string;
  /** 该列下的链接行（列内按数组序渲染） */
  links: FooterLinkItem[];
}

/** 数组 | JSON 串双形态同解（parseBandCtaItems 先例）；解析不出 ⇒ null（调用方走迁移/空） */
function tryParseArray(input: unknown): unknown[] | null {
  if (Array.isArray(input)) return input;
  if (typeof input === "string" && input.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

/** 行/列字号夹取：8–40；0/非数值 = 继承（0 哨兵），不猜 */
function parseStyleFontSize(input: unknown): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(40, Math.max(8, Math.trunc(n)));
}

/** 行/列字重夹取：100–900 标准 CSS 字重；0/非数值 = 继承（0 哨兵），不猜 */
function parseStyleFontWeight(input: unknown): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(900, Math.max(100, Math.trunc(n)));
}

/** 行/列图标尺寸夹取：12–48；0/非数值 = 继承（0 哨兵），不猜 */
function parseStyleIconSize(input: unknown): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(48, Math.max(12, Math.trunc(n)));
}

/**
 * 行条目解析：诚实口径 —— text 为空的行 ⇒ 丢弃；越界 linkTarget ⇒ _self（闭合枚举，不猜）。
 * 历史扁平条目里的 group 键在这里忽略（列语义由 FooterColumn.title 承载）。
 */
function parseRowItem(item: Record<string, unknown>): FooterLinkItem | null {
  const text = String(item.text ?? "").trim();
  if (text === "") return null;
  const linkTypeRaw = String(item.linkType ?? "url");
  return {
    text,
    icon: String(item.icon ?? "").trim(),
    link: String(item.link ?? "").trim(),
    fontSize: parseStyleFontSize(item.fontSize),
    fontWeight: parseStyleFontWeight(item.fontWeight),
    iconSize: parseStyleIconSize(item.iconSize),
    color: String(item.color ?? "").trim(),
    linkType: (["page", "url", "anchor"] as readonly string[]).includes(linkTypeRaw)
      ? (linkTypeRaw as "page" | "url" | "anchor")
      : "url",
    linkTarget: String(item.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
    sourceUrl: String(item.sourceUrl ?? "").trim(),
  };
}

/**
 * columns 解析：数组 | JSON 串双形态同解。诚实口径：解析不出 ⇒ []（宁可不画链接区，
 * 不造假条目）；title 超出列上限的列 ⇒ 截断；行按 FOOTER_LINK_ITEM_LIMIT 全局截断。
 */
export function parseFooterColumns(input: unknown): FooterColumn[] {
  const arr = tryParseArray(input);
  if (!arr) return [];
  const cols: FooterColumn[] = [];
  let rowCount = 0;
  for (const raw of arr) {
    if (cols.length >= FOOTER_COLUMN_LIMIT) break;
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const title = String(item.title ?? "").trim();
    const rows: FooterLinkItem[] = [];
    for (const rawRow of tryParseArray(item.links) ?? []) {
      if (rowCount >= FOOTER_LINK_ITEM_LIMIT) break;
      if (!rawRow || typeof rawRow !== "object") continue;
      const row = parseRowItem(rawRow as Record<string, unknown>);
      if (row) {
        rows.push(row);
        rowCount++;
      }
    }
    cols.push({
      title,
      icon: String(item.icon ?? "").trim(),
      fontSize: parseStyleFontSize(item.fontSize),
      fontWeight: parseStyleFontWeight(item.fontWeight),
      iconSize: parseStyleIconSize(item.iconSize),
      color: String(item.color ?? "").trim(),
      links: rows,
    });
  }
  return cols;
}

/** 旧扁平条目（FooterLinkItem + group 列名）—— 仅迁移读侧使用 */
type LegacyFlatRow = FooterLinkItem & { group?: string };

/**
 * 旧扁平形态迁移：`links: [{ group, text, link, ... }]` 按 group **首现顺序**聚合成列
 * （空 group = 无题列）。列内序 = 原条目序；迁移是纯读侧行为，产物与旧渲染逐字节等价。
 */
export function migrateFooterColumnsFromFlat(items: LegacyFlatRow[]): FooterColumn[] {
  const cols: FooterColumn[] = [];
  const byGroup = new Map<string, FooterColumn>();
  for (const item of items) {
    const groupName = String(item.group ?? "");
    let col = byGroup.get(groupName);
    if (!col) {
      col = { title: groupName, icon: "", links: [] };
      byGroup.set(groupName, col);
      cols.push(col);
    }
    col.links.push(item);
  }
  return cols.slice(0, FOOTER_COLUMN_LIMIT);
}

/**
 * 从 config 读出列结构（兼容闭环的唯一入口）：
 * `columns`（新形态）优先；缺省时从旧 `links`（扁平 group）迁移 —— 历史场景零操作升级。
 */
export function parseFooterColumnsFromConfig(config: Record<string, unknown> | undefined): FooterColumn[] {
  const c = config ?? {};
  const direct = tryParseArray(c.columns);
  if (direct) return parseFooterColumns(direct);
  const flat = tryParseArray(c.links);
  if (flat) {
    const legacyRows: LegacyFlatRow[] = [];
    for (const raw of flat) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const row = parseRowItem(item);
      if (row) legacyRows.push({ ...row, group: String(item.group ?? "").trim() });
    }
    return migrateFooterColumnsFromFlat(legacyRows);
  }
  return [];
}

/** 列×行 → 展平的行序（peekLinkIndex 的索引真源；列间按列序、列内按行序） */
export function flattenFooterRows(columns: FooterColumn[]): FooterLinkItem[] {
  return columns.flatMap((col) => col.links);
}

// ───────────────────────── 外观裁决（band 复用 + 顶分隔线） ─────────────────────────

export interface SiteFooterLook {
  /** 色带/限宽/对齐/padding 裁决 = resolveBandLook 原样复用（bgKind 只有 none|color，
   *  页脚 schema 不暴露 radius/divider ⇒ 恒 0/"" ，不参与出码） */
  band: BandLook;
  /** 顶分隔线 CSS 值（border-top 用）；"" = 不画 */
  topBorder: string;
}

export function resolveSiteFooterLook(config: Record<string, unknown>): SiteFooterLook {
  const c = config ?? {};
  const band = resolveBandLook(c);
  const width = bandClamp(c.topBorderWidth, 0, 8, 1);
  const colorRaw = String(c.topBorderColor ?? "").trim();
  return {
    band,
    topBorder:
      width > 0
        ? `${width}px solid ${colorRaw || "var(--wc-border, rgba(255,255,255,0.14))"}`
        : "",
  };
}

/**
 * 列头（分类标题）样式裁决（2026-11-21 属性化）：列 = 分类、行 = 分类下子项，
 * 视觉层级用户可调 —— 字号 groupFontSize（10–32，缺省 13 与历史产物逐字节等价）、
 * 字重 groupFontWeight（100–900，缺省 700 与历史硬编码值逐字节等价）、
 * 颜色 groupColor（留空随主题令牌 FOOTER_GROUP_COLOR）。
 */
export interface FooterGroupStyle {
  fontSize: number;
  weight: number;
  color: string;
}

export function resolveFooterGroupStyle(config: Record<string, unknown> | undefined): FooterGroupStyle {
  const c = config ?? {};
  return {
    fontSize: bandClamp(c.groupFontSize, 10, 32, FOOTER_GROUP_FONT_SIZE),
    weight: bandClamp(c.groupFontWeight, 100, 900, FOOTER_GROUP_FONT_WEIGHT),
    color: String(c.groupColor ?? "").trim() || FOOTER_GROUP_COLOR,
  };
}

/**
 * 列头样式（继承链：列级 fontSize/fontWeight/color → 组件级 groupStyle → 主题令牌）。
 * 列级 fontSize 为 0（继承哨兵）⇒ 用组件级；字重 0/颜色空串同理。
 */
export function resolveFooterColHeadStyle(
  col: FooterColumn,
  groupStyle: FooterGroupStyle,
): FooterGroupStyle {
  return {
    fontSize: col.fontSize && col.fontSize > 0 ? col.fontSize : groupStyle.fontSize,
    weight: col.fontWeight && col.fontWeight > 0 ? col.fontWeight : groupStyle.weight,
    color: col.color || groupStyle.color,
  };
}

/** 行样式（继承链：行级 fontSize/fontWeight/color → 组件默认 13px / 400 / muted 令牌）。 */
export function resolveFooterRowStyle(
  item: FooterLinkItem,
  defaults: { fontSize: number; weight: number; color: string },
): { fontSize: number; weight: number; color: string } {
  return {
    fontSize: item.fontSize && item.fontSize > 0 ? item.fontSize : defaults.fontSize,
    weight: item.fontWeight && item.fontWeight > 0 ? item.fontWeight : defaults.weight,
    color: item.color || defaults.color,
  };
}

/** 列网格轨道：列数已知但响应折行优先（参考站 768 断点惯例；常量单源，本刀不立列宽键） */
export const FOOTER_COL_MIN_WIDTH = 180;
export const FOOTER_COL_GAP = 24;
export const FOOTER_COL_TRACK_CSS = `repeat(auto-fit,minmax(${FOOTER_COL_MIN_WIDTH}px,1fr))`;

/**
 * 列网格轨道裁决（2026-11-21 属性化）：columnMode=auto 历史形态（响应折行，字节等价线）；
 * fixed 固定列数 columnCount（1–8）—— 定价三列类惯例（feature-cards columnMode 同词汇）。
 */
export function footerColTrackCss(config: Record<string, unknown> | undefined): string {
  const mode = String(config?.columnMode ?? "auto").trim();
  if (mode !== "fixed") return FOOTER_COL_TRACK_CSS;
  const n = bandClamp(config?.columnCount, 1, 8, 3);
  return `repeat(${n},minmax(0,1fr))`;
}

/** 列间距裁决（4–96，缺省 24 = 历史硬编码字节等价线） */
export function resolveFooterColGap(config: Record<string, unknown> | undefined): number {
  return bandClamp(config?.columnGap, 4, 96, FOOTER_COL_GAP);
}

/** 列内链接行距裁决（2–48，缺省 8 = 历史硬编码字节等价线） */
export function resolveFooterLinkGap(config: Record<string, unknown> | undefined): number {
  return bandClamp(config?.linkGap, 2, 48, FOOTER_LINK_GAP);
}

/**
 * 外壳（占满组件盒 + 色带底 + 顶分隔线；values 全取 resolveSiteFooterLook）。
 * 锚底语义：shell 绝对定位贴组件盒底部 —— hover/on-scroll 收起（max-height 44）时
 * 窄条贴页面底、展开向上生长；内容锚底（align-items:flex-end）收起时露版权行。
 * always 下 shell 充满组件盒，视觉与旧实现等价。
 */
export function siteFooterShellCss(look: SiteFooterLook): string {
  return [
    "position:absolute",
    "bottom:0",
    "left:0",
    "width:100%",
    "height:100%",
    "box-sizing:border-box",
    "overflow:hidden",
    `background:${look.band.background}`,
    look.topBorder ? `border-top:${look.topBorder}` : "",
    "display:flex",
    "align-items:flex-end",
  ]
    .filter(Boolean)
    .join(";");
}

// ───────────────────────── 文字常量（单源；逐条颜色/字号键不立，撞了再开） ─────────────────────────

export const FOOTER_BRAND_FONT_SIZE = 17;
/** 品牌行字重缺省 = 800（历史硬编码值，缺省出码逐字节等价线） */
export const FOOTER_BRAND_FONT_WEIGHT = 800;
export const FOOTER_GROUP_FONT_SIZE = 13;
/** 列头字重缺省 = 700（历史硬编码值，缺省出码逐字节等价线） */
export const FOOTER_GROUP_FONT_WEIGHT = 700;
export const FOOTER_LINK_FONT_SIZE = 13;
/** 链接行字重缺省 = 400（浏览器默认；行 css 缺省不出 font-weight，字节等价线） */
export const FOOTER_ROW_FONT_WEIGHT = 400;
export const FOOTER_COPYRIGHT_FONT_SIZE = 12;
/** 列内链接行距（纵排小间隙） */
export const FOOTER_LINK_GAP = 8;
/** 行/列图标尺寸与图文间距（列头图标与行图标同尺，页脚小图标惯例） */
export const FOOTER_ICON_SIZE = 16;
export const FOOTER_ICON_GAP = 4;
/** 版权行与上方内容的默认间距（与内容容器统一 gap 14 同值 = 历史产物字节等价线） */
export const FOOTER_COPYRIGHT_GAP_DEFAULT = 14;

/**
 * 版权行间距（2026-11-21 用户拍板属性化）：版权行常驻页脚底部，与上方最后一行链接
 * 之间留可调距离（用户口中的「bottom 距离」），不挨在一起。高度计算模型 = 取条目
 * 最多的列定高（grid stretch 等高已实现）+ 本间距 + 版权行 —— 高度自适应链路
 * （ResizeObserver）自动跟随。
 */
export function resolveFooterCopyrightGap(config: Record<string, unknown> | undefined): number {
  const n = Number(config?.copyrightGap);
  if (!Number.isFinite(n) || n < 0) return FOOTER_COPYRIGHT_GAP_DEFAULT;
  return Math.min(120, Math.trunc(n));
}

/**
 * 版权行与上方内容的实际 margin-top：内容容器已有统一 gap 14，补差值即可 ——
 * 缺省 14 ⇒ margin-top 0 ⇒ 历史产物字节等价；调大 ⇒ 总间距 = copyrightGap。
 */
export function footerCopyrightMarginTop(gap: number): number {
  return Math.max(0, gap - FOOTER_COPYRIGHT_GAP_DEFAULT);
}

/**
 * 图标尺寸组件级裁决（2026-11-21 属性化）：12–48，缺省 16 = 历史硬编码值（字节等价线）。
 * 列级/行级条目 iconSize（0 = 继承哨兵）覆盖本值。
 */
export function resolveFooterIconSize(config: Record<string, unknown> | undefined): number {
  return bandClamp(config?.iconSize, 12, 48, FOOTER_ICON_SIZE);
}

/** 品牌行样式裁决（2026-11-21 属性化）：字号 12–40、字重 100–900、颜色空串随主题令牌；缺省与历史产物逐字节等价。 */
export interface FooterBrandStyle {
  fontSize: number;
  weight: number;
  color: string;
}

export function resolveFooterBrandStyle(config: Record<string, unknown> | undefined): FooterBrandStyle {
  const c = config ?? {};
  return {
    fontSize: bandClamp(c.brandFontSize, 12, 40, FOOTER_BRAND_FONT_SIZE),
    weight: bandClamp(c.brandFontWeight, 100, 900, FOOTER_BRAND_FONT_WEIGHT),
    color: String(c.brandColor ?? "").trim() || FOOTER_BRAND_COLOR,
  };
}

/** 版权行样式裁决（2026-11-21 属性化）：字号 10–24、颜色空串随主题令牌；收起窄条文字同源消费；缺省字节等价。 */
export interface FooterCopyrightStyle {
  fontSize: number;
  color: string;
}

export function resolveFooterCopyrightStyle(config: Record<string, unknown> | undefined): FooterCopyrightStyle {
  const c = config ?? {};
  return {
    fontSize: bandClamp(c.copyrightFontSize, 10, 24, FOOTER_COPYRIGHT_FONT_SIZE),
    color: String(c.copyrightColor ?? "").trim() || FOOTER_COPYRIGHT_COLOR,
  };
}

/** 主题令牌回落色（行/列缺省色走 resolveFooterRowStyle/resolveFooterColHeadStyle 继承链） */
export const FOOTER_BRAND_COLOR = BAND_TOKEN_COLORS.title;
export const FOOTER_GROUP_COLOR = BAND_TOKEN_COLORS.body;
export const FOOTER_LINK_COLOR = BAND_TOKEN_COLORS.muted;
export const FOOTER_COPYRIGHT_COLOR = BAND_TOKEN_COLORS.muted;

// ───────────────────────── 贴底 + 展示方式裁决（三端同尺，2026-11-17） ─────────────────────────

/**
 * 页脚展示方式。三处（画布渲染器 / codegen / 引导）共用此闭合枚举，脏值一律回 always。
 * - always   常驻：始终完整显示在页面底部
 * - hover    悬浮弹出：默认收成一条窄条，鼠标移入页脚区展开完整内容（纯 CSS :hover）
 * - on-scroll 滚动到底显示：页面未滚到底时收起，滚到底自动展开（codegen 注入滚动监听）
 */
export type FooterReveal = "always" | "hover" | "on-scroll";

export const FOOTER_REVEAL_VALUES: readonly FooterReveal[] = ["always", "hover", "on-scroll"];

/** 从 config 解出展示方式；未知/脏值回 always（闭合枚举，不猜）。 */
export function resolveFooterReveal(config: Record<string, unknown> | undefined): FooterReveal {
  const raw = String(config?.reveal ?? config?.positionMode ?? "").trim();
  return FOOTER_REVEAL_VALUES.includes(raw as FooterReveal) ? (raw as FooterReveal) : "always";
}

/**
 * 单一事实源：判定一个组件是否为「贴底页脚」。
 *
 * 为什么集中在这里：贴底必须编辑区/发布/预览三端同尺——
 *  - 编辑区包装用 bottom:0（相对画布内容盒），不写 transform.y；
 *  - 发布端包装用 bottom:0（相对 .page），不写 top；
 *  - 内容底计算（computeContentBottom / scrollHeight）排除贴底件，避免「页脚撑高页面、页面又决定页脚位置」的循环依赖。
 * 上一轮只在 codegen 端改 top→bottom（anchorBottom）造成三端错位，就是没走这个同源裁决。
 */
export function isStickyFooter(component: { type?: string }): boolean {
  return component.type === "site-footer";
}

/** hover 收起态露出的窄条高度（px）；三端共用常量，改一处即可。 */
export const FOOTER_HOVER_PEEK = 44;

// ───────────────────── 收起窄条内容裁决（公用属性 · 无侵入 · 2026-11-17） ─────────────────────

/**
 * 收起窄条（hover/on-scroll 失焦时保留的那一行）显示什么 —— 公用属性，不是写死版权行：
 * - copyright  显示版权行文字（默认，与旧版收起行为兼容）
 * - link       显示链接条目中的指定一条（peekLinkIndex 按 links 有效条目序，0 基）
 * - none       空白窄条（纯色带，不显示任何文字）
 */
export type FooterPeekMode = "copyright" | "link" | "none";

export const FOOTER_PEEK_MODE_VALUES: readonly FooterPeekMode[] = ["copyright", "link", "none"];

/** 收起窄条文字对齐 —— 公用属性：左/中/右动态调，不写死居中。 */
export type FooterPeekAlign = "left" | "center" | "right";

export const FOOTER_PEEK_ALIGN_VALUES: readonly FooterPeekAlign[] = ["left", "center", "right"];

/** 收起窄条选中的内容（text 空 = 空白窄条；link 非空 = <a> 可点）。 */
export interface FooterPeekContent {
  mode: FooterPeekMode;
  align: FooterPeekAlign;
  text: string;
  link: string;
  linkType: "page" | "url" | "anchor";
  linkTarget: "_self" | "_blank";
  sourceUrl: string;
}

/**
 * 从 config 解出收起窄条内容；闭合枚举脏值回默认（mode→copyright、align→center）。
 * 回退链（诚实不猜）：link 模式索引越界 / 该条 text 空 ⇒ 回退版权行文字；
 * 版权行也空 ⇒ 空白窄条（绝不禁用窄条本身）。
 */
export function resolveFooterPeek(config: Record<string, unknown> | undefined): FooterPeekContent {
  const c = config ?? {};
  const raw = String(c.peekMode ?? "").trim();
  const mode: FooterPeekMode = FOOTER_PEEK_MODE_VALUES.includes(raw as FooterPeekMode)
    ? (raw as FooterPeekMode)
    : "copyright";
  const alignRaw = String(c.peekAlign ?? "").trim();
  const align: FooterPeekAlign = FOOTER_PEEK_ALIGN_VALUES.includes(alignRaw as FooterPeekAlign)
    ? (alignRaw as FooterPeekAlign)
    : "center";
  const copyright = String(c.copyright ?? "").trim();
  if (mode === "none") return { mode, align, text: "", link: "", linkType: "url", linkTarget: "_self", sourceUrl: "" };
  if (mode === "link") {
    // 行序真源 = columns 展平（列间按列序、列内按行序）；旧扁平 links 迁移后序不变
    const items = flattenFooterRows(parseFooterColumnsFromConfig(c));
    const idxRaw = Number(c.peekLinkIndex ?? 0);
    const idx = Number.isFinite(idxRaw) ? Math.trunc(idxRaw) : 0;
    const item = idx >= 0 && idx < items.length ? items[idx] : undefined;
    if (item && item.text !== "") {
      return { mode, align, text: item.text, link: item.link, linkType: item.linkType, linkTarget: item.linkTarget, sourceUrl: item.sourceUrl };
    }
    // 越界/空文字条目 ⇒ 回退版权行（copyright 空 = 空白窄条）
    return { mode, align, text: copyright, link: "", linkType: "url", linkTarget: "_self", sourceUrl: "" };
  }
  return { mode: "copyright", align, text: copyright, link: "", linkType: "url", linkTarget: "_self", sourceUrl: "" };
}

/** peek 对齐 → flex justify-content 映射（peek 层水平位置，公用裁决）。 */
export function footerPeekJustify(align: FooterPeekAlign): string {
  return align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";
}

/**
 * 收起窄条层（peek 层）样式对象 —— 编辑区渲染器与 codegen 的同源裁决值。
 * 贴 shell 底部、高度 = FOOTER_HOVER_PEEK，垂直居中 + 水平对齐随 peekAlign（公用属性）。
 * 背景取色带同色（不透明盖住下层 inner，收起态只露 peek 内容）。
 * 编辑区自 2026-11-20 起消费同一份对象（sx 直用）；codegen 串由 footerPeekLayerCss 派生。
 */
export function footerPeekLayerStyle(
  look: SiteFooterLook,
  align: FooterPeekAlign,
): Record<string, string> {
  return {
    position: "absolute",
    left: "0",
    right: "0",
    bottom: "0",
    height: `${FOOTER_HOVER_PEEK}px`,
    display: "flex",
    alignItems: "center",
    justifyContent: footerPeekJustify(align),
    background: look.band.background,
  };
}

/**
 * 收起窄条层 CSS 串（codegen 用）—— 由 footerPeekLayerStyle 同源派生（camelCase → kebab）。
 * 键序即对象字面量序，与历史产物逐字节一致。
 */
export function footerPeekLayerCss(look: SiteFooterLook, align: FooterPeekAlign): string {
  return Object.entries(footerPeekLayerStyle(look, align))
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${v}`)
    .join(";");
}
