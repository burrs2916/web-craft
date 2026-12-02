import type { EditorState, EditorActions } from "../types";
import type { EditorSet, EditorGet } from "../shared";
import { useDirtyStore } from "../dirtyStore";
import type { SceneComponent, LayerNode, HistoryEntry } from "../../../types/editor";
import type { CanvasConfig } from "../../../types/canvasConfig";
import type { SceneApiConfig, SceneDataSource, SceneEventDefinition, SceneTheme } from "../../../types/scene";

/**
 * 撤销栈的快照面。
 *
 * 2026-11（P1-2）：原先只有 components / layers / canvasConfig 三面，而
 * theme_set / api_set / datasource_* / event_* 这些动作**也调 pushHistory** ⇒
 * 栈里占了一格，Ctrl+Z 却什么也没恢复（用户第一次 Ctrl+Z 是空按，redo 栈还被清空）。
 * 现在四个资产面一并入快照：撤得动，也不空占格。
 */
interface SnapshotFaces {
  components: SceneComponent[];
  layers: LayerNode[];
  canvasConfig: CanvasConfig;
  theme: SceneTheme | null;
  apiConfig: SceneApiConfig;
  dataSources: SceneDataSource[];
  eventBindings: EditorState["eventBindings"];
  eventDefinitions: SceneEventDefinition[];
}

function captureFaces(state: EditorState): SnapshotFaces {
  return {
    components: structuredClone(state.components),
    layers: structuredClone(state.layers) as LayerNode[],
    canvasConfig: structuredClone(state.canvasConfig) as CanvasConfig,
    theme: structuredClone(state.theme),
    apiConfig: structuredClone(state.apiConfig) as SceneApiConfig,
    dataSources: structuredClone(state.dataSources) as SceneDataSource[],
    eventBindings: structuredClone(state.eventBindings) as EditorState["eventBindings"],
    eventDefinitions: structuredClone(state.eventDefinitions) as SceneEventDefinition[],
  };
}

export function createHistoryActions(set: EditorSet, get: EditorGet): Pick<EditorActions, "undo" | "redo" | "canUndo" | "canRedo" | "pushHistory"> {
  return {
  undo: () => {
    const state = get();
    if (state.historyIndex < 0) return;
    const entry = state.history[state.historyIndex];
    if (!entry) return;

    const current = captureFaces(state);

    set((draft: EditorState) => {
      draft.history[draft.historyIndex].after = current.components;
      draft.history[draft.historyIndex].layersAfter = current.layers;
      draft.history[draft.historyIndex].canvasConfigAfter = current.canvasConfig;
      draft.history[draft.historyIndex].themeAfter = current.theme;
      draft.history[draft.historyIndex].apiConfigAfter = current.apiConfig;
      draft.history[draft.historyIndex].dataSourcesAfter = current.dataSources;
      draft.history[draft.historyIndex].eventBindingsAfter = current.eventBindings;
      draft.history[draft.historyIndex].eventDefinitionsAfter = current.eventDefinitions;

      draft.components = JSON.parse(JSON.stringify(entry.before));
      if (entry.layersBefore) {
        draft.layers = JSON.parse(JSON.stringify(entry.layersBefore));
      }
      if (entry.canvasConfigBefore) {
        draft.canvasConfig = JSON.parse(JSON.stringify(entry.canvasConfigBefore));
      }
      // 四个资产面：只有快照里真存了这一面才恢复 —— 旧快照没存就别动它，
      // 否则会把"没进快照的资产"回退成空态（比不撤更糟）。
      if (entry.themeBefore !== undefined) {
        draft.theme = entry.themeBefore === null ? null : structuredClone(entry.themeBefore);
      }
      if (entry.apiConfigBefore) {
        draft.apiConfig = structuredClone(entry.apiConfigBefore);
      }
      if (entry.dataSourcesBefore) {
        draft.dataSources = structuredClone(entry.dataSourcesBefore);
      }
      if (entry.eventBindingsBefore) {
        draft.eventBindings = structuredClone(entry.eventBindingsBefore);
      }
      if (entry.eventDefinitionsBefore) {
        draft.eventDefinitions = structuredClone(entry.eventDefinitionsBefore);
      }
      draft.historyIndex = draft.historyIndex - 1;
      useDirtyStore.getState().markDirty();
      const validIds = new Set(draft.components.map((c: SceneComponent) => c.id));
      draft.selection.selectedIds = draft.selection.selectedIds.filter((id: string) => validIds.has(id));
    });
  },

  redo: () => {
    const state = get();
    const newIndex = state.historyIndex + 1;
    if (newIndex >= state.history.length) return;
    const entry = state.history[newIndex];
    if (!entry) return;
    set((draft: EditorState) => {
      draft.components = JSON.parse(JSON.stringify(entry.after));
      if (entry.layersAfter) {
        draft.layers = JSON.parse(JSON.stringify(entry.layersAfter));
      }
      if (entry.canvasConfigAfter) {
        draft.canvasConfig = JSON.parse(JSON.stringify(entry.canvasConfigAfter));
      }
      if (entry.themeAfter !== undefined) {
        draft.theme = entry.themeAfter === null ? null : structuredClone(entry.themeAfter);
      }
      if (entry.apiConfigAfter) {
        draft.apiConfig = structuredClone(entry.apiConfigAfter);
      }
      if (entry.dataSourcesAfter) {
        draft.dataSources = structuredClone(entry.dataSourcesAfter);
      }
      if (entry.eventBindingsAfter) {
        draft.eventBindings = structuredClone(entry.eventBindingsAfter);
      }
      if (entry.eventDefinitionsAfter) {
        draft.eventDefinitions = structuredClone(entry.eventDefinitionsAfter);
      }
      draft.historyIndex = newIndex;
      useDirtyStore.getState().markDirty();
      const validIds = new Set(draft.components.map((c: SceneComponent) => c.id));
      draft.selection.selectedIds = draft.selection.selectedIds.filter((id: string) => validIds.has(id));
    });
  },

  canUndo: () => get().historyIndex >= 0,
  canRedo: () => {
    const state = get();
    return state.historyIndex < state.history.length - 1;
  },

  pushHistory: (type) => {
    const state = get();
    const faces = captureFaces(state);
    const entry: HistoryEntry = {
      id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      timestamp: Date.now(),
      type,
      before: faces.components,
      after: faces.components,
      layersBefore: faces.layers,
      layersAfter: faces.layers,
      canvasConfigBefore: faces.canvasConfig,
      canvasConfigAfter: faces.canvasConfig,
      themeBefore: faces.theme,
      themeAfter: faces.theme,
      apiConfigBefore: faces.apiConfig,
      apiConfigAfter: faces.apiConfig,
      dataSourcesBefore: faces.dataSources,
      dataSourcesAfter: faces.dataSources,
      eventBindingsBefore: faces.eventBindings,
      eventBindingsAfter: faces.eventBindings,
      eventDefinitionsBefore: faces.eventDefinitions,
      eventDefinitionsAfter: faces.eventDefinitions,
    };
    const newIndex = state.historyIndex + 1;
    const truncated = state.history.slice(0, newIndex);
    truncated.push(entry);
    if (truncated.length > state.maxHistory) {
      truncated.shift();
    }
    set((draft: EditorState) => {
      draft.history = truncated;
      draft.historyIndex = draft.history.length - 1;
    });
  },
  };
}
