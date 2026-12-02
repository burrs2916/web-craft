/**
 * 规则版 Mapper（M3-B 本体，路线 B：语义组件优先）
 *
 * ## 职责
 * 把 `site.ir.json` 的区块树**确定性地**翻译成 `MappingProposal[]`（Stage 3 提案契约）。
 * 提案不是结果：全部要过 `validateProposal.ts` 闸门（type ∈ 注册表、键 ∈ configSchema、
 * 越界降级）才能被 `materialize.ts` 落画布。画布永不直接消费未经校验的提案 —— 与本文件
 * 是否是 AI 生成无关（规则版与 LLM 版走同一契约、同一闸门，见 siteIr.ts 第三节定案）。
 *
 * ## 为什么先做规则版而不是直接上 LLM
 * 1. 规则版给出**可回归的下限**：LLM 接进来后，任何一次回答都不该比规则版差，
 *    差异可量化（report 里两套提案并排对比）；
 * 2. 真机采集样本还没跑过（M1.5 需用户在场），规则表是先在假样本上能全量测的部分；
 * 3. 结构归并铁律（≥3 同构兄弟 → items 数组）在这里有唯一正确的承接位：
 *    一个归并组 = 一个自带 items 的组件（list/accordion/steps/carousel/table），
 *    改文案/增删项 = 改数组元素，这就是"可运维"的表达。
 *
 * ## 铁律
 * - 纯函数、确定性：同一份 IR 重放逐字段相同（可重放 = LEDGER 续跑的前提）；
 * - 入参只读，绝不回写 IR；
 * - 不 import 编辑器/注册表：组件规格由消费方注入（validateProposal 的
 *   `ComponentSpecSource`），本文件只保证"规则表里出现的 type 与 config 键
 *   在真实注册表全部存在"——由测试锁死，不靠运行时兜底；
 * - 拿不准就降级 container + unresolved，不硬猜（unknown 是唯一兜底）。
 */

import type { BlockRole, IrBlock, IrContent, IrListItem, IrPage, IrStyleSummary, MappingProposal, SiteIR } from "../siteIr";
import { SITE_IR_VERSION } from "../siteIr";
import { parseColor, toHex } from "../theme/deriveTheme";

// ───────────────────────── 常量表 ─────────────────────────

/** 置信度档位（规则版没有模型置信度，用固定档位表达"规则的可靠程度"） */
const CONF = {
  /** 内容件一对一（text/image/video/form） */
  content: 0.85,
  /** 语义归并组 → items 组件（faq/steps/gallery/list…） */
  itemsGroup: 0.7,
  /** 导航（menuItems JSON 串按形状拼，链接语义有损 → 略低于内容件） */
  nav: 0.75,
  /** 容器壳（下钻后由子件承担语义） */
  shell: 0.55,
  /** unknown 兜底 */
  unknown: 0.3,
} as const;

/** 标题层级 → 字号档（采集缺 fontSize 时的兜底；数值对齐常见营销站字阶） */
const HEADING_FONT_SIZE: Record<number, number> = { 1: 40, 2: 32, 3: 26, 4: 21, 5: 18, 6: 16 };

/** 透明色判定（统一走 parseColor，兼容 rgba() 与 WebKit 的 color(srgb … / 0)） */
function isTransparentish(color: string | undefined): boolean {
  if (!color) return true;
  const c = color.trim().toLowerCase().replace(/\s+/g, " ");
  if (c === "transparent" || c === "" || c === "none") return true;
  const rgb = parseColor(c);
  // 不可解析的写法不当透明（宁可保留，不误杀可见底色）
  return rgb ? rgb.a < 0.02 : false;
}

/**
 * 颜色规范化：不透明值归 hex（属性栏 color 字段用 hex），半透明值原样透传（不丢 alpha）。
 * 与 navMenuColor 同口径，抽出来供激活态颜色等场景复用。
 */
function normalizeColorValue(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const v = raw.trim();
  if (isTransparentish(v)) return undefined;
  const rgb = parseColor(v);
  if (!rgb) return undefined;
  // WebKit 的 color(srgb …) 必须归一成 rgba()：codegen 的 applyOpacity 与编辑区
  // 颜色控件只认 rgb/rgba/hex，原样透传会让 backgroundOpacity 滑杆失效。
  if (/^color\(/i.test(v)) {
    const a = Math.round(rgb.a * 1000) / 1000;
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a})`;
  }
  if (rgb.a < 0.99) return v;
  return toHex(rgb);
}

// ───────────────────────── 内容抽取小工具 ─────────────────────────

function textsOf(content: IrContent[]): string[] {
  return content
    .filter((c): c is Extract<IrContent, { kind: "text" }> => c.kind === "text")
    .map((c) => c.text.trim())
    .filter(Boolean);
}

function firstText(content: IrContent[]): string {
  return textsOf(content)[0] ?? "";
}

function firstImageSrc(content: IrContent[]): string | undefined {
  const img = content.find((c) => c.kind === "image");
  return img && img.kind === "image" ? img.src : undefined;
}

function collectLinks(content: IrContent[]): Extract<IrContent, { kind: "link" }>[] {
  return content.filter((c): c is Extract<IrContent, { kind: "link" }> => c.kind === "link");
}

/**
 * 导航链接载体：一条链接 + 它**自己**的样式 + 它所在元素的标签名。
 *
 * 为什么必须有它：导航菜单项经常被结构归并成 items 组（≥3 个同构 <a> 兄弟），
 * 归并后块上只剩**首项**的样式（mergeRun 取 `...first`），组内"唯一带 ::after
 * 渐变下划线的激活项"的样式会连同装饰信号一起消失 —— 这正是"导航没有滑块"的根因。
 * 载体把"链接"与"它的样式"重新绑在一起，遍历顺序与原 collectLinksDeep **严格一致**
 * （block.content → children → items.content → items.blocks），
 * 因此载体下标可直接对齐 menu 数组下标。
 */
interface NavLinkCarrier {
  link: Extract<IrContent, { kind: "link" }>;
  /** 该链接所在元素的 computed style 摘要（伪元素信号与文字色都在这里） */
  style?: IrStyleSummary;
  /** 该链接所在元素的标签名（只有 <a> 参与菜单配色众数统计） */
  tag: string;
}

/** 递归收集子树里的链接及其样式载体（顺序 = 菜单数组顺序，不可改） */
function navLinkCarriers(block: IrBlock, out: NavLinkCarrier[] = []): NavLinkCarrier[] {
  for (const l of collectLinks(block.content)) out.push({ link: l, style: block.style, tag: block.tag });
  for (const child of block.children) navLinkCarriers(child, out);
  for (const item of block.items ?? []) {
    // 归并项：样式取 item.style（各项自带），标签沿用所在块（归并要求同构 → 标签相同）
    for (const l of collectLinks(item.content)) out.push({ link: l, style: item.style, tag: block.tag });
    for (const b of item.blocks ?? []) navLinkCarriers(b, out);
  }
  return out;
}

/** 取子树第一段文本（含后代），用于标题类字段 */
function deepFirstText(block: IrBlock): string {
  const own = firstText(block.content);
  if (own) return own;
  for (const child of block.children) {
    const t = deepFirstText(child);
    if (t) return t;
  }
  return "";
}

/** item → { title, body }：第一项文本作标题，其余文本拼成正文 */
function splitItem(item: IrListItem): { title: string; body: string } {
  const parts = textsOf(item.content);
  const residual = (item.blocks ?? []).map(deepFirstText).filter(Boolean);
  const all = [...parts, ...residual].filter(Boolean);
  return { title: all[0] ?? "", body: all.slice(1).join(" · ") };
}

/** 单区块字号：采集值优先，标题层级兜底 */
function fontSizeOf(block: IrBlock, headingLevel: number | undefined): number | undefined {
  const measured = block.style?.fontSize;
  if (typeof measured === "number" && measured > 0) return Math.round(measured);
  if (headingLevel) return HEADING_FONT_SIZE[headingLevel];
  return undefined;
}

// ───────────────────────── 提案构造 ─────────────────────────

function proposal(
  block: IrBlock,
  componentType: string,
  config: Record<string, unknown>,
  confidence: number,
  unresolved: string[] = [],
): MappingProposal {
  return {
    blockId: block.id,
    componentType,
    config,
    confidence,
    reason: `rule:${block.role}→${componentType}`,
    unresolved,
  };
}

/**
 * 采集端拿到的 computed backgroundColor 自带 alpha（如 rgba(255,255,255,0.05)）。
 *
 * ⚠️ 组件的 backgroundOpacity 滑杆在 codegen 里是**替换** alpha 的（applyOpacity 把
 * 颜色自带的 alpha 换成滑杆值），滑杆默认 100 → alpha 1 → 半透明底被拉成实色
 * （"白底翻车"就是这么来的：源站 5% 白底，产物纯白块）。
 * 所以实测 alpha 必须一并写进 backgroundOpacity，"滑杆 = 实测透明度"才成立。
 */
function backgroundAlpha(bg: string): number | undefined {
  const rgb = parseColor(bg);
  if (!rgb) return undefined;
  return rgb.a;
}

/**
 * 容器壳 config。
 * padding 归零是刻意的：子件坐标是"相对源 rect"的实测值，容器默认 padding=16
 * 会让整块内容偏移；诚实性上这比"落完坐标再被 padding 推歪"更好维护。
 */
function shellConfig(block: IrBlock): Record<string, unknown> {
  const cfg: Record<string, unknown> = { paddingX: 0, paddingY: 0 };
  const bg = block.style?.backgroundColor;
  if (bg && !isTransparentish(bg)) {
    cfg.backgroundEnabled = true;
    cfg.backgroundColor = bg;
    const alpha = backgroundAlpha(bg);
    if (alpha !== undefined && alpha < 0.99) {
      cfg.backgroundOpacity = Math.max(1, Math.round(alpha * 100));
    }
  } else {
    // 源站没有底色 → 明确关掉背景：不吃组件默认的半透明白（会被 opacity 拉成实色）
    cfg.backgroundEnabled = false;
  }
  // 圆角：容器 codegen 直接把该值当 CSS px 写（与 form-select / image 的 ×10 面板口径不同）。
  // 真机实证 hero badge 是 borderRadiusPx=32 的胶囊，此前吃组件出厂 8px 变成直角方块。
  const radius = block.style?.borderRadiusPx;
  if (typeof radius === "number" && radius >= 0) cfg.borderRadius = Math.round(radius);
  // 描边：源站有 1px 琥珀描边就如实承接并开启，没有就显式关掉（出厂色 #3a3a5c 不得漏出）。
  const bw = block.style?.borderTopWidthPx;
  if (typeof bw === "number" && bw > 0) {
    cfg.borderEnabled = true;
    cfg.borderWidth = bw;
    const bc = colorValue(block.style?.borderColor);
    if (bc) cfg.borderColor = bc;
  } else {
    cfg.borderEnabled = false;
  }
  return cfg;
}

// ───────────────────────── items 归并组的承接位 ─────────────────────────

/** items → list 组件的 items 数组（feature-grid / pricing / list 的公共退化档） */
function itemsToSimpleList(items: IrListItem[]): Record<string, unknown>[] {
  return items.map((it) => {
    const { title, body } = splitItem(it);
    return { text: title, subtext: body, icon: "", avatarUrl: "", badge: "" };
  });
}

/**
 * 项内文本深挖（含 content 与 blocks 残余子树，保持文档序）。
 * 卡片项的文本常落在 blocks 里（value-icon/h3/p 是不可归并的叶子子树），
 * 只读 content 会出现"content 空 → 提不出标题"的假阴性。
 */
function itemDeepTextEntries(item: IrListItem): { text: string; heading?: number }[] {
  const out: { text: string; heading?: number }[] = [];
  const pushText = (c: IrContent) => {
    if (c.kind === "text") {
      const t = c.text.trim();
      if (t) out.push({ text: t, heading: c.headingLevel });
    }
  };
  for (const c of item.content) pushText(c);
  const walk = (b: IrBlock) => {
    for (const c of b.content) pushText(c);
    for (const k of b.children) walk(k);
  };
  for (const b of item.blocks ?? []) walk(b);
  return out;
}

/** 项内深挖首个链接（整卡 link 语义：卡片底部按钮区的 <a> 也算入口信号） */
function itemDeepLink(item: IrListItem): { href: string; sameOrigin?: boolean; anchor?: boolean } | null {
  const findIn = (contents: IrContent[]) => {
    const l = contents.find((c) => c.kind === "link");
    return l && l.kind === "link" ? l : null;
  };
  const direct = findIn(item.content);
  if (direct) return direct;
  for (const b of item.blocks ?? []) {
    const hit = findIn(b.content);
    if (hit) return hit;
    for (const k of b.children) {
      const inner = findIn(k.content);
      if (inner) return inner;
    }
  }
  return null;
}

/**
 * items → feature-cards 的 items 数组（feature-grid 规则通道 · 刀 C 真机证据焊点）。
 *
 * 为什么现在焊：biosphere-static 首页 values-grid 三列价值卡实测——
 * 归并组塌成首列 rect（repeats.ts 包围盒修复）+ 退化 list 纵排 + 长描述
 * nowrap 截断，三重失真。feature-cards（h3 标题 + emoji 图标 + 描述 +
 * 定列网格）才是该形态的本体，ROLE_HINT_TYPES 里它本来就是 feature-grid 首位候选。
 *
 * 判据（确定性，不猜）：
 * - 标题 = 项内首个 heading 文本（h1–h6，content 与 blocks 都挖）；无 heading 才退化首文本；
 * - icon = 除标题外首个 ≤4 码位的短文本（emoji 槽；提不出留空 = 不出图标槽）；
 * - desc = 其余长文本按序拼接；
 * - 项内 link 内容（含 blocks）→ 整卡 link（sameOrigin→page / anchor→anchor / 其余 url）。
 * 任一项提不出标题 → 返回 null（调用方退化 list，一条不丢）。
 */
function itemsToFeatureCards(items: IrListItem[]): Record<string, unknown>[] | null {
  const cards: Record<string, unknown>[] = [];
  for (const it of items) {
    const entries = itemDeepTextEntries(it);
    const headingEntry = entries.find((e) => e.heading !== undefined);
    const title = (headingEntry?.text ?? entries[0]?.text ?? "").trim();
    if (!title) return null;
    const rest = entries.filter((e) => e.text !== title);
    const icon = rest.find((e) => [...e.text].length <= 4)?.text ?? "";
    const desc = rest
      .filter((e) => e.text !== icon)
      .map((e) => e.text)
      .join(" ");
    const linkContent = itemDeepLink(it);
    let link = "";
    let linkType = "url";
    if (linkContent) {
      link = linkContent.href;
      if (linkContent.sameOrigin) linkType = "page";
      else if (linkContent.anchor) linkType = "anchor";
    }
    cards.push({ icon, title, desc, link, linkType, linkTarget: "_self", sourceUrl: "" });
  }
  return cards;
}

/**
 * feature-cards 区块级 config：列几何 + 卡片样式事实承接（首项 style，诚实不猜）。
 * - repeatOf.arrangement === "row" 且 ≥2 项 → 定列模式（源站三列网格的实测语义）；
 * - 卡片底/圆角/描边取首项 computed 样式；源站透明底不写 cardBg
 *   （feature-cards 空串回落主题令牌 var(--wc-surface)，与"源站无底色"语义最近）。
 */
function featureCardsConfigFromBlock(block: IrBlock, cards: Record<string, unknown>[]): Record<string, unknown> {
  const cfg: Record<string, unknown> = { items: cards };
  // 诚实性：区块标题/引导语是独立 text 组件（ Mapper 已一对一承接），
  // 本件的 title/lead 槽必须显式清空 —— 不清空会漏出厂中文占位
  // （"我们能做什么 / 一句话说明这组卡片讲什么"），源站没有的字造假内容。
  cfg.title = "";
  cfg.lead = "";
  const n = cards.length;
  if (block.repeatOf?.arrangement === "row" && n > 1) {
    cfg.columnMode = "fixed";
    cfg.columns = Math.min(n, 8);
  }
  const s = block.items?.[0]?.style;
  if (s?.backgroundColor && !isTransparentish(s.backgroundColor)) {
    cfg.cardBg = colorValue(s.backgroundColor);
  }
  if (typeof s?.borderRadiusPx === "number" && s.borderRadiusPx > 0) {
    cfg.cardRadius = Math.min(Math.round(s.borderRadiusPx), 48);
  }
  if (typeof s?.borderTopWidthPx === "number" && s.borderTopWidthPx > 0) {
    cfg.cardBorderWidth = Math.min(s.borderTopWidthPx, 8);
    const bc = colorValue(s.borderColor);
    if (bc) cfg.cardBorderColor = bc;
  }
  return cfg;
}

/**
 * items 组的类型选择（返回 null = 落不进 items 组件，由调用方降级）。
 * 每个分支的 config 键都在对应组件 defaultConfig/configSchema 内（测试用真实注册表锁死）。
 */
/** items 组的公共退化档：有文本就落 list（结构即内容），一条不丢 */
function listFallback(block: IrBlock, note: string): MappingProposal | null {
  const items = block.items ?? [];
  const listItems = itemsToSimpleList(items);
  if (!listItems.some((i) => i.text)) return null;
  return proposal(block, "list", { items: listItems, showIcon: false, showDivider: false }, CONF.shell, [note]);
}

/**
 * pill 徽章判据 → 一行行内富文本提案（不满足返回 null）。
 *
 * 形态事实（确定性，不猜）：
 * - 容器 display:inline-flex（行内胶囊，块级网格不会是这个 display）；
 * - borderRadius ≥ 16px（pill 圆角；普通卡片圆角 8-12）；
 * - items 2-4 项、每项短文本（图标/词组/徽章），无 blocks（嵌套卡片不是 pill）；
 * - 底色或描边至少其一可见（纯圆角 inline 块不算徽章）。
 *
 * 承接口径与 mapLeafBlock 的 text 分支同款（backgroundEnabled/backgroundOpacity/
 * borderRadius/borderEnabled/padding 四边均值），文字取各项按序拼接。
 * 各项自带字色（如 Available 绿徽）与 text 单色承接冲突 → 诚实写 unresolved。
 */
function pillBadgeTextProposal(block: IrBlock): MappingProposal | null {
  const st = block.style;
  const items = block.items ?? [];
  if (items.length < 2 || items.length > 4) return null;

  // 两类命中形态：
  // A. 块自身就是 pill（inline-flex + 大圆角 + 底/描边可见）——pill 直接归并形态；
  // B. 块是 pill 的子壳（tag=span，壳 style 透明无形态，pill 样式在已折叠/父级）
  //    ——每项纯短词（≤40 字符）时，span 归并组不可能是卡网格，落 text 一行最忠实。
  const parts: string[] = [];
  for (const it of items) {
    if ((it.blocks ?? []).length > 0) return null;
    if (it.content.some((c) => c.kind === "image" || c.kind === "form")) return null;
    if (it.content.some((c) => c.kind === "text" && c.headingLevel)) return null;
    const t = textsOf(it.content).join(" ").trim();
    if (!t || t.length > 40) return null;
    parts.push(t);
  }

  const bg = st?.backgroundColor;
  const bw = st?.borderTopWidthPx;
  const hasBg = !!bg && !isTransparentish(bg);
  const hasBorder = typeof bw === "number" && bw > 0;
  const isSelfPill =
    st?.display === "inline-flex" &&
    typeof st?.borderRadiusPx === "number" &&
    st.borderRadiusPx >= 16 &&
    (hasBg || hasBorder);
  const isSpanWordGroup = block.tag === "span" && !hasBg && !hasBorder;
  if (!isSelfPill && !isSpanWordGroup) return null;

  const unresolved: string[] = [];
  const itemColors = new Set(
    items.map((it) => colorValue(it.style?.color)).filter(Boolean) as string[],
  );

  const cfg: Record<string, unknown> = {
    content: parts.join(" "),
    textAlign: textAlignOf(st),
    verticalAlign: "top",
  };
  if (itemColors.size > 1) {
    // 各项字色不同 → 写 segments 逐段承接（字色/背景/圆角/内边距各取 item.style）。
    // 旧口径拍平成容器单色并记 badge-item-colors-flattened；组件已有 segments
    // 能力，这里是真实还原而非降级，不再 push needs-review。
    cfg.segments = items.map((it, i) => {
      const seg: Record<string, unknown> = { text: parts[i] };
      const col = colorValue(it.style?.color);
      if (col) seg.color = col;
      const segBg = colorValue(it.style?.backgroundColor);
      if (segBg && !isTransparentish(segBg)) seg.backgroundColor = segBg;
      const rad = it.style?.borderRadiusPx;
      if (typeof rad === "number" && rad > 0) seg.borderRadius = Math.round(rad);
      const segPad = it.style?.paddingPx;
      if (Array.isArray(segPad) && segPad.length === 4 && segPad.every((v) => typeof v === "number")) {
        const px = Math.round(((segPad[1] as number) + (segPad[3] as number)) / 2);
        const py = Math.round(((segPad[0] as number) + (segPad[2] as number)) / 2);
        if (px > 0 || py > 0) {
          seg.paddingX = px;
          seg.paddingY = py;
        }
      }
      return seg;
    });
  }
  const size = typeof st?.fontSize === "number" && st.fontSize > 0 ? st.fontSize : undefined;
  if (size) cfg.fontSize = Math.round(size * 10) / 10;
  const fw = fontWeightOf(st);
  if (fw) cfg.fontWeight = fw;
  const pad = st?.paddingPx;
  cfg.padding =
    Array.isArray(pad) && pad.length === 4 && typeof pad[1] === "number" && typeof pad[3] === "number"
      ? Math.round((pad[1] + pad[3]) / 2)
      : 0;
  if (hasBg) {
    cfg.backgroundEnabled = true;
    cfg.backgroundColor = colorValue(bg) ?? bg;
    const alpha = backgroundAlpha(bg);
    if (alpha !== undefined && alpha < 0.99) {
      cfg.backgroundOpacity = Math.max(1, Math.round(alpha * 100));
    }
  } else {
    cfg.backgroundEnabled = false;
  }
  if (typeof st?.borderRadiusPx === "number" && st.borderRadiusPx >= 0) {
    cfg.borderRadius = Math.round(st.borderRadiusPx);
  }
  if (hasBorder) {
    cfg.borderEnabled = true;
    cfg.borderWidth = bw;
    const bc = colorValue(st?.borderColor);
    if (bc) cfg.borderColor = bc;
  } else {
    cfg.borderEnabled = false;
  }
  if (st?.color && !isTransparentish(st.color)) cfg.color = st.color;
  if (typeof st?.lineHeightPx === "number" && size) {
    cfg.lineHeight = Math.min(2, Math.max(1, Math.round((st.lineHeightPx / size) * 100) / 100));
  }
  return proposal(block, "text", cfg, CONF.content, unresolved);
}

function mapItemsBlock(block: IrBlock): MappingProposal | null {
  const items = block.items ?? [];
  const role = block.role;

  // pill 徽章拦截：inline-flex 胶囊容器（如「🚀 AI-Powered Terminal + Available」）
  // 的 ≥3 个同构 span 子件会被结构归并成 items 组，role 判定走 feature-grid →
  // 拆成 N 张空卡（icon/title/desc 全空，产物只剩胶囊壳，真机实证）。
  // pill 形态的本体是一行行内富文本：落 text 承接（底色/描边/圆角/字色按块样式如实写）。
  const pill = pillBadgeTextProposal(block);
  if (pill) return pill;

  switch (role) {
    case "faq": {
      const acc = items.map((it) => {
        const { title, body } = splitItem(it);
        return { title, content: body };
      });
      if (acc.every((a) => a.title)) {
        return proposal(block, "accordion", { items: acc, accordionMode: true }, CONF.itemsGroup);
      }
      return listFallback(block, "faq-shape-unmet: 问答字段不齐（存在无标题项），退化列表承接");
    }
    case "steps": {
      const steps = items.map((it) => {
        const { title, body } = splitItem(it);
        return { title, description: body };
      });
      if (steps.every((s) => s.title)) {
        const vertical = block.style?.flexDirection === "column";
        return proposal(
          block,
          vertical ? "steps-vertical" : "steps",
          { steps, showDescription: steps.some((s) => !!s.description) },
          CONF.itemsGroup,
        );
      }
      return listFallback(block, "steps-shape-unmet: 步骤标题不齐，退化列表承接");
    }
    case "gallery": {
      const slides = items.map((it) => ({
        title: firstText(it.content),
        description: textsOf(it.content).slice(1).join(" · "),
        imageUrl: firstImageSrc(it.content) ?? "",
      }));
      if (slides.some((s) => s.imageUrl)) {
        return proposal(block, "carousel", { slides }, CONF.itemsGroup);
      }
      return listFallback(block, "gallery-no-images: 归并组没采到图片 src，退化列表承接");
    }
    case "table": {
      // 表格门槛：≥2 行、每行 ≥2 格、格数一致 —— 不满足就不硬凑表格（宁可 list）
      const rows = items.map((it) => textsOf(it.content));
      const width = rows[0]?.length ?? 0;
      const tableShaped = rows.length >= 2 && width >= 2 && rows.every((r) => r.length === width);
      if (!tableShaped) return listFallback(block, "table-shape-unmet: 行列不同构，退化列表承接");
      const columns = rows[0].map((header, i) => ({
        field: `col${i + 1}`,
        header,
        type: "text",
        align: "left",
        sortable: false,
        visible: true,
      }));
      const dataRows = rows.slice(1).map((r) => {
        const row: Record<string, string> = {};
        columns.forEach((c, i) => (row[c.field] = r[i] ?? ""));
        return row;
      });
      return proposal(block, "table", { tableData: { columns, rows: dataRows } }, CONF.itemsGroup);
    }
    case "feature-grid": {
      // 刀 C 真机证据焊点：卡网格形态本体是 feature-cards（定列网格 + 整卡可点），
      // 退化 list（纵排 + 长描述 nowrap 截断）只作为提不出标题时的兜底。
      const cards = itemsToFeatureCards(items);
      if (!cards) {
        return listFallback(block, "feature-cards-shape-unmet: 存在提不出标题的卡片项，退化列表承接");
      }
      return proposal(block, "feature-cards", featureCardsConfigFromBlock(block, cards), CONF.itemsGroup);
    }
    case "pricing":
    case "list":
    default: {
      const listItems = itemsToSimpleList(items);
      if (!listItems.some((i) => i.text)) return null;
      const unresolved: string[] = [];
      if (role === "pricing") {
        unresolved.push(
          "pricing-column-layout-degraded: 价格方案列布局 v1 降级为列表承接；列/流式版面属路线 C，落地后重放本 IR 升级",
        );
      }
      return proposal(
        block,
        "list",
        {
          items: listItems,
          showIcon: false,
          showDivider: false,
        },
        role === "list" ? CONF.itemsGroup : CONF.shell,
        unresolved,
      );
    }
  }
}

// ───────────────────────── 内容叶组件 ─────────────────────────

/**
 * 圆角口径基数（面板值 × 10 = CSS px）。
 *
 * ⚠️ 必须与 `src/editor/data/fieldStyle.ts` 的 SHAPE_RADIUS 保持一致 ——
 *    本文件按「不 import 编辑器/注册表」铁律只写本地常量，
 *    跨层一致性由 ruleMapper.test.ts 直接比对该导出值锁死。
 */
const SHAPE_RADIUS_BASE = 10;

/** 媒体族填充模式词表（与 editor/data/mediaStyle.ts 的 FITS 同源，跨层锁死） */
const MEDIA_FITS = ["cover", "contain", "fill", "none", "scale-down"] as const;

/** CSS 颜色 → 面板值（不透明归 hex，半透明原样透传；透明/不可解析返回 undefined） */
function colorValue(raw: string | undefined): string | undefined {
  return normalizeColorValue(raw);
}

/**
 * 按**顶层逗号**切分 CSS 值（括号内的逗号不算）。
 * 渐变的色值是 rgb(252, 211, 77) 这种带内逗号的写法，
 * 直接按逗号切会把一个颜色拆成三段 —— 必须按括号深度切。
 */
function splitTopLevel(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * 归一后的渐变方向（CSS 角度 token）。
 *
 * CSS 角度语义：0deg=to top，90deg=to right，180deg=to bottom。
 * 归一化的意义：**不同组件的方向词表不一样**（text 用 to-right 系，
 * link-button 用 135deg 系），归一到角度后才能按组件分派，
 * 否则同一份真值会在某个组件里落成"面板没有的选项"（属性栏撒谎）。
 */
type GradientAngle = string;

interface ParsedGradient {
  /** 归一后的 CSS 角度（关键字方向也归一到 deg；不在词表的角度原样保留供判定） */
  angle: GradientAngle;
  /** 起始色 */
  from: string;
  /** 终止色 */
  to: string;
  /** 中间停点（源站三色渐变才有；组件装不下时由调用方标注降级） */
  mid?: string;
}

/** 关键字方向 → 角度（CSS 语义等价） */
const GRADIENT_KEYWORD_ANGLE: Record<string, GradientAngle> = {
  "to top": "0deg",
  "to right": "90deg",
  "to bottom": "180deg",
  "to left": "270deg",
  "to top right": "45deg",
  "to right bottom": "135deg",
  "to bottom right": "135deg",
  "to bottom left": "225deg",
  "to left bottom": "225deg",
  "to top left": "315deg",
};

/**
 * 角度 → link-button 的方向词表（面板 options 逐字同款：135deg/90deg/180deg）。
 * 词表外的角度 → undefined（不写方向键，面板不撒谎）。
 */
const LINK_BUTTON_GRADIENT_DIR: Record<string, string> = {
  "135deg": "135deg",
  "90deg": "90deg",
  "180deg": "180deg",
};

/**
 * 角度 → text 的方向词表（面板 options 逐字同款：to-right 系六项）。
 * 135deg = 左上→右下 = CSS `to bottom right` = to-right-bottom ✓
 */
const TEXT_GRADIENT_DIR: Record<string, string> = {
  "0deg": "to-top",
  "90deg": "to-right",
  "180deg": "to-bottom",
  "270deg": "to-left",
  "135deg": "to-right-bottom",
  "225deg": "to-left-bottom",
};

/**
 * 解析 CSS linear-gradient(...) → 角度 + 起止色（+可选中间停点）。
 *
 * 只认**线性**渐变（两色或三色）：站点标题/按钮的常见形态；
 * 锥形/径向/四色以上不猜 —— 组件装不下就不写（属性栏不撒谎）。
 */
function parseLinearGradient(bg: string): ParsedGradient | undefined {
  const m = /^linear-gradient\((.*)\)$/is.exec(bg.trim());
  if (!m) return undefined;
  const parts = splitTopLevel(m[1]);
  if (parts.length < 3) return undefined; // 方向 + 至少两色
  const rawDir = parts[0].trim().toLowerCase();
  const angle = /^[\d.]+deg$/.test(rawDir) ? rawDir : GRADIENT_KEYWORD_ANGLE[rawDir];
  if (!angle) return undefined;
  const stops = parts.slice(1).map((p) => colorValue(p));
  if (stops.some((s) => !s)) return undefined;
  if (stops.length === 2) return { angle, from: stops[0]!, to: stops[1]! };
  if (stops.length === 3) return { angle, from: stops[0]!, mid: stops[1]!, to: stops[2]! };
  return undefined;
}

/**
 * 渐变文字判据：**背景是渐变 且 文字被裁剪成渐变**（background-clip:text 的典型形态）。
 *
 * 只满足「背景是渐变」不算 —— 那可能只是普通渐变底（按钮/卡片底），
 * 必须再有「文字填充透明」或「background-clip:text」才是渐变文字（站点品牌字 logo-text 就是这种）。
 *
 * 两个信号**互为备份**（任一成立即判）：真机实测（WKWebView）两者都会给到，
 * 但采集产物可能只带其中一个（引擎/版本差异）—— 单信号缺失不至于整段漏判。
 */
function gradientTextOf(style: IrStyleSummary | undefined): ParsedGradient | undefined {
  const bg = style?.backgroundImage;
  if (!bg || !/gradient/i.test(bg)) return undefined;
  const fill = style?.textFillColor;
  const fillTransparent = fill !== undefined && isTransparentish(fill);
  const clipText = String(style?.backgroundClip ?? "").trim().toLowerCase() === "text";
  if (!fillTransparent && !clipText) return undefined;
  return parseLinearGradient(bg);
}

/** 渐变**底**判据（按钮底/卡片底）：背景是线性渐变即可，不看文字色 */
function gradientBackgroundOf(style: IrStyleSummary | undefined): ParsedGradient | undefined {
  const bg = style?.backgroundImage;
  if (!bg || !/linear-gradient/i.test(bg)) return undefined;
  return parseLinearGradient(bg);
}

/** image 组件的样式承接：填充模式 / 圆角 / 底色 / 阴影，全部按实测值如实写 */
function imageStyleConfig(block: IrBlock): Record<string, unknown> {
  const cfg: Record<string, unknown> = {};
  const st = block.style;
  const fit = st?.objectFit;
  if (fit && (MEDIA_FITS as readonly string[]).includes(fit)) cfg.fit = fit;
  // 圆角：面板值 × 基数 = CSS px（与 mediaStyle.radiusCss 同口径）
  const radiusPx = st?.borderRadiusPx;
  if (typeof radiusPx === "number" && radiusPx >= 0) {
    cfg.borderRadius = Math.round((radiusPx / SHAPE_RADIUS_BASE) * 100) / 100;
  }
  // 底色：透明就显式透明 —— 不吃组件默认的 #f5f5f7 白底（深色站上是一块白方块）
  cfg.bgColor = colorValue(st?.backgroundColor) ?? "transparent";
  // 阴影：源站无阴影就显式清空（不吃组件默认的 0 2px 12px）
  cfg.boxShadow = st?.boxShadow ?? "";
  // 空态兜底：源站本来就没有「未设置图片」占位 → 显式关闭（空文案 = 不渲染空态层）
  cfg.emptyText = "";
  return cfg;
}

/**
 * link-button 的样式承接：底色 / 渐变底 / 文字色 / 描边 / 圆角 / 内边距 / 字号 / 字重。
 *
 * 渐变底优先于纯色底：源站 CTA（.btn-primary）是 linear-gradient(135deg,#fbbf24,#ef9f27)，
 * 只承接 backgroundColor 会拿到透明 → 回落风格预设的蓝底（还原度崩）。
 * 组件的渐变四键（gradientEnabled/From/To/Direction）就是为此存在。
 */
function linkButtonStyleConfig(block: IrBlock): { cfg: Record<string, unknown>; unresolved: string[] } {
  const cfg: Record<string, unknown> = {};
  const unresolved: string[] = [];
  const st = block.style;
  const grad = gradientBackgroundOf(st);
  if (grad) {
    cfg.gradientEnabled = true;
    cfg.gradientFrom = grad.from;
    cfg.gradientTo = grad.to;
    const dir = LINK_BUTTON_GRADIENT_DIR[grad.angle];
    if (dir) {
      cfg.gradientDirection = dir;
    } else {
      unresolved.push(
        `gradient-direction-unsupported: 源站渐变方向 ${grad.angle} 不在面板词表（135deg/90deg/180deg），方向未承接`,
      );
    }
    if (grad.mid) {
      unresolved.push(
        `gradient-mid-stop-dropped: 源站渐变含第三个停点 ${grad.mid}，组件渐变仅两色，中间停点未承接`,
      );
    }
  } else {
    const bg = colorValue(st?.backgroundColor);
    if (bg) {
      cfg.customBg = bg;
    } else {
      // 源站无底色（纯文字链/幽灵形态，如 breadcrumb「← All Projects」）：
      // 显式透明压掉出厂 primary 蓝底——不写会回落 VARIANT_PRESET.primary 的
      // #3b82ff，一条行内灰链接被拍成满宽蓝横幅（真机实证）。
      cfg.customBg = "transparent";
    }
  }
  const color = colorValue(st?.color);
  if (color) cfg.customColor = color;
  // 水平对齐：link-button codegen 按 c.textAlign 裁决 justify-content（词表 left/center/right）。
  // 源站行内链接 textAlign=start → left；不写则出厂 center，「← All Projects」跑到横幅中央。
  const ta = st?.textAlign;
  if (ta === "start" || ta === "left" || ta === "justify") cfg.textAlign = "left";
  else if (ta === "end" || ta === "right") cfg.textAlign = "right";
  else if (ta === "center") cfg.textAlign = "center";
  const borderW = st?.borderTopWidthPx;
  const borderColor = colorValue(st?.borderColor);
  if (typeof borderW === "number" && borderW > 0) {
    cfg.borderWidth = borderW;
    if (borderColor) cfg.borderColor = borderColor;
    // 有描边 → 描边风格（实心预设会盖掉描边）
    cfg.variant = "outline";
  } else {
    // 源站无描边：显式清零——组件 defaultConfig borderWidth:1 + 28% 白描边
    // 会在深色站漏出细框（真机实证 breadcrumb 行内链接被框住）。
    // 只写 borderWidth=0 即可清零；borderEnabled 不是 link-button 的合法键
    // （schema 只有 borderWidth/borderColor/variant/radius），写了会被闸门
    // 当越界丢弃并记一条 key-not-in-schema needs-review（实测 5 条）。
    cfg.borderWidth = 0;
  }
  const radius = st?.borderRadiusPx;
  if (typeof radius === "number" && radius >= 0) cfg.radius = Math.round(radius);
  const pad = st?.paddingPx;
  if (Array.isArray(pad) && pad.length === 4) {
    const [top, right, bottom, left] = pad;
    if (typeof left === "number" && typeof right === "number") {
      cfg.paddingX = Math.round((left + right) / 2);
    }
    if (typeof top === "number" && typeof bottom === "number") {
      cfg.paddingY = Math.round((top + bottom) / 2);
    }
  }
  const fs = st?.fontSize;
  if (typeof fs === "number" && fs > 0) cfg.fontSize = Math.round(fs * 10) / 10;
  const fw = fontWeightOf(st);
  if (fw) cfg.fontWeight = fw;
  // :hover 换色：两端采集脚本已能从 CSSOM :hover 规则读声明值。有值就写三键
  // （hoverEffect:'none' 与换色正交 = 纯换色无位移）；无值留给调用方记降级，不臆造色。
  const hv = st?.hover;
  if (hv) {
    const hc = colorValue(hv.color);
    if (hc) cfg.hoverTextColor = hc;
    const hb = colorValue(hv.backgroundColor);
    if (hb) cfg.hoverBgColor = hb;
    const hbd = colorValue(hv.borderColor);
    if (hbd) cfg.hoverBorderColor = hbd;
  }
  return { cfg, unresolved };
}

/**
 * link-button 的站内链接归一（修复「反推 CTA 按钮跳转死链」核心）。
 * 旧口径把同源链接原样写 `link`（已被 normalizeAssetUrl 折成 `/path` 相对路径），
 * 发布态变成 `<a href="/path">` 全页跳转/404，编辑区也不切视图。
 * 这里与导航栏 `mapLinkToMenuItem` 同口径：同源且命中已知页 → `linkType:"page"` + `view_<slug>`，
 * 触发两端 page 视图切换；未命中（目标页 skipped/外链/锚点）诚实兜底。
 */
function linkButtonLinkConfig(
  l: Extract<IrContent, { kind: "link" }>,
  pagePathToSlug?: Record<string, string>,
): { link: string; linkType: "url" | "page" | "anchor"; sourceUrl?: string; unresolved: string[] } {
  const unresolved: string[] = [];
  if (l.anchor) {
    unresolved.push("anchor-link: 锚点链接按源站原样承接，跳转需在属性栏核对锚点 id");
    return { link: l.href, linkType: "anchor", unresolved };
  }
  if (l.sameOrigin) {
    const slug = pagePathToSlug?.[normPath(pathnameOfUrl(l.href))];
    if (slug) {
      // 保留源站 URL：目标视图若未生成（单页反推 / skipped 页），发布端回退到这个真实地址，
      // 而不是静默产出 href="#"。page 语义与 #47 route 高亮契约不变。
      return { link: `view_${slug}`, linkType: "page", sourceUrl: l.href, unresolved };
    }
    unresolved.push(
      "same-origin-link-unmapped: 同源链接目标页未被抓取（skipped），已降级为站点内相对路径，落库后需补抓或人工绑定 view",
    );
    return { link: l.href, linkType: "url", unresolved };
  }
  return { link: l.href, linkType: "url", unresolved };
}

/**
 * 容器壳自身的 `<a href>`（整卡可点）。
 *
 * 采集端已把 `<a>` 节点自身的 href 写进 `block.content`（kind:"link"），
 * 但兜底 container 分支只调 `shellConfig(block)` —— 这条事实整包被丢，
 * 源站「整张卡片都是链接」落成不可点的 `<div>`。这里与 link-button 共用
 * `linkButtonLinkConfig` 同口径归一：同源命中已知页 → page + view_<slug> +
 * sourceUrl 回退；外链/锚点诚实兜底。
 *
 * 只承接**壳自身**的单条链接：不放宽 `linkWithTextOnlyChildren` 的 CTA 判据，
 * 也不硬造 link-button（卡片子件不是独立链接叶）。
 */
function shellLinkConfig(
  block: IrBlock,
  pagePathToSlug?: Record<string, string>,
): { config: Record<string, unknown>; unresolved: string[] } {
  const links = block.content.filter(
    (x): x is Extract<IrContent, { kind: "link" }> => x.kind === "link",
  );
  if (links.length !== 1) return { config: {}, unresolved: [] };
  const href = links[0].href;
  if (!href || href === "#") return { config: {}, unresolved: [] };
  const r = linkButtonLinkConfig(links[0], pagePathToSlug);
  return {
    config: {
      link: r.link,
      linkType: r.linkType,
      ...(r.sourceUrl ? { sourceUrl: r.sourceUrl } : {}),
    },
    unresolved: [
      `card-link-shell: 容器壳承接源站整卡 <a href="${href}">`,
      ...r.unresolved,
    ],
  };
}

/** 容器壳提案：样式 + 自身的整卡链接（无链接时 config 逐字回到历史形状）。 */
function shellProposal(block: IrBlock, pagePathToSlug?: Record<string, string>): MappingProposal {
  const link = shellLinkConfig(block, pagePathToSlug);
  const unknown = block.role === "unknown";
  return proposal(
    block,
    "container",
    { ...shellConfig(block), ...link.config },
    unknown ? CONF.unknown : CONF.shell,
    [...(unknown ? ["unknown-role: 语义未识别，落通用容器，待人工确认"] : []), ...link.unresolved],
  );
}

/** form-select 的样式承接 + 「源站没有标签」如实表达 */
function selectStyleConfig(block: IrBlock): Record<string, unknown> {
  const cfg: Record<string, unknown> = {};
  const st = block.style;
  // 源站的 <select> 多数没有标签（语言切换器就是）→ 显式留空 + 关掉标签位，
  // 否则吃组件默认的 label="城市"，产物上凭空多一个"城市"
  cfg.label = "";
  cfg.labelPlacement = "none";
  const bg = colorValue(st?.backgroundColor);
  if (bg) cfg.bgColor = bg;
  const color = colorValue(st?.color);
  if (color) cfg.textColor = color;
  const borderColor = colorValue(st?.borderColor);
  if (borderColor) cfg.borderColor = borderColor;
  const borderW = st?.borderTopWidthPx;
  if (typeof borderW === "number" && borderW > 0) cfg.borderWidth = borderW;
  const radius = st?.borderRadiusPx;
  if (typeof radius === "number" && radius >= 0) {
    cfg.borderRadius = Math.round((radius / SHAPE_RADIUS_BASE) * 100) / 100;
  }
  const fs = st?.fontSize;
  if (typeof fs === "number" && fs > 0) cfg.fontSize = Math.round(fs * 10) / 10;
  const fw = fontWeightOf(st);
  if (fw) cfg.fontWeight = fw;
  // 内容左右内边距：组件出厂是 14px，而源站 <select> 多为 0（真机实证语言切换器
  // width=81 / padding=0）。不显式写 0 就会被 "14 + 32 箭头" 挤成 "En..."。
  // 与 text 分支同口径：有真值按左右均值承接，缺采集显式关成 0。
  const pad = st?.paddingPx;
  cfg.contentPaddingX =
    Array.isArray(pad) && pad.length === 4 && typeof pad[1] === "number" && typeof pad[3] === "number"
      ? Math.round((pad[1] + pad[3]) / 2)
      : 0;
  return cfg;
}

/** 无子树、无 items 的叶子区块 → 内容件；落不进返回 null */
function mapLeafBlock(block: IrBlock, pagePathToSlug?: Record<string, string>): MappingProposal | null {
  const contents = block.content;
  const kinds = new Set(contents.map((c) => c.kind));

  // 原生 <select> 下拉：候选项在 block.attrs.options（采集端已提取），重建为 form-select。
  // 单独的 <select> 子树为空（option 已被结构性跳过）、自身文本为空，classify 已置 role=select。
  if (block.role === "select") {
    const options = Array.isArray(block.attrs?.options)
      ? (block.attrs!.options as unknown[]).filter((o): o is string => typeof o === "string")
      : [];
    const cfg: Record<string, unknown> = { items: options, ...selectStyleConfig(block) };
    // 默认选中态：采集端 selectedIndex 落进组件配置，还原源站初始显示项。
    // 越界/负数（无选中）不写，交给组件出厂语义（0=首项）。
    const sel = block.attrs?.selectedIndex;
    if (typeof sel === "number" && Number.isInteger(sel) && sel >= 0 && sel < options.length) {
      cfg.selectedIndex = sel;
    }
    return proposal(block, "form-select", cfg, CONF.content);
  }

  // 表单：字段展开（确定性）归 materialize 做，这里只落容器壳与提交语义
  const form = contents.find((c): c is Extract<IrContent, { kind: "form" }> => c.kind === "form");
  if (form) {
    const method = (form.method ?? "POST").toUpperCase();
    return proposal(
      block,
      "form-container",
      { submitMethod: method === "GET" ? "GET" : "POST", submitUrl: form.action ?? "" },
      CONF.content,
    );
  }

  if (kinds.has("media")) {
    const media = contents.find((c) => c.kind === "media");
    if (media && media.kind === "media" && media.mediaType === "video") {
      return proposal(block, "video", { source: media.src }, CONF.content);
    }
    return null; // 音频/嵌入 v1 不硬塞，走容器 + needs-review
  }

  const texts = textsOf(contents);
  const img = firstImageSrc(contents);
  if (img && texts.length === 0 && !kinds.has("link")) {
    const imageItem = contents.find((c) => c.kind === "image");
    const alt = imageItem && imageItem.kind === "image" ? imageItem.alt ?? "" : "";
    return proposal(block, "image", { source: img, alt, ...imageStyleConfig(block) }, CONF.content);
  }

  // 标题/正文 → text（heading 层级决定字号档；采集字号优先）
  const textItem = contents.find((c): c is Extract<IrContent, { kind: "text" }> => c.kind === "text");
  if (texts.length > 0) {
    const cfg: Record<string, unknown> = {
      content: textItem?.text?.trim() || texts.join("\n"),
      // 如实承接源站对齐：居中站强行写 left 会让整屏重心偏左
      textAlign: textAlignOf(block.style),
      verticalAlign: "top",
    };
    if (textItem?.headingLevel) cfg.fontWeight = "bold";
    const size = fontSizeOf(block, textItem?.headingLevel);
    if (size) cfg.fontSize = size;
    const unresolved: string[] = [];
    // 内边距：源站文字节点通常没有 padding，而组件默认 padding:8 会把可用宽度压掉 16px。
    // 真机实证（biosphere-static 徽章）：178px 宽的 "Personal Project Collection"
    // 被挤成 "Personal Project"。按采集的四边 padding 如实承接，缺采集显式关成 0。
    // text 已有 paddingX/paddingY 分轴能力：上下/左右不等时写分轴键（X=左右均值、Y=上下均值），
    // 四边相等时仍写单值 padding（老产物逐字不变），不再拍平降级。
    const pad = block.style?.paddingPx;
    const hasPad = Array.isArray(pad) && pad.length === 4 && pad.every((v) => typeof v === "number");
    const px = hasPad ? Math.round(((pad[1] as number) + (pad[3] as number)) / 2) : 0;
    const py = hasPad ? Math.round(((pad[0] as number) + (pad[2] as number)) / 2) : 0;
    if (Math.abs(px - py) > 0.5) {
      cfg.paddingX = px;
      cfg.paddingY = py;
      cfg.padding = px; // 给不认分轴键的老消费者一个左右兜底
    } else {
      cfg.padding = px;
    }
    // 徽章 / CTA 条这类"文字自带底色圆角"的块：text 组件本来就有背景能力，
    // 不承接就吃出厂 backgroundEnabled:false —— 真机实证绿色 Available 胶囊与
    // 紫/青箭头条被拍平成裸字。源站没有底色时显式关，不漏出厂深蓝底。
    const bg = block.style?.backgroundColor;
    if (bg && !isTransparentish(bg)) {
      cfg.backgroundEnabled = true;
      cfg.backgroundColor = colorValue(bg) ?? bg;
      const alpha = backgroundAlpha(bg);
      if (alpha !== undefined && alpha < 0.99) {
        cfg.backgroundOpacity = Math.max(1, Math.round(alpha * 100));
      }
    } else {
      cfg.backgroundEnabled = false;
    }
    const radius = block.style?.borderRadiusPx;
    if (typeof radius === "number" && radius >= 0) cfg.borderRadius = Math.round(radius);
    if (block.style?.color && !isTransparentish(block.style.color)) cfg.color = block.style.color;
    if (typeof block.style?.lineHeightPx === "number" && size) {
      cfg.lineHeight = Math.min(2, Math.max(1, Math.round((block.style.lineHeightPx / size) * 100) / 100));
    }
    // 渐变文字（background-clip:text）：渐变底 + 文字被裁剪成渐变 → 组件的 gradient* 词表
    const grad = gradientTextOf(block.style);
    if (grad) {
      cfg.gradientEnabled = true;
      cfg.gradientFrom = grad.from;
      cfg.gradientTo = grad.to;
      // 三停点：组件的渐变中间色键（两色时留空 = 老产物逐字不变）
      if (grad.mid) cfg.gradientMid = grad.mid;
      const dir = TEXT_GRADIENT_DIR[grad.angle];
      if (dir) {
        cfg.gradientDirection = dir;
      } else {
        unresolved.push(
          `gradient-direction-unsupported: 源站渐变方向 ${grad.angle} 不在面板词表（to-right 系六项），方向未承接`,
        );
      }
    }
    if (kinds.has("link")) unresolved.push("inline-links-flattened: 文内链接按纯文本承接，跳转需在属性栏重新绑定");
    return proposal(block, "text", cfg, CONF.content, unresolved);
  }

  // 纯链接叶（CTA 按钮等）：刀 107 起由 link-button 承接 —— href 原样入 config，
  // 可点性是底线；只有同块多链（一行并排的多个 <a>）仍按文本承接并写明有损。
  const links = collectLinks(contents);
  if (links.length === 1) {
    const l = links[0];
    const linkCfg = linkButtonLinkConfig(l, pagePathToSlug);
    const unresolved = [...linkCfg.unresolved];
    // 悬停：两端采集已能从 CSSOM :hover 规则读声明值；只有没拿到时才降级。
    if (!block.style?.hover || Object.keys(block.style.hover).length === 0) {
      unresolved.push("link-hover-flattened: 样式表未暴露可解析的 :hover 换色声明（跨域表/JS 切换/var(--x)），组件三色键留空；需按源站 CSS 手动补 hoverBgColor/hoverBorderColor/hoverTextColor");
    }
    const look = linkButtonStyleConfig(block);
    unresolved.push(...look.unresolved);
    return proposal(
      block,
      "link-button",
      {
        text: l.text,
        link: linkCfg.link,
        linkType: linkCfg.linkType,
        ...(linkCfg.sourceUrl ? { sourceUrl: linkCfg.sourceUrl } : {}),
        linkTarget: "_self",
        variant: "primary",
        hoverEffect: "none",
        ...look.cfg,
      },
      CONF.content,
      unresolved,
    );
  }
  if (links.length > 1) {
    return proposal(
      block,
      "text",
      { content: links.map((l) => l.text).join(" / "), textAlign: "left", verticalAlign: "top" },
      CONF.shell,
      ["multi-links-flattened: 同块并排多链按文本承接，逐个成钮需在属性栏/repair 拆分"],
    );
  }
  return null;
}

// ───────────────────────── 主遍历 ─────────────────────────

/** 取 URL 的 pathname（去 query/hash），相对路径补前导 /；用于把同源导航链接映射到已抓取页面 */
export function pathnameOfUrl(raw: string): string {
  const noQuery = raw.split("?")[0].split("#")[0];
  if (/^[a-z][a-z0-9+.-]*:/i.test(noQuery)) {
    try {
      return new URL(noQuery).pathname;
    } catch {
      return noQuery.startsWith("/") ? noQuery : `/${noQuery}`;
    }
  }
  return noQuery.startsWith("/") ? noQuery : `/${noQuery}`;
}

/** 归一路径：根 `/` 保留；其余裁尾斜杠，避免 `/pricing/` 与 `/pricing` 视为两页 */
export function normPath(p: string): string {
  return p === "/" ? "/" : p.replace(/\/+$/, "") || "/";
}

/** 单条链接 → 菜单项（带跳转类型），并标记是否"同源但没命中已抓取页" */
function mapLinkToMenuItem(
  l: Extract<IrContent, { kind: "link" }>,
  pagePathToSlug: Record<string, string> | undefined,
): { item: Record<string, unknown>; unmatched: boolean } {
  const label = l.text.trim() || l.href || "未命名";
  if (l.anchor) {
    const frag = (l.href.split("#")[1] ?? l.href).replace(/^#/, "");
    return { item: { label, linkType: "anchor", href: frag }, unmatched: false };
  }
  if (l.sameOrigin) {
    const slug = pagePathToSlug?.[normPath(pathnameOfUrl(l.href))];
    // sourceUrl 保住源站真实地址：目标视图未生成时发布端回退到它，避免 href="#" 死链
    if (slug) return { item: { label, linkType: "page", href: `view_${slug}`, sourceUrl: l.href }, unmatched: false };
    return { item: { label, linkType: "url", href: l.href }, unmatched: true };
  }
  return { item: { label, linkType: "url", href: l.href, newTab: true }, unmatched: false };
}

/**
 * Measured menu text color for a nav subtree, or undefined when no truth exists.
 *
 * 统计口径 = 链接载体的 <a> 颜色众数（载体天然覆盖"归并组里的每一项"，
 * 不再出现"块上只剩首项样式、其余项样式无处可查"的问题）。
 * Take the MODE so one accent link cannot repaint the whole navbar.
 * Opaque values are normalized to hex (the property panel color field uses hex);
 * translucent values pass through verbatim to avoid dropping alpha. Never guess:
 * missing / transparent / unparseable colors return undefined and the component
 * keeps its default.
 */
function navMenuColor(carriers: NavLinkCarrier[]): string | undefined {
  const counts = new Map<string, number>();
  for (const c of carriers) {
    if (c.tag.toLowerCase() !== "a") continue;
    const raw = c.style?.color;
    if (typeof raw === "string" && raw.trim()) {
      const v = raw.trim();
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  let winner: string | undefined;
  let best = 0;
  for (const [c, n] of counts) {
    if (n > best) { winner = c; best = n; }
  }
  if (!winner || isTransparentish(winner)) return undefined;
  const rgb = parseColor(winner);
  if (!rgb) return undefined;
  if (rgb.a < 0.99) return winner;
  return toHex(rgb);
}

/**
 * 采集到的 CSS font-weight → 可直接落属性栏 select 的合法值。
 * 只认 normal / bold / 100..900（数字档），其余（"inherit"、""）一律不猜。
 */
function fontWeightOf(style: IrStyleSummary | undefined): string | undefined {
  const fw = style?.fontWeight;
  if (fw === undefined || fw === null) return undefined;
  const v = String(fw).trim().toLowerCase();
  if (v === "normal") return "normal";
  if (v === "bold") return "bold";
  if (/^[1-9]00$/.test(v)) return v;
  return undefined;
}

/**
 * CSS text-align → 组件词表（left/center/right/justify）。
 *
 * 真机实证（biosphere-static /en）：`.hero-title` / `.hero-subtitle` /
 * `.hero-description` / `.section-title` 全是 `center`，旧口径把每个 text 都写死
 * `left` → 首屏大标题整块偏左、构图崩。CSS 逻辑值 start/end 按 LTR 归一；
 * 词表外或缺采集值一律回落 left（老行为逐字不变，属性栏不撒谎）。
 */
function textAlignOf(style: IrStyleSummary | undefined): "left" | "center" | "right" | "justify" {
  const raw = String(style?.textAlign ?? "").trim().toLowerCase();
  if (raw === "center" || raw === "right" || raw === "justify") return raw;
  if (raw === "end" || raw === "-webkit-right") return "right";
  return "left"; // left / start / -webkit-left / 未采集 / 未知值
}

/**
 * 导航激活项判定。
 *
 * 装饰性指示条（下划线/滑块）几乎总是挂在**伪元素**上（`.nav-link.active::after`），
 * 只采元素本身的 computed style 会整段丢失——这是"下划线不见了/颜色不对"的根因。
 * 判据按强度排序：
 * ① 该链接的 ::after 有可见背景（渐变或纯色）→ 激活项（装饰真值）；
 * ② 多个候选时取指向当前页的那个；只有一个候选就认它；
 * ③ 都没有伪元素真值时：**导航里有指向当前页的链接** → 激活态由路由决定，取它
 *    （站点把激活写成 `pathname === '/en'` 而实际 URL 是 '/en/' 时，
 *      页面上确实没有 active 样式，但"激活项是谁"这件事仍由路由说得清）；
 * ④ 都没有 → 不猜（激活态缺失，留给人工/needs-review）。
 */
function navActiveLink(carriers: NavLinkCarrier[], currentPath: string): NavLinkCarrier | undefined {
  if (carriers.length === 0) return undefined;
  const isSelf = (c: NavLinkCarrier): boolean => normPath(pathnameOfUrl(c.link.href)) === currentPath;

  // ① + ②：伪元素带可见背景 → 激活项（装饰真值）
  const candidates = carriers.filter((c) => {
    const a = c.style?.after;
    return !!a && !!(a.backgroundImage || a.backgroundColor);
  });
  const picked =
    candidates.find(isSelf) ??
    (candidates.length === 1 ? candidates[0] : undefined) ??
    // ③ 无伪元素真值 → 指向当前页的链接就是激活项（路由驱动）
    carriers.find(isSelf);
  return picked;
}

/**
 * navbar-horizontal 的 menuItems JSON 串：保留跳转目标。
 * - 同源 + 命中已抓取页 → linkType:"page" + href:"view_<slug>"（站内跳转，编辑区/发布端共用）
 * - 同源 + 未命中 → linkType:"url" + 原 URL（诚实兜底）
 * - 外链 → linkType:"url" + newTab
 * - 锚点 → linkType:"anchor"
 * 单页映射（无站点地图）全部按原 URL 兜底，多页反推导入时会自动接站内路由。
 */
function navProposal(block: IrBlock, pagePathToSlug?: Record<string, string>): MappingProposal {
  // 载体顺序 = 菜单数组顺序（不可改：activeKey 依赖下标对齐）
  const carriers = navLinkCarriers(block);
  const links = carriers.map((c) => c.link);
  const unresolved: string[] = [];
  let menu: Record<string, unknown>[];
  if (links.length === 0) {
    const labels = textsOfDeep(block);
    menu = labels.map((label) => ({ label }));
    if (labels.length === 0) unresolved.push("nav-menu-empty: 未采到菜单链接，菜单数组为空，需人工补");
  } else {
    const mapped = links.map((l) => mapLinkToMenuItem(l, pagePathToSlug));
    menu = mapped.map((m) => m.item);
    const unmatched = mapped.filter((m) => m.unmatched).length;
    if (!pagePathToSlug) {
      unresolved.push("nav-links-no-sitemap: 单页映射无站点地图，跳转按原 URL 兜底；多页反推导入时自动接站内路由");
    } else if (unmatched > 0) {
      unresolved.push(`nav-sameorigin-unmapped: ${unmatched} 个同域链接未命中已抓取页面，按原 URL 兜底（站内路由需人工核对）`);
    }
  }
  const cfg: Record<string, unknown> = { menuItems: JSON.stringify(menu) };
  const bg = block.style?.backgroundColor;
  if (bg && !isTransparentish(bg)) {
    cfg.backgroundColor = bg;
    // 实测 alpha 一并写进滑杆，否则半透明导航底会被 opacity=100 拉成实色
    const alpha = backgroundAlpha(bg);
    if (alpha !== undefined && alpha < 0.99) {
      cfg.backgroundOpacity = Math.max(1, Math.round(alpha * 100));
    }
  } else {
    // 源站导航底透明 → 显式关掉：不吃组件默认的深蓝底（会在页面上留一块蓝方块）。
    // ⚠️ backgroundOpacity 必须同时写 0：codegen 的 applyOpacity 是**替换** alpha，
    //    只写 backgroundColor 会被滑杆默认 100 拉成实黑。
    cfg.backgroundColor = "rgba(0, 0, 0, 0)";
    cfg.backgroundOpacity = 0;
  }
  const menuColor = navMenuColor(carriers);
  if (menuColor) cfg.menuColor = menuColor;
  const navGap = block.style?.gapPx;
  if (typeof navGap === "number" && navGap > 0) cfg.menuGap = Math.round(navGap);

  // ── 菜单字号 / 字重（链接自身实测值；常态取众数，激活项取自身）──
  const sizeCounts = new Map<number, number>();
  const weightCounts = new Map<string, number>();
  for (const c of carriers) {
    const fs = c.style?.fontSize;
    if (typeof fs === "number" && fs > 0) sizeCounts.set(Math.round(fs), (sizeCounts.get(Math.round(fs)) ?? 0) + 1);
    const fw = fontWeightOf(c.style);
    if (fw) weightCounts.set(fw, (weightCounts.get(fw) ?? 0) + 1);
  }
  let menuSize: number | undefined;
  let menuWeight: string | undefined;
  for (const [s, n] of sizeCounts) if (!menuSize || n > (sizeCounts.get(menuSize) ?? 0)) menuSize = s;
  for (const [w, n] of weightCounts) if (!menuWeight || n > (weightCounts.get(menuWeight) ?? 0)) menuWeight = w;
  if (menuSize !== undefined) cfg.menuFontSize = menuSize;
  if (menuWeight) cfg.menuFontWeight = menuWeight;

  // ── 激活项 + 下划线指示（装饰信号多在伪元素里）──
  const currentPath = normPath(pathnameOfUrl(block.provenance.sourcePageUrl));
  const active = navActiveLink(carriers, currentPath);
  if (active) {
    const after = active.style?.after;
    // 载体下标 = menu 下标（同一份顺序），比"按 label 反查"更准（同名菜单不再误命中）
    const idx = carriers.indexOf(active);
    if (idx >= 0) {
      cfg.activeKey = String(idx);
      const activeItem = menu[idx];
      // 路由感知：激活项能接站内 page 跳转时才切路由模式，否则保持静态高亮
      if (activeItem?.linkType === "page") cfg.activeMode = "route";
    }
    if (after) {
      cfg.indicatorEnabled = true;
      if (after.backgroundImage && /gradient/i.test(after.backgroundImage)) {
        cfg.indicatorGradientEnabled = true;
        cfg.indicatorGradient = after.backgroundImage;
      } else if (after.backgroundColor) {
        const solid = normalizeColorValue(after.backgroundColor);
        if (solid) cfg.indicatorColor = solid;
      }
      if (typeof after.heightPx === "number" && after.heightPx > 0) {
        cfg.indicatorWidth = Math.round(after.heightPx);
      }
    }
    const activeColor = normalizeColorValue(active.style?.color);
    if (activeColor && activeColor !== menuColor) cfg.menuActiveColor = activeColor;
    // 激活项字重：参考站常见"常态 500 / 激活 500"（激活只换色不换字重），
    // 组件默认是 600（半粗）→ 不写就会比源站粗一档
    const activeWeight = fontWeightOf(active.style);
    if (activeWeight) cfg.menuActiveWeight = activeWeight;
  }
  return proposal(block, "navbar-horizontal", cfg, CONF.nav, unresolved);
}

function textsOfDeep(block: IrBlock): string[] {
  const own = textsOf(block.content);
  if (own.length) return own;
  for (const child of block.children) {
    const t = textsOfDeep(child);
    if (t.length) return t;
  }
  return [];
}

/**
 * 「链接 + 纯文本子件」判据 → link-button 提案（不满足返回 null）。
 *
 * 为什么需要它：源站 CTA 按钮的写法是
 *   `<a class="btn btn-primary"><span class="btn-icon">📦</span>Browse Projects</a>`
 * —— 链接语义在 `content` 里（标签 "Browse Projects"），图标是**子件**。
 * 老口径只在「无子件」时才走 `mapLeafBlock` 的链接分支，落到容器壳 →
 * **链接与标签整个丢掉**（实测产物上 CTA 只剩一个孤零零的图标，点了没反应）。
 *
 * 承接方式：把纯文本子件（图标）的文本并进按钮标签，链接与标签由 link-button 一次承接。
 * 子件不再单独成件 —— 它在按钮内部（终态件不下钻），文字已并入标签，一条不丢。
 *
 * 判据收紧在「子件全是纯文本叶」：子件里若还有图片/表单等形态，并进标签会失真，
 * 那类块维持原口径（容器壳），不在这条规则里冒险。
 */
function linkWithTextOnlyChildren(block: IrBlock, pagePathToSlug?: Record<string, string>): MappingProposal | null {
  if (block.children.length === 0) return null;
  const contents = block.content;
  // 块内容里只能有一条链接，且不能混着别的内容形态（图/表单/纯文本）
  if (contents.some((c) => c.kind !== "link")) return null;
  const links = collectLinks(contents);
  if (links.length !== 1) return null;
  // 子件必须全是纯文本叶（图标 span 之类）
  const iconTexts: string[] = [];
  for (const child of block.children) {
    if (child.children.length > 0 || child.items) return null;
    if (child.content.length === 0) return null;
    if (!child.content.every((c) => c.kind === "text")) return null;
    const t = textsOf(child.content).join(" ").trim();
    if (!t) return null;
    iconTexts.push(t);
  }
  const label = [...iconTexts, links[0].text.trim()].filter(Boolean).join(" ").trim();
  if (!label) return null;

  const linkCfg = linkButtonLinkConfig(links[0], pagePathToSlug);
  const unresolved = [...linkCfg.unresolved];
  if (!block.style?.hover || Object.keys(block.style.hover).length === 0) {
    unresolved.push("link-hover-flattened: 样式表未暴露可解析的 :hover 换色声明（跨域表/JS 切换/var(--x)），源站悬停换色未写入组件；可按源站 CSS 手动补 hoverBgColor/hoverBorderColor/hoverTextColor");
  }
  const look = linkButtonStyleConfig(block);
  unresolved.push(...look.unresolved);
  return proposal(
    block,
    "link-button",
    {
      text: label,
      link: linkCfg.link,
      linkType: linkCfg.linkType,
      ...(linkCfg.sourceUrl ? { sourceUrl: linkCfg.sourceUrl } : {}),
      linkTarget: "_self",
      variant: "primary",
      hoverEffect: "none",
      ...look.cfg,
    },
    CONF.content,
    unresolved,
  );
}

/**
 * 单子空壳合并时保留外层壳的装饰（背景 / 圆角）。
 *
 * 真机实证（参考站 Projects 卡片）：图标是「外层 div 带半透明紫底 + 16px 圆角，
 * 里面一个 emoji 文本」。老口径把子叶 config 直接顶替外层壳 → 底色块整块消失，
 * 只剩裸 emoji。只在叶子是 text 且它自己没有可见底色时继承，普通文本块不会凭空加底。
 */
function inheritShellLook(leaf: MappingProposal, shell: IrBlock): MappingProposal {
  if (leaf.componentType !== "text") return leaf;
  const cfg = leaf.config as Record<string, unknown>;
  if (cfg.backgroundEnabled === true) return leaf;
  const bg = shell.style?.backgroundColor;
  if (!bg || isTransparentish(bg)) return leaf;
  const next: Record<string, unknown> = {
    ...cfg,
    backgroundEnabled: true,
    backgroundColor: colorValue(bg) ?? bg,
  };
  const alpha = backgroundAlpha(bg);
  if (alpha !== undefined && alpha < 0.99) next.backgroundOpacity = Math.max(1, Math.round(alpha * 100));
  const radius = shell.style?.borderRadiusPx;
  if (typeof radius === "number" && radius >= 0) next.borderRadius = Math.round(radius);
  return { ...leaf, config: next };
}

/**
 * 遍历一个区块，产出它**自身**的提案；返回 true 表示"已整块承接，不下钻"
 * （terminal：nav / items 组 / 内容叶），false 表示容器壳、调用方继续下钻 children。
 */
function mapBlock(block: IrBlock, out: MappingProposal[], pagePathToSlug?: Record<string, string>): boolean {
  // 1) 归并组铁律：items 优先于一切（它本身就是"可运维"的终态表达）
  if (block.items && block.items.length > 0) {
    const p = mapItemsBlock(block);
    if (p) {
      out.push(p);
      return true;
    }
    // 落不进 items 组件：当容器壳继续下钻（children 契约上与 items 互斥，这里通常是空壳）
    const link = shellLinkConfig(block, pagePathToSlug);
    out.push(proposal(block, "container", { ...shellConfig(block), ...link.config }, CONF.unknown, [
      `items-group-unmapped: role=${block.role} 的归并组没有可用字段形态，落 container 待人工确认`,
      ...link.unresolved,
    ]));
    return false;
  }

  // 2) 导航：菜单语义自成一体的终态
  if (block.role === "nav") {
    out.push(navProposal(block, pagePathToSlug));
    return true;
  }

  // 3) 叶子（无子树）：内容件一对一
  if (block.children.length === 0) {
    const leaf = mapLeafBlock(block, pagePathToSlug);
    if (leaf) {
      out.push(leaf);
      return true;
    }
    // 空叶：不落假组件，交给 materialize 的"无提案区块"路径统一记 needs-review
    return false;
  }

  // 3.5) 链接 + 纯文本子件并存（`<a class="btn"><span class="icon">📦</span>Label</a>`）：
  //      老口径这里落容器壳 → 链接与标签整个丢掉（CTA 点了没反应）。交 link-button 一次承接。
  const linkLeaf = linkWithTextOnlyChildren(block, pagePathToSlug);
  if (linkLeaf) {
    out.push(linkLeaf);
    return true;
  }

  // 4) 单图/单文/单表单的"假容器"（壳里只有一个有效孩子）→ 直接终态化，省一层空壳。
  //    仅限孩子是叶子（only.children 为空）：孩子自带子树时合并会丢内容，宁可多一层壳。
  if (block.children.length === 1 && block.content.length === 0) {
    const only = block.children[0];
    if (
      only &&
      only.children.length === 0 &&
      !only.items &&
      (block.role === "section" || block.role === "unknown" || block.role === "media")
    ) {
      const leaf = mapLeafBlock(only, pagePathToSlug);
      if (leaf) {
        // 提案仍挂在**外层块**上：坐标用外层 rect，避免"子件顶到父壳内容区"的双重偏移
        const merged = inheritShellLook(leaf, block);
        out.push({ ...merged, blockId: block.id, unresolved: [...merged.unresolved, "single-child-shell-merged: 单子空壳被合并"] });
        return true;
      }
    }
  }

  // 5) 其余一律容器壳 + 下钻（壳自身的 <a href> 由 shellProposal 承接，别再丢整卡链接）
  out.push(shellProposal(block, pagePathToSlug));
  return false;
}

/**
 * 提案 id 的页命名空间。
 * SiteIR 的 blockId 是**页内** id（`n0…`），跨页必撞；`validateBlocksMap` 按 blockId
 * 去重，全站摊平后不命名空间会把第 2 页起的提案全丢。约定：`"<viewSlug>#<blockId>"`。
 */
export function namespacedBlockId(viewSlug: string, blockId: string): string {
  return `${viewSlug}#${blockId}`;
}

/** 单页提案（深度优先、父先于子；确定性顺序 = 可重放）。id 为页内原始 id。 */
export function mapIrPageToProposals(page: IrPage, pagePathToSlug?: Record<string, string>): MappingProposal[] {
  const out: MappingProposal[] = [];
  const walk = (block: IrBlock) => {
    const terminal = mapBlock(block, out, pagePathToSlug);
    if (terminal) return;
    for (const child of block.children) walk(child);
  };
  // 根区块（role 恒 section）不出提案：它的存在形式是 view 本身
  for (const top of page.root.children) walk(top);
  return out;
}

/** 全站规则提案（blocks.map.json 的规则版；LLM 版接入后同契约同闸门） */
/**
 * 导航菜单项签名（标签 + 跳转目标）—— 判定"两个导航是不是同一个站点导航"。
 */
function navSignature(cfg: Record<string, unknown>): string {
  try {
    const menu = JSON.parse(String(cfg.menuItems ?? "[]")) as Array<{ label?: string; href?: string }>;
    if (!Array.isArray(menu) || menu.length === 0) return "";
    return JSON.stringify(menu.map((m) => [m.label ?? "", m.href ?? ""]));
  } catch {
    return "";
  }
}

/** 站点级的导航装饰字段（可跨页共享；activeKey / activeMode 是每页各自的，不在其中） */
const NAV_SITE_WIDE_KEYS = [
  "indicatorEnabled",
  "indicatorGradientEnabled",
  "indicatorGradient",
  "indicatorWidth",
  "indicatorColor",
] as const;

/**
 * 站点级导航装饰信号补全。
 *
 * 同一个导航在**别的页面**被激活过时，渐变下划线来自同一份 CSS（站点级），
 * 但当前页可能因为"激活条件写成 pathname === '/en'、实际 URL 却是 '/en/'"这类原因
 * 采不到激活态 → 指示条样式整段缺失。这里以"菜单项完全一致"作强判据，
 * 把已测到的指示条样式补给缺的那些页；激活色只在该页**确实有激活项**时才补。
 */
function propagateNavIndicator(proposals: MappingProposal[]): void {
  const navs = proposals.filter((p) => p.componentType === "navbar-horizontal");
  const donors = new Map<string, Record<string, unknown>>();
  for (const p of navs) {
    const sig = navSignature(p.config);
    if (!sig) continue;
    const has = p.config.indicatorGradientEnabled === true || typeof p.config.indicatorColor === "string";
    if (has && !donors.has(sig)) donors.set(sig, p.config);
  }
  if (donors.size === 0) return;
  for (const p of navs) {
    const donor = donors.get(navSignature(p.config));
    if (!donor) continue;
    for (const k of NAV_SITE_WIDE_KEYS) {
      if (p.config[k] === undefined && donor[k] !== undefined) p.config[k] = donor[k];
    }
    if (p.config.menuActiveColor === undefined && p.config.activeKey !== undefined) {
      const c = donor.menuActiveColor;
      if (c !== undefined) p.config.menuActiveColor = c;
    }
  }
}

export function buildRuleBlocksMap(ir: SiteIR): { version: typeof SITE_IR_VERSION; jobId: string; proposals: MappingProposal[] } {
  const pagePathToSlug: Record<string, string> = {};
  // 站内路由映射：纳入 siteMap 全部已知页（已抓取 captured + 同源未采 skipped），
  // 让 navbar / 页脚等站内链接即便目标页本次未抓取，也能标成 linkType:"page"。
  // 否则单页反推下这些链接全部退化成 linkType:"url"，触发不了 route 高亮推断，
  // 反推 navbar 会在每个页面都把「首页」钉死（用户实测痛点）。
  // 点击未抓取页由 resolveMenuLink / switchView 安全 fallback（发布端渲染成不可点击
  // 项、不产生死链），要完整内容需续采或占位视图设计。
  for (const p of ir.siteMap?.pages ?? []) {
    const k = normPath(pathnameOfUrl(p.url));
    // 同页双 slug 防线：skipped 不覆盖已登记的映射（captured 优先）——
    // buildSiteIr 已按规范化路径去重，这里是兜底（历史作业磁盘上的旧 IR 仍可能有重复）。
    if (p.status === "skipped" && k in pagePathToSlug) continue;
    pagePathToSlug[k] = p.viewSlug;
  }
  // 防御：siteMap 缺失时退回 ir.pages，且不覆盖已写入的 skipped 映射。
  for (const p of ir.pages) {
    const k = normPath(pathnameOfUrl(p.url));
    if (!(k in pagePathToSlug)) pagePathToSlug[k] = p.viewSlug;
  }
  const proposals: MappingProposal[] = [];
  for (const page of ir.pages) {
    for (const p of mapIrPageToProposals(page, pagePathToSlug)) {
      proposals.push({ ...p, blockId: namespacedBlockId(page.viewSlug, p.blockId) });
    }
  }
  propagateNavIndicator(proposals);
  return { version: SITE_IR_VERSION, jobId: ir.jobId, proposals };
}

/**
 * role → 推荐组件类型词表（Stage 3 的 LLM 映射提示，第二十一轮）。
 *
 * 定位：这是**提示**不是白名单 —— 权威闸门永远是 `validateProposal`（type ∈ 注册表、
 * 键 ∈ configSchema）。本表的每个 type 都取自本文件规则表实际会产出的承接位，
 * 由管线按注入的真实注册表过滤后落成 `mapping-hints.json`，`site_reverse.analyze_block`
 * 原样转给模型，杜绝在 prompt 里手抄组件清单造成注册表漂移（注册表改名时
 * 过滤后为空 = 诚实暴露，而不是指向不存在的组件）。
 */
export const ROLE_HINT_TYPES: Record<BlockRole, readonly string[]> = {
  header: ["navbar-horizontal", "container"],
  nav: ["navbar-horizontal", "container"],
  // 刀 B（r224）：hero-band = hero 角色的整块承接位（badge/渐变标题/副题/描述/CTA 组五槽）
  hero: ["hero-band", "container", "text", "image", "video", "link-button"],
  // 刀 C（r225）：feature-cards = feature-grid/pricing 的整块承接位（items 数据网格 + 整卡可点）
  // 刀 K（r235）：check-list = 清单形态的整块承接位（.feature-list 这类 ul 特性清单现被摊平成
  //   text 碎片。双件并存：feature-cards 首位不动 = 多数 feature-grid 仍是卡网格，清单形态由
  //   LLM 读块内容裁选；list/container 相对位次不重排，同 stat-band 双件判据）
  "feature-grid": ["feature-cards", "check-list", "list", "container"],
  steps: ["steps", "steps-vertical", "list"],
  // 刀 C（r225）：定价卡三列惯例 = feature-cards fixed 列模式（现承位 list/container 不动）
  pricing: ["feature-cards", "list", "container"],
  // 刀 J（r234）：gallery-grid = 图片墙整块承接位（专席并词置首判据，同刀 B/C/E：现承位 carousel 是轮播
  //   语义薄承（图墙被拉成幻灯片/list 摊平成 media/text 碎片），画廊网格才是 gallery 角色的形态本体；
  //   carousel/list 相对位次不动。规则提案通道不动（case "gallery" 照旧产 carousel，等真机证据再焊））
  gallery: ["gallery-grid", "carousel", "list"],
  faq: ["accordion", "list"],
  form: ["form-container", "container"],
  // 刀 L（r236）：float-button = 悬浮小钮形态的承接位（悬浮客服/咨询钮现被摊平成 text 或被
  //   link-button 拉成宽矩形钮，Fab 形态丢失。双件并存：现序位 container/text/link-button
  //   不动 = 多数 cta 仍是普通入口，悬浮形态由 LLM 读块内容裁选；追加按落刀序不重排）
  cta: ["container", "text", "link-button", "float-button"],
  // 刀 I（r233）：article-list-card = 文章卡墙形态的整块承接位（list 专席现裸承 ⇒ 博客/资讯页文章卡阵列
  //   摊平成 text 碎片。双件并存：裸列表 list 首位不动 = 多数 list 角色仍是普通 ul，文章卡墙由 LLM
  //   读块内容裁选；table 相对位次不重排，同 stat-band 双件判据）
  // 刀 K（r235）：check-list = 清单形态的整块承接位（四件并存：裸 list 首位 / article-list-card
  //   二位不动，check-list 追加在 table 前 —— 内容件簇前置、table 相对末位不动，同刀 I 插入判据）
  list: ["list", "article-list-card", "check-list", "table"],
  table: ["table", "list"],
  // 原生 <select> 下拉：候选项由采集端落在 block.attrs.options，规则通道（mapLeafBlock）直接
  // 产 form-select，无需 LLM 参与（确定性重建）。此处仅作 Stage 3 提示，权威闸门仍是 validateProposal。
  select: ["form-select", "container"],
  media: ["image", "video", "container"],
  text: ["text", "container"],
  // 刀 E（r229）：site-footer = footer 角色的整块承接位（品牌 + group 分栏链接 + 版权，链接契约逐字同名）
  footer: ["site-footer", "container", "text", "list", "link-button"],
  // 刀 B（r224）：section-band = 通栏版式段承接位（内容站骨架 = section-band × N 纵堆）
  // 刀 F（r230）：stat-band = 数据带形态的整块承接位（通栏色带 + 数字阵列；role 词表无 stat
  //   专席 ⇒ 数字带现落 section 摊平。版式壳 section-band 保持首位 = 多数 section 仍是普通段，
  //   数据带由 LLM 读块内容裁选；规则提案通道不动，同刀 B/C/E 口径等真机证据）
  // 刀 G（r231）：logo-marquee = 合作 logo 带形态的整块承接位（同 stat-band 判据：role 词表无
  //   marquee 专席 ⇒ 现落 section 摊平；三件并存，版式壳首位不动，LLM 读块内容裁选）
  // 刀 H（r232）：testimonial-wall = 证言墙形态的整块承接位（同判据：role 词表无 testimonial
  //   专席 ⇒ 现落 section 摊平成 avatar/text 碎片；四件并存，追加按落刀序、既有序位不重排）
  section: ["section-band", "stat-band", "logo-marquee", "testimonial-wall", "container", "text", "image", "list"],
  unknown: ["container", "text"],
};

/** 供类型收窄使用（避免调用方到处写 Extract<>） */
export type { BlockRole };
