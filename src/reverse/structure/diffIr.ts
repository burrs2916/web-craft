/**
 * SiteIR 回归对照内核（M12 · 纯函数，零运行时依赖）
 *
 * 解决的问题：反推落库之后，"上一个任务 ↔ 下一个任务"在运维侧的衔接 =
 * 定期回归采集出的新 SiteIR 与基线 SiteIR 之间到底变了什么。判定必须是
 * 确定性的（同输入字节级同输出），报告才可信、可重放、可 diff 自身。
 *
 * 设计原则（与 siteIr.ts 同一套思想）：
 * 1. **只吃 IR 事实**：页面/区块/归并项/主题令牌都是磁盘产物的字段，
 *    本文件不认识注册表、画布、提案——diff 的是"源站长什么样"，不是"映射好不好"。
 * 2. **按溯源键对齐**：同页内以 `provenance.sourceSelector` 为主键配对；
 *    重复 selector 按出现顺序加 `#n` 后缀（确定性，不合并、不猜）。
 * 3. **severity 是裁决入口**：structural（页面/区块增删、归并项数变化）意味着
 *    组件树要动；content（角色/文案变化）编辑器里改字段即可；
 *    cosmetic（只有主题令牌漂移）改站点主题即可；same 不打扰用户。
 * 4. **JSON 完整、MD 截断**：regression.json 是机器事实源（完整 changes），
 *    report 面向人/AI 摘要（上限截断并明示）。
 */
import i18n from "../../core/i18n";
import type { IrBlock, SiteIR } from "../siteIr";
import type { ThemeSpec } from "../types";

export const IR_DIFF_VERSION = 1 as const;

/** markdown 报告的区块变更条数上限（JSON 不截断） */
export const REGRESSION_MD_MAX_CHANGES = 400;

export type RegressionSeverity = "same" | "cosmetic" | "content" | "structural";
export type PageDiffStatus = "same" | "added" | "removed" | "changed";
export type BlockChangeKind =
  | "block-added"
  | "block-removed"
  | "role-changed"
  | "text-changed"
  | "items-changed";

export interface BlockChange {
  page: string;
  selector: string;
  kind: BlockChangeKind;
  /** added 只有 after；removed 只有 before */
  before?: string;
  after?: string;
}

export interface ThemeTokenChange {
  /** 点路径，如 brand.primary / type.fontSize.base */
  path: string;
  before: string | number;
  after: string | number;
}

export interface PageDiff {
  viewSlug: string;
  status: PageDiffStatus;
  /** 以下计数只属于"两侧都存在"的页（added/removed 页恒 0） */
  blocksAdded: number;
  blocksRemoved: number;
  blocksChanged: number;
}

export interface IrRegression {
  version: typeof IR_DIFF_VERSION;
  baseline: { jobId: string; sourceKind: string; entryUrl?: string; pageCount: number };
  current: { jobId: string; sourceKind: string; entryUrl?: string; pageCount: number };
  severity: RegressionSeverity;
  /** 按 viewSlug 升序，含两侧全部页面 */
  pages: PageDiff[];
  /** 按 (page, selector, kind) 升序，完整不截断 */
  changes: BlockChange[];
  theme: ThemeTokenChange[];
  stats: {
    pagesAdded: number;
    pagesRemoved: number;
    pagesChanged: number;
    blocksAdded: number;
    blocksRemoved: number;
    blocksChanged: number;
    themeChanged: number;
  };
}

// ───────────────────────── 展平 ─────────────────────────

/** 单区块的可比摘要（展平自 IrBlock，键 = 页内溯源 selector） */
interface FlatBlock {
  selector: string;
  role: string;
  /** 归一化文本（截断防超大），参与 text-changed 判定 */
  text: string;
  /** 归并项数（无 items 时为 -1，区分"0 项"与"不是归并块"） */
  itemCount: number;
}

/** 文本参与对比前的归一：连续空白压成单空格、截 200 字符（确定性） */
function flatText(b: IrBlock): string {
  const raw = (b.text ?? "").replace(/\s+/g, " ").trim();
  return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
}

/**
 * 展平一页的区块序列（树序 = 文档序，确定性）。
 * selector 冲突按出现顺序加 #n —— 源选择器归一化理论上可能撞车，
 * 撞了就按序配对，绝不静默丢弃（丢弃会被误判为 removed+added）。
 */
export function flattenPageBlocks(root: IrBlock): FlatBlock[] {
  const out: FlatBlock[] = [];
  const seen = new Map<string, number>();
  const key = (sel: string): string => {
    const n = (seen.get(sel) ?? 0) + 1;
    seen.set(sel, n);
    return n === 1 ? sel : `${sel}#${n}`;
  };
  const walk = (b: IrBlock): void => {
    out.push({
      selector: key(b.provenance?.sourceSelector ?? "(no-selector)"),
      role: b.role,
      text: flatText(b),
      itemCount: Array.isArray(b.items) ? b.items.length : -1,
    });
    for (const kid of b.children ?? []) walk(kid);
    // 归并项内的残余子树也在文档序里，参与同一套展平
    for (const item of b.items ?? []) for (const rest of item.blocks ?? []) walk(rest);
  };
  for (const kid of root.children ?? []) walk(kid);
  return out;
}

// ───────────────────────── 主题令牌展平 ─────────────────────────

/** ThemeSpec → 点路径的标量表（只比 polished 值；缺 side 返回空表） */
export function flattenTheme(theme: ThemeSpec | undefined): Map<string, string | number> {
  const out = new Map<string, string | number>();
  if (!theme) return out;
  const walkObj = (prefix: string, obj: unknown): void => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "string" || typeof v === "number") out.set(path, v);
      else if (v && typeof v === "object" && !Array.isArray(v)) walkObj(path, v);
      else if (Array.isArray(v)) {
        v.forEach((item, i) => {
          if (typeof item === "string" || typeof item === "number") out.set(`${path}[${i}]`, item);
        });
      }
    }
  };
  walkObj("", { brand: theme.brand, surface: theme.surface, text: theme.text, shape: theme.shape, type: theme.type });
  return out;
}

// ───────────────────────── 主 diff ─────────────────────────

function sideMeta(ir: SiteIR): IrRegression["baseline"] {
  return {
    jobId: ir.jobId ?? "",
    sourceKind: ir.source?.kind ?? "url",
    entryUrl: ir.source?.entryUrl,
    pageCount: ir.pages?.length ?? 0,
  };
}

/** 变化前/后值展示用的截断（selector 之外字段可能很长） */
function clip(s: string | undefined): string | undefined {
  if (s == null) return undefined;
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

export function diffSiteIr(baseline: SiteIR, current: SiteIR): IrRegression {
  const bPages = new Map<string, SiteIR["pages"][number]>();
  for (const p of baseline.pages ?? []) bPages.set(p.viewSlug, p);
  const cPages = new Map<string, SiteIR["pages"][number]>();
  for (const p of current.pages ?? []) cPages.set(p.viewSlug, p);

  const slugs = [...new Set([...bPages.keys(), ...cPages.keys()])].sort();
  const changes: BlockChange[] = [];
  const pages: PageDiff[] = [];
  const stats: IrRegression["stats"] = {
    pagesAdded: 0,
    pagesRemoved: 0,
    pagesChanged: 0,
    blocksAdded: 0,
    blocksRemoved: 0,
    blocksChanged: 0,
    themeChanged: 0,
  };

  for (const slug of slugs) {
    const b = bPages.get(slug);
    const c = cPages.get(slug);
    if (b && !c) {
      pages.push({ viewSlug: slug, status: "removed", blocksAdded: 0, blocksRemoved: 0, blocksChanged: 0 });
      stats.pagesRemoved++;
      continue;
    }
    if (!b && c) {
      pages.push({ viewSlug: slug, status: "added", blocksAdded: 0, blocksRemoved: 0, blocksChanged: 0 });
      stats.pagesAdded++;
      continue;
    }
    if (!b || !c) continue; // 理论上不可达

    const bFlat = flattenPageBlocks(b.root);
    const cFlat = flattenPageBlocks(c.root);
    // 展平的 key() 已保证 selector 页内唯一（撞车实例带 #n 后缀），直接按 key 配对
    const bMap = new Map(bFlat.map((f) => [f.selector, f] as const));
    const cMap = new Map(cFlat.map((f) => [f.selector, f] as const));
    const pageChanges: BlockChange[] = [];
    for (const cf of cFlat) {
      const bf = bMap.get(cf.selector);
      if (bf) {
        if (bf.role !== cf.role) {
          pageChanges.push({ page: slug, selector: cf.selector, kind: "role-changed", before: bf.role, after: cf.role });
        }
        if (bf.text !== cf.text) {
          pageChanges.push({ page: slug, selector: cf.selector, kind: "text-changed", before: clip(bf.text), after: clip(cf.text) });
        }
        if (bf.itemCount !== cf.itemCount) {
          pageChanges.push({
            page: slug,
            selector: cf.selector,
            kind: "items-changed",
            before: bf.itemCount >= 0 ? String(bf.itemCount) : "(none)",
            after: cf.itemCount >= 0 ? String(cf.itemCount) : "(none)",
          });
        }
      } else {
        pageChanges.push({ page: slug, selector: cf.selector, kind: "block-added", after: `${cf.role} "${clip(cf.text) ?? ""}"`.trim() });
      }
    }
    for (const bf of bFlat) {
      if (!cMap.has(bf.selector)) {
        pageChanges.push({ page: slug, selector: bf.selector, kind: "block-removed", before: `${bf.role} "${clip(bf.text) ?? ""}"`.trim() });
      }
    }

    const added = pageChanges.filter((x) => x.kind === "block-added").length;
    const removed = pageChanges.filter((x) => x.kind === "block-removed").length;
    const changed = pageChanges.length - added - removed;
    if (pageChanges.length > 0) stats.pagesChanged++;
    stats.blocksAdded += added;
    stats.blocksRemoved += removed;
    stats.blocksChanged += changed;
    pages.push({ viewSlug: slug, status: pageChanges.length > 0 ? "changed" : "same", blocksAdded: added, blocksRemoved: removed, blocksChanged: changed });
    changes.push(...pageChanges);
  }

  // 主题漂移（两侧都有 theme 才比；缺 side = 老作业没跑主题，不猜）
  const theme: ThemeTokenChange[] = [];
  const bT = flattenTheme(baseline.theme);
  const cT = flattenTheme(current.theme);
  if (bT.size > 0 && cT.size > 0) {
    for (const path of [...new Set([...bT.keys(), ...cT.keys()])].sort()) {
      const bv = bT.get(path);
      const cv = cT.get(path);
      if (bv !== cv && bv !== undefined && cv !== undefined) {
        theme.push({ path, before: bv, after: cv });
      }
    }
    stats.themeChanged = theme.length;
  }

  changes.sort((x, y) => (x.page !== y.page ? (x.page < y.page ? -1 : 1) : x.selector !== y.selector ? (x.selector < y.selector ? -1 : 1) : x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : 0));

  const structural =
    stats.pagesAdded > 0 || stats.pagesRemoved > 0 || stats.blocksAdded > 0 || stats.blocksRemoved > 0 ||
    changes.some((c) => c.kind === "items-changed");
  const content = changes.some((c) => c.kind === "role-changed" || c.kind === "text-changed");
  const severity: RegressionSeverity = structural ? "structural" : content ? "content" : theme.length > 0 ? "cosmetic" : "same";

  return {
    version: IR_DIFF_VERSION,
    baseline: sideMeta(baseline),
    current: sideMeta(current),
    severity,
    pages,
    changes,
    theme,
    stats,
  };
}

// ───────────────────────── 报告渲染 ─────────────────────────

const SEVERITY_LABEL: Record<RegressionSeverity, string> = {
  same: i18n.t("reverse:diffIr.same_1"),
  cosmetic: i18n.t("reverse:diffIr.cosmetic_2"),
  content: i18n.t("reverse:diffIr.content_3"),
  structural: i18n.t("reverse:diffIr.structural_4"),
};

const KIND_LABEL: Record<BlockChangeKind, string> = {
  "block-added": i18n.t("reverse:diffIr.s_5"),
  "block-removed": i18n.t("reverse:diffIr.s_6"),
  "role-changed": i18n.t("reverse:diffIr.s_7"),
  "text-changed": i18n.t("reverse:diffIr.s_8"),
  "items-changed": i18n.t("reverse:diffIr.s_9"),
};

/** 确定性渲染（无时间戳；时间由 LEDGER 记）。同 diff 两次渲染字节级一致。 */
export function renderRegressionMd(reg: IrRegression): string {
  const L: string[] = [];
  L.push(i18n.t("reverse:diffIr.s_10"));
  L.push("");
  L.push(i18n.t(`reverse:diffIr.t_11`, { p0: reg.baseline.jobId, p1: reg.baseline.sourceKind, p2: reg.baseline.pageCount }));
  L.push(i18n.t(`reverse:diffIr.t_12`, { p0: reg.current.jobId, p1: reg.current.sourceKind, p2: reg.current.pageCount }));
  L.push(i18n.t(`reverse:diffIr.t_13`, { p0: SEVERITY_LABEL[reg.severity] }));
  L.push("");
  L.push(
    i18n.t(`reverse:diffIr.t_14`) +
      i18n.t(`reverse:diffIr.t_15`) +
      i18n.t(`reverse:diffIr.t_16`),
  );
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_17"));
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_18"));
  L.push("| --- | --- |");
  L.push(i18n.t(`reverse:diffIr.t_19`, { p0: reg.stats.pagesAdded, p1: reg.stats.pagesRemoved }));
  L.push(i18n.t(`reverse:diffIr.t_20`, { p0: reg.stats.pagesChanged }));
  L.push(i18n.t(`reverse:diffIr.t_21`, { p0: reg.stats.blocksAdded, p1: reg.stats.blocksRemoved }));
  L.push(i18n.t(`reverse:diffIr.t_22`, { p0: reg.stats.blocksChanged }));
  L.push(i18n.t(`reverse:diffIr.t_23`, { p0: reg.stats.themeChanged }));
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_24"));
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_25"));
  L.push("| --- | --- | --- | --- | --- |");
  for (const p of reg.pages) {
    if (p.status === "same") continue;
    L.push(`| \`${p.viewSlug}\` | ${p.status} | ${p.blocksAdded} | ${p.blocksRemoved} | ${p.blocksChanged} |`);
  }
  if (reg.pages.every((p) => p.status === "same")) L.push(i18n.t("reverse:diffIr.s_26"));
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_27"));
  L.push("");
  const shown = reg.changes.slice(0, REGRESSION_MD_MAX_CHANGES);
  if (shown.length === 0) L.push(i18n.t("reverse:diffIr.s_28"));
  for (const c of shown) {
    const detail = c.before != null && c.after != null ? `${c.before} → ${c.after}` : (c.after ?? c.before ?? "");
    L.push(`- [${KIND_LABEL[c.kind]}] \`${c.page}\` \`${c.selector}\`${detail ? `：${detail}` : ""}`);
  }
  if (reg.changes.length > shown.length) {
    L.push(i18n.t(`reverse:diffIr.t_29`, { p0: reg.changes.length - shown.length }));
  }
  L.push("");
  L.push(i18n.t("reverse:diffIr.s_30"));
  L.push("");
  if (reg.theme.length === 0) L.push(i18n.t("reverse:diffIr.s_31"));
  for (const t of reg.theme) L.push(i18n.t(`reverse:diffIr.t_32`, { p0: t.path, p1: t.before, p2: t.after }));
  L.push("");
  return L.join("\n");
}
