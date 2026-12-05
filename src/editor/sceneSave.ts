/**
 * 编辑器内存态 → 场景库的强制落库（单一真源）。
 *
 * 背景：canvas_ops 的写动作全部改 useEditorStore（内存），SceneEditor 的自动保存
 * 去抖 1000ms 才把它们写进 SQLite / 工作目录投影。任何「要读持久化场景」的消费者
 * （人手点预览/发布、Agent API 的 preview_open）若落在去抖窗口内，读到的就是旧副本。
 * 实测事故：外部 Agent 连续装配 26 个组件后立刻 preview_open，关于页最后 4 件
 * （3 张价值卡 + 页脚）没进产物，再生成一次才补齐。
 *
 * 本函数是 handleSave 与 preview_open 的共用出口，避免两处各写一份 exportSceneWithViews
 * 组装逻辑。force=true 供手动保存（即便没置脏也要写）；默认只在置脏时写。
 */
import { useDirtyStore, useEditorStore } from "../store/editorStore";
import { useSceneStore } from "../store/sceneStore";

export interface FlushSceneSaveOptions {
  /** 手动保存：无论是否置脏都写一次 */
  force?: boolean;
}

/**
 * @returns 是否真的执行了落库。false = 无需写或拒绝写（调用方据此决定是否继续）。
 * @throws 落库失败时原样抛出，且**不会**清除脏标记 —— 由调用方决定重试/降级。
 */
export async function flushActiveSceneSave(
  sceneId?: string,
  options: FlushSceneSaveOptions = {},
): Promise<boolean> {
  if (!useDirtyStore.getState().isDirty && !options.force) return false;

  const sceneStore = useSceneStore.getState();
  const targetId = sceneId ?? sceneStore.activeSceneId;
  if (!targetId) return false;
  // 绝不把编辑器内存态写到另一个场景上
  if (targetId !== sceneStore.activeSceneId) return false;

  const editorState = useEditorStore.getState();
  const { views, globalComponents, activeViewId, codeSeq } = editorState.exportSceneWithViews();
  // 编辑器尚未装载场景时，空视图绝不能覆盖 DB（否则就是一次静默清库）
  if (views.length === 0) return false;
  const activeView = views.find((v) => v.id === activeViewId);

  await sceneStore.updateScene(targetId, {
    canvasConfig: activeView?.canvasConfig,
    views,
    globalComponents,
    activeViewId,
    // 组件编号高水位：随场景持久化，删最大号后重开也不回收（AI 旧引用不错位）
    codeSeq,
    apiConfig: editorState.apiConfig,
    dataSources: editorState.dataSources,
    // 空 = 老场景无站点事件定义，不落键（保持既有产物/序列化字节不变）
    eventDefinitions: editorState.eventDefinitions.length ? editorState.eventDefinitions : undefined,
    theme: editorState.theme ?? undefined,
  });
  useDirtyStore.getState().markClean();
  return true;
}
