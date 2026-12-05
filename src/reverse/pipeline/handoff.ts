/**
 * 【内部能力 · 不暴露 UI】2026-11-14 作业看板卡与「单块重问」入口已从聊天 / 属性面板摘除；
 * 但「解析 job_list 回包 / 生成续跑与 repair 交接指令」是内置 AI 助手仍可复用的 prompt 层，
 * 纯函数保留供别处 import。没有 UI 消费者 ≠ 死代码。
 *
 * 复刻作业 → AI 助手的交接指令模板（刀1 · 1a/1b/1d 共用）。
 *
 * 为什么是"指令模板"而不是自由聊天：系统提示词的 HANDOFF RULE（prompt.rs 条目 2）
 * 要求新会话先 job_list 对账、再 ledger_read、从未完成阶段续跑。模板把已知的
 * 作业坐标（jobId/jobRoot/磁盘阶段/账本一致性/下一步建议）一次性带全，
 * AI 第一动作即被这些坐标 + 规范锁定，跳过"用户复述进度"环节。
 */
import i18n from "../../core/i18n";
import type { ReverseJobListReport, ReverseJobQueueEntry } from "./artifactIo";

const JSON_FENCE_RE = /```json\s*\n([\s\S]*?)\n\s*```/;

/**
 * 从 site_reverse.job_list 的工具结果提取报告（fenced json 或裸 JSON）。
 * 结构不符返回 null —— 调用方（聊天看板卡）据此回退到通用工具结果渲染，
 * 绝不吞掉原始输出。
 */
export function parseJobListReport(result: string | null | undefined): ReverseJobListReport | null {
  if (!result) return null;
  const m = JSON_FENCE_RE.exec(result);
  const raw = m ? m[1] : result.trim().startsWith("{") ? result : null;
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj && Array.isArray(obj.resumeQueue) && Array.isArray(obj.jobs) && typeof obj.count === "number") {
      return obj as ReverseJobListReport;
    }
  } catch {
    /* 非 JSON：回退通用渲染 */
  }
  return null;
}

/** 向导/看板卡上的作业行 → "继续推进该作业"指令 */
export function buildJobContinuePrompt(
  entry: Pick<ReverseJobQueueEntry, "jobId"> & Partial<ReverseJobQueueEntry>,
  root?: string,
): string {
  const lines = [
    i18n.t(`reverse:handoff.t_1`, { p0: entry.jobId }),
    i18n.t(`reverse:handoff.t_3`, { p0: root ?? entry.root ?? i18n.t("reverse:handoff.s_2") }),
  ];
  if (entry.diskStage) lines.push(i18n.t(`reverse:handoff.t_4`, { p0: entry.diskStage }));
  if (entry.consistency) lines.push(i18n.t(`reverse:handoff.t_5`, { p0: entry.consistency }));
  if (entry.suggestedNextAction) lines.push(i18n.t(`reverse:handoff.t_6`, { p0: entry.suggestedNextAction }));
  lines.push(
    i18n.t("reverse:handoff.s_7"),
    i18n.t("reverse:handoff.s_8"),
  );
  return lines.join("\n");
}

/** 编辑器属性栏 provenance → "这块复刻不对，repair 单块"指令 */
export function buildRepairPrompt(info: {
  jobId: string;
  blockId: string;
  componentType?: string;
  sourceSelector?: string;
  sourcePageUrl?: string;
  reason?: string;
}): string {
  const lines = [
    i18n.t(`reverse:handoff.t_9`, { p0: info.jobId, p1: info.blockId }),
  ];
  if (info.componentType) lines.push(i18n.t(`reverse:handoff.t_10`, { p0: info.componentType }));
  if (info.sourceSelector) lines.push(i18n.t(`reverse:handoff.t_11`, { p0: info.sourceSelector }));
  if (info.sourcePageUrl) lines.push(i18n.t(`reverse:handoff.t_12`, { p0: info.sourcePageUrl }));
  if (info.reason?.trim()) lines.push(i18n.t(`reverse:handoff.t_13`, { p0: info.reason.trim() }));
  lines.push(
    i18n.t(`reverse:handoff.t_14`, { p0: info.jobId, p1: info.blockId }),
    i18n.t("reverse:handoff.s_15"),
    i18n.t("reverse:handoff.s_16"),
  );
  return lines.join("\n");
}
