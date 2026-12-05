import i18n from "../../core/i18n";
import type { LogAnalysisReport } from "../../services/logMonitorApi";
import type { TimeRange } from "./types";

// ═══════════════════════════════════════════════════════════════════
// 分析洞察报告 → Markdown 生成（导出用）
// ═══════════════════════════════════════════════════════════════════

export interface ReportMeta {
  scopeMode: "scene" | "global";
  sceneDeviceIds: string[];
  timeRange: TimeRange;
  dustThreshold: number;
  sprayWindowSec: number;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { hour12: false });
}

export function buildReportMarkdown(r: LogAnalysisReport, meta: ReportMeta): string {
  const s = r.summary;
  const c = r.correlation;
  const lines: string[] = [];
  lines.push(i18n.t(`store:reportMarkdown.t_1`));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_2`, { p0: fmtTime(new Date().toISOString()) }));
  lines.push(
    i18n.t(`store:reportMarkdown.t_3`, { p0: fmtTime(meta.timeRange.from), p1: fmtTime(meta.timeRange.to) }),
  );
  lines.push(
    i18n.t(`store:reportMarkdown.t_34`, {
      p0:
        meta.scopeMode === "global"
          ? i18n.t("store:reportMarkdown.s_4")
          : meta.sceneDeviceIds.length > 0
            ? i18n.t(`store:reportMarkdown.t_5`, { p0: meta.sceneDeviceIds.length })
            : i18n.t("store:reportMarkdown.s_6"),
    }),
  );
  lines.push(
    i18n.t(`store:reportMarkdown.t_7`, { p0: meta.dustThreshold, p1: meta.sprayWindowSec }),
  );
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_8`));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_9`, { p0: r.health_score }));
  lines.push(i18n.t(`store:reportMarkdown.t_10`, { p0: r.health_level }));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_11`));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_12`));
  lines.push(`| --- | --- |`);
  lines.push(i18n.t(`store:reportMarkdown.t_13`, { p0: s.fault_count }));
  lines.push(i18n.t(`store:reportMarkdown.t_14`, { p0: s.fault_devices }));
  lines.push(i18n.t(`store:reportMarkdown.t_15`, { p0: s.alarm_count }));
  lines.push(i18n.t(`store:reportMarkdown.t_16`, { p0: s.dust_exceed_minutes }));
  lines.push(i18n.t(`store:reportMarkdown.t_17`, { p0: s.dust_avg }));
  lines.push(i18n.t(`store:reportMarkdown.t_18`, { p0: s.dust_peak }));
  lines.push(i18n.t(`store:reportMarkdown.t_19`, { p0: s.cmd_success_rate }));
  lines.push(i18n.t(`store:reportMarkdown.t_20`, { p0: s.total_ops }));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_21`));
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_22`, { p0: c.dust_exceed_events }));
  lines.push(i18n.t(`store:reportMarkdown.t_23`, { p0: c.spray_triggered_within_window }));
  lines.push(
    i18n.t(`store:reportMarkdown.t_33`, { p0: c.hit_rate === null ? i18n.t("store:reportMarkdown.s_24") : `${c.hit_rate}%` }),
  );
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_25`));
  lines.push("");
  lines.push(
    i18n.t(`store:reportMarkdown.t_27`, { p0: r.device_health.most_attention.length > 0 ? r.device_health.most_attention.join("、") : i18n.t("store:reportMarkdown.s_26") }),
  );
  lines.push(
    i18n.t(`store:reportMarkdown.t_29`, { p0: r.device_health.most_stable.length > 0 ? r.device_health.most_stable.join("、") : i18n.t("store:reportMarkdown.s_28") }),
  );
  lines.push("");
  lines.push(i18n.t(`store:reportMarkdown.t_30`));
  lines.push("");
  if (r.recommendations.length === 0) {
    lines.push(i18n.t(`store:reportMarkdown.t_31`));
  } else {
    for (const rec of r.recommendations) lines.push(`- ${rec}`);
  }
  lines.push("");
  lines.push(`---`);
  lines.push(i18n.t(`store:reportMarkdown.t_32`));
  lines.push("");
  return lines.join("\n");
}