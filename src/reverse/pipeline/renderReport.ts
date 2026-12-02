/**
 * report.md 渲染器（Stage 5 产物的确定性文本层）。
 *
 * 约束：
 * - **无时间戳**：同输入字节级同输出（重放友好；账本时间线由 LEDGER LOG 承担）；
 * - **诚实边界置顶**：多宽度走形 / 草稿定位写进第一屏（账本第九节红线）；
 * - 顺序全部来自入参（ir/validation/report 自身序），无字典序意外。
 */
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
  lines.push(`# 复刻保真度报告 — ${report.jobId}`, "");

  lines.push("## 定位（先读这条）", "");
  // 无样式采集防线（RED 置顶）：采集姿势错误时 computed 全是 UA 默认值，
  // 视觉层产物不可信——这条必须压过一切"组件数/接受率"的好消息先被看见。
  if (options.styleless?.verdict === "suspect") {
    for (const e of options.styleless.pages.filter((p) => p.votes.length >= 2)) {
      lines.push(
        `> **⚠️ RED · 采集疑似无样式**：\`${e.pageSlug}@${e.viewport}\` 命中 ${e.votes.join(" + ")}（UA 默认字体占比 ${e.fontRatio} · UA 链接蓝 ×${e.linkColorHits} · cssVars ${e.hasCssVars ? "有" : "无"}）`,
      );
    }
    lines.push("> 源站 CSS 未随页加载（多半是采集姿势错误：serve 了裸 pages 而非完整站点根）。视觉层产物不可信，请修复采集后重采重放；结构与文案层仍可参考。");
    lines.push("");
  }
  for (const caveat of report.caveats) {
    lines.push(`> ${caveat}`);
  }
  lines.push("");

  lines.push("## 总览", "");
  lines.push(`- 来源：${ir.source.kind}${ir.source.entryUrl ? ` · ${ir.source.entryUrl}` : ""}`);
  lines.push(`- 采样宽度：${ir.source.viewports.join(" / ") || "（无记录）"}`);
  lines.push(`- 页面：${ir.stats.pageCount} · 区块：${ir.stats.blockCount} · 归并组：${ir.stats.mergedGroups}`);
  lines.push(
    `- 提案闸门：总 ${validation.stats.total} · 过 ${validation.stats.accepted} · 降级 ${validation.stats.degraded} · 丢键 ${validation.stats.droppedKeys} · 拒 ${validation.stats.rejected}`,
  );
  if ((options.mergedLlmProposals ?? 0) > 0) {
    lines.push(
      `- 提案来源：规则打底 + LLM 覆盖 ${options.mergedLlmProposals} 块（blocks.map.json source=llm/mixed，已随闸门裁决；越界类型/键在上方降级与丢键中体现）`,
    );
  }
  lines.push(`- 落画布组件：${report.totalComponents} · needs-review：${report.needsReviewTotal}`);
  if (options.assets) {
    const { inlined, failed } = options.assets;
    lines.push(
      `- 资产内联：成功 ${inlined} · 失败 ${failed}${failed > 0 ? "（失败 = 源站文件缺失/超限/非同源，原路径保留 → 产物对应位置破图，需人工换图）" : ""}`,
    );
  }
  if (ir.theme) {
    lines.push(`- 主题：${ir.theme.scheme} · 品牌 ${ir.theme.brand.primary || "?"} · 表面 ${ir.theme.surface.background || "?"}（已进 scene.theme）`);
  }
  lines.push("");

  lines.push("## 逐视图", "");
  for (const v of report.views) {
    lines.push(`### ${v.viewSlug}`, "");
    lines.push(`- 组件数：${v.componentCount}`);
    if (v.eventBindingCount > 0) lines.push(`- 交互绑定（刀 D 事件通道）：${v.eventBindingCount} 条已落 view.eventBindings`);
    if (v.needsReview.length === 0) {
      lines.push("- needs-review：无");
    } else {
      lines.push(`- needs-review（${v.needsReview.length}）：`);
      for (const n of v.needsReview) lines.push(`  - ${n}`);
    }
    lines.push("");
  }

  if (validation.rejected.length > 0) {
    lines.push("## 被拒提案（未落画布）", "");
    for (const r of validation.rejected) {
      lines.push(`- \`${r.blockId}\`：${r.reason}`);
    }
    lines.push("");
  }

  const skipped = ir.siteMap.pages.filter((p) => p.status === "skipped");
  if (skipped.length > 0) {
    lines.push("## 同源未采页（续采候选）", "");
    for (const p of skipped.slice(0, 30)) {
      lines.push(`- ${p.url}（slug: ${p.viewSlug}）`);
    }
    if (skipped.length > 30) lines.push(`- ……共 ${skipped.length} 条`);
    lines.push("");
  }

  lines.push("## 回源能力（provenance）", "");
  lines.push(
    `- 本次落画布 ${report.totalComponents} 件（物化器保证全量带 metadata.provenance：源选择器 + 实测 rect + 置信度）。修复回路"这块复刻不对"以此为锚点。`,
  );
  lines.push("");

  lines.push("## 下一步", "");
  lines.push("- 编辑器里逐项处理 needs-review；不满意某块 → 对该组件走\"回源重映射\"（修复回路）。");
  lines.push("- 多页升级 / 流式版面层（路线 C）落地后，用同一份 site.ir.json 重放即可，不必重新采集。");
  lines.push("");
  return lines.join("\n");
}
