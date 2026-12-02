/**
 * Pure helper for applying workdir reconcile outcomes to the scene list.
 *
 * Kept as a zero-import module (same convention as bindWorkDir.ts): the store
 * pulls in Tauri and cannot be unit-tested in plain node, while this decision
 * is easy to get subtly wrong and must be locked by a contract test.
 */

export interface WorkdirOutcome<S> {
  action: string;
  /** Only present for `useDisk`. */
  scene: S | null;
}

export interface ApplyResult<S> {
  scenes: S[];
  /** Ids whose DB row was replaced by the workdir snapshot. */
  adoptedIds: string[];
}

/**
 * Replace a scene only when reconciliation explicitly says `useDisk` AND a
 * usable scene came back. Every other action (inSync / projected / conflict /
 * keepDirty / diskInvalid / noWorkdir / thrown error) keeps the DB row.
 * Order and length of the list are preserved.
 */
export function applyWorkdirReconcile<S extends { id: string }>(
  scenes: readonly S[],
  outcomes: ReadonlyMap<string, WorkdirOutcome<S>>,
): ApplyResult<S> {
  const adoptedIds: string[] = [];
  const next = scenes.map((scene) => {
    const outcome = outcomes.get(scene.id);
    if (outcome?.action === "useDisk" && outcome.scene) {
      // 身份闸（2026-11-20 口径统一）：磁盘行与被替换行必须是同一身份。
      // Rust reconcile 已拒异主快照（foreignSnapshot）；这里是纯函数层的
      // 最后一道防御 —— 异主行一旦混进 outcome，绝不能顶掉活卡片的身份。
      if (outcome.scene.id !== scene.id) return scene;
      adoptedIds.push(scene.id);
      return outcome.scene;
    }
    return scene;
  });
  return { scenes: next, adoptedIds };
}
