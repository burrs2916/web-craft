import i18n from "../core/i18n";
import type { SiteBindingDto } from "../proto";

/// 代码生成守卫 —— 发布/清理链路上的纯判定逻辑（零运行时依赖，可单测）。

/**
 * adopted 判定：只有明确拿到 bindingMode === "adopted" 才认定为接管模式。
 * null / undefined / 形状不符 / 查询失败一律按 false 处理（维持既有清理行为，
 * 安全兜底在 Rust 侧 manifest 门禁 —— WC_FOREIGN_DIR 拒绝清空他人目录）。
 */
export function isAdoptedBinding(binding: SiteBindingDto | null | undefined): boolean {
  return binding != null && binding.bindingMode === "adopted";
}

/** 接管模式下是否应跳过"其他框架目录自动清理"（账本 §6.2：adopted 禁用）。 */
export function shouldSkipOtherFrameworkClean(binding: SiteBindingDto | null | undefined): boolean {
  return isAdoptedBinding(binding);
}

// ── 覆盖写冲突（adopted 写回保护 · M5-B 残片引擎半的 wire 契约）──────

/// Rust 侧冲突错误的机器可读前缀（与 adopted_writeback::WRITE_CONFLICT_PREFIX 对齐）
export const WRITE_CONFLICT_PREFIX = "WC_WRITE_CONFLICT:";

/// 一次冲突覆盖写的事实报告（camelCase wire，与 Rust WriteConflict 一一对应）
export interface WriteConflictDto {
  rel: string;
  oldBytes: number;
  newBytes: number;
  oldLines: number;
  newLines: number;
  added: number;
  removed: number;
  diffPreview: string;
  diffTruncated: boolean;
  backupRel: string;
  /** "owner-change" = output-dir ownership lock; absent = foreign-file conflict. */
  kind?: string;
}

/**
 * 从 invoke 抛出的错误中提取冲突报告。
 * Tauri 命令以字符串 reject，Error.message 即该字符串；形状不符 / JSON 残损一律
 * 返回 null（按普通错误处理，绝不把"解析失败"误判成"无冲突"再放行写入 —— 放行
 * 与否的决定权在 Rust 门禁，这里只负责把冲突翻译给人看）。
 */
export function parseWriteConflict(err: unknown): WriteConflictDto | null {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const idx = msg.indexOf(WRITE_CONFLICT_PREFIX);
  if (idx === -1) return null;
  try {
    const raw = JSON.parse(msg.slice(idx + WRITE_CONFLICT_PREFIX.length)) as Partial<WriteConflictDto>;
    if (
      typeof raw.rel !== "string" ||
      typeof raw.added !== "number" ||
      typeof raw.removed !== "number" ||
      typeof raw.backupRel !== "string"
    ) {
      return null;
    }
    return {
      rel: raw.rel,
      oldBytes: raw.oldBytes ?? 0,
      newBytes: raw.newBytes ?? 0,
      oldLines: raw.oldLines ?? 0,
      newLines: raw.newLines ?? 0,
      added: raw.added,
      removed: raw.removed,
      diffPreview: raw.diffPreview ?? "",
      diffTruncated: raw.diffTruncated ?? true,
      backupRel: raw.backupRel,
      ...(typeof raw.kind === "string" && raw.kind ? { kind: raw.kind } : {}),
    };
  } catch {
    return null;
  }
}

/** 冲突报告 → 人话（用于错误提示） */
export function formatWriteConflictMessage(c: WriteConflictDto): string {
  // Ownership conflicts carry a purpose-built, human-readable explanation in
  // diffPreview (scene / framework / chain / generation). Do not dress it up as
  // a foreign-file diff.
  if (c.kind === "owner-change" && c.diffPreview) return c.diffPreview;
  return (
    i18n.t(`services:codegenGuard.t_1`, { p0: c.rel }) +
    i18n.t(`services:codegenGuard.t_2`, { p0: c.oldLines, p1: c.newLines, p2: c.added, p3: c.removed }) +
    i18n.t(`services:codegenGuard.t_3`) +
    i18n.t(`services:codegenGuard.t_4`, { p0: c.backupRel })
  );
}

// ── 发布冲突确认契约（刀 2d · adopted 写回 diff 确认交互的数据形状）────────
//
// 与 Rust 门禁的分工：放行与否的裁决永远在 Rust（decide_write，单一事实源）；
// 这里只定义「预检撞闸 → 弹确认 → 确认后带 allowOverwrite 重试」这条 UI 链路
// 的错误契约。取消必须等价于「没点过发布」：预检在任何清理/写入之前抛错，
// 磁盘零副作用。

/// 发布预检/中途写入撞见「非本工具文件」时抛出的结构化错误。
/// UI 捕获后展示 diff 确认弹窗；确认后调用方带 `overwriteConfirmed: true` 重试。
/// name 判定兜底（isPublishConflictError）：跨模块实例 / 序列化往返时 instanceof 可能失真。
export class PublishConflictError extends Error {
  readonly conflicts: WriteConflictDto[];
  constructor(conflicts: WriteConflictDto[]) {
    const summary =
      conflicts.length === 1
        ? formatWriteConflictMessage(conflicts[0])
        : i18n.t(`services:codegenGuard.t_5`, { p0: conflicts.length }) +
          i18n.t(`services:codegenGuard.t_6`, { p0: conflicts.map((c) => c.rel).join("、") });
    super(summary);
    this.name = "PublishConflictError";
    this.conflicts = conflicts;
  }
}

/// 用户在确认弹窗里点「取消发布」——不是故障：一个字都没写，调用方按「已取消」话术处理。
export class PublishCancelledError extends Error {
  constructor() {
    super(i18n.t("services:codegenGuard.s_7"));
    this.name = "PublishCancelledError";
  }
}

export function isPublishConflictError(err: unknown): err is PublishConflictError {
  return err instanceof PublishConflictError || (err instanceof Error && err.name === "PublishConflictError" && Array.isArray((err as Partial<PublishConflictError>).conflicts));
}

export function isPublishCancelledError(err: unknown): boolean {
  return err instanceof PublishCancelledError || (err instanceof Error && err.name === "PublishCancelledError");
}

/**
 * 冲突守卫执行器（纯逻辑，React 无关，可单测）：
 * 先按未确认跑 action；撞 PublishConflictError 时把冲突清单交给 ask，
 * 用户确认 → 带 overwriteConfirmed=true 重试整段（写入是幂等重放：
 * 上一段已写文件都是清单登记过的本工具文件，重试直接覆盖不再询问）；
 * 拒绝 → 抛 PublishCancelledError。其他错误原样上抛，绝不吞。
 */
export async function runWithConflictGuard<T>(
  action: (overwriteConfirmed: boolean) => Promise<T>,
  ask: (conflicts: WriteConflictDto[]) => Promise<boolean>,
): Promise<T> {
  try {
    return await action(false);
  } catch (err) {
    if (!isPublishConflictError(err)) throw err;
    const confirmed = await ask(err.conflicts);
    if (!confirmed) throw new PublishCancelledError();
    return await action(true);
  }
}

