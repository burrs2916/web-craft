/**
 * Stage 2 · 结构化 —— 采集产物（dom.json + computed.json）→ SiteIR 的确定性组装
 *
 * 账本定位：docs/网站反推为可运维组件-方案与账本 第五节 Stage 2 + 十三节 M1.5 后续。
 * 本模块是"区块切分"的骨架：
 *   1. 平坦节点表（采集器 i/p 索引）→ IrBlock 树（事实字段 + 内容提取）；
 *   2. 噪声剔除（不可见子树 / cookie 条 / 埋点容器 / 零面积）；
 *   3. 透明单子壳折叠（wrapper 爆炸是 Mapper token 爆炸的头号来源）；
 *   4. 重复归并（复用 repeats.ts 铁律：≥3 同构兄弟 → items 数组）；
 *   5. 语义区块分类（tag/aria/类名/几何/内容构成，全部留 roleSignals，不硬猜 → unknown）；
 *   6. SiteMap 对账（已采页 + 同源未采链接 → skipped，供 LEDGER 续采）。
 *
 * 设计约束：
 * - **确定性纯函数**：不读文件、不发请求、不碰 LLM。输入 = 已解析的采集 JSON；
 * - class/aria 等分类信号在构建期折算进 `roleSignals`（IrBlock 无 cls 字段，schema 不外扩）；
 * - Mapper（IR → 组件提案）在下一步，消费本模块产物；画布永远不直接吃原始 DOM。
 */
import i18n from "../../core/i18n";
import type {
  BlockRole,
  IrBlock,
  IrContent,
  IrFormContent,
  IrFormField,
  IrPage,
  IrStyleSummary,
  SiteIR,
  SiteMap,
  SiteMapPage,
  IrSource,
  IrUnresolved,
} from "../siteIr";
import { SITE_IR_VERSION } from "../siteIr";
import type { StyleSample } from "../types";
import { extractTheme } from "../theme/deriveTheme";
import { groupRepeats } from "./repeats";
import { dedupeSlug, slugFromPathname } from "./slug";

// ───────────────────────── 采集 JSON 的读端类型（与 collector_script.rs 严格对齐） ─────────────────────────

export interface CapturedDomNode {
  i: number;
  p: number;
  tag: string;
  sel: string;
  /** [x, y, width, height] 文档绝对坐标 */
  rect: [number, number, number, number];
  id?: string;
  cls?: string;
  disp: string;
  vis?: string;
  op?: number;
  attrs: Record<string, unknown>;
  txt?: string;
}

export interface CapturedLink {
  href: string;
  text: string;
  sameOrigin: boolean;
  anchor: boolean;
}

export interface CapturedMeta {
  title: string;
  description: string;
  favicon: string;
  url: string;
  contentWidth: number;
  contentHeight: number;
  dpr: number;
  viewport: number;
  links: CapturedLink[];
  images: Array<{ src: string; alt: string }>;
  stylesheets: string[];
}

export interface CapturedDomJson {
  meta: CapturedMeta;
  nodes: CapturedDomNode[];
}

export interface CapturedComputedJson {
  nodeStyles: Array<{ sel: string; viewport: number; style: IrStyleSummary }>;
  samples: StyleSample[];
  /** 采集端直采的 `:root` 自定义属性（`--primary: #ef9f27` 这类）—— 原站自己声明的令牌 */
  cssVars?: Record<string, string>;
}

export interface CapturedPageInput {
  pageSlug: string;
  dom: CapturedDomJson;
  computed?: CapturedComputedJson;
}

export interface BuildSiteIrOptions {
  /** 连续同构兄弟归并阈值，默认 3 */
  minRepeat?: number;
  /** 有样本时是否顺带跑主题推导，默认 true */
  withTheme?: boolean;
}

// ───────────────────────── 分类信号词表 ─────────────────────────

const HEADING_LEVEL: Record<string, 1 | 2 | 3 | 4 | 5 | 6> = {
  h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6,
};

/** 结构性跳过（数据已在别处采集）：option 的项文本在 select.attrs.options 里 */
const SKIP_STRUCT_TAGS = new Set(["option", "optgroup"]);

/** 顶层噪声容器（cookie 条 / 同意弹窗 / 埋点 / 分享组件）—— 只在 body 直接子层判定，避免误伤正文 */
const NOISE_HINT = /(cookie|consent|cmp[-_]?|onetrust|sharethis|addthis|google[-_]?adsense|adsbygoogle|tracker|facebook[-_]?like)/i;

/** 类名/ID 语义提示 → 区块角色（构建期折算进 roleSignals，classify 只读信号） */
const CLASS_ROLE_HINTS: Array<[RegExp, BlockRole]> = [
  [/hero|jumbot?ron|banner|above[-_]?the[-_]?fold/i, "hero"],
  [/(^|[-_\s])pricing|price[-_]?|plans?\b|tier/i, "pricing"],
  [/\bfaq\b|question[-_]?/i, "faq"],
  [/galler|portfolio|lightbox|carousel|slides?h?ow/i, "gallery"],
  [/(^|[-_\s])steps?\b|process[-_]?/i, "steps"],
  [/\bcta\b|subscribe|newsletter|signup/i, "cta"],
  [/features?|benefits?|services?|advantages?/i, "feature-grid"],
  [/testimonials?|reviews?|logos?|brands?|partners?/i, "list"],
  [/\bnav\b|menu/i, "nav"],
];

// 可折叠匿名壳白名单。**不含 section**：section 是区块切分的边界本身，
// 透明单子也必须保留（否则几何 hero 判定时区块已被折叠消灭）。
const WRAPPABLE_TAGS = new Set(["div", "span", "figure", "main", "article", "p", "ul", "ol", "li", "aside"]);
const LAYOUT_DISPLAYS = new Set(["flex", "inline-flex", "grid", "inline-grid", "table", "table-row"]);
const FORM_TAGS = new Set(["input", "select", "textarea", "button", "form"]);
const TRANSPARENT_BG = new Set(["", "transparent", "none", "rgba(0,0,0,0)", "rgba(0, 0, 0, 0)"]);

// ───────────────────────── 内部构建形态 ─────────────────────────

interface RawNode {
  n: CapturedDomNode;
  kids: RawNode[];
}

function isRendered(n: CapturedDomNode): boolean {
  if (n.disp === "none") return false;
  if (n.vis === "hidden" || n.vis === "collapse") return false;
  if (typeof n.op === "number" && n.op <= 0.01) return false;
  return true;
}

function rectOf(n: CapturedDomNode) {
  const [x, y, width, height] = Array.isArray(n.rect) ? n.rect : [0, 0, 0, 0];
  return { x: x || 0, y: y || 0, width: width || 0, height: height || 0 };
}

/** i 索引 → 节点（采集器按序 push，但不依赖该假设，显式建表）；顺带修脏父链 */
function indexTree(dom: CapturedDomJson): RawNode | null {
  const byI = new Map<number, CapturedDomNode>();
  for (const nd of dom.nodes ?? []) {
    if (typeof nd?.i === "number") byI.set(nd.i, nd);
  }
  const kidMap = new Map<number, CapturedDomNode[]>();
  let root: CapturedDomNode | null = null;
  for (const nd of byI.values()) {
    if (nd.p < 0 || !byI.has(nd.p)) {
      if (!root || nd.tag === "body") root = nd;
      continue;
    }
    const arr = kidMap.get(nd.p) ?? [];
    arr.push(nd);
    kidMap.set(nd.p, arr);
  }
  if (!root) return null;
  const build = (n: CapturedDomNode): RawNode => ({
    n,
    kids: (kidMap.get(n.i) ?? []).slice().sort((a, b) => a.i - b.i).map(build),
  });
  return build(root);
}

/**
 * CSS `display:contents` / 零面积布局壳的扁平化。
 *
 * 采集器按 DOM 父子关系记录节点，但这类壳**不产生盒子**：视觉上它的子节点直接属于父级。
 * 若不先上提，下面 prune() 的 areaZero 判据会把「壳 + 整棵可见子树」一起剪掉。
 * 真实事故：SvelteKit 输出 `<div style="display: contents">` 作为 body 下唯一子节点，
 * 全站 53 个节点、6 条链接、1 张 logo 全挂其下 → IR 只剩一个空 body → 反推草稿 0 组件。
 *
 * 只处理有可见子树的壳；零面积叶子仍留给 prune() 按原判据剪掉（脚本/埋点/占位）。
 * root（body）恒保留，避免多根时丢兄弟。
 */
function hoistLayoutShells(root: RawNode | null): RawNode | null {
  if (!root) return null;
  const walk = (node: RawNode): RawNode[] => {
    const kids = node.kids.flatMap(walk);
    const r = rectOf(node.n);
    const isShell = node.n.disp === "contents" || ((r.width <= 0 || r.height <= 0) && kids.length > 0);
    return isShell ? kids : [{ n: node.n, kids }];
  };
  return { n: root.n, kids: root.kids.flatMap(walk) };
}

/** 直接文本 + 子树文本（截断，与采集端 TXT_CAP 同量级） */
function subtreeText(raw: RawNode, cap = 300): string {
  let t = "";
  const walk = (r: RawNode) => {
    if (t.length > cap) return;
    if (r.n.txt) t += (t ? " " : "") + r.n.txt;
    r.kids.forEach(walk);
  };
  walk(raw);
  return t.replace(/\s+/g, " ").trim().slice(0, cap);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function buildFormContent(raw: RawNode): IrFormContent {
  const fields: IrFormField[] = [];
  let submitText: string | undefined;
  const walk = (r: RawNode) => {
    const t = r.n.tag;
    if (t === "input" || t === "textarea" || t === "select" || t === "button") {
      const a = r.n.attrs ?? {};
      const rawType = str(a.type) ?? (t === "textarea" ? "textarea" : t === "select" ? "select" : t === "button" ? "submit" : "text");
      if (rawType === "hidden") { r.kids.forEach(walk); return; }
      const typeMap: Record<string, IrFormField["type"]> = {
        text: "text", email: "email", password: "password", tel: "tel", number: "number",
        search: "text", url: "text", date: "date", file: "file", checkbox: "checkbox",
        radio: "radio", select: "select", textarea: "textarea", submit: "submit", button: "submit",
      };
      const mapped = typeMap[rawType] ?? "text";
      if (mapped === "submit") {
        if (!submitText) submitText = subtreeText(r, 40) || undefined;
      } else {
        const opts = Array.isArray(a.options) ? (a.options as unknown[]).filter((o): o is string => typeof o === "string") : undefined;
        const selIdx = a.selectedIndex;
        fields.push({
          type: mapped,
          name: str(a.name),
          label: str(a.ariaLabel),
          placeholder: str(a.placeholder),
          ...(opts && opts.length ? { options: opts } : {}),
          ...(mapped === "select" && typeof selIdx === "number" && Number.isInteger(selIdx) && selIdx >= 0
            ? { selectedIndex: selIdx }
            : {}),
          required: a.required === true ? true : undefined,
        });
      }
    }
    r.kids.forEach(walk);
  };
  walk(raw);
  const fa = str(raw.n.attrs?.action);
  const fm = str(raw.n.attrs?.method);
  return {
    kind: "form",
    ...(fa ? { action: fa } : {}),
    ...(fm ? { method: fm } : {}),
    fields,
    ...(submitText ? { submitText } : {}),
  };
}

/** 节点自身 → content（不含子节点；子节点各自成块） */
function contentOf(raw: RawNode, meta: CapturedMeta): IrContent[] {
  const { n } = raw;
  const a = n.attrs ?? {};
  const out: IrContent[] = [];
  if (HEADING_LEVEL[n.tag]) {
    const t = n.txt ?? subtreeText(raw, 160);
    if (t) out.push({ kind: "text", text: t, headingLevel: HEADING_LEVEL[n.tag] });
    return out;
  }
  switch (n.tag) {
    case "img": {
      const src = normalizeAssetUrl(str(a.src) ?? "", meta.url);
      if (src) out.push({ kind: "image", src, ...(str(a.alt) ? { alt: str(a.alt) } : {}) });
      break;
    }
    case "a": {
      const href = normalizeAssetUrl(str(a.href) ?? "", meta.url);
      if (href) {
        const text = n.txt ?? subtreeText(raw, 80);
        out.push({
          kind: "link",
          text,
          href,
          ...(href.startsWith("#") ? { anchor: true } : {}),
          ...(sameOriginAs(href, meta.url) ? { sameOrigin: true } : {}),
        });
      }
      break;
    }
    case "video": out.push({ kind: "media", mediaType: "video", src: str(a.src) ?? "" }); break;
    case "audio": out.push({ kind: "media", mediaType: "audio", src: str(a.src) ?? "" }); break;
    case "iframe": out.push({ kind: "media", mediaType: "embed", src: str(a.src) ?? "" }); break;
    case "form": out.push(buildFormContent(raw)); break;
    default: {
      const t = n.txt;
      if (t) out.push({ kind: "text", text: t });
    }
  }
  return out;
}

function sameOriginAs(href: string, pageUrl: string): boolean {
  try {
    return new URL(href, pageUrl).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

/**
 * 把采集到的资源/链接地址归一成"站内相对路径"。
 *
 * 反推本地静态服务用 loopback（http://127.0.0.1:<port>）投影参考站，采集层取的是
 * 浏览器绝对解析值（见 collector_script.rs）。服务一停这些地址就是死链。这里把
 * 与当前页同源（即同属反推本地服务）的绝对地址折回 `pathname + search`，使组件
 * config 里的 link/src 成为可存活的站内相对地址。外链（不同 origin）原样保留。
 *
 * 配合 local_serve 的部署根修正：入口改为按部署根（如 .svelte-kit/cloudflare）
 * 起服务后，同源地址的 pathname 直接是 `/zh/projects` 这类真实站点路径。
 */
function normalizeAssetUrl(href: string, pageUrl: string): string {
  if (!href) return href;
  try {
    const u = new URL(href, pageUrl);
    const pageOrigin = new URL(pageUrl).origin;
    if (u.origin === pageOrigin) {
      return `${u.pathname}${u.search}`;
    }
    return href;
  } catch {
    return href;
  }
}

/** class/id 命中记录（构建期完成，classify 不再摸 cls） */
function hintSignals(n: CapturedDomNode): string[] {
  const hay = `${n.id ?? ""} ${n.cls ?? ""}`;
  const sig: string[] = [];
  for (const [re, role] of CLASS_ROLE_HINTS) {
    const m = hay.match(re);
    if (m) sig.push(`hint=${role}:${String(m[0]).slice(0, 30)}`);
  }
  const ar = str(n.attrs?.ariaRole);
  if (ar) sig.push(`aria=${ar}`);
  return sig;
}

// ───────────────────────── 剪枝 / 折叠 ─────────────────────────

function prune(raw: RawNode, removed: IrUnresolved[], topChild: boolean, isRoot = false): RawNode | null {
  const n = raw.n;
  if (SKIP_STRUCT_TAGS.has(n.tag)) return null;
  if (!isRendered(n)) return null;
  const r = rectOf(n);
  const areaZero = r.width <= 0 || r.height <= 0;
  // body 是整页的容器，不因自身 rect 为 0 就丢掉全部子节点（零面积叶子的裁剪照旧）
  if (areaZero && !isRoot && !FORM_TAGS.has(n.tag)) return null;
  if (topChild && NOISE_HINT.test(`${n.id ?? ""} ${n.cls ?? ""}`)) {
    removed.push({ selector: n.sel, reason: "noise-removed" });
    return null;
  }
  const kids = raw.kids.flatMap((k) => {
    const p = prune(k, removed, false);
    return p ? [p] : [];
  });
  return { n, kids };
}

function styleTransparent(s?: IrStyleSummary): boolean {
  if (!s) return true;
  const bg = (s.backgroundColor ?? "").replace(/\s+/g, "").toLowerCase();
  if (bg && !TRANSPARENT_BG.has(bg)) return false;
  if (s.backgroundImage) return false;
  if ((s.borderTopWidthPx ?? 0) > 0) return false;
  if (s.boxShadow) return false;
  if (typeof s.opacity === "number" && s.opacity < 0.99) return false;
  if (Array.isArray(s.paddingPx) && s.paddingPx.some((v) => (v ?? 0) > 0)) return false;
  if (s.display && LAYOUT_DISPLAYS.has(s.display)) return false;
  return true;
}

/** 透明单子壳折叠：wrapper 只包一个可见孩子且自身无视觉贡献 → 用孩子替身 */
function collapse(b: IrBlock): IrBlock {
  const kids = b.children.map(collapse);
  const changed = kids.some((k, i) => k !== b.children[i]);
  const cur: IrBlock = changed ? { ...b, children: kids } : b;
  if (
    cur.children.length === 1 &&
    cur.content.length === 0 &&
    !cur.items &&
    !(cur.roleSignals && cur.roleSignals.length > 0) &&
    WRAPPABLE_TAGS.has(cur.tag) &&
    cur.provenance.sourceSelector !== "body" &&
    styleTransparent(cur.style)
  ) {
    const child = cur.children[0];
    return { ...child, roleSignals: [...(child.roleSignals ?? []), `collapsed=${cur.tag}`] };
  }
  return cur;
}

// ───────────────────────── 角色判定 ─────────────────────────

interface RoleCtx {
  vw: number;
  pageHeight: number;
  heroUsed: boolean;
  unresolved: IrUnresolved[];
}

function hasHint(b: IrBlock, role: BlockRole): boolean {
  return (b.roleSignals ?? []).some((s) => s.startsWith(`hint=${role}:`));
}

function hasAria(b: IrBlock, v: string): boolean {
  return (b.roleSignals ?? []).includes(`aria=${v}`);
}

function collectRoleFromContent(b: IrBlock): BlockRole {
  const kinds = new Set(b.content.map((c) => c.kind));
  if (kinds.has("form")) return "form";
  if (kinds.has("media") && !kinds.has("text")) return "media";
  if (kinds.size === 1 && kinds.has("image")) return "media";
  if (kinds.size === 1 && kinds.has("text")) return "text";
  if (kinds.size === 1 && kinds.has("link")) return "list";
  return "unknown";
}

function classify(b: IrBlock, depth: number, ctx: RoleCtx): BlockRole {
  const sig = (b.roleSignals ??= []);
  // 1. 结构标签与 aria（最强事实）
  if (b.tag === "header" || hasAria(b, "banner")) { sig.push("role=tag-header"); return "header"; }
  if (b.tag === "nav" || hasAria(b, "navigation")) { sig.push("role=tag-nav"); return "nav"; }
  if (b.tag === "footer" || hasAria(b, "contentinfo")) { sig.push("role=tag-footer"); return "footer"; }
  if (b.tag === "form" || b.content.some((c) => c.kind === "form") || hasAria(b, "search")) { sig.push("role=tag-form"); return "form"; }
  if (b.tag === "table") { sig.push("role=tag-table"); return "table"; }
  if (b.tag === "select") { sig.push("role=tag-select"); return "select"; }
  // 2. 归并组：items 数组天然承接自带 items 的语义组件（feature-grid/pricing/…）
  if (b.items && b.items.length > 0) {
    const order: BlockRole[] = ["pricing", "faq", "gallery", "steps", "cta", "feature-grid", "list"];
    for (const role of order) {
      if (hasHint(b, role)) {
        sig.push(`role=repeat-hint:${role}`);
        return role;
      }
    }
    const eachHasText = b.items.every((it) => it.content.some((c) => c.kind === "text") || (it.blocks ?? []).length > 0);
    const imgDominant = b.items.filter((it) => it.content.some((c) => c.kind === "image")).length / b.items.length >= 0.8;
    sig.push(`role=repeat:${b.items.length}`);
    return imgDominant && !eachHasText ? "gallery" : "feature-grid";
  }
  // 3. 类名/ID 提示
  for (const role of ["hero", "pricing", "faq", "gallery", "steps", "cta", "feature-grid", "list", "nav"] as BlockRole[]) {
    if (!hasHint(b, role)) continue;
    if (role === "hero" && ctx.heroUsed && depth > 1) continue;
    if (role === "hero") ctx.heroUsed = true;
    sig.push(`role=hint:${role}`);
    return role;
  }
  // 4. 几何 hero（首屏顶通栏 + 含大标题）—— 只在浅层判一次
  if (!ctx.heroUsed && depth <= 2) {
    const r = b.provenance.sourceRect;
    const wide = r.width >= ctx.vw * 0.7;
    const tall = r.height >= 200 && r.height <= ctx.pageHeight * 0.7;
    const atTop = r.y <= Math.max(120, ctx.pageHeight * 0.12);
    const hasBigHeading = subtreeHasHeading(b, 2);
    if (wide && tall && atTop && hasBigHeading) {
      ctx.heroUsed = true;
      sig.push("role=geometry-hero");
      return "hero";
    }
  }
  // 5. 内容构成（叶子/近叶）
  if (b.children.length === 0) {
    const byContent = collectRoleFromContent(b);
    if (byContent !== "unknown") {
      sig.push("role=content");
      return byContent;
    }
    if (b.tag === "svg" || b.tag === "canvas" || b.tag === "img") return "media";
    ctx.unresolved.push({ selector: b.provenance.sourceSelector, reason: "role-unknown-empty" });
    return "unknown";
  }
  // 浅层多子容器：结构分组，role=section（Mapper 按 children 继续下钻，不算猜）
  return "section";
}

function subtreeHasHeading(b: IrBlock, maxLevel: 1 | 2): boolean {
  for (const c of b.content) {
    if (c.kind === "text" && c.headingLevel && c.headingLevel <= maxLevel) return true;
  }
  return b.children.some((k) => subtreeHasHeading(k, maxLevel));
}

// ───────────────────────── 页装配 ─────────────────────────

/**
 * 源 DOM 属性是否含反向工程需要的关键键（目前仅原生 `<select>` 的 options）。
 * 命中才把整包 attrs 写进 IrBlock.attrs —— 绝大多数块无意义，默认不落盘以控制 IR 体积。
 */
function hasReverseRelevantAttrs(a: Record<string, unknown> | undefined): boolean {
  if (!a) return false;
  return Array.isArray(a.options) && a.options.length > 0;
}

function rawToBlock(raw: RawNode, meta: CapturedMeta, styleBySel: Map<string, IrStyleSummary>): IrBlock {
  const { n } = raw;
  const r = rectOf(n);
  const block: IrBlock = {
    id: `n${n.i}`,
    role: "section",
    tag: n.tag,
    provenance: {
      sourcePageUrl: meta.url,
      sourceSelector: n.tag === "body" || n.p < 0 ? "body" : n.sel,
      sourceRect: r,
    },
    content: contentOf(raw, meta),
    children: raw.kids.map((k) => rawToBlock(k, meta, styleBySel)),
    roleSignals: hintSignals(n),
  };
  if (hasReverseRelevantAttrs(n.attrs)) block.attrs = n.attrs;
  const st = styleBySel.get(n.sel);
  if (st) block.style = st;
  const t = subtreeText(raw);
  if (t) block.text = t;
  return block;
}

/** 脏 JSON 防御：meta 缺字段一律给中性兜底，不让 Stage 2 因单页脏数据抛异常 */
function normalizeMeta(m: CapturedMeta | undefined): CapturedMeta {
  return {
    title: m?.title ?? "",
    description: m?.description ?? "",
    favicon: m?.favicon ?? "",
    url: m?.url ?? "",
    contentWidth: Number.isFinite(m?.contentWidth) ? m!.contentWidth : 0,
    contentHeight: Number.isFinite(m?.contentHeight) ? m!.contentHeight : 0,
    dpr: m?.dpr ?? 1,
    viewport: Number.isFinite(m?.viewport) ? m!.viewport : 0,
    links: Array.isArray(m?.links) ? m!.links : [],
    images: Array.isArray(m?.images) ? m!.images : [],
    stylesheets: Array.isArray(m?.stylesheets) ? m!.stylesheets : [],
  };
}

export function buildIrPage(input: CapturedPageInput): IrPage {
  const { pageSlug, computed } = input;
  const meta = normalizeMeta(input.dom?.meta);
  const unresolved: IrUnresolved[] = [];
  const styleBySel = new Map<string, IrStyleSummary>();
  for (const ns of computed?.nodeStyles ?? []) styleBySel.set(ns.sel, ns.style);

  // display:contents / 零面积布局壳先扁平化，再剪枝 —— 顺序不能反，否则整棵可见子树被连坐剪掉
  const rootRaw = hoistLayoutShells(indexTree(input.dom ?? { meta, nodes: [] }));
  const pruned = rootRaw ? prune(rootRaw, unresolved, false, true) : null;
  if (!pruned) {
    if (rootRaw === null) unresolved.push({ selector: "body", reason: "capture-empty" });
    return {
      viewSlug: pageSlug,
      url: meta.url,
      viewport: { width: meta.viewport, height: meta.contentHeight },
      root: emptyRoot(meta),
      unresolved,
    };
  }
  const blocks = pruned.kids.flatMap((k) => {
    const p = prune(k, unresolved, true);
    return p ? [p] : [];
  });

  let tree: IrBlock = {
    id: "root",
    role: "section",
    tag: "body",
    provenance: { sourcePageUrl: meta.url, sourceSelector: "body", sourceRect: { x: 0, y: 0, width: meta.viewport, height: meta.contentHeight } },
    content: [],
    children: blocks.map((b) => rawToBlock(b, meta, styleBySel)),
  };
  tree = { ...tree, children: tree.children.map(collapse) };
  const { blocks: grouped, mergedGroups } = groupRepeats(tree.children, { minRepeat: 3 });
  tree = { ...tree, children: grouped };

  const ctx: RoleCtx = { vw: meta.viewport || 1440, pageHeight: meta.contentHeight || 1, heroUsed: false, unresolved };
  tree.children.forEach((b) => walkRoles(b, 1, ctx));

  const out: IrPage = {
    viewSlug: pageSlug,
    url: meta.url,
    viewport: { width: meta.viewport, height: meta.contentHeight },
    root: tree,
    unresolved,
  };
  if (meta.title || meta.description || meta.favicon) {
    out.meta = {
      ...(meta.title ? { title: meta.title } : {}),
      ...(meta.description ? { description: meta.description } : {}),
      ...(meta.favicon ? { favicon: meta.favicon } : {}),
    };
  }
  // mergedGroups 附在 root 的信号里，供 assemble 统计（不扩 SiteIR schema）
  (out.root.roleSignals ??= []).push(`merged=${mergedGroups}`);
  return out;
}

function emptyRoot(meta: CapturedMeta | undefined): IrBlock {
  return {
    id: "root",
    role: "section",
    tag: "body",
    provenance: { sourcePageUrl: meta?.url ?? "", sourceSelector: "body", sourceRect: { x: 0, y: 0, width: meta?.viewport ?? 0, height: 0 } },
    content: [],
    children: [],
  };
}

function walkRoles(b: IrBlock, depth: number, ctx: RoleCtx): void {
  b.role = classify(b, depth, ctx);
  b.children.forEach((k) => walkRoles(k, depth + 1, ctx));
  // 归并组的项内子树同样参与角色判定（Mapper 读 items 时也要语义）
  for (const it of b.items ?? []) {
    (it.blocks ?? []).forEach((k) => walkRoles(k, depth + 1, ctx));
  }
}

// ───────────────────────── SiteMap 与顶层 ─────────────────────────

function countBlocks(b: IrBlock): number {
  let c = 1;
  for (const k of b.children) c += countBlocks(k);
  for (const it of b.items ?? []) {
    for (const sub of it.blocks ?? []) c += countBlocks(sub);
  }
  return c;
}

export function buildSiteMap(pages: IrPage[], entryPageSlug: string, doms: CapturedDomJson[]): SiteMap {
  const taken = new Set<string>();
  const entries: SiteMapPage[] = pages.map((p) => {
    taken.add(p.viewSlug);
    return {
      url: p.url,
      viewSlug: p.viewSlug,
      ...(p.meta?.title ? { title: p.meta.title } : {}),
      isEntry: p.viewSlug === entryPageSlug,
      reachedVia: (p.viewSlug === entryPageSlug ? "entry" : "link") as "entry" | "link",
      status: "captured" as const,
    };
  });
  // 同源未采链接 → skipped（LEDGER 续采清单；按 slug 去重、封顶 50）
  // ⚠️ 必须先按**规范化路径**对已抓页去重（尾斜杠变体 /en/a/ 与 /en/a 是同一页）：
  // 否则 siteMap 出现「同一页两个 slug」（captured=terminal + skipped=en-projects-terminal），
  // buildRuleBlocksMap 的 pagePathToSlug 被后写的 skipped 覆盖 → 站内链接全指向
  // 不存在的 view_*（卡片死链、商城 CTA 承接门控失效、navbar 首页钉死）。
  const canonPath = (p: string): string => (p === "/" ? "/" : p.replace(/\/+$/, "") || "/");
  const capturedPaths = new Set(
    entries
      .filter((e) => e.status === "captured")
      .map((e) => {
        try {
          return canonPath(new URL(e.url).pathname);
        } catch {
          return e.url;
        }
      }),
  );
  const seen = new Set<string>();
  let added = 0;
  for (const dom of doms) {
    for (const l of dom?.meta?.links ?? []) {
      if (added >= 50) break;
      if (!l.sameOrigin || l.anchor) continue;
      let path = "";
      try {
        path = new URL(l.href).pathname;
      } catch {
        continue;
      }
      const cPath = canonPath(path);
      if (capturedPaths.has(cPath)) continue;
      const slug = slugFromPathname(path, entries.length + seen.size + 1);
      if (taken.has(slug) || seen.has(cPath)) continue;
      seen.add(cPath);
      added += 1;
      entries.push({
        url: new URL(path, l.href).href,
        viewSlug: dedupeSlug(slug, taken),
        isEntry: false,
        reachedVia: "link",
        status: "skipped",
        issue: i18n.t("reverse:buildSiteIr.issue_1"),
      });
    }
  }
  const entryIndex = Math.max(0, entries.findIndex((e) => e.isEntry));
  return { pages: entries, entryIndex };
}

export interface BuildSiteIrInput {
  jobId: string;
  source: IrSource;
  entryPageSlug: string;
  pages: CapturedPageInput[];
  options?: BuildSiteIrOptions;
}

export function buildSiteIr(input: BuildSiteIrInput): SiteIR {
  const irPages = input.pages.map((p) => buildIrPage(p));
  let mergedGroups = 0;
  let blockCount = 0;
  let unresolvedCount = 0;
  for (const p of irPages) {
    const sig = (p.root.roleSignals ?? []).find((s) => s.startsWith("merged="));
    mergedGroups += Number(sig?.slice(7)) || 0;
    blockCount += countBlocks(p.root);
    unresolvedCount += p.unresolved.length;
  }
  const siteMap = buildSiteMap(irPages, input.entryPageSlug, input.pages.map((p) => p.dom));

  const ir: SiteIR = {
    version: SITE_IR_VERSION,
    jobId: input.jobId,
    source: input.source,
    siteMap,
    pages: irPages,
    stats: {
      pageCount: irPages.length,
      blockCount,
      mergedGroups,
      unresolvedCount,
    },
  };

  const allSamples = input.pages.flatMap((p) => p.computed?.samples ?? []);
  if ((input.options?.withTheme ?? true) && allSamples.length > 0) {
    // :root 声明的 CSS 变量直采优先（多页合并：先到先得，同名取首个非空）
    const cssVars: Record<string, string> = {};
    for (const p of input.pages) {
      for (const [k, v] of Object.entries(p.computed?.cssVars ?? {})) {
        if (!(k in cssVars) && typeof v === "string" && v.trim().length > 0) cssVars[k] = v;
      }
    }
    ir.theme = extractTheme(allSamples, { cssVars });
  }
  return ir;
}
