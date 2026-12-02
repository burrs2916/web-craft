/**
 * 「导入为可运维网站」向导的纯逻辑层（M4-B）。
 *
 * UI（ReverseImportWizard）只持有 React 状态；这里放全部可测决策：
 * jobId/slug 派生、采集进度对账视图、步骤门控、映射预览表行。
 * 与 Rust/管线共用的规则（slug、ident）一律引用单源，不在这里复刻。
 */
import { isSafeIdent, capturePageKey, type CaptureJobStatus } from "../capture/artifacts";
import { slugFromPathname } from "../../shared/slug";
import type { BlocksMapValidation } from "../mapper/validateProposal";
import type { SiteIR } from "../siteIr";
import type { ReverseJobQueueEntry, ReverseRegressionBrief } from "./artifactIo";

/**
 * 向导步骤①的三种来源（与 `siteIr.ts` 的 `IrSourceKind` 一一对应）：
 * - `local`：**主链**（M13 转向）——选择本地前端项目（vue / react / angular / 纯静态，
 *   与发布端技术栈同词表）；有产物直接复刻，纯源码先构建。经 loopback 投影复用同一采集内核。
 * - `resume-job`：续跑磁盘上的在途作业（不采集）
 * - `url`：远程网站实测采集（进阶折叠项；回归守护的 URL 基线重采仍走此来源）
 */
export type ReverseImportSource = "url" | "resume-job" | "local";

/** URL → 建议 jobId（rev-<host 点转 ->-<yyyymmddhhmm>；始终过 isSafeIdent 校验） */
export function suggestJobId(url: string, nowSec: number = Math.floor(Date.now() / 1000)): string {
  let host = "site";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  } catch {
    /* 非 http 输入也给出可用建议（时间戳部分已足够唯一） */
  }
  const d = new Date(nowSec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
  const id = `rev-${host}-${stamp}`.replace(/^-+|-+$/g, "").slice(0, 64);
  return isSafeIdent(id) ? id : `rev-${stamp}`;
}

/** URL → 入口页 slug（pathname 规则单源 shared/slug；根路径 → home） */
export function entrySlugFor(url: string): string {
  try {
    const u = new URL(url);
    return slugFromPathname(u.pathname || "/", 1);
  } catch {
    return "home";
  }
}

export function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// ───────────────────────── 本地来源（M9：静态包 / 已绑定项目） ─────────────────────────

/**
 * 探测结果里挑默认静态根：首个"有 index.html"的候选，退化为首个"有任意 html"的候选。
 * 都没有 ⇒ null（UI 必须提示"这个目录没有可采集网页"，不给假默认值）。
 */
export function pickDefaultCandidate<T extends { rel: string; exists: boolean; hasIndexHtml: boolean; htmlCount: number }>(
  candidates: T[] | undefined,
): T | null {
  const usable = (candidates ?? []).filter((c) => c.exists);
  return (
    usable.find((c) => c.hasIndexHtml) ??
    usable.find((c) => c.htmlCount > 0) ??
    null
  );
}

/** 某静态根下的可采集入口（相对该根）。根 rel="" ⇒ 全部入口去掉目录前缀。 */
export function entriesUnderCandidate(
  htmlEntries: string[] | undefined,
  candidateRel: string,
): string[] {
  const all = htmlEntries ?? [];
  if (!candidateRel) return all.slice();
  const prefix = `${candidateRel.replace(/\/+$/, "")}/`;
  return all.filter((h) => h.startsWith(prefix)).map((h) => h.slice(prefix.length));
}

/** 本地入口 → 页面 ASCII slug（index → home；目录型入口取目录名；规则委托 shared/slug） */
export function localEntrySlug(entry: string): string {
  const cleaned = (entry ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || /^(index\.x?html?)$/i.test(cleaned)) return "home";
  const cut = cleaned.lastIndexOf("/");
  const dir = cut >= 0 ? cleaned.slice(0, cut + 1) : "";
  const file = (cut >= 0 ? cleaned.slice(cut + 1) : cleaned).replace(/\.html?$/i, "");
  if (file.toLowerCase() === "index" || file === "") return slugFromPathname(`/${dir}`, 1);
  return slugFromPathname(`/${dir}${file}`, 1);
}

/** 本地目录 → 建议 jobId（rev-<目录名>-<yyyymmddhhmm>，与 URL 版同一形状与校验） */
export function suggestJobIdForLocal(
  path: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  const base = (path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "local";
  const ascii = base.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  const d = new Date(nowSec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
  const id = `rev-${ascii || "local"}-${stamp}`.replace(/^-+|-+$/g, "").slice(0, 64);
  return isSafeIdent(id) ? id : `rev-${stamp}`;
}

/**
 * 本地项目采集按钮门控（纯函数，返回不可用的原因；null = 可用）。
 * 判据全部来自探测事实，不猜：静态根必须存在且入口非空，jobId 必须过白名单。
 * framework（探测词表 static-html|vue|react|angular|''）参与文案：框架项目缺产物
 * 不是"目录错了"，是"还没构建"——给出可执行的下一步而不是笼统禁用。
 */
export function localCaptureBlock(input: {
  localPath: string;
  candidatePath: string;
  entry: string;
  jobId: string;
  framework?: string;
}): string | null {
  if (!input.localPath.trim()) return "选择本地前端项目目录（vue / react / angular / 纯静态），或选一个已有工作目录的站点";
  if (!input.candidatePath.startsWith("/")) return "静态根必须是绝对路径（请用「选择目录」或站点候选）";
  if (!input.entry) {
    const fw = (input.framework ?? "").trim();
    if (fw && fw !== "static-html" && fw !== "unknown") {
      return `检测到 ${fw} 项目还没有构建产物：先在项目目录跑构建（如 pnpm run build / npm run build），回到这里点「探测」刷新即可复刻`;
    }
    return "该目录里没有可采集的网页入口（静态项目需含 index.html）";
  }
  if (!isSafeIdent(input.jobId)) return "jobId 只允许字母数字 . _ -（不以点开头，≤64）";
  return null;
}

// ───────── 落库即接管裁决（M15 · 第三十三轮：绑定从用户操作降为复刻的内置动作） ─────────

/** 落库后自动接管（adopted 绑定）的四态裁决——事实全部来自绑定查询，不猜。 */
export type AdoptPlan =
  | { kind: "adopt"; reason: string } // 站点无绑定或仅托管目录 → 接管本次复刻的项目根
  | { kind: "already"; reason: string } // 已接管同一目录 → 幂等跳过（重复落库不重绑）
  | { kind: "other-project"; reason: string } // 已接管别的工程 → 绝不动它，只提示
  | { kind: "skip"; reason: string }; // 未选目标站点/无项目路径 → 没得接管

/**
 * 绑定现状（getBinding 的三字段子集即够裁决，收窄接口便于单测）。
 */
export interface AdoptBindingFacts {
  bindingMode?: string;
  sourceDir?: string;
}

export function planAdoptOnImport(
  binding: AdoptBindingFacts | null,
  projectDir: string,
  hasTargetSite: boolean,
): AdoptPlan {
  const dir = projectDir.trim();
  if (!hasTargetSite || !dir) return { kind: "skip", reason: "未选目标站点或未复刻本地项目，落库不动绑定" };
  if (binding?.bindingMode === "adopted") {
    const bound = (binding.sourceDir ?? "").trim().replace(/\/+$/, "");
    const mine = dir.replace(/\/+$/, "");
    return bound && bound === mine
      ? { kind: "already", reason: "该站点已接管同一项目，无需重复绑定" }
      : { kind: "other-project", reason: `该站点已接管别的项目${bound ? `（${bound}）` : ""}，落库未改动绑定` };
  }
  return { kind: "adopt", reason: "落库后把该站点接管为本地项目（adopted：源码归你，发布按 manifest 写回）" };
}

/**
 * 「要不要提供一键构建」裁决（M14 · 刀2，纯函数）。
 * 已有可用静态产物 → 不主动打扰（直接复刻即可）；
 * 是构建型项目（有 package.json）却没产物 → 提供构建按钮；
 * 不是项目 → 不显示，reason 讲清为什么（"没有 package.json 的目录我们不猜"）。
 * 产物过旧想重构建：走自动化任务的 local_build 步骤，向导不做第二套覆写入口。
 */
export function localBuildOffer(input: {
  hasPackageJson: boolean;
  framework: string;
  candidates?: Array<{ exists: boolean; hasIndexHtml: boolean; htmlCount: number }>;
}): { show: boolean; reason: string } {
  const usable = (input.candidates ?? []).some((c) => c.exists && (c.hasIndexHtml || c.htmlCount > 0));
  if (usable) return { show: false, reason: "已有可用静态产物，无需构建" };
  if (input.hasPackageJson) return { show: true, reason: "" };
  return { show: false, reason: "该目录没有 package.json，不是可构建项目（静态站请直接选含 index.html 的目录）" };
}

// ───────────────────────── 采集进度对账 ─────────────────────────

export interface CaptureRow {
  key: string;
  pageSlug: string;
  viewport: number;
  state: "done" | "failed" | "in_flight";
  detail: string;
}

/** 内存登记表 → 逐页视口进度行（expected × received × completed × failed 对账） */
export function captureRows(status: CaptureJobStatus): CaptureRow[] {
  const job = status.job;
  if (!job) return [];
  const doneKeys = new Set(job.completed.map((c) => capturePageKey(c.pageSlug, c.viewport)));
  const failByKey = new Map(job.failed.map((f) => [f.pageSlug && f.viewport ? capturePageKey(f.pageSlug, f.viewport) : `${f.pageSlug ?? "?"}@?`, f.message]));
  return job.expected.map((e) => {
    const key = capturePageKey(e.pageSlug, e.viewport);
    const got = job.received[key] ?? [];
    const fail = failByKey.get(key);
    if (fail) return { key, pageSlug: e.pageSlug, viewport: e.viewport, state: "failed", detail: fail };
    if (doneKeys.has(key)) return { key, pageSlug: e.pageSlug, viewport: e.viewport, state: "done", detail: "已落盘" };
    return { key, pageSlug: e.pageSlug, viewport: e.viewport, state: "in_flight", detail: `已收 ${got.length}/2 段（dom+styles）` };
  });
}

/** 至少有一个采齐的页面才允许进入映射预览（磁盘事实，不看内存） */
export function hasCapturedPages(capturedPages: string[]): boolean {
  return capturedPages.length > 0;
}

// ───────────────────────── 映射预览表 ─────────────────────────

export interface ProposalRow {
  viewSlug: string;
  blockId: string;
  requestedType: string;
  componentType: string;
  confidence: number;
  degraded: boolean;
  droppedKeys: number;
  unresolved: number;
}

export function proposalRows(validation: BlocksMapValidation, ir: SiteIR): ProposalRow[] {
  const viewOf = new Map<string, string>();
  for (const p of ir.pages) for (const b of collectIds(p.viewSlug, p.root)) viewOf.set(b, p.viewSlug);
  return validation.accepted.map((a) => ({
    viewSlug: viewOf.get(a.blockId) ?? ir.pages[0]?.viewSlug ?? "?",
    blockId: a.blockId,
    requestedType: a.requestedType,
    componentType: a.componentType,
    confidence: a.confidence,
    degraded: a.degraded,
    droppedKeys: a.droppedKeys.length,
    unresolved: a.unresolved.length,
  }));
}

function collectIds(viewSlug: string, block: SiteIR["pages"][number]["root"], out: string[] = []): string[] {
  out.push(`${viewSlug}#${block.id}`);
  for (const c of block.children ?? []) collectIds(viewSlug, c, out);
  for (const item of block.items ?? []) for (const b of item.blocks ?? []) collectIds(viewSlug, b, out);
  return out;
}

// ───────────────────────── 在途作业展示 ─────────────────────────

const DISK_STAGE_LABEL: Record<string, string> = {
  capture: "采集中",
  structure: "待结构化",
  map: "待映射",
  materialize: "待物化",
  verify: "待校验",
  handoff: "待确认落库",
  done: "已落库",
};

export function diskStageLabel(stage: string): string {
  return DISK_STAGE_LABEL[stage] ?? stage;
}

// ───────────────────────── 回归对照展示（M12-B · 第二十九轮） ─────────────────────────

const REGRESSION_SEVERITY_LABEL: Record<string, string> = {
  structural: "结构性漂移",
  content: "内容漂移",
  cosmetic: "样式漂移",
  same: "无变化",
};

export function regressionSeverityLabel(sev: string | undefined): string {
  // "?" 是 Rust 侧"摘要读不出 severity"的显式占位（regression_check 的 unwrap_or("?")），
  // 与缺失同义：明说结论缺失，不把占位符当词表演示给用户
  if (!sev || sev === "?") return "结论缺失";
  return REGRESSION_SEVERITY_LABEL[sev] ?? sev; // 词表外原样显示，不猜
}

export interface RegressionBadge {
  text: string;
  severity: string;
  /** MUI Chip 色档：structural 红 / content·cosmetic 黄 / same 绿 */
  tone: "error" | "warning" | "success" | "default";
}

/** 对照结论 → 审查面徽章文案；无对照 = null（渲染方不加占位噪声） */
export function regressionBadge(reg: ReverseRegressionBrief | null | undefined): RegressionBadge | null {
  if (!reg || !reg.role) return null;
  const sev = regressionSeverityLabel(reg.severity);
  const text =
    reg.role === "regression"
      ? `对照 ${reg.baselineJobId || "基线"}：${sev}`
      : `已被 ${reg.checkedBy || "?"} 对照：${sev}`;
  const tone: RegressionBadge["tone"] =
    reg.severity === "structural"
      ? "error"
      : reg.severity === "content" || reg.severity === "cosmetic"
        ? "warning"
        : reg.severity === "same"
          ? "success"
          : "default";
  return { text, severity: reg.severity ?? "", tone };
}

// ───────── 探测结果回显（第三十四轮：识别出什么就说清什么） ─────────

/**
 * 框架展示话术唯一出处。`static-html` 对用户一律叫「原生」——与编辑器
 * FrameworkSelectDialog（Static HTML · 原生）同一口径；wire/DB 词表不动，只译显示名。
 */
export function frameworkDisplayLabel(framework: string): string {
  switch (framework.trim().toLowerCase()) {
    case "static-html": return "原生（纯 HTML）";
    case "vue": return "Vue";
    case "react": return "React";
    case "angular": return "Angular";
    default: return "未识别";
  }
}

/**
 * 包管理器回显文案。判定事实来自探测（与构建引擎同一锁文件规则）：
 * 无 package.json = 原生站，本来就没有包管理器，不装懂地报 npm。
 * 老探测数据没有 packageManager 字段（可选）：有 package.json 时按 npm 兜底并如实标注。
 */
export function packageManagerDisplayLabel(input: {
  hasPackageJson: boolean;
  packageManager?: string;
}): string {
  if (!input.hasPackageJson) return "无（原生站，无包依赖）";
  const pm = input.packageManager?.trim();
  if (pm) return pm;
  return "npm（旧探测数据，未识别锁文件）";
}

// ───────── 守护任务排期（M13 · 第三十一轮） ─────────

/** Rust 调度器对 schedule_* 三字段的既有契约（core/automation.rs）：
 *  kind ∈ off/interval/daily/hourly；daily 用 at_minute(0..1439)，interval 用 secs。 */
export interface GuardScheduleFields {
  schedule_kind: string;
  schedule_interval_secs: number;
  schedule_at_minute: number;
}

/**
 * 向导守护任务的排期词表。周/月没有原生 kind，落 interval（604800s / 30 天）——
 * 用调度器现有语义表达，不扩 Rust 词表。"每周/每月"即"距上次成功运行满 7/30 天"。
 */
export const GUARD_SCHEDULE_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
  fields: GuardScheduleFields;
}> = [
  { value: "off", label: "不排期（仅手动运行）", fields: { schedule_kind: "off", schedule_interval_secs: 0, schedule_at_minute: 0 } },
  { value: "hourly", label: "每小时", fields: { schedule_kind: "hourly", schedule_interval_secs: 0, schedule_at_minute: 0 } },
  { value: "daily", label: "每天凌晨 3:00", fields: { schedule_kind: "daily", schedule_interval_secs: 0, schedule_at_minute: 180 } },
  { value: "weekly", label: "每周", fields: { schedule_kind: "interval", schedule_interval_secs: 604800, schedule_at_minute: 0 } },
  { value: "monthly", label: "每月（30 天）", fields: { schedule_kind: "interval", schedule_interval_secs: 2592000, schedule_at_minute: 0 } },
];

/** 两种守护的缺省：续跑守护不排期（手动/事件驱动即可），回归守护每周盯一次。 */
export const GUARD_SCHEDULE_DEFAULTS: { advance: string; regression: string } = {
  advance: "off",
  regression: "weekly",
};

/** 排期选项 → 任务三字段。词表外值回退 off（宁可手动触发，不凭猜测定时）。 */
export function guardScheduleFields(value: string): GuardScheduleFields {
  const hit = GUARD_SCHEDULE_OPTIONS.find((o) => o.value === value);
  return hit ? { ...hit.fields } : { schedule_kind: "off", schedule_interval_secs: 0, schedule_at_minute: 0 };
}

/** 播报/回显文案；词表外按 off 文案走，与 guardScheduleFields 的回退语义一致。 */
export function guardScheduleLabel(value: string): string {
  return GUARD_SCHEDULE_OPTIONS.find((o) => o.value === value)?.label ?? GUARD_SCHEDULE_OPTIONS[0].label;
}

export function jobQueueLabel(job: ReverseJobQueueEntry): string {
  const base = `${job.jobId} · ${diskStageLabel(job.diskStage)}`;
  // 无变化不占字数；有漂移必须在选择器里也看得见（Autocomplete 用本函数）
  const reg = regressionBadge(job.regression);
  return reg && reg.severity !== "same" ? `${base} · 回归:${reg.severity}` : base;
}
