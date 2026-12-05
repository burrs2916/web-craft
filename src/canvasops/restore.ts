/**
 * canvasops/restore —— 检查点回放的唯一执行处（刀 46）。
 *
 * 抽出来只为一个理由：AI 通道（host）和用户按钮（编辑器工具栏）必须走**同一条**恢复路径。
 * 两处各写一遍就会漂移，而"恢复"恰恰是最不能漂移的动作 —— 一半恢复比不恢复更糟。
 *
 * 恢复面 = undo 够不着的全集：views / components / layers / canvasConfig / viewport /
 * eventBindings / theme / apiConfig / dataSources。其中 theme·apiConfig·dataSources 是
 * store 的顶层字段，`loadSceneWithViews` 不负责它们（它只管场景结构），必须显式补。
 */
import i18n from "../core/i18n";
import { useEditorStore } from "../store/editorStore";
import { useDirtyStore } from "../store/editorStore/dirtyStore";
import type { SceneComponent } from "../types/editor";
import type { SceneApiConfig, SceneDataSource, SceneTheme, SceneView } from "../types/scene";
import { buildSnapshot, summarizeSnapshot, type SceneSnapshot, type SnapshotSource } from "./snapshot";

/**
 * 拍一版当前运行时状态（AI 自动快照与用户手动存版共用同一个取景器 ——
 * 取景不一致会导致"手动存版"与"AI 写前快照"恢复结果不同，不可接受）。
 */
export function captureSnapshot(reason: string): string {
  const s = useEditorStore.getState();
  const exported = s.exportSceneWithViews();
  const source: SnapshotSource = {
    views: exported.views,
    globalComponents: exported.globalComponents,
    activeViewId: exported.activeViewId,
    canvasConfig: s.canvasConfig,
    theme: s.theme,
    apiConfig: s.apiConfig,
    dataSources: s.dataSources,
    eventBindings: s.eventBindings,
  };
  return JSON.stringify(buildSnapshot(source, reason));
}

/** 把校验过的快照灌回编辑器运行时，返回人类可读的恢复说明（进 snackbar / AI 回包） */
export function applySnapshotToStore(snap: SceneSnapshot): string[] {
  const s = useEditorStore.getState();
  s.loadSceneWithViews(
    snap.views as SceneView[],
    snap.globalComponents as SceneComponent[],
    snap.activeViewId,
    // 恢复旧版本时编号高水位**不回退**（取当前水位）：快照里的组件号是历史快照，
    // 若让水位跟着回滚，恢复后新组件会回收快照期间已发放的号 → AI 旧引用错位
    s.codeSeq,
  );
  s.setSceneTheme((snap.theme as SceneTheme | null) ?? null);
  if (snap.apiConfig && typeof snap.apiConfig === "object") s.setApiConfig(snap.apiConfig as SceneApiConfig);
  s.setDataSources(snap.dataSources as SceneDataSource[]);

  /**
   * 关键一步：`loadSceneWithViews` 内部会 markClean（scene.ts:119）。
   * 不补这刀，恢复只停在画布上而不落库 ⇒ 「画布是旧版、库里还是被改过的版本」，
   * 用户以为回滚成功了，下次打开又变回去 —— 那是最坏的假恢复。
   */
  useDirtyStore.getState().markDirty();

  const sum = summarizeSnapshot(snap);
  return [
    i18n.t(`canvasops:restore.t_1`, { p0: sum.viewCount, p1: sum.componentCount }),
    sum.hasTheme ? i18n.t("canvasops:restore.s_2") : i18n.t("canvasops:restore.s_3"),
    sum.dataSourceCount > 0 ? i18n.t(`canvasops:restore.t_4`, { p0: sum.dataSourceCount }) : i18n.t("canvasops:restore.s_5"),
  ];
}
