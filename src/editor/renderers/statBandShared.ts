/**
 * 数据统计带共用裁决（刀 F · r230 · 三处同构的单一事实源）。
 * stat-band 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / featureCardsShared / siteFooterShared 先例；
 * parity 由测试锁（stat-band.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）；
 *   标题/引导语槽键与 section-band / feature-cards 同名（title/titleFontSize/
 *   lead/leadFontSize/titleColor/leadColor，字号夹取同 12–96 / 10–40 两把尺）。
 * - items 形态 = metric 的轻量阵列版：每项 `{ value, label }`。**value 原文直出**
 *   （营销站数字自带单位量级，如 "99.9%" / "10W+" / "$5M" —— 不做数值解析、
 *   不拆 unit/prefix/suffix 再二级拼接，那会造出第二把装配尺）；
 *   value 为空 ⇒ 整条丢弃（幽灵统计 = 假数字，幽灵链接/幽灵卡同款防线）。
 * - 本件**链接零携带 / 渐变零携带 / hover 零携带 / countUp 零携带**（宁缺勿造）：
 *   ①统计数字不是入口语义，反推采集的 DOM 终态里没有"数字带链接"的稳定事实 ⇒
 *   立 link 契约 = 造没有生产者的词；入口场景由 section-band/feature-cards 承位；
 *   ②渐变四键唯一语境 = 标题渐变字（text/hero-band/section-band 先例），本件
 *   标题不做渐变字（刀 C 同判据，锁有 /gradient/i 零命中判据）；
 *   ③BAND_CTA_HOVERS 是卡/钮上浮词表，数字无悬停语义；
 *   ④countUp 数字滚动 = 运行时动画（pageScripts 注入面）：反推采集器给的是 DOM
 *   终态 ⇒ 该键永远没有上游生产者；静态原文即终态外观零损失。人工点名要动效 /
 *   真机撞出证据再开键（对账表 r230 裁决回写）。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────────── 条目解析（ctaItems/items 双形态先例） ─────────────────────────

export const STAT_ITEM_LIMIT = 8;

export interface StatBandItem {
  /** 数字原文（空 ⇒ 整条丢弃 —— 幽灵统计 = 假数字，诚实防线） */
  value: string;
  /** 标签（空 ⇒ 不渲染标签行，数字行仍在） */
  label: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（parseBandCtaItems / parseFeatureCardItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画数字带，不造假条目）；value 为空的条目 ⇒ 丢弃；
 * label 取 trim 后原文（纯空白 = 无标签行，不占假位）。
 */
export function parseStatBandItems(input: unknown): StatBandItem[] {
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
  const out: StatBandItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const value = String(item.value ?? "").trim();
    if (value === "") continue;
    out.push({ value, label: String(item.label ?? "").trim() });
  }
  return out;
}

// ───────────────────────── 外观裁决（band 族复用，零第二把尺） ─────────────────────────

export interface StatBandLook {
  /** 色带/限宽/对齐/padding = resolveBandLook 原样复用（本件 schema 不暴露
   *  radius/divider ⇒ 恒 0/""，不参与出码；同 site-footer 口径） */
  band: BandLook;
  /** 标题字号（与 section-band/feature-cards 同尺 12–96，默认 30） */
  titleFontSize: number;
  /** 引导语字号（同尺 10–40，默认 15） */
  leadFontSize: number;
}

export function resolveStatBandLook(config: Record<string, unknown>): StatBandLook {
  const c = config ?? {};
  return {
    band: resolveBandLook(c),
    titleFontSize: bandClamp(c.titleFontSize, 12, 96, 30),
    leadFontSize: bandClamp(c.leadFontSize, 10, 40, 15),
  };
}

/** 数字格轨道：响应折行优先（列数已知但窄屏折行 > 挤压；常量单源，本刀不立列宽/列数键，
 *  照 FOOTER_COL_TRACK_CSS 同款裁决 —— 撞了再开键） */
export const STAT_COL_MIN_WIDTH = 160;
export const STAT_COL_GAP = 24;
export const STAT_COL_TRACK_CSS = `repeat(auto-fit,minmax(${STAT_COL_MIN_WIDTH}px,1fr))`;

// ───────────────────────── 格内文字常量（单源；逐格颜色/字号键不立，撞了再开） ─────────────────────────

export const STAT_VALUE_FONT_SIZE = 34;
export const STAT_LABEL_FONT_SIZE = 13;
/** 数字与标签两行的纵排间隙 */
export const STAT_CELL_GAP = 6;

/** 数字/标签色 = 主题令牌回落（数字取亮色令牌；不做逐格颜色键，宁缺勿造） */
export const STAT_VALUE_COLOR = BAND_TOKEN_COLORS.title;
export const STAT_LABEL_COLOR = BAND_TOKEN_COLORS.muted;

/**
 * 数字格 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端）。
 * 格内容恒居中 = 营销站数字带惯例；band align 只 govern 标题/引导语行
 * （同 site-footer"链接列恒左排"的方向盘裁决：族件各立一条恒定排向，不随对齐键摆动）。
 */
export function statCellCss(): string {
  return [
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    `gap:${STAT_CELL_GAP}px`,
    "min-width:0",
  ].join(";");
}
