/**
 * ReversePipelineHost —— 反推管线的常驻执行端（M4-B · AI 双通道的"前端半"）。
 *
 * site_reverse.emit_scene（AI 工具）不自己算结构/映射/物化——那些代码住在 TS 侧
 * （注册表与 configSchema 在这里）。工具发 `reverse-pipeline-request` 事件，
 * 本组件在任意界面下接收并执行与导入向导**同一份** runDeterministicPipeline，
 * 产物只落作业目录；完成后回发 `reverse-pipeline-done`。
 *
 * 负载策略：顶层只 import 事件 API；注册表 + 管线在首个请求到达时才动态加载
 * （AI  Copilot 独立窗口等场景不为反推拖入 157 组件定义）。
 */
import { useEffect, useRef } from "react";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface ReversePipelineRequest {
  requestId?: string;
  jobId: string;
  jobDir: string;
  entryPageSlug?: string | null;
  source?: string;
  /** 显式规则重映射：忽略盘上陈旧 blocks.map.json，按当前 Mapper 重生成（默认 false） */
  forceRuleRemap?: boolean;
  /**
   * M12：请求类型。缺省（老请求）= pipeline；"regression" = 回归对照
   * （jobId 是回归作业，baselineJobId/baselineJobDir 指基线作业）。
   */
  kind?: "pipeline" | "regression";
  baselineJobId?: string;
  baselineJobDir?: string;
}

export interface ReversePipelineDone {
  requestId?: string;
  jobId: string;
  ok: boolean;
  error?: string;
  source?: string;
}

/** jobDir（{root}/.webcraft/reverse/{jobId}）→ root（命令面参数）；不认的形态直接报错 */
export function rootFromJobDir(jobDir: string): string {
  const marker = "/.webcraft/reverse/";
  const at = jobDir.lastIndexOf(marker);
  if (at <= 0) throw new Error(`WC_REVERSE_JOB_DIR: 目录形态不是反推作业: ${jobDir}`);
  return jobDir.slice(0, at);
}

/** 同作业允许"管线 + 回归"各一单，互不顶掉；同类重复才去重 */
function busyKey(req: ReversePipelineRequest): string {
  return `${req.kind ?? "pipeline"}:${req.jobId}`;
}

async function runRequest(req: ReversePipelineRequest): Promise<void> {
  const [{ createJobIo }, { runDeterministicPipeline }, { createPipelineDeps }] =
    await Promise.all([
      import("./artifactIo"),
      import("./runPipeline"),
      import("./registryBridge"),
    ]);
  const io = createJobIo(req.jobId, rootFromJobDir(req.jobDir));
  await runDeterministicPipeline(
    {
      jobId: req.jobId,
      entryPageSlug: req.entryPageSlug ?? undefined,
      forceRuleRemap: req.forceRuleRemap === true,
    },
    io,
    // 刀 D：deps 异步装配（事件闸门动态 import executor/动作注册表），await 后再进管线
    await createPipelineDeps(),
  );
}

/**
 * M12 回归对照请求：读基线 + 回归两侧 site.ir.json，确定性 diff，
 * 产物（regression.json/md）只写回归作业目录；回归作业 LEDGER 记
 * stage=done + 指向 regression.md 的 nextAction（词表内取值，
 * 基线作业账本不动——衔接线索由工具面以 LOG 行回写基线）。
 */
async function runRegressionRequest(req: ReversePipelineRequest): Promise<void> {
  if (!req.baselineJobId) throw new Error("WC_REVERSE_NO_BASELINE: kind=regression 请求缺 baselineJobId");
  const [{ createJobIo }, { runRegressionFiles }] = await Promise.all([import("./artifactIo"), import("./regression")]);
  const curIo = createJobIo(req.jobId, rootFromJobDir(req.jobDir));
  const baselineRoot = req.baselineJobDir ? rootFromJobDir(req.baselineJobDir) : rootFromJobDir(req.jobDir);
  const baseIo = createJobIo(req.baselineJobId, baselineRoot);
  const reg = await runRegressionFiles({
    readBaselineIr: () => baseIo.readJobFile("site.ir.json"),
    readCurrentIr: () => curIo.readJobFile("site.ir.json"),
    write: (rel, content) => curIo.writeJobFile(rel, content),
  });
  await curIo.ledgerWrite({
    stage: "done",
    status: "done",
    nextAction: `读 regression.md 裁决（基线=${req.baselineJobId}，severity=${reg.severity}）：structural 走 repair/重落库，content 编辑器改字段；一切落库由用户在向导确认`,
    logLine: `regression-diff baseline=${req.baselineJobId} severity=${reg.severity} changes=${reg.changes.length} theme=${reg.theme.length}`,
  });
}

export function ReversePipelineHost() {
  const busy = useRef(new Set<string>());

  useEffect(() => {
    let unlisten: UnlistenFn | null = null;
    let disposed = false;
    void listen<ReversePipelineRequest>("reverse-pipeline-request", async (e) => {
      const req = e.payload;
      if (!req?.jobId) return;
      const reply = (ok: boolean, error?: string) =>
        void emit<ReversePipelineDone>("reverse-pipeline-done", {
          requestId: req.requestId,
          jobId: req.jobId,
          ok,
          error,
          source: req.source,
        }).catch(() => {});
      if (busy.current.has(busyKey(req))) {
        // 同作业同类请求已在跑（例如用户同时点了向导"生成"）：不并发重跑，等第一次落盘即可
        return;
      }
      busy.current.add(busyKey(req));
      try {
        if (req.kind === "regression") await runRegressionRequest(req);
        else await runRequest(req);
        reply(true);
      } catch (err) {
        reply(false, err instanceof Error ? err.message : String(err));
      } finally {
        busy.current.delete(busyKey(req));
      }
    }).then((un) => {
      if (disposed) un();
      else unlisten = un;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return null;
}
