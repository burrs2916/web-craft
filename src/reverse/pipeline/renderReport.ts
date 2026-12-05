/**
 * report.md 渲染器（Stage 5 产物的确定性文本层）。
 *
 * 约束：
 * - **无时间戳**：同输入字节级同输出（重放友好；账本时间线由 LEDGER LOG 承担）；
 * - **诚实边界置顶**：多宽度走形 / 草稿定位写进第一屏（账本第九节红线）；
 * - 顺序全部来自入参（ir/validation/report 自身序），无字典序意外。
 */
import i18n from "../../core/i18n";
import type { SiteIR } from "../siteIr";
import type { BlocksMapValidation } from "../mapper/validateProposal";
import type { MaterializeResult } from "../mapper/materialize";
import type { StylelessReport } from "../structure/styleless";

export interface ReportOptions {
  /** 本跑消费的 LLM 提案条数（规则打底 + LLM 覆盖合并；0/缺省 = 纯规则） */
  mergedLlmProposals?: number;
  /** 无样式采集防线证据（缺省/verdict=clean = 不渲染 RED 段） */
  styleless?: StylelessReport;
  /** 资产内联对账（缺省 = 管线未跑内联 pass，不渲染该行） */
  assets?: { inlined: number; failed: number };
}

export function renderReportMd(
  ir: SiteIR,
  validation: BlocksMapValidation,
  report: MaterializeResult["report"],
  options: ReportOptions = {},
): string {
  const lines: string[] = [];
  lines.push(i18n.t(`reverse:renderReport.t_1`, { p0: report.jobId }), "");

  lines.push(i18n.t("reverse:renderReport.s_2"), "");
  // 无样式采集防线（RED 置顶）：采集姿势错误时 computed 全是 UA 默认值，
  // 视觉层产物不可信——这条必须压过一切"组件数/接受率"的好消息先被看见。
  if (options.styleless?.verdict === "suspect") {
    for (const e of options.styleless.pages.filter((p) => p.votes.length >= 2)) {
      lines.push(
        i18n.t(`reverse:renderReport.t_5`, { p0: e.pageSlug, p1: e.viewport, p2: e.votes.join(" + "), p3: e.fontRatio, p4: e.linkColorHits, p5: e.hasCssVars ? i18n.t("reverse:renderReport.s_3") : i18n.t("reverse:renderReport.s_4") }),
      );
    }
    lines.push(i18n.t("reverse:renderReport.s_6"));
    lines.push("");
  }
  for (const caveat of report.caveats) {
    lines.push(`> ${caveat}`);
  }
  lines.push("");

  lines.push(i18n.t("reverse:renderReport.s_7"), "");
  lines.push(i18n.t(`reverse:renderReport.t_8`, { p0: ir.source.kind, p1: ir.source.entryUrl ? ` · ${ir.source.entryUrl}` : "" }));
  lines.push(i18n.t(`reverse:renderReport.t_9`, { p0: ir.source.viewports.join(" / ") || i18n.t("reverse:renderReport.s_8") }));
  lines.push(i18n.t(`reverse:renderReport.t_10`, { p0: ir.stats.pageCount, p1: ir.stats.blockCount, p2: ir.stats.mergedGroups }));
  lines.push(
    i18n.t(`reverse:renderReport.t_11`, { p0: validation.stats.total, p1: validation.stats.accepted, p2: validation.stats.degraded, p3: validation.stats.droppedKeys, p4: validation.stats.rejected }),
  );
  if ((options.mergedLlmProposals ?? 0) > 0) {
    lines.push(
      i18n.t(`reverse:renderReport.t_12`, { p0: options.mergedLlmProposals }),
    );
  }
  lines.push(i18n.t(`reverse:renderReport.t_13`, { p0: report.totalComponents, p1: report.needsReviewTotal }));
  if (options.assets) {
    const { inlined, failed } = options.assets;
    lines.push(
      i18n.t(`reverse:renderReport.t_15`, { p0: inlined, p1: failed, p2: failed > 0 ? i18n.t("reverse:renderReport.s_14") : "" }),
    );
  }
  if (ir.theme) {
    lines.push(i18n.t(`reverse:renderReport.t_16`, { p0: ir.theme.scheme, p1: ir.theme.brand.primary || "?", p2: ir.theme.surface.background || "?" }));
  }
  lines.push("");

  lines.push(i18n.t("reverse:renderReport.s_17"), "");
  for (const v of report.views) {
    lines.push(`### ${v.viewSlug}`, "");
    lines.push(i18n.t(`reverse:renderReport.t_18`, { p0: v.componentCount }));
    if (v.eventBindingCount > 0) lines.push(i18n.t(`reverse:renderReport.t_19`, { p0: v.eventBindingCount }));
    if (v.needsReview.length === 0) {
      lines.push(i18n.t("reverse:renderReport.s_20"));
    } else {
      lines.push(i18n.t(`reverse:renderReport.t_21`, { p0: v.needsReview.length }));
      for (const n of v.needsReview) lines.push(`  - ${n}`);
    }
    lines.push("");
  }

  if (validation.rejected.length > 0) {
    lines.push(i18n.t("reverse:renderReport.s_22"), "");
    for (const r of validation.rejected) {
      lines.push(i18n.t(`reverse:renderReport.t_23`, { p0: r.blockId, p1: r.reason }));
    }
    lines.push("");
  }

  const skipped = ir.siteMap.pages.filter((p) => p.status === "skipped");
  if (skipped.length > 0) {
    lines.push(i18n.t("reverse:renderReport.s_24"), "");
    for (const p of skipped.slice(0, 30)) {
      lines.push(i18n.t(`reverse:renderReport.t_25`, { p0: p.url, p1: p.viewSlug }));
    }
    if (skipped.length > 30) lines.push(i18n.t(`reverse:renderReport.t_26`, { p0: skipped.length }));
    lines.push("");
  }

  lines.push(i18n.t("reverse:renderReport.s_27"), "");
  lines.push(
    i18n.t(`reverse:renderReport.t_28`, { p0: report.totalComponents }),
  );
  lines.push("");

  lines.push(i18n.t("reverse:renderReport.s_29"), "");
  lines.push(i18n.t("reverse:renderReport.s_30"));
  lines.push(i18n.t("reverse:renderReport.s_32"));
  lines.push("");
  return lines.join("\n");
}
