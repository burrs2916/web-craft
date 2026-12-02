/**
 * 反推保真度的结构化账本（`fidelity.json`，Stage 5 产物）。
 *
 * 为什么要有这份：`report.md` 是给人读的字符串，needs-review 全靠人肉从 markdown 里挖；
 * 外部 Agent 通过 Agent API 消费反推草稿时，拿不到「哪条降级、丢哪个键、哪块无样式」
 * 的结构事实，只能去 7.6MB 的 draft 里 grep —— 于是生成质量全凭运气。
 *
 * 本文件与 `renderReportMd` **同源消费同一批入参**：validation / materialized.report /
 * styleless / ir.stats。不重算、不改判、不产生第二套口径；只是把同一批裁决投影成 JSON。
 *
 * 约束（与 renderReport 一致）：
 * - 纯函数、确定性：同输入逐字段同输出，字节级可重放；
 * - needsReview 保留 raw 原文（report.md 里的那条），code 为**派生**视图，不覆盖原文；
 * - 不写盘、不碰 IO，写盘与回包由 runPipeline / reverseOps 负责。
 */
import type { SiteIR } from "../siteIr";
import type { BlocksMapValidation } from "../mapper/validateProposal";
import type { MaterializeResult } from "../mapper/materialize";
import type { StylelessReport } from "../structure/styleless";
import { RULE_VERSION } from "../ruleVersion";

export const FIDELITY_SCHEMA = "web-craft/reverse-fidelity@1" as const;

/**
 * needs-review 的**组件能力缺口**类 code：源站有这个视觉/交互事实，但当前组件做不到，
 * 只能降级。外部 Agent 看到这些就知道「不是我搭得不对，是编辑器组件边界」，应优先
 * 用现有能力近似，并把缺口写进交付说明，而不是反复尝试写不存在的键。
 *
 * 其余 code（unmapped-block / role-unknown-empty / event-* / form-field-skipped 等）
 * 归为 data-quality：多为采集/提案缺口，重采或补提案有机会消除。
 */
const CAPABILITY_GAP_PREFIXES = [
  "link-hover-flattened",
  "text-padding-axis-flattened",
  "card-link-shell",
  "single-child-shell-merged",
  "badge-item-colors-flattened",
  "key-not-in-schema",
] as const;

export interface FidelityNeedReview {
  /** 发生视图（viewSlug）；IR 层条目为 "__ir__" */
  viewSlug: string;
  /** 派生 code：取 needs-review 原文冒号前的标记，便于 Agent 分组统计；解析不出为 "other" */
  code: string;
  /** 是否组件能力缺口（vs 采集/提案数据质量） */
  severity: "capability-gap" | "data-quality";
  /** 原文，与 report.md 逐字一致，绝不改写 */
  raw: string;
}

export interface FidelityJson {
  schema: typeof FIDELITY_SCHEMA;
  jobId: string;
  /** 生成这份账本时的 Mapper 规则行为版本；与当前版本不一致说明作业陈旧 */
  ruleVersion: string;
  /** 采集事实：外部 Agent 判断「这份草稿可不可信」的第一个开关 */
  capture: {
    pageCount: number;
    blockCount: number;
    mergedGroups: number;
    /** 采样视口（常见 1440）；画布宽统一口径见 canvasContract */
    viewports: number[];
    entryUrl: string | null;
    styleless: {
      verdict: StylelessReport["verdict"];
      /** 只回命中 ≥2 票的可疑页，避免噪声淹没 RED 信号 */
      suspectPages: Array<{
        pageSlug: string;
        votes: string[];
        fontRatio: number;
        linkColorHits: number;
        hasCssVars: boolean;
      }>;
    };
  };
  /** 提案闸门统计（与 report.md 总览同一份 validation.stats） */
  validation: BlocksMapValidation["stats"];
  /** 被丢弃的 config 键逐条：哪块、哪键、为什么（闸门 issues 里 key-not-in-schema 同源） */
  droppedKeys: Array<{ blockId: string; componentType: string; keys: string[] }>;
  /** 逐块落点：Agent 据此判断「哪些区块真的成了组件、哪些只是降级壳」 */
  blocks: Array<{
    blockId: string;
    componentType: string;
    requestedType: string;
    degraded: boolean;
    droppedKeys: string[];
  }>;
  /** 结构化 needs-review：每条带 view/code/severity/raw，可按 code 聚合 */
  needsReview: FidelityNeedReview[];
  /** code → 条数，Agent 冷启动一眼看出主要缺口类型 */
  needsReviewByCode: Record<string, number>;
  /** 逐视图组件数 / 交互落点数，和 blocks 交叉核对用 */
  views: Array<{
    viewSlug: string;
    componentCount: number;
    eventBindingCount: number;
    needsReviewCount: number;
  }>;
  /** 交互落地对账 */
  events: { landed: number };
  /** 资产内联对账（未跑 pass 时为 null，不伪造 0/0） */
  assets: { inlined: number; failed: number } | null;
  /** 诚实边界原文（report.md 定位段同源） */
  caveats: string[];
}

/** 从 needs-review 原文派生 code：取冒号前的标记，去掉 [selector] 前缀。 */
function deriveCode(raw: string): string {
  // 形如 "[selector] event-target-cross-view:X 的目标 Y ..." → 先剥 [selector]
  const stripped = raw.replace(/^\[[^\]]*\]\s*/, "").trim();
  const head = stripped.split(":", 1)[0]?.trim() ?? "";
  // code 标记是 snake/kebab 词，不含空格；含空格说明没有 code 前缀（如占位视图整句）
  if (!head || /\s/.test(head)) return "other";
  return head;
}

function severityOf(code: string): FidelityNeedReview["severity"] {
  return CAPABILITY_GAP_PREFIXES.some((p) => code === p || code.startsWith(`${p}:`))
    ? "capability-gap"
    : "data-quality";
}

export interface FidelityOptions {
  styleless: StylelessReport;
  assets?: { inlined: number; failed: number };
}

export function renderFidelity(
  ir: SiteIR,
  validation: BlocksMapValidation,
  report: MaterializeResult["report"],
  eventsLanded: number,
  options: FidelityOptions,
): FidelityJson {
  const needsReview: FidelityNeedReview[] = [];
  for (const v of report.views) {
    for (const raw of v.needsReview) {
      const code = deriveCode(raw);
      needsReview.push({ viewSlug: v.viewSlug, code, severity: severityOf(code), raw });
    }
  }
  const needsReviewByCode: Record<string, number> = {};
  for (const n of needsReview) {
    needsReviewByCode[n.code] = (needsReviewByCode[n.code] ?? 0) + 1;
  }

  const suspectPages = options.styleless.pages
    .filter((e) => e.votes.length >= 2)
    .map((e) => ({
      pageSlug: e.pageSlug,
      votes: e.votes,
      fontRatio: e.fontRatio,
      linkColorHits: e.linkColorHits,
      hasCssVars: e.hasCssVars,
    }));

  return {
    schema: FIDELITY_SCHEMA,
    jobId: report.jobId,
    ruleVersion: RULE_VERSION,
    capture: {
      pageCount: ir.stats.pageCount,
      blockCount: ir.stats.blockCount,
      mergedGroups: ir.stats.mergedGroups,
      viewports: ir.source.viewports,
      entryUrl: ir.source.entryUrl ?? null,
      styleless: { verdict: options.styleless.verdict, suspectPages },
    },
    validation: validation.stats,
    droppedKeys: validation.accepted
      .filter((p) => p.droppedKeys.length > 0)
      .map((p) => ({ blockId: p.blockId, componentType: p.componentType, keys: p.droppedKeys })),
    blocks: validation.accepted.map((p) => ({
      blockId: p.blockId,
      componentType: p.componentType,
      requestedType: p.requestedType,
      degraded: p.degraded,
      droppedKeys: p.droppedKeys,
    })),
    needsReview,
    needsReviewByCode,
    views: report.views.map((v) => ({
      viewSlug: v.viewSlug,
      componentCount: v.componentCount,
      eventBindingCount: v.eventBindingCount,
      needsReviewCount: v.needsReview.length,
    })),
    events: { landed: eventsLanded },
    assets: options.assets ?? null,
    caveats: report.caveats,
  };
}
