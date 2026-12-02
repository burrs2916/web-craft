/**
 * Agent API bridge for the reverse-engineering pipeline (Phase 9, P0-A).
 *
 * Problem it solves: `src/reverse/*` already implements capture -> SiteIR ->
 * mapper -> SceneDSL, but that pipeline was only reachable from the in-app
 * wizard and the built-in `site_reverse` AI tool. An external agent talking to
 * `127.0.0.1:18755/canvas-ops` had NO reverse action at all, so it could only
 * rebuild a reference site component by component. This module is the whole
 * semantic layer of two new orchestrated actions:
 *
 *   - `reverse_inspect`  read side: probe a reference dir / existing job and
 *     expose every detail an agent needs (pages, links, per-view background,
 *     images/logo, theme, SEO metadata, unresolved items).
 *   - `reverse_from_dir` write side: run capture + the deterministic pipeline
 *     for a local project dir and hand back the SceneDSL draft as facts.
 *
 * Purity contract: this file imports NOTHING from Tauri, the editor store, the
 * registry or the pipeline. Every side effect is injected through `ReverseDeps`
 * so the whole decision layer can be tested in plain node. The host wires the
 * real Tauri commands; no second source of truth is introduced.
 *
 * DB WRITE RULE: `reverse_from_dir` produces a DRAFT on disk only. It never
 * creates a scene and never writes the editor store. Applying the draft is an
 * explicit, separate decision (wizard confirmation or canvas_ops writes).
 */

import { isSafeIdent, PRIMARY_CAPTURE_VIEWPORT } from "../reverse/capture/artifacts";
import { REVERSE_JOB_LAYOUT, reverseJobDir } from "../reverse/siteIr";
import { RULE_VERSION, STALE_MARKERS, type StaleMarker } from "../reverse/ruleVersion";

// ───────────────────────── argument gates ─────────────────────────

export interface ReverseInspectArgs {
  referenceDir?: string;
  jobId?: string;
  detail?: "summary" | "full";
}

export interface ReverseFromDirArgs {
  referenceDir: string;
  entry?: string;
  viewports?: number[];
  waitSecs?: number;
  jobId?: string;
}

/**
 * `reverse_remap` 只对**已有作业**重放管线，绝不起服务/开窗口重采。
 * forceRuleRemap 缺省 = true（动作名就是 remap）；显式 false = 按盘上现有提案
 * 只重放闸门与物化，不替换映射。
 */
export interface ReverseRemapArgs {
  jobId: string;
  forceRuleRemap: boolean;
}

/**
 * `reverse_apply` = 反推草稿**显式落库**的那一下（DB WRITE）。
 *
 * 为什么独立成动作：reverse_from_dir / reverse_remap 按 DB WRITE RULE 只产磁盘
 * 草稿，绝不自动建场景；外部 Agent 需要一条明确的、可被审计的入口来把某份草稿
 * 变成可编辑场景。调用本动作本身就代表用户已授权这次落库。
 */
export interface ReverseApplyArgs {
  jobId: string;
  /** 新场景名；缺省用草稿自带的 name */
  name?: string;
  /**
   * 显式新建卡片逃生口（2026-11-20 · 脏卡片治理）：缺省 false = 落库前按
   * metadata.localWorkDir 匹配现有场景（唯一命中 → 原地更新该网站，多命中 →
   * 拒绝不猜，零命中 → 新建）。只有外部 Agent 明确传 true 才跳过匹配强制新建。
   */
  createNew?: boolean;
}

interface GateOk<T> { ok: true; value: T }
interface GateFail { ok: false; error: string }

function absDir(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.startsWith("/") ? t : null;
}

export function gateReverseInspectArgs(args: Record<string, unknown>): GateOk<ReverseInspectArgs> | GateFail {
  let referenceDir: string | undefined;
  if (args.referenceDir !== undefined) {
    const d = absDir(args.referenceDir);
    if (d === null) return { ok: false, error: "WC_REVERSE_BAD_ARGS: referenceDir 必须是绝对路径" };
    referenceDir = d;
  }
  let jobId: string | undefined;
  if (args.jobId !== undefined && args.jobId !== null && String(args.jobId).trim()) {
    jobId = String(args.jobId).trim();
    if (!isSafeIdent(jobId)) {
      return { ok: false, error: `WC_REVERSE_BAD_ARGS: 非法 jobId ${jobId}` };
    }
  }
  if (!referenceDir && !jobId) {
    return { ok: false, error: "WC_REVERSE_BAD_ARGS: reverse_inspect 需要 {referenceDir} 或 {jobId}（至少一个）" };
  }
  const detail = args.detail === "full" ? "full" : "summary";
  return { ok: true, value: { referenceDir, jobId, detail } };
}

export function gateReverseFromDirArgs(args: Record<string, unknown>): GateOk<ReverseFromDirArgs> | GateFail {
  const referenceDir = absDir(args.referenceDir);
  if (!referenceDir) {
    return { ok: false, error: "WC_REVERSE_BAD_ARGS: reverse_from_dir 需要 {referenceDir:绝对路径}" };
  }
  let entry: string | undefined;
  if (args.entry !== undefined && args.entry !== null && String(args.entry).trim()) {
    const e = String(args.entry).trim();
    if (e.startsWith("/") || e.split("/").includes("..")) {
      return { ok: false, error: "WC_REVERSE_BAD_ARGS: entry 必须是项目根内的相对路径且不含 .." };
    }
    entry = e;
  }
  let viewports: number[] | undefined;
  if (Array.isArray(args.viewports)) {
    const nums = args.viewports.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0);
    if (nums.length === 0) {
      return { ok: false, error: "WC_REVERSE_BAD_ARGS: viewports 至少要有一个正数" };
    }
    viewports = [...new Set(nums)].sort((a, b) => a - b);
  }
  const waitSecs = typeof args.waitSecs === "number" && Number.isFinite(args.waitSecs)
    ? Math.max(5, Math.min(180, Math.floor(args.waitSecs)))
    : 60;
  let jobId: string | undefined;
  if (args.jobId !== undefined && args.jobId !== null && String(args.jobId).trim()) {
    jobId = String(args.jobId).trim();
    if (!isSafeIdent(jobId)) {
      return { ok: false, error: `WC_REVERSE_BAD_ARGS: 非法 jobId ${jobId}` };
    }
  }
  return { ok: true, value: { referenceDir, entry, viewports, waitSecs, jobId } };
}

/** 只收合法 jobId；其余键不是本动作的入参，宁可拒绝也不猜 */
export function gateReverseRemapArgs(args: Record<string, unknown>): GateOk<ReverseRemapArgs> | GateFail {
  let jobId: string | undefined;
  if (args.jobId !== undefined && args.jobId !== null && String(args.jobId).trim()) {
    jobId = String(args.jobId).trim();
    if (!isSafeIdent(jobId)) {
      return { ok: false, error: `WC_REVERSE_BAD_ARGS: 非法 jobId ${jobId}` };
    }
  }
  if (!jobId) {
    return { ok: false, error: "WC_REVERSE_BAD_ARGS: reverse_remap 需要 {jobId}（已有反推作业；可用 reverse_inspect 列作业，或 reverse_from_dir 新建作业）" };
  }
  const forceRuleRemap = args.forceRuleRemap === undefined ? true : args.forceRuleRemap === true;
  return { ok: true, value: { jobId, forceRuleRemap } };
}

/** 只收 jobId / name / createNew；其余键不是本动作的入参，宁可拒绝也不猜 */
export function gateReverseApplyArgs(args: Record<string, unknown>): GateOk<ReverseApplyArgs> | GateFail {
  let jobId: string | undefined;
  if (args.jobId !== undefined && args.jobId !== null && String(args.jobId).trim()) {
    jobId = String(args.jobId).trim();
    if (!isSafeIdent(jobId)) {
      return { ok: false, error: `WC_REVERSE_BAD_ARGS: 非法 jobId ${jobId}` };
    }
  }
  if (!jobId) {
    return { ok: false, error: "WC_REVERSE_BAD_ARGS: reverse_apply 需要 {jobId}（可用 reverse_inspect 列已有作业）" };
  }
  let name: string | undefined;
  if (args.name !== undefined && args.name !== null) {
    const n = String(args.name).trim();
    if (!n) return { ok: false, error: "WC_REVERSE_BAD_ARGS: name 给了空白串（省略该键即沿用草稿名）" };
    if (n.length > 80) return { ok: false, error: "WC_REVERSE_BAD_ARGS: name 最长 80 字符" };
    name = n;
  }
  let createNew: boolean | undefined;
  if (args.createNew !== undefined && args.createNew !== null) {
    if (typeof args.createNew !== 'boolean') {
      return { ok: false, error: 'WC_REVERSE_BAD_ARGS: createNew 必须是布尔值（true = 强制新建卡片；缺省 = 按绑定目录匹配现有场景原地更新）' };
    }
    createNew = args.createNew;
  }
  return { ok: true, value: { jobId, name, createNew } };
}

// ───────────────────────── artifact summary (the "expose every detail" part) ─────────────────────────

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function parseJson(text: string | null): unknown {
  if (text == null) return null;
  try { return JSON.parse(text); } catch { return null; }
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Compact background facts, same vocabulary as scene_inspect viewSignals.canvas. */
export function summarizeBackground(raw: unknown): Record<string, unknown> | null {
  const bg = obj(raw);
  if (!bg) return null;
  const grad = obj(bg.gradient);
  return {
    type: str(bg.type) ?? null,
    color: str(bg.color) ?? null,
    imageUrl: str(bg.imageUrl) || null,
    gradient: grad
      ? { direction: str(grad.direction) ?? null, colors: Array.isArray(grad.colors) ? grad.colors : [] }
      : null,
  };
}

/** Walk a parsed artifact and collect link-ish / image-ish facts without assuming a fixed shape. */
function collectFromNode(node: unknown, links: Array<Record<string, unknown>>, images: Array<Record<string, unknown>>, depth: number): void {
  if (depth > 12 || node == null) return;
  if (typeof node === "string") {
    const t = node.trim();
    if (t.startsWith("[") || t.startsWith("{")) {
      try { collectFromNode(JSON.parse(t), links, images, depth + 1); } catch { /* plain text */ }
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const x of node.slice(0, 400)) collectFromNode(x, links, images, depth + 1);
    return;
  }
  const o = obj(node);
  if (!o) return;
  const href = str(o.href);
  const linkType = str(o.linkType);
  if (href || linkType) {
    links.push({
      label: str(o.label) ?? str(o.text) ?? null,
      linkType: linkType ?? (href && href.startsWith("#") ? "anchor" : href ? "url" : null),
      target: href,
      newTab: o.newTab === true || o.target === "_blank" ? true : null,
    });
  }
  const src = str(o.src) ?? str(o.source) ?? str(o.imageUrl) ?? str(o.logoUrl);
  if (src) images.push({ source: src, alt: str(o.alt) ?? null });
  for (const [k, v] of Object.entries(o)) {
    if (k === "gradient" || k === "parent") continue;
    collectFromNode(v, links, images, depth + 1);
  }
}

/** SiteIR -> pages / SEO / stats / theme facts (read side, never guesses). */
export function summarizeSiteIr(raw: unknown): Record<string, unknown> | null {
  const ir = obj(raw);
  if (!ir) return null;
  const pages = arr(ir.pages).map((p) => {
    const o = obj(p) ?? {};
    const meta = obj(o.meta);
    return {
      viewSlug: str(o.viewSlug) ?? null,
      url: str(o.url) ?? null,
      isEntry: o.isEntry === true,
      status: str(o.status) ?? null,
      // 真实 IR 的 title 在 meta 内；摘要来源若是上层已摊平的形状则取顶层（零回归兼容）
      title: meta ? str(meta.title) ?? str(o.title) ?? null : str(o.title) ?? null,
      description: meta ? str(meta.description) ?? null : null,
      favicon: meta ? str(meta.favicon) ?? null : null,
      unresolvedCount: arr(o.unresolved).length,
    };
  });
  return {
    version: ir.version ?? null,
    jobId: str(ir.jobId) ?? null,
    pages,
    pageCount: pages.length,
    siteMapPages: arr(obj(ir.siteMap)?.pages).length,
    theme: obj(ir.theme) ?? null,
    stats: obj(ir.stats) ?? null,
  };
}

/**
 * IR 摘要 → 视图规划建议草案（design_guide 阶段③的产出底稿）。
 *
 * 只搬运 IR 里已有的事实：title → name、viewSlug → id、url.pathname → path、
 * isEntry/status → 来源与状态。绝不发明视图名或路由，也不做「该合并哪些页」的
 * 决策——那是 Agent 对照参考项目导航结构后的裁决（design_guide.views.derive）。
 */
export function viewPlanFromIr(ir: Record<string, unknown> | null): Array<Record<string, unknown>> {
  if (!ir) return [];
  const pages = arr(ir.pages).map((p) => obj(p)).filter((p): p is Record<string, unknown> => !!p);
  return pages.map((p) => {
    const slug = str(p.viewSlug) ?? "";
    const url = str(p.url) ?? "";
    let path: string | null = null;
    try { if (url) path = new URL(url).pathname || null; } catch { /* 非绝对 URL → null，不猜 */ }
    return {
      // summarizeSiteIr 摘要的 title 是顶层字段；detail:'full' 的原始 IR 里在 meta.title
      name: str(p.title) ?? str(obj(p.meta)?.title) ?? slug,
      id: slug ? `view_${slug}` : null,
      path,
      source: p.isEntry === true ? "entry" : p.status === "skipped" ? "siteMap/skipped（占位视图）" : "siteMap/captured",
      status: str(p.status) ?? null,
    };
  });
}

/** SceneDSL draft -> per-view background, components, metadata, links, images. */
export function summarizeSceneDraft(raw: unknown): Record<string, unknown> | null {
  const draft = obj(raw);
  if (!draft) return null;
  const links: Array<Record<string, unknown>> = [];
  const images: Array<Record<string, unknown>> = [];
  const views = arr(draft.views).map((v) => {
    const o = obj(v) ?? {};
    const cc = obj(o.canvasConfig);
    const meta = obj(cc?.metadata);
    const comps = arr(o.components);
    collectFromNode(comps, links, images, 0);
    return {
      id: str(o.id) ?? null,
      name: str(o.name) ?? null,
      path: str(o.path) ?? null,
      componentCount: comps.length,
      background: summarizeBackground(cc?.background),
      fitMode: str(cc?.fitMode) ?? null,
      metadata: meta
        ? { title: str(meta.title) ?? null, description: str(meta.description) ?? null, favicon: str(meta.favicon) ?? null }
        : null,
    };
  });
  return {
    views,
    componentCount: views.reduce((n, v) => n + (Number(v.componentCount) || 0), 0),
    links,
    images,
    backgroundCount: views.filter((v) => v.background !== null).length,
  };
}

// ───────────────────────── injected orchestration ─────────────────────────

/**
 * `runPipeline` 回包里 `reverse_remap` 需要的判读事实。
 * 刻意定义成本地结构子集，不 import 管线类型 —— 本文件保持零跨层运行时依赖。
 */
export interface ReversePipelineFacts {
  pages: number;
  views: number;
  accepted: number;
  degraded: number;
  rejected: number;
  needsReview: number;
  usedDiskBlocksMap: boolean;
  ruleRemapApplied: boolean;
  mergedLlmProposals: number;
  projectedUrlsRewritten: number;
  navLinksUpgraded: number;
  assetsInlined: number;
  assetsFailed: number;
  artifactsWritten: string[];
}

export interface ReverseDeps {
  detectProject(path: string): Promise<Record<string, unknown> | null>;
  jobList(): Promise<Record<string, unknown>>;
  jobScan(jobId: string): Promise<Record<string, unknown>>;
  /** null = artifact missing; throwing = real failure and must surface. */
  artifactRead(jobId: string, rel: string): Promise<string | null>;
  startCapture(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  captureStatus(jobId: string): Promise<Record<string, unknown>>;
  closeCapture(jobId: string): Promise<boolean>;
  /**
   * Runs the SAME deterministic pipeline the wizard and site_reverse use.
   * `options.forceRuleRemap` is the explicit stale-map invalidation switch;
   * returning readable facts is optional so older/test adapters stay valid.
   */
  runPipeline(
    jobId: string,
    workdirRoot: string,
    options?: { forceRuleRemap?: boolean; assetBaseUrl?: string },
  ): Promise<ReversePipelineFacts | void>;
  /** Absolute workdir root of the active scene (job artifacts live under it). */
  workdirRoot(): string;
  sleep(ms: number): Promise<void>;
  now(): number;
}

// fidelity.json 是结构化保真度账本：和 report.md 同源，但给 Agent 直接消费
// （needsReview 逐条 + code 分组 + 丢键 + 无样式证据），不必再从 markdown 挖。
const ARTIFACTS = ["source.json", "site.ir.json", "scene.draft.json", "blocks.map.json", "report.md", "fidelity.json"] as const;

async function readArtifacts(deps: ReverseDeps, jobId: string) {
  const out: Record<string, unknown> = {};
  const present: string[] = [];
  for (const rel of ARTIFACTS) {
    const text = await deps.artifactRead(jobId, rel);
    if (text == null) continue;
    present.push(rel);
    out[rel] = rel.endsWith(".md") ? text : parseJson(text) ?? text;
  }
  return { out, present };
}

/**
 * 旧作业规则版本检测：第三方 Agent 最容易踩的坑是拿旧产物里的 needs-review
 * 文案当当前能力限制（如 `link-button.borderEnabled` 其实早已改成 `borderWidth:0`）。
 *
 * 两条独立信号，任一命中即判 stale：
 *  1. fidelity.json 的 ruleVersion ≠ 当前 RULE_VERSION（新作业有版本，能精确比）；
 *  2. report.md 文本含已知废弃文案（老作业没有 fidelity.json，只能扫文本）。
 *
 * 只读不改：检测不触碰作业产物，刷新动作交给 Agent 显式调 reverse_remap。
 */
export interface RuleStaleReport {
  stale: boolean;
  currentRuleVersion: string;
  jobRuleVersion: string | null;
  /** 版本不一致但无废弃文案命中：信号一 */
  versionMismatch: boolean;
  /** 命中的废弃文案 → 当前修法；老作业也能拦住 */
  matchedMarkers: Array<{ marker: string; currentFix: string }>;
  howToRefresh: string;
}

function detectRuleStale(out: Record<string, unknown>): RuleStaleReport {
  const fidelity = obj(out["fidelity.json"]);
  const jobVersion = typeof fidelity?.ruleVersion === "string" ? fidelity.ruleVersion : null;
  const versionMismatch = jobVersion != null && jobVersion !== RULE_VERSION;
  const reportText = typeof out["report.md"] === "string" ? (out["report.md"] as string) : "";
  const matchedMarkers: StaleMarker[] = STALE_MARKERS.filter((m) => reportText.includes(m.marker));
  return {
    stale: versionMismatch || matchedMarkers.length > 0,
    currentRuleVersion: RULE_VERSION,
    jobRuleVersion: jobVersion,
    versionMismatch,
    matchedMarkers: matchedMarkers.map((m) => ({ marker: m.marker, currentFix: m.currentFix })),
    howToRefresh: versionMismatch || matchedMarkers.length > 0
      ? "这份作业由旧规则生成：needs-review 里的废弃文案不是当前能力限制。用 reverse_remap {jobId, forceRuleRemap:true} 按当前规则重放（不重采、不重问，LLM 作者档不回写），再读新 fidelity.json"
      : "规则版本一致，无需重映射",
  };
}

/**
 * 轮询采集对账：直到 `slugs` 中每个页面的**主视口**（PRIMARY_CAPTURE_VIEWPORT）进入
 * completed 或 failed，或等待超时。
 * `completed` / `failed` 返回对应 slug 集合；任一未了结即 `timedOut=true`。
 * 续采与首采共用，保证"首采只认 entry、续采只认本轮新页"的精确判据。
 *
 * 主视口语义（画布宽全站一致的硬约束）：页完成判定只认 (slug, 主视口) 配齐——
 * 次视口（768/390）尽力采集、不阻塞页级放行；旧偏差是"任一视口配齐即放行"，
 * 导致管线 pickViewport 退化到次视口宽 → 各视图画布 1440/768/390 漂移。
 */
async function waitForPages(
  deps: ReverseDeps,
  jobId: string,
  slugs: string[],
  waitSecs: number,
  warnings: string[],
): Promise<{ completed: Set<string>; failed: Set<string>; timedOut: boolean }> {
  const deadline = deps.now() + waitSecs * 1000;
  // 硬上限：即便 now() 被冻结，也按"每轮 sleep 500ms"的节奏在 ~waitSecs 秒后强制退出，
  // 杜绝无限轮询（续采页面永久卡住时必须有出口）。
  const maxIterations = Math.ceil(waitSecs * 2) + 4;
  const completed = new Set<string>();
  const failed = new Set<string>();
  const pending = new Set(slugs);
  let timedOut = true;
  let iter = 0;
  while (deps.now() < deadline && pending.size > 0 && iter < maxIterations) {
    iter += 1;
    try {
      const st = await deps.captureStatus(jobId);
      const job = obj(st.job);
      for (const c of arr(job?.completed)) {
        const s = obj(c)?.pageSlug;
        // 只有主视口 record 才算页完成；次视口 record 不放行（后台继续采到收尾 drain）。
        if (typeof s === "string" && Number(obj(c)?.viewport) === PRIMARY_CAPTURE_VIEWPORT) completed.add(s);
      }
      for (const f of arr(job?.failed)) {
        const s = obj(f)?.pageSlug;
        const vp = obj(f)?.viewport;
        // 主视口失败才判页失败；无 viewport 的旧记录保守判失败（避免无限等待）。
        if (typeof s === "string" && (vp == null || Number(vp) === PRIMARY_CAPTURE_VIEWPORT)) failed.add(s);
      }
    } catch (e) {
      warnings.push(`采集状态查询失败: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
    for (const s of [...pending]) {
      if (completed.has(s) || failed.has(s)) pending.delete(s);
    }
    if (pending.size === 0) { timedOut = false; break; }
    await deps.sleep(500);
  }
  // 若因迭代上限退出但仍有 pending：也算超时（诚实暴露"没采齐"）
  if (pending.size > 0) timedOut = true;
  return { completed, failed, timedOut };
}

/** captureStatus 里已完成**主视口**采集的 slug 集合（收尾对账用）。 */
async function completedPrimarySlugs(deps: ReverseDeps, jobId: string): Promise<Set<string>> {
  const st = await deps.captureStatus(jobId);
  const job = obj(st.job);
  const out = new Set<string>();
  for (const c of arr(job?.completed)) {
    const s = obj(c)?.pageSlug;
    if (typeof s === "string" && Number(obj(c)?.viewport) === PRIMARY_CAPTURE_VIEWPORT) out.add(s);
  }
  return out;
}

/** read side: probe + existing jobs + (optionally) one job's full artifact summary. */
export async function runReverseInspect(deps: ReverseDeps, args: ReverseInspectArgs): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = {
    source: "reverse-artifacts (read-only)",
    requestedReferenceDir: args.referenceDir ?? null,
    detail: args.detail,
    // 无 jobId 也给出稳定的空视图规划（外部 Agent 可无条件消费，不用判字段有无）
    viewPlan: [],
  };
  const warnings: string[] = [];

  if (args.referenceDir) {
    try {
      data.probe = await deps.detectProject(args.referenceDir);
    } catch (e) {
      warnings.push(`目录探测失败: ${e instanceof Error ? e.message : String(e)}`);
      data.probe = null;
    }
  }
  try {
    data.jobs = await deps.jobList();
  } catch (e) {
    warnings.push(`作业清单读取失败: ${e instanceof Error ? e.message : String(e)}`);
    data.jobs = null;
  }

  if (args.jobId) {
    data.jobId = args.jobId;
    try {
      data.jobScan = await deps.jobScan(args.jobId);
    } catch (e) {
      warnings.push(`作业扫描失败: ${e instanceof Error ? e.message : String(e)}`);
      data.jobScan = null;
    }
    const { out, present } = await readArtifacts(deps, args.jobId);
    data.artifactsPresent = present;
    const ir = summarizeSiteIr(out["site.ir.json"]);
    const draft = summarizeSceneDraft(out["scene.draft.json"]);
    data.ir = ir;
    data.draft = draft;
    // Flat, agent-friendly views of the details the user explicitly named.
    data.links = (draft?.links as unknown[]) ?? [];
    data.backgrounds = ((draft?.views as Array<Record<string, unknown>>) ?? []).map((v) => ({
      viewId: v.id, viewName: v.name, path: v.path, background: v.background, fitMode: v.fitMode,
    }));
    data.images = (draft?.images as unknown[]) ?? [];
    // 阶段③视图规划建议草案（2026-11-18 第二十一轮）：从 IR 的页面事实直接给出
    // 「名称 / id / path / 来源 / 状态」，Agent 按 design_guide.views.derive 核对后确认清单。
    // 只搬运采集事实、绝不发明视图名或路由——名字取页面 title，slug 取 viewSlug。
    data.viewPlan = viewPlanFromIr(ir);
    // 结构化保真度：无论 detail 都顶层回传，Agent 冷启动就能拿到 needs-review 明细；
    // detail:"full" 的 artifacts 里仍保留同一份原文（幂等，不是第二套口径）。
    data.fidelity = present.includes("fidelity.json") ? (out["fidelity.json"] ?? null) : null;
    data.fidelityAvailable = present.includes("fidelity.json");
    // 规则版本陈旧检测：旧作业残留的废弃 needs-review 文案不是当前能力限制，
    // 明确告诉 Agent 重映射，避免它照着旧文案做错误降级。
    data.ruleStale = detectRuleStale(out);
    if (args.detail === "full") data.artifacts = out;
    if (!present.includes("fidelity.json")) {
      warnings.push("缺 fidelity.json：该作业是旧版管线产物（needs-review 只在 report.md 文本里）；用 reverse_from_dir 重跑或 reverse_remap 刷新即可补上结构化账本");
    }
    if (!present.includes("site.ir.json")) {
      warnings.push("缺 site.ir.json：该作业还没跑过确定性管线（先 reverse_from_dir，或在向导里执行「生成预览」）");
    }
  }

  data.warnings = warnings;
  data.nextActions = [
    "【先读源码全貌】直接读 referenceDir 源码目录（路由 src/routes、数据模块如 src/lib/projects.ts、组件模板）拿页面清单与业务目标链接；本作业的 site.ir.json 只是采集到的 DOM 骨架，source.json 的 localPath/deployRoot 指向构建产物（仅供起服务采集），都不是参考项目全貌——只读 IR 会漏掉源码里的业务数据和外链",
    "reverse_from_dir {referenceDir} 从本地参考项目一键触发采集 + 确定性管线，产出 scene.draft.json（只落作业目录，不改当前场景）",
    "reverse_inspect {jobId, detail:'full'} 读同一作业的全量反推产物（IR / 提案 / 草稿 / 报告原文）",
    "草稿不自动落库：确认后用 scene_reset + plan_apply 按 draft 装配，或在导入向导里由用户确认落库",
  ];
  return data;
}

/** write side: capture a local dir, run the pipeline, hand back the draft facts. */
/** 从 startCapture 回包取**静态 serve**基址（资产内联据此 fetch 同源资源；ingestUrl 是 sink 门，不可用） */
function assetBaseOf(started: unknown): string {
  const o = (started ?? {}) as Record<string, unknown>;
  if (typeof o.entryUrl === "string" && /^https?:\/\//i.test(o.entryUrl)) return o.entryUrl;
  const src = (o.source ?? {}) as Record<string, unknown>;
  if (typeof src.servedFrom === "string" && /^https?:\/\//i.test(src.servedFrom)) return src.servedFrom;
  return "";
}

export async function runReverseFromDir(deps: ReverseDeps, args: ReverseFromDirArgs): Promise<Record<string, unknown>> {
  const jobId = args.jobId ?? `agent-reverse-${deps.now()}`;
  if (!isSafeIdent(jobId)) {
    return { ok: false, error: `WC_REVERSE_BAD_ARGS: 非法 jobId ${jobId}` };
  }
  const viewports = args.viewports ?? [1440, 768, 390];
  const workdirRoot = deps.workdirRoot();
  const jobDir = `${workdirRoot.replace(/\/$/, "")}/${reverseJobDir(jobId)}`;
  const captureRoot = `${jobDir}/${REVERSE_JOB_LAYOUT.captureDir}`;
  const warnings: string[] = [];

  // 续采上限：防止无限爬（如带 query 的日历页反复产 skipped）。attemptedSlugs 兜底同 slug 不重采。
  const TOTAL_PAGE_CAP = 30;
  const MAX_ROUNDS = 4;
  const capturedSlugs = new Set<string>();
  const attemptedSlugs = new Set<string>();
  // slug → 页面采集 URL：主视口补采（收尾对账）需要按原 URL 重新打开该页。
  const slugUrl = new Map<string, string>();

  let probe: Record<string, unknown> | null = null;
  try {
    probe = await deps.detectProject(args.referenceDir);
  } catch (e) {
    return { ok: false, error: `WC_REVERSE_PROBE_FAILED: ${e instanceof Error ? e.message : String(e)}` };
  }

  const source: Record<string, unknown> = {
    kind: "local-dir",
    localPath: args.referenceDir,
    ...(args.entry ? { entry: args.entry } : {}),
  };

  // ── 首采入口页（append=false：按 jobId 重建作业）──
  let started: Record<string, unknown>;
  try {
    started = await deps.startCapture({
      jobId, captureRoot, url: "", pageSlug: "home", viewports, source,
    });
  } catch (e) {
    return { ok: false, error: `WC_REVERSE_CAPTURE_FAILED: ${e instanceof Error ? e.message : String(e)}` };
  }

  // 资产内联基址：必须用**静态 serve**地址（started.entryUrl，静态文件在这里），
  // 不能用 ingestUrl —— ingest 走 sink 端口，只服务 /ingest 路径，静态资源一律 404
  // （实测：logo.svg 内联「成功 0 · 失败 1」的根因）。
  const assetBaseUrl = assetBaseOf(started);

  const entryWait = await waitForPages(deps, jobId, ["home"], args.waitSecs!, warnings);
  if (entryWait.timedOut || !entryWait.completed.has("home")) {
    await deps.closeCapture(jobId).catch(() => false);
    return {
      ok: false,
      jobId, jobDir, referenceDir: args.referenceDir, probe,
      capture: { started, completed: entryWait.completed.size, expected: viewports.length, failed: entryWait.failed.size, timedOut: entryWait.timedOut, viewports },
      error: `WC_REVERSE_CAPTURE_TIMEOUT: ${args.waitSecs}s 内没有采集齐入口页（completed=${entryWait.completed.size}, failed=${entryWait.failed.size}）；未跑管线、未生成草稿、未改动当前场景`,
      warnings,
      howToContinue: "确认参考项目能本地构建/起服务后重试 reverse_from_dir {referenceDir, waitSecs:120}；或 reverse_inspect {jobId} 看作业产物",
    };
  }
  capturedSlugs.add("home");
  slugUrl.set("home", assetBaseUrl);

  // ── 首跑管线：发现同源未采链接（skipped）并产出初始 IR/草稿 ──
  try {
    await deps.runPipeline(jobId, workdirRoot, assetBaseUrl ? { assetBaseUrl } : undefined);
  } catch (e) {
    await deps.closeCapture(jobId).catch(() => false);
    return {
      ok: false,
      jobId, jobDir, referenceDir: args.referenceDir, probe,
      capture: { started, completed: capturedSlugs.size, expected: viewports.length, failed: 0, timedOut: false, viewports },
      error: `WC_REVERSE_PIPELINE_FAILED: ${e instanceof Error ? e.message : String(e)}`,
      warnings,
      howToContinue: "先 reverse_inspect {jobId} 看产物与 LEDGER，修好目录/注册表后重试；未生成草稿、未改动当前场景",
    };
  }

  // ── 续采闭环：逐轮把 skipped 的同源页面采齐，重跑管线并入 IR，直到穷尽或触顶 ──
  let round = 0;
  while (round < MAX_ROUNDS && capturedSlugs.size < TOTAL_PAGE_CAP) {
    const { out } = await readArtifacts(deps, jobId);
    const siteIrRaw = obj(out["site.ir.json"]);
    const allPages = arr(obj(siteIrRaw?.siteMap)?.pages).map((p) => obj(p));

    // canonical URL：去 trailing slash（根路径除外）+ 保留 query，用于识别
    // trailing-slash 变体（/en vs /en/）与同源重复页，避免续采出重复视图。
    const canon = (u: unknown): string => {
      if (typeof u !== "string") return "";
      try {
        const uu = new URL(u);
        let path = uu.pathname;
        if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
        return `${uu.protocol}//${uu.host}${path}${uu.search}`;
      } catch {
        return u;
      }
    };

    // 已采页的 canonical 集合：同源变体（如 /en/ 与 /en）视为同一页，跳过续采。
    const capturedCanon = new Set(
      allPages
        .filter((p): p is Record<string, unknown> => !!p && p.status === "captured" && typeof p.url === "string")
        .map((p) => canon(p.url as string)),
    );
    const seenCanon = new Set<string>();

    const skipped = allPages
      .filter((p): p is Record<string, unknown> =>
        !!p &&
        p.status === "skipped" &&
        typeof p.viewSlug === "string" &&
        typeof p.url === "string" &&
        !capturedSlugs.has(p.viewSlug as string) &&
        !attemptedSlugs.has(p.viewSlug as string) &&
        /^https?:\/\//i.test(p.url as string))
      .map((p) => ({ slug: p.viewSlug as string, url: p.url as string, c: canon(p.url as string) }))
      .filter((p) => {
        if (!p.c) return false;
        if (capturedCanon.has(p.c)) return false; // 同源 canonical 已采（trailing-slash 等变体）
        if (seenCanon.has(p.c)) return false; // 本轮内去重
        seenCanon.add(p.c);
        return true;
      })
      .slice(0, TOTAL_PAGE_CAP - capturedSlugs.size)
      .map(({ slug, url }) => ({ slug, url }));

    if (skipped.length === 0) break;

    for (const p of skipped) {
      attemptedSlugs.add(p.slug);
      slugUrl.set(p.slug, p.url);
      try {
        await deps.startCapture({
          jobId, captureRoot, url: p.url, pageSlug: p.slug, viewports, source,
          pageUrl: p.url, append: true,
        });
      } catch (e) {
        warnings.push(`续采页面 ${p.slug} 启动失败: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const wait = await waitForPages(deps, jobId, skipped.map((s) => s.slug), Math.max(args.waitSecs!, 60), warnings);
    for (const s of skipped) {
      if (wait.completed.has(s.slug)) capturedSlugs.add(s.slug);
      else if (wait.failed.has(s.slug)) {
        warnings.push(`续采页面 ${s.slug} 采集失败（404/超时），已留在管线 skipped 清单，跳过`);
      }
    }
    if (wait.timedOut) {
      warnings.push("续采轮次超时：部分子页未采齐，终产物可能少于源站真实页数");
    }
    round++;

    // 采到新页 → 重跑管线，把新 dom.json 并入 IR 并重新对账 skipped 清单
    try {
      await deps.runPipeline(jobId, workdirRoot, assetBaseUrl ? { assetBaseUrl } : undefined);
    } catch (e) {
      warnings.push(`续采后管线重跑失败: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
  }

  // ── 主视口对账 + 补采：画布宽全站一致的硬闸 ──
  // waitForPages 放行时已保证主视口配齐；这里做最终对账，兜住 captureStatus
  // 抖动等边缘——缺主视口的页必须按原 URL append 补采 1440，否则管线
  // pickViewport 会静默退化到次视口宽 → 各视图画布 1440/768/390 漂移
  // （编辑区画忽宽忽窄的直接根因）。补采仍失败 → 放弃该页（占位视图承接）。
  let primarySlugs = new Set<string>();
  try {
    primarySlugs = await completedPrimarySlugs(deps, jobId);
  } catch (e) {
    warnings.push(`主视口对账查询失败: ${e instanceof Error ? e.message : String(e)}`);
  }
  const missingPrimary = [...capturedSlugs].filter((s) => !primarySlugs.has(s));
  for (const slug of missingPrimary) {
    const url = slugUrl.get(slug) ?? "";
    if (!/^https?:\/\//i.test(url)) {
      warnings.push(`页面 ${slug} 缺主视口（1440）样本且无法定位采集 URL，已放弃该页（占位视图承接）`);
      capturedSlugs.delete(slug);
      continue;
    }
    try {
      await deps.startCapture({
        jobId, captureRoot, url, pageSlug: slug,
        viewports: [PRIMARY_CAPTURE_VIEWPORT], source,
        pageUrl: url, append: true,
      });
    } catch (e) {
      warnings.push(`页面 ${slug} 主视口补采启动失败: ${e instanceof Error ? e.message : String(e)}`);
      capturedSlugs.delete(slug);
      continue;
    }
    const rewait = await waitForPages(deps, jobId, [slug], Math.max(args.waitSecs!, 60), warnings);
    if (!rewait.completed.has(slug)) {
      warnings.push(`页面 ${slug} 主视口补采仍未配齐，已放弃该页（占位视图承接）`);
      capturedSlugs.delete(slug);
    }
  }

  // ── 次视口收尾 drain：主视口已定版，剩余视口（768/390）尽力等待落盘 ──
  // 判据 = expected 中每项都出现在 completed 或 failed（error 路径 Rust 端不移除
  // expected，必须显式对账）。不阻塞成败；超时仅留痕，主视口产物不受影响。
  const drainSecs = Math.min(args.waitSecs!, 60);
  const drainDeadline = deps.now() + drainSecs * 1000;
  const drainMaxIter = Math.ceil(drainSecs * 2) + 4;
  let drained = false;
  for (let i = 0; i < drainMaxIter && deps.now() < drainDeadline; i += 1) {
    try {
      const st = await deps.captureStatus(jobId);
      const job = obj(st.job);
      const done = new Set<string>();
      for (const c of arr(job?.completed)) {
        const s = obj(c)?.pageSlug;
        if (typeof s === "string") done.add(`${s}@${Number(obj(c)?.viewport)}`);
      }
      for (const f of arr(job?.failed)) {
        const s = obj(f)?.pageSlug;
        if (typeof s === "string") done.add(`${s}@${Number(obj(f)?.viewport)}`);
      }
      const outstanding = arr(job?.expected)
        .map((e) => `${String(obj(e)?.pageSlug)}@${Number(obj(e)?.viewport)}`)
        .filter((k) => !done.has(k));
      if (outstanding.length === 0) { drained = true; break; }
    } catch {
      break; // 状态查询失败：放弃 drain 进收尾（次视口缺失不阻塞成败）
    }
    await deps.sleep(500);
  }
  if (!drained) {
    warnings.push("次视口收尾等待超时：部分 768/390 样本未落盘（主视口产物与画布统一性不受影响）");
  }

  // 收尾：关窗 + 停本地服务 + 出登记表（产物保留）
  await deps.closeCapture(jobId).catch(() => false);

  const { out, present } = await readArtifacts(deps, jobId);
  const ir = summarizeSiteIr(out["site.ir.json"]);
  const draft = summarizeSceneDraft(out["scene.draft.json"]);
  return {
    ok: true,
    jobId,
    jobDir,
    referenceDir: args.referenceDir,
    probe,
    capture: { started, completed: capturedSlugs.size, expected: viewports.length, failed: 0, timedOut: false, viewports },
    pagesCaptured: capturedSlugs.size,
    continuationRounds: round,
    artifactsPresent: present,
    ir,
    draft,
    links: (draft?.links as unknown[]) ?? [],
    backgrounds: ((draft?.views as Array<Record<string, unknown>>) ?? []).map((v) => ({
      viewId: v.id, viewName: v.name, path: v.path, background: v.background, fitMode: v.fitMode,
    })),
    images: (draft?.images as unknown[]) ?? [],
    report: typeof out["report.md"] === "string" ? out["report.md"] : null,
    // 结构化保真度：与 report 同源，Agent 直接消费 needsReview/丢键/无样式证据
    fidelity: present.includes("fidelity.json") ? (out["fidelity.json"] ?? null) : null,
    warnings,
    note: "产物只落在反推作业目录，绝不自动写入当前场景或数据库（DB WRITE RULE）。多页站点会沿同源链接自动续采直到穷尽或触顶",
    howToApply: [
      "reverse_inspect {jobId, detail:'full'} 读全量产物后自行裁决",
      "确认复刻方案后用 scene_reset（confirm:true）清残留，再用 plan_apply 依 draft 装配",
      "或让用户在「我的网站 → 导入为可运维网站」向导里确认落库",
    ],
  };
}

/**
 * write side WITHOUT capture: replay the deterministic pipeline for an EXISTING job.
 *
 * Why a separate action instead of a flag on `reverse_from_dir`: that action
 * always starts a loopback capture (append=false rebuilds the job), so it cannot
 * express "the capture is fine, only the mapper changed". `reverse_remap` never
 * opens a window and never starts a server — it re-reads the on-disk capture
 * facts and re-runs Stage 2→5, optionally invalidating the stale blocks.map.json.
 *
 * Honesty contract: a failed pipeline returns {ok:false} with the real error,
 * never a success envelope around an empty draft. DB WRITE RULE still holds.
 */
export async function runReverseRemap(
  deps: ReverseDeps,
  args: ReverseRemapArgs,
): Promise<Record<string, unknown>> {
  const { jobId, forceRuleRemap } = args;
  const workdirRoot = deps.workdirRoot();
  const jobDir = `${workdirRoot.replace(/\/$/, "")}/${reverseJobDir(jobId)}`;
  let facts: ReversePipelineFacts | void;
  try {
    facts = await deps.runPipeline(jobId, workdirRoot, { forceRuleRemap });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const noCapture = msg.includes("WC_REVERSE_NO_CAPTURE");
    return {
      ok: false, jobId, jobDir, forceRuleRemap,
      error: `WC_REVERSE_REMAP_FAILED: ${msg}`,
      howToContinue: noCapture
        ? "该作业没有采齐的页面样本：用 reverse_from_dir {referenceDir, waitSecs} 重新采集，或换一个已采齐的 jobId"
        : "reverse_inspect {jobId, detail:'full'} 读产物与 LEDGER 后再重试；本次未改动当前场景与数据库",
      note: "未生成新草稿、未改动当前场景与数据库（DB WRITE RULE）",
    };
  }
  const { out, present } = await readArtifacts(deps, jobId);
  const ir = summarizeSiteIr(out["site.ir.json"]);
  const draft = summarizeSceneDraft(out["scene.draft.json"]);
  return {
    ok: true,
    jobId, jobDir, forceRuleRemap,
    // null = 运行期没回传判读事实（老适配器）；绝不编造读数
    pipeline: facts ?? null,
    artifactsPresent: present,
    ir,
    draft,
    links: (draft?.links as unknown[]) ?? [],
    report: typeof out["report.md"] === "string" ? out["report.md"] : null,
    // 结构化保真度：重映射后重放的账本，Agent 据此判断「哪些降级是组件能力缺口」
    fidelity: present.includes("fidelity.json") ? (out["fidelity.json"] ?? null) : null,
    note: forceRuleRemap
      ? "已忽略盘上陈旧 blocks.map.json，按当前规则版 Mapper 重生成并重放闸门/物化；不重采、不重问，LLM 作者档绝不回写"
      : "按盘上现有 blocks.map.json 重放闸门与物化；未替换映射",
    warning: "产物只落反推作业目录，绝不自动创建场景或写入编辑器（DB WRITE RULE）",
    nextActions: [
      "reverse_inspect {jobId, detail:'full'} 读全量产物与 needs-review",
      "确认复刻方案后用 scene_reset（confirm:true）清残留，再用 plan_apply 依 draft 装配",
      "要把这份草稿落库成可编辑场景：reverse_apply {jobId}（显式 DB WRITE，也可用「我的网站 → 导入为可运维网站」向导）",
    ],
  };
}

/**
 * 落库动作的注入面：只有读产物 + 真正 apply 两件事。
 *
 * 与 `ReverseDeps` 分开是为了零回归 —— 现有三个反推动作的假 deps 夹具一个字
 * 都不用改。`applySceneDraft` 由 host 注入，复用向导同一条
 * `parseSceneDraftJson → prepareImportedScene → createScene` 通道，不造第二实现。
 */
export interface ReverseApplyDeps {
  /** null = 产物不存在；抛错 = 真失败，必须冒到回包里 */
  artifactRead(jobId: string, rel: string): Promise<string | null>;
  /** 返回落库后的场景事实（含 mode: 'created' | 'updated'），由调用方如实回显 */
  applySceneDraft(text: string, name?: string, createNew?: boolean): Promise<Record<string, unknown>>;
  workdirRoot(): string;
}

/**
 * 把一份已有作业的 `scene.draft.json` 落库成可编辑场景。
 *
 * 诚实性：产物缺失 / 草稿不是合法场景（缺 views 或空）/ 落库抛异常，
 * 一律回 {ok:false} + howToContinue，绝不拿空草稿包一个成功信封。
 * 这是本模块**唯一**会触发 DB WRITE 的动作，调用即视为用户已授权。
 */
export async function runReverseApply(
  deps: ReverseApplyDeps,
  args: ReverseApplyArgs,
): Promise<Record<string, unknown>> {
  const { jobId, name, createNew } = args;
  const workdirRoot = deps.workdirRoot();
  const jobDir = `${workdirRoot.replace(/\/$/, "")}/${reverseJobDir(jobId)}`;
  const text = await deps.artifactRead(jobId, "scene.draft.json");
  if (text == null) {
    return {
      ok: false, jobId, jobDir,
      error: "WC_REVERSE_APPLY_NO_DRAFT: 该作业没有 scene.draft.json",
      howToContinue: "先 reverse_from_dir {referenceDir} 产出草稿，或 reverse_remap {jobId} 重放管线；reverse_inspect {jobId} 可看现有产物清单",
      note: "未创建场景、未改数据库",
    };
  }
  const draft = obj(parseJson(text));
  if (!draft || !Array.isArray(draft.views) || draft.views.length === 0) {
    return {
      ok: false, jobId, jobDir,
      error: "WC_REVERSE_APPLY_BAD_DRAFT: scene.draft.json 不是可导入的场景草稿（缺 views 或为空）",
      howToContinue: "reverse_inspect {jobId, detail:'full'} 读产物原文；必要时 reverse_remap {jobId, forceRuleRemap:true} 重出草稿",
      note: "未创建场景、未改数据库；残缺草稿不会强制落库",
    };
  }
  let scene: Record<string, unknown>;
  try {
    scene = await deps.applySceneDraft(text, name, createNew);
  } catch (e) {
    return {
      ok: false, jobId, jobDir,
      error: `WC_REVERSE_APPLY_FAILED: ${e instanceof Error ? e.message : String(e)}`,
      note: "落库失败；未对编辑器状态做二次改动",
    };
  }
  const updated = scene.mode === "updated";
  return {
    ok: true, jobId, jobDir,
    scene,
    draftViews: draft.views.length,
    note: updated
      ? "该绑定目录已有对应网站：本次落库为原地更新（保留 id/name/绑定与发布配置），未新建卡片；这是外部 Agent 显式请求的 DB WRITE"
      : "已把该作业的 scene.draft.json 落库为一个新场景（createScene 会把它设为活动场景）；这是外部 Agent 显式请求的 DB WRITE，不是向导自动落库",
    nextActions: [
      "scene_list 看场景 id；scene_open {sceneId} 让编辑器切过去核对",
      "overview 核对装配账；再用 plan_apply / component_* 继续修补",
    ],
  };
}
