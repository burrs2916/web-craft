/**
 * 反推作业命令面客户端（M4-B）。
 *
 * 与 `site_reverse` AI 工具共用的 Rust 命令（src-tauri/.../reverse/jobs.rs）：
 * 作业发现 / 单作业对账 / 作业目录内产物读写 / LEDGER 写入。
 * 所有路径都被 Rust 侧锁死在 `{root}/.webcraft/reverse/{jobId}/` 之内；
 * 本文件只做 wire 类型与错误语义的翻译，不做任何路径猜测。
 */
import i18n from "../../core/i18n";
import { invoke } from "@tauri-apps/api/core";
import { isSafeIdent, type CaptureArtifactPaths } from "../capture/artifacts";
import type { BlockRole } from "../siteIr";

// ───────────────────────── wire 类型（与 jobs.rs json! 字段严格对齐） ─────────────────────────

export interface ReverseArtifactInventory {
  jobDir: string;
  ledger: boolean;
  capturedPages: string[];
  siteIr: boolean;
  blocksMap: boolean;
  sceneDraft: boolean;
  report: boolean;
  /** M12 回归对照产物（只出现在回归作业；老产物缺字段 = false 语义） */
  regression?: boolean;
}

export interface ReverseLedgerView {
  exists: boolean;
  stage?: string;
  status?: string;
  nextAction?: string;
  updatedAt?: string;
  notesExcerpt?: string;
  logTail?: string[];
}

export interface ReverseResumeView {
  diskStage: string;
  suggestedNextAction: string;
  ledgerStage?: string | null;
  ledgerStatus?: string | null;
  ledgerNextAction?: string | null;
  consistency: string;
  blockedOn?: string | null;
  rule?: string;
}

export interface ReverseJobScan {
  jobId: string;
  jobDir: string;
  artifacts: ReverseArtifactInventory;
  ledger: ReverseLedgerView;
  resume: ReverseResumeView;
}

/**
 * 最近一次回归对照摘要（M12-B，Rust `regression_brief` 单源）：
 * - `role=regression`：本作业是回归侧，severity/baselineJobId 出自 regression.json；
 * - `role=baseline`：本作业被某回归作业对照过，checkedBy/severity 出自 LEDGER LOG 交叉链。
 * 缺对照 = null（显式空，不是缺字段）。
 */
export interface ReverseRegressionBrief {
  role: "regression" | "baseline";
  severity?: string;
  baselineJobId?: string | null;
  checkedBy?: string;
  changeCount?: number;
}

export interface ReverseJobQueueEntry {
  jobId: string;
  root: string;
  diskStage: string;
  consistency: string;
  suggestedNextAction: string;
  /** 审查面随行显示（job_list/resumeQueue 同形） */
  regression?: ReverseRegressionBrief | null;
}

export interface ReverseJobListReport {
  count: number;
  roots: string[];
  resumeQueue: ReverseJobQueueEntry[];
  jobs: Array<
    ReverseJobScan & {
      root?: string;
      hasLedger?: boolean;
      notesExcerpt?: string;
      logTail?: string[];
      regression?: ReverseRegressionBrief | null;
    }
  >;
  guidance: string;
}

export interface LedgerWriteEntry {
  stage: string;
  status: string;
  nextAction: string;
  notes?: string;
  logLine?: string;
}

// ───────────────────────── 命令封装 ─────────────────────────

/** 作业发现（app 数据根 + 各站点工作目录；与 AI 工具 job_list 同一实现） */
export async function listReverseJobs(): Promise<ReverseJobListReport> {
  return invoke<ReverseJobListReport>("reverse_job_list");
}

/** 单作业对账（产物清单 + 账本 + 磁盘优先续跑定位） */
export async function scanReverseJob(jobId: string, jobRoot?: string): Promise<ReverseJobScan> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:artifactIo.t_1`, { p0: jobId }));
  return invoke<ReverseJobScan>("reverse_job_scan", { jobId, jobRoot: jobRoot ?? null });
}

/** 读作业产物；缺文件（WC_REVERSE_ARTIFACT_MISSING）→ null，其余错误上抛 */
export async function readJobArtifact(jobId: string, relPath: string, jobRoot?: string): Promise<string | null> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:artifactIo.t_2`, { p0: jobId }));
  try {
    return await invoke<string>("reverse_artifact_read", { jobId, relPath, jobRoot: jobRoot ?? null });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("WC_REVERSE_ARTIFACT_MISSING")) return null;
    throw new Error(msg);
  }
}

/** 写作业产物（确定性管线唯一写口；路径锁死在作业目录内） */
export async function writeJobArtifact(
  jobId: string,
  relPath: string,
  content: string,
  jobRoot?: string,
): Promise<{ path: string; bytes: number }> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:artifactIo.t_3`, { p0: jobId }));
  return invoke("reverse_artifact_write", { jobId, relPath, content, jobRoot: jobRoot ?? null });
}

/** LEDGER 写入（与 AI 工具 ledger_write 同一内核） */
export async function writeReverseLedger(jobId: string, entry: LedgerWriteEntry, jobRoot?: string): Promise<void> {
  if (!isSafeIdent(jobId)) throw new Error(i18n.t(`reverse:artifactIo.t_4`, { p0: jobId }));
  await invoke("reverse_ledger_write", {
    jobId,
    stage: entry.stage,
    status: entry.status,
    nextAction: entry.nextAction,
    notes: entry.notes ?? null,
    logLine: entry.logLine ?? null,
    jobRoot: jobRoot ?? null,
  });
}

// ───────────────────────── 管线注入用 IO 适配器 ─────────────────────────

import type { PipelineIo } from "./runPipeline";
import { captureArtifactPathsRel } from "../capture/artifacts";

/**
 * 真机 PipelineIo：把 runPipeline 的抽象 IO 接到 Tauri 命令。
 * listCapturedPages 用 scan 的 artifacts.capturedPages（"slug@viewport"，配对齐全才算），
 * 与 Rust 工具面同一事实源——向导和 AI 看到的"采了什么"必然一致。
 */
export function createJobIo(jobId: string, jobRoot?: string): PipelineIo {
  return {
    async listCapturedPages() {
      const scan = await scanReverseJob(jobId, jobRoot);
      return scan.artifacts.capturedPages;
    },
    async readJobFile(rel) {
      return readJobArtifact(jobId, rel, jobRoot);
    },
    async writeJobFile(rel, content) {
      await writeJobArtifact(jobId, rel, content, jobRoot);
    },
    async ledgerWrite(entry) {
      await writeReverseLedger(jobId, entry, jobRoot);
    },
  };
}

/** 单页采集产物的相对路径（runPipeline 读取用；与采集落盘规则同源） */
export function pageArtifactsRel(pageSlug: string, viewport: number): CaptureArtifactPaths {
  return captureArtifactPathsRel(pageSlug, viewport);
}

export type { BlockRole };
