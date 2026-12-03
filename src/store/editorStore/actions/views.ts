import type { EditorState, EditorActions } from "../types";
import type { EditorSet, EditorGet } from "../shared";
import { DEFAULT_VIEWPORT } from "../shared";
import { useDirtyStore } from "../dirtyStore";
import { createDefaultLayer } from "../../../types/editor";
import { DEFAULT_CANVAS_CONFIG, normalizeCanvasConfig } from "../../../types/canvasConfig";
import logger from "../../../utils/logger";
import i18n from "../../../core/i18n";

export function createViewActions(set: EditorSet, get: EditorGet): Pick<EditorActions, "addView" | "removeView" | "switchView" | "renameView" | "setViewPath" | "getActiveView"> {
  return {
  addView: (name) => {
    set((draft: EditorState) => {
      const currentView = draft.views.find((v) => v.id === draft.activeViewId);
      if (currentView) {
        currentView.components = draft.components;
        currentView.layers = draft.layers;
        currentView.canvasConfig = draft.canvasConfig;
        currentView.viewport = draft.viewport;
      }
      const viewId = `view-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      const defaultLayer = createDefaultLayer(i18n.t("editor:createDefaultLayer.s_3"), "layer", null, true);
      const newCanvasConfig = draft.canvasConfig;
      const newViewport = draft.viewport;
      draft.views.push({ id: viewId, name, components: [], layers: [defaultLayer], canvasConfig: newCanvasConfig, viewport: newViewport, eventBindings: [] });
      draft.activeViewId = viewId;
      draft.components = [];
      draft.layers = [defaultLayer];
      draft.canvasConfig = newCanvasConfig;
      draft.viewport = newViewport;
      draft.eventBindings = [];
      draft.selection = { selectedIds: [], hoveredId: null, isMultiSelect: false };
      draft.history = [];
      draft.historyIndex = -1;
      draft.activeLayerId = defaultLayer.id;
      useDirtyStore.getState().markDirty();
    });
    return get().activeViewId;
  },

  removeView: (viewId) => {
    set((draft: EditorState) => {
      if (draft.views.length <= 1) return;
      const idx = draft.views.findIndex((v) => v.id === viewId);
      if (idx === -1) return;
      if (draft.activeViewId === viewId) {
        draft.views.splice(idx, 1);
        const nextView = draft.views[Math.min(idx, draft.views.length - 1)];
        draft.activeViewId = nextView.id;
        draft.components = nextView.components || [];
        draft.layers = nextView.layers || [];
          draft.canvasConfig = nextView.canvasConfig ? normalizeCanvasConfig(nextView.canvasConfig) : { ...DEFAULT_CANVAS_CONFIG };
        draft.viewport = nextView.viewport ? { ...nextView.viewport, offset: { ...nextView.viewport.offset } } : { ...DEFAULT_VIEWPORT };
        draft.eventBindings = nextView.eventBindings ? [...nextView.eventBindings] : [];
        draft.selection = { selectedIds: [], hoveredId: null, isMultiSelect: false };
        // 刀 71 · 删**活动**视图 = 人被挪到另一页，与 switchView 同语义 ⇒ 历史栈必须一起清。
        // 修前：栈里留着已删那页的组件快照，用户按一次 Ctrl+Z 就把"删掉的页的件"吐到落点页的
        // 画布上（跨页污染，且会被 exportSceneWithViews 烘进那页的产物）；canvas_ops 的
        // view_remove 回包还替这事立过话（warnings: history-wiped「撤销请用 checkpoint_restore」），
        // 话是真的、实现没做。删非活动视图不动落点页，因此历史栈原样保留（不得一并清掉）。
        draft.history = [];
        draft.historyIndex = -1;
        const defaultLayer = draft.layers.find((l) => l.isDefault);
        draft.activeLayerId = defaultLayer?.id || (draft.layers.length > 0 ? draft.layers[0].id : null);
      } else {
        const activeView = draft.views.find((v) => v.id === draft.activeViewId);
        if (activeView) {
          activeView.components = draft.components;
          activeView.layers = draft.layers;
          activeView.canvasConfig = draft.canvasConfig;
          activeView.viewport = draft.viewport;
          activeView.eventBindings = draft.eventBindings;
        }
        draft.views.splice(idx, 1);
      }
      useDirtyStore.getState().markDirty();
    });
  },

  switchView: (viewId) => {
    const prevViewId = get().activeViewId;
    set((draft: EditorState) => {
      const currentView = draft.views.find((v) => v.id === draft.activeViewId);
      if (currentView) {
        currentView.components = draft.components;
        currentView.layers = draft.layers;
        currentView.canvasConfig = { ...draft.canvasConfig };
        // 刀 70 · 多视图反推暴露的缝：eventBindings 是**视图资产**（SceneView.eventBindings，
        // loadSceneWithViews / addView / removeView / exportSceneWithViews 四处都按视图存取），
        // 唯独这里切走不存、切回不载 —— 结果是 A 页的绑定会跟着人跑到 B 页，
        // 而 A 页自己的绑定在导出时丢失。多页站 + 每页交互正是反推工作站的主场景，
        // 这条补齐后四处语义才收敛成同一份。
        currentView.eventBindings = draft.eventBindings;
      }
      const targetView = draft.views.find((v) => v.id === viewId);
      if (!targetView) return;
      draft.activeViewId = viewId;
      draft.components = targetView.components || [];
      draft.layers = targetView.layers || [];
      draft.eventBindings = targetView.eventBindings ? [...targetView.eventBindings] : [];
      if (targetView.canvasConfig) {
        draft.canvasConfig = { ...targetView.canvasConfig };
      }
      draft.selection = { selectedIds: [], hoveredId: null, isMultiSelect: false };
      draft.history = [];
      draft.historyIndex = -1;
      const defaultLayer = draft.layers.find((l) => l.isDefault);
      draft.activeLayerId = defaultLayer?.id || (draft.layers.length > 0 ? draft.layers[0].id : null);
    });
    logger.info("EditorStore", "switchView", {
      from: prevViewId,
      to: viewId,
      newViewport: get().viewport,
      newCanvasConfig: { width: get().canvasConfig.width, height: get().canvasConfig.height },
      componentCount: get().components.length,
    });
  },

  renameView: (viewId, name) => {
    set((draft: EditorState) => {
      const view = draft.views.find((v) => v.id === viewId);
      if (view) {
        view.name = name;
        useDirtyStore.getState().markDirty();
      }
    });
  },

  /**
   * 设置/清除视图的站内路径（刀 47B 新增，形状完全照 `renameView`）。
   *
   * 为什么要有这个 action：`view.path` 是反推多页站的关键字段（源站 pathname → 全产物链
   * slug 归一，见 `types/scene.ts:28` 与 `shared/viewFile.ts`），但编辑器一直没有它的写口，
   * AI 与非编辑器调用方都只能干看着。净化规则**不在这里做**，由调用方共用
   * `normalizeViewPath`，保证编辑期存的东西与发布期算出来的文件名同源。
   *
   * 纯新增：不改 addView/removeView/switchView/renameView 的任何行为，现有编辑器 UI 也不调用它。
   */
  setViewPath: (viewId, path) => {
    set((draft: EditorState) => {
      const view = draft.views.find((v) => v.id === viewId);
      if (!view) return;
      if (path === null || path === "") delete view.path;
      else view.path = path;
      useDirtyStore.getState().markDirty();
    });
  },

  getActiveView: () => {
    const state = get();
    return state.views.find((v) => v.id === state.activeViewId);
  },
  };
}
