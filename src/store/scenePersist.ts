/**
 * 「把编辑器当前状态落库到场景」的**唯一入口**（P1-8）。
 *
 * 为什么要有这个文件：切场落库原先写在 `SceneEditor` 的 effect 里，是一段
 * fire-and-forget 的 `updateScene(...).then(...)` —— **没人等它**。于是：
 *
 * - 外部 Agent 调 `scene_open` 切场景时，回包说「切好了」，但**旧场景可能还没落库**；
 *   紧接着 `scene_read`（读持久化真相）会读到旧数据、切回旧场景会丢掉改动。
 * - 落库失败只会进 `logger.error`，**调用方一无所知**。
 *
 * 现在这段逻辑抽成一个**可 await、可失败**的函数：
 *   - `SceneEditor` 的切场 effect 调它（行为不变，只是改成走同一条路）；
 *   - 外部 Agent 的 `scene_open` 在**切场之前** await 它 ⇒ 落库失败就**不切**
 *     （fail-closed：宁可不切，也不能让 Agent 以为切好了而丢了上一个场景的改动）。
 *
 * 它是纯编排：读 store → 调 `updateScene` → 落脏标记，不含任何 React 依赖。
 */
import i18n from "../core/i18n";
import { useEditorStore } from "./editorStore";
import { useDirtyStore } from "./editorStore/dirtyStore";
import { useSceneStore } from "./sceneStore";

export type PersistSceneResult =
  | { ok: true; saved: boolean; sceneId: string; skipped?: "not-dirty" | "unknown-scene" }
  | { ok: false; saved: false; sceneId: string; error: string };

/**
 * 把编辑器当前内存态（视图 / 组件 / 图层 / API 配置 / 数据源 / 主题）落库到 `sceneId`。
 *
 * - **不脏就不写**（`isDirty === false` ⇒ skipped）⇒ 切场不产生无谓的写。
 * - 成功 ⇒ 清脏标记（`markClean`）；失败 ⇒ **保持脏**（用户还能自己保存），
 *   并把错误原样带回（不吞、不改写）。
 */
export async function persistEditorStateToScene(sceneId: string): Promise<PersistSceneResult> {
  if (!sceneId) {
    return { ok: false, saved: false, sceneId, error: i18n.t("store:scenePersist.error_1") };
  }
  const sceneExists = useSceneStore.getState().scenes.some((s) => s.id === sceneId);
  if (!sceneExists) {
    return { ok: true, saved: false, sceneId, skipped: "unknown-scene" };
  }
  if (!useDirtyStore.getState().isDirty) {
    return { ok: true, saved: false, sceneId, skipped: "not-dirty" };
  }

  const editorState = useEditorStore.getState();
  const { views, globalComponents, activeViewId, codeSeq } = editorState.exportSceneWithViews();
  const activeView = views.find((v) => v.id === activeViewId);

  try {
    await useSceneStore.getState().updateScene(sceneId, {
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
  } catch (err) {
    // 失败**保持脏标记**（用户的改动还在内存里，还能自己保存）
    return {
      ok: false,
      saved: false,
      sceneId,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  useDirtyStore.getState().markClean();
  return { ok: true, saved: true, sceneId };
}
