/**
 * 采集产物 helper（Stage 1 · 纯函数，零运行时依赖，可单测）
 *
 * 与 Rust 侧 `interface/commands/reverse/` 的落盘契约一一对应：
 *   {captureRoot}/{pageSlug}/{viewport}/dom.json       结构 + meta + links + assets
 *   {captureRoot}/{pageSlug}/{viewport}/computed.json  nodeStyles(IrStyleSummary) + samples(StyleSample)
 *
 * captureRoot 由作业目录派生（`siteIr.reverseJobDir(jobId)/capture`），
 * 目录约定与 REVERSE_JOB_LAYOUT 同源，供 LEDGER 续跑判断"哪些页还缺"。
 */
import { REVERSE_JOB_LAYOUT, type IrSourceKind } from "../siteIr";

/** 默认三宽度采样（桌面 / 平板 / 手机），断点推导用副宽度，结构化只读主宽度 */
export const DEFAULT_CAPTURE_VIEWPORTS = [1440, 768, 390] as const;

/** 主采样宽度（SiteIR.IrPage.viewport 用它，区块 rect 以此为基准） */
export const PRIMARY_CAPTURE_VIEWPORT = 1440;

export const EVENT_REVERSE_CAPTURE_PAGE = "reverse-capture-page";
export const EVENT_REVERSE_CAPTURE_ERROR = "reverse-capture-error";

/** 与 Rust is_safe_ident 同步：白名单字符、≤64、不以点开头 */
export function isSafeIdent(s: string): boolean {
  return (
    s.length > 0 &&
    s.length <= 64 &&
    /^[A-Za-z0-9._-]+$/.test(s) &&
    !s.startsWith(".")
  );
}

/** 作业 capture 根目录（posix 相对路径；拼接绝对路径由调用方完成） */
export function captureRootRel(): string {
  return REVERSE_JOB_LAYOUT.captureDir;
}

/** 单页单宽度的产物目录（相对作业目录） */
export function capturePageDirRel(pageSlug: string, viewport: number): string {
  return `${REVERSE_JOB_LAYOUT.captureDir}/${pageSlug}/${viewport}`;
}

export interface CaptureArtifactPaths {
  dom: string;
  computed: string;
}

/** 单页单宽度的两个产物相对路径 */
export function captureArtifactPathsRel(
  pageSlug: string,
  viewport: number
): CaptureArtifactPaths {
  const dir = capturePageDirRel(pageSlug, viewport);
  return { dom: `${dir}/dom.json`, computed: `${dir}/computed.json` };
}

/** 对账 key：与 Rust job_status 的 received 分组键一致（`slug@viewport`） */
export function capturePageKey(pageSlug: string, viewport: number): string {
  return `${pageSlug}@${viewport}`;
}

// ───────── 事件 / 返回值类型（与 commands.rs 的 json! 字段严格对齐） ─────────

/**
 * 采集来源（M9 第三来源）。词表与 `siteIr.ts` 的 `IrSourceKind` 严格一致：
 * - `url`：线上地址（缺省，老行为）
 * - `local-dir`：本地静态包目录（含 index.html 的目录本身）
 * - `adopted-project`：已绑定接管的项目根（entry 通常指向 dist/index.html）
 *
 * 后两者由 Rust 侧 `reverse/local_serve.rs` 临时投影成 `http://127.0.0.1:<随机端口>`，
 * 采集内核不分叉；服务在 `capture_close` 时停止。
 */
export interface ReverseCaptureSource {
  kind: IrSourceKind;
  /** local-dir / adopted-project 的静态根（绝对路径） */
  localPath?: string;
  /** 入口文件（相对 localPath，如 `about.html`；缺省 index.html） */
  entry?: string;
}

export interface ReverseCaptureStartInput {
  jobId: string;
  /** 绝对路径（前端由 site.localWorkDir 或 app 数据目录派生后传入） */
  captureRoot: string;
  /** http/https 目标；本地来源留空，由 source 决定 */
  url: string;
  /** 采集来源；缺省 = url */
  source?: ReverseCaptureSource;
  pageSlug: string;
  viewports: number[];
  viewportHeight?: number;
  /** 续采目标：显式覆盖入口推导（本地来源续采子页 / 远程来源续采深链） */
  pageUrl?: string;
  /** 续采模式：在已存在的作业上追加页面（复用同一 captureRoot / token / 本地服务） */
  append?: boolean;
}

export interface ReverseCaptureStartResult {
  jobId: string;
  ingestUrl: string;
  windows: string[];
  /** 实际采集的地址（本地来源 = loopback 投影地址） */
  entryUrl?: string;
  /** 来源事实（同时落 {jobDir}/source.json） */
  source?: { kind: string; entryUrl?: string; localPath?: string; entryRel?: string };
}

export interface CapturePageDone {
  jobId: string;
  pageSlug: string;
  viewport: number;
  domPath: string;
  computedPath: string;
}

export interface CapturePageError {
  jobId: string;
  pageSlug?: string;
  viewport?: number;
  message: string;
}

export interface CaptureJobStatus {
  exists: boolean;
  job?: {
    jobId: string;
    captureRoot: string;
    expected: Array<{ pageSlug: string; viewport: number }>;
    /** key = capturePageKey → 已收到的分段（dom/styles） */
    received: Record<string, string[]>;
    completed: CapturePageDone[];
    failed: CapturePageError[];
  };
}

const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

export function parseCaptureStartResult(v: unknown): ReverseCaptureStartResult | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!isStr(o.jobId) || !isStr(o.ingestUrl) || !Array.isArray(o.windows)) return null;
  const out: ReverseCaptureStartResult = {
    jobId: o.jobId,
    ingestUrl: o.ingestUrl,
    windows: o.windows.filter(isStr),
  };
  if (isStr(o.entryUrl)) out.entryUrl = o.entryUrl;
  if (typeof o.source === "object" && o.source !== null) {
    out.source = o.source as ReverseCaptureStartResult["source"];
  }
  return out;
}

export function parseCapturePageDone(data: unknown): CapturePageDone | null {
  if (typeof data !== "object" || data === null) return null;
  const o = data as Record<string, unknown>;
  if (
    !isStr(o.jobId) ||
    !isStr(o.pageSlug) ||
    !isNum(o.viewport) ||
    !isStr(o.domPath) ||
    !isStr(o.computedPath)
  ) {
    return null;
  }
  return {
    jobId: o.jobId,
    pageSlug: o.pageSlug,
    viewport: o.viewport,
    domPath: o.domPath,
    computedPath: o.computedPath,
  };
}

export function parseCapturePageError(data: unknown): CapturePageError | null {
  if (typeof data !== "object" || data === null) return null;
  const o = data as Record<string, unknown>;
  if (!isStr(o.jobId) || !isStr(o.message)) return null;
  const err: CapturePageError = { jobId: o.jobId, message: o.message };
  if (isStr(o.pageSlug)) err.pageSlug = o.pageSlug;
  if (isNum(o.viewport)) err.viewport = o.viewport;
  return err;
}

export function parseCaptureStatus(v: unknown): CaptureJobStatus {
  if (typeof v !== "object" || v === null) return { exists: false };
  const o = v as Record<string, unknown>;
  if (o.exists !== true) return { exists: false };
  const job = o.job as Record<string, unknown> | undefined;
  if (!job || !isStr(job.jobId)) return { exists: false };
  return {
    exists: true,
    job: {
      jobId: job.jobId,
      captureRoot: isStr(job.captureRoot) ? job.captureRoot : "",
      expected: Array.isArray(job.expected)
        ? (job.expected as Array<Record<string, unknown>>)
            .filter((e) => isStr(e.pageSlug) && isNum(e.viewport))
            .map((e) => ({ pageSlug: e.pageSlug as string, viewport: e.viewport as number }))
        : [],
      received:
        typeof job.received === "object" && job.received !== null
          ? (job.received as Record<string, string[]>)
          : {},
      completed: Array.isArray(job.completed)
        ? (job.completed as unknown[]).flatMap((c) => {
            const p = parseCapturePageDone(c);
            return p ? [p] : [];
          })
        : [],
      failed: Array.isArray(job.failed)
        ? (job.failed as unknown[]).flatMap((f) => {
            const p = parseCapturePageError(f);
            return p ? [p] : [];
          })
        : [],
    },
  };
}

/**
 * LEDGER 续跑对账：期望集合 - 已完成集合 = 仍缺失的页面宽度组合。
 * 返回按主宽度优先排序的缺失项。
 */
export function missingCapturePages(
  expected: Array<{ pageSlug: string; viewport: number }>,
  completed: CapturePageDone[]
): Array<{ pageSlug: string; viewport: number }> {
  const done = new Set(completed.map((c) => capturePageKey(c.pageSlug, c.viewport)));
  return expected
    .filter((e) => !done.has(capturePageKey(e.pageSlug, e.viewport)))
    .sort((a, b) => b.viewport - a.viewport);
}
