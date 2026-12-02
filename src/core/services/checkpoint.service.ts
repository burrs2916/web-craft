import { invoke } from '@tauri-apps/api/core';

/// 场景检查点服务 —— 与 interface/commands/scene_checkpoint.rs 一一对应（刀 46）。
///
/// 检查点是 AI 直控编辑器的回滚保障：写动作执行前自动存版，用户可一键回滚至操作前状态。
/// 恢复编排在 TS 侧（只有编辑器窗口有那份运行时状态），这里只做持久化面。
/// wire 契约为 camelCase（与 site_binding / reverse / automation 同族）。

export interface CheckpointMeta {
  id: string;
  sceneId: string;
  label: string;
  /**
   * 谁存的这一版：'agent'（老构建回落）/ 'agent-api'（外部 HTTP·MCP Agent）/
   * 'in-app-ai'（内置 AI 助手）/ 'probe'（界面自检）/ 'user'（用户手动）/
   * 'anchor'（锚点：发布成功 / 显式保存 / pin:true，分池裁剪中不被挤占）。
   * 合法值由 `scene_checkpoint_save` 的 Rust 白名单裁决，勿在此处自定义新值。
   */
  source: string;
  createdAt: number;
  /** 快照字节数（列表不带 payload，只能靠它判断这版是否为空） */
  sizeBytes: number;
}

export interface SceneCheckpoint extends CheckpointMeta {
  /** 可回放的场景切片 JSON（见 canvasops/snapshot.ts 的形状定义） */
  payload: string;
}

/**
 * 统一快照目录镜像回执（scene_checkpoint_save 附带，未绑定工作目录时缺省）。
 * 快照纪律：所有快照统一落 `{workDir}/snapshots/`；显式存版（user/anchor）前
 * 系统自动清理工作目录中的可再生产物（node_modules / dist / .bak）—— 功能内置。
 */
export interface SnapshotMirrorInfo {
  snapshotDir: string;
  /** 本版快照在统一目录中的文件名 */
  mirrored: string;
  /** 本次清理的可再生产物数量（仅显式存版 > 0） */
  cleanedArtifacts: number;
  /** 随保留策略裁剪同步删除的过期镜像文件数 */
  prunedMirrorFiles: number;
  note: string;
}

export interface SaveCheckpointInput {
  sceneId: string;
  label?: string;
  source?: string;
  payload: string;
}

export async function saveCheckpoint(
  input: SaveCheckpointInput,
): Promise<SceneCheckpoint & { snapshotMirror?: SnapshotMirrorInfo }> {
  return invoke<SceneCheckpoint & { snapshotMirror?: SnapshotMirrorInfo }>(
    'scene_checkpoint_save',
    { input },
  );
}

export async function listCheckpoints(
  sceneId: string,
  limit = 50,
  source?: string,
): Promise<CheckpointMeta[]> {
  return invoke<CheckpointMeta[]>('scene_checkpoint_list', { sceneId, limit, source });
}

export async function getCheckpoint(id: string): Promise<SceneCheckpoint | null> {
  return invoke<SceneCheckpoint | null>('scene_checkpoint_get', { id });
}

export async function deleteCheckpoint(id: string): Promise<number> {
  return invoke<number>('scene_checkpoint_delete', { id });
}

/**
 * 创建锚点（source=anchor：分池保留中不受 agent/user 池裁剪影响，见 checkpoint_repo.rs）。
 * 60 秒节流 —— 锚点池最新一版不足 1 分钟即跳过，避免连续发布/保存导致锚点膨胀。
 * 失败返回 null 不抛：锚点是已知良好状态的冗余保障，不阻断主流程。
 * payload 由调用方以与手动存版同取景的 captureSnapshot() 生成（本服务不直接访问 store）。
 */
export async function saveAnchorCheckpoint(
  sceneId: string,
  label: string,
  payload: string,
): Promise<string | null> {
  try {
    const now = Date.now();
    const latest = await listCheckpoints(sceneId, 1, 'anchor');
    if (latest[0] && now - latest[0].createdAt < 60_000) return null;
    const cp = await saveCheckpoint({ sceneId, label, source: 'anchor', payload });
    return cp.id;
  } catch {
    return null;
  }
}
