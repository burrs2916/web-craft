/**
 * 反推采集客户端（Stage 1 · Tauri 封装）
 *
 * 用法（后续「我的网站 → 导入为可运维网站」向导与 site_reverse AI 工具共用）：
 *
 * ```ts
 * const un = await listenReverseCapture({
 *   onPage: (done) => console.log('采齐', done.pageSlug, done.viewport, done.domPath),
 *   onError: (e) => console.warn(e.message),
 * });
 * await startReverseCapture({ jobId, captureRoot, url, pageSlug, viewports: [...DEFAULT_CAPTURE_VIEWPORTS] });
 * // ……轮询或事件收敛后
 * await closeReverseCapture(jobId);
 * un();
 * ```
 *
 * 产物绝对路径直接来自事件（domPath/computedPath），Stage 2 结构化按路径读取。
 */
import i18n from "../../core/i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  EVENT_REVERSE_CAPTURE_ERROR,
  EVENT_REVERSE_CAPTURE_PAGE,
  isSafeIdent,
  parseCapturePageDone,
  parseCapturePageError,
  parseCaptureStartResult,
  parseCaptureStatus,
  type CaptureJobStatus,
  type CapturePageDone,
  type CapturePageError,
  type ReverseCaptureStartInput,
  type ReverseCaptureStartResult,
} from "./artifacts";

export * from "./artifacts";

/**
 * 参数预校验（前端只做形态检查，磁盘存在性/入口合法性一律由 Rust 判定 —— 事实单一来源）。
 *
 * M9 起支持三种来源：`url`（缺省）/ `local-dir` / `adopted-project`。
 * 本地来源不检查 url（由 Rust 起 loopback 静态服务后生成），只检查
 * localPath 是绝对路径、entry 是相对路径且不含 `..`。
 */
function assertInput(input: ReverseCaptureStartInput): void {
  if (!isSafeIdent(input.jobId)) throw new Error(i18n.t(`reverse:client.t_1`, { p0: input.jobId }));
  if (!isSafeIdent(input.pageSlug)) throw new Error(i18n.t(`reverse:client.t_2`, { p0: input.pageSlug }));
  if (!input.captureRoot.startsWith("/")) throw new Error(i18n.t("reverse:client.s_3"));
  const kind = input.source?.kind ?? "url";
  if (kind === "url") {
    if (!/^https?:\/\//i.test(input.url)) throw new Error(`仅支持 http/https: ${input.url}`);
  } else if (kind === "local-dir" || kind === "adopted-project") {
    const localPath = input.source?.localPath ?? "";
    if (!localPath.startsWith("/")) {
      throw new Error(i18n.t(`reverse:client.t_5`, { p0: kind, p1: localPath || i18n.t("reverse:client.s_4") }));
    }
    const entry = input.source?.entry;
    if (entry !== undefined && entry !== "") {
      if (entry.startsWith("/") || entry.split("/").includes("..")) {
        throw new Error(i18n.t(`reverse:client.t_6`, { p0: entry }));
      }
    }
  } else {
    throw new Error(i18n.t(`reverse:client.t_7`, { p0: kind }));
  }
  if (!input.viewports.length) throw new Error(i18n.t("reverse:client.s_8"));
}

/** 起隐藏窗口采集（每视口一个窗口，采齐自动关） */
export async function startReverseCapture(
  input: ReverseCaptureStartInput
): Promise<ReverseCaptureStartResult> {
  assertInput(input);
  const raw = await invoke("reverse_capture_start", { input });
  const parsed = parseCaptureStartResult(raw);
  if (!parsed) throw new Error(i18n.t("reverse:client.s_9"));
  return parsed;
}

/** 对账视图（LEDGER 续跑：缺哪些页、失败原因） */
export async function getReverseCaptureStatus(jobId: string): Promise<CaptureJobStatus> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:client.t_10`, { p0: jobId }));
  const raw = await invoke("reverse_capture_status", { jobId });
  return parseCaptureStatus(raw);
}

/** 结束作业：关隐藏窗口、停本地静态服务、出登记表（产物保留） */
export async function closeReverseCapture(jobId: string): Promise<boolean> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:client.t_11`, { p0: jobId }));
  return invoke("reverse_capture_close", { jobId });
}

/**
 * 单独停本地静态服务（M9）。
 * 用于「换来源 / 用户取消」这类没走到 capture_close 的路径；
 * close 里也有一次兜底 stop，两次调用幂等无害。
 */
export async function stopReverseLocal(jobId: string): Promise<boolean> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:client.t_12`, { p0: jobId }));
  return invoke("reverse_local_stop", { jobId });
}

/**
 * 向导一键构建（M14）：在项目根跑包管理器默认 build
 * （引擎与自动化 local_build 同一实现：锁文件探测 pnpm>yarn>bun>npm、超时杀进程）。
 * 语义分层：构建跑完但没通过 = 正常返回 ok:false（带 stderrTail 供展示）；
 * 只有参数/路径级问题才 reject。不接受自定义命令——自由命令面归自动化步骤。
 */
export interface ReverseBuildResult {
  ok: boolean;
  exitCode: number;
  /** 人类可读的构建命令（如 pnpm run build） */
  command: string;
  dir: string;
  /** 构建后探测到的产物目录（推荐序首中）；没有 = null */
  outputDir: string | null;
  stderrTail: string;
}

export async function buildLocalProject(dir: string, timeoutSecs?: number): Promise<ReverseBuildResult> {
  if (!dir.trim()) throw new Error(i18n.t("reverse:client.s_13"));
  const raw = await invoke<ReverseBuildResult>("reverse_build_project", {
    input: { dir, timeoutSecs },
  });
  if (typeof raw?.ok !== "boolean" || typeof raw?.exitCode !== "number") {
    throw new Error(i18n.t("reverse:client.s_14"));
  }
  return raw;
}

export interface ReverseCaptureListeners {
  onPage?: (done: CapturePageDone) => void;
  onError?: (err: CapturePageError) => void;
}

/** 订阅采集事件；返回统一解绑函数。payload 结构异常时静默忽略（防御脏事件）。 */
export async function listenReverseCapture(
  handlers: ReverseCaptureListeners
): Promise<() => void> {
  const unlistens: UnlistenFn[] = [];
  unlistens.push(
    await listen(EVENT_REVERSE_CAPTURE_PAGE, (e) => {
      const done = parseCapturePageDone(e.payload);
      if (done) handlers.onPage?.(done);
    })
  );
  unlistens.push(
    await listen(EVENT_REVERSE_CAPTURE_ERROR, (e) => {
      const err = parseCapturePageError(e.payload);
      if (err) handlers.onError?.(err);
    })
  );
  return () => unlistens.forEach((u) => u());
}
