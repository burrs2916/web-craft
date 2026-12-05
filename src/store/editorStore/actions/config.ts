import i18n from "../../../core/i18n";
import type { EditorState, EditorActions } from "../types";
import type { EditorSet, EditorGet } from "../shared";
import { useDirtyStore } from "../dirtyStore";
import { MIN_CANVAS_H, MAX_CANVAS_H } from "../../../editor/utils/canvasConstants";
import { computeContentBottom } from "../../../editor/utils/contentBounds";
import { createDefaultApiConfig, createDefaultDataSource } from "../../../types/scene";
import type { SceneEventDefinition } from "../../../types/scene";
import { getBreakpointConfig } from "../../../types/editor";
import { DEFAULT_CANVAS_CONFIG } from "../../../types/canvasConfig";

export function createConfigActions(set: EditorSet, get: EditorGet): Pick<EditorActions, "setCanvasConfig" | "setApiConfig" | "setSceneTheme" | "updateTheme" | "setDataSources" | "getDataSources" | "setEventDefinitions" | "getEventDefinitions" | "addEventDefinition" | "updateEventDefinition" | "removeEventDefinition" | "addDataSource" | "updateDataSource" | "removeDataSource" | "fitCanvasHeightToContent" | "setActiveBreakpoint"> {
  return {
  setCanvasConfig: (updates) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      const merged = { ...DEFAULT_CANVAS_CONFIG, ...draft.canvasConfig, ...updates };
      merged.background = { ...DEFAULT_CANVAS_CONFIG.background, ...draft.canvasConfig.background, ...updates.background };
      if (updates.background?.gradient || draft.canvasConfig.background?.gradient) {
        merged.background.gradient = { ...DEFAULT_CANVAS_CONFIG.background.gradient, ...draft.canvasConfig.background.gradient, ...updates.background?.gradient };
      }
      merged.padding = { ...DEFAULT_CANVAS_CONFIG.padding, ...draft.canvasConfig.padding, ...updates.padding };
      merged.metadata = { ...DEFAULT_CANVAS_CONFIG.metadata, ...draft.canvasConfig.metadata, ...updates.metadata };
      draft.canvasConfig = merged;
      useDirtyStore.getState().markDirty();
    });
  },

  setApiConfig: (updates) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      const defaults = createDefaultApiConfig();
      draft.apiConfig = {
        ...defaults,
        ...draft.apiConfig,
        ...updates,
        defaultHeaders: {
          ...defaults.defaultHeaders,
          ...draft.apiConfig?.defaultHeaders,
          ...updates.defaultHeaders,
        },
      };
      useDirtyStore.getState().markDirty();
    });
  },

  /**
   * 整包设置/清空站点主题（S2）。场景加载与"清空主题"走此口；
   * null = 主题关闭 → SceneDSL 序列化不落 theme 键（产物字节零变）。
   */
  setSceneTheme: (theme) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.theme = theme;
      useDirtyStore.getState().markDirty();
    });
  },

  /**
   * 分组局部更新站点主题（面板逐令牌编辑：brand/surface/text/shape/type）。
   * 主题未开启时是空操作——面板不造"假可编"（先经"从品牌色生成"或反推导入开启）。
   */
  updateTheme: (patch) => {
    const current = get().theme;
    if (!current) return;
    get().pushHistory("update");
    set((draft: EditorState) => {
      const next = { ...draft.theme! } as Record<string, unknown>;
      for (const [group, values] of Object.entries(patch)) {
        if (!values) continue;
        next[group] = { ...(next[group] as object), ...values };
      }
      draft.theme = next as EditorState["theme"];
      useDirtyStore.getState().markDirty();
    });
  },

  /** 整包载入全局数据源（场景加载语义 = 替换；编辑期增删改仍走 add/update/removeDataSource） */
  setDataSources: (sources) => {
    set((draft: EditorState) => {
      draft.dataSources = sources;
    });
  },

  getDataSources: () => get().dataSources,

  /** 整包载入站点事件定义（场景加载语义 = 替换；缺省 [] = 老场景无定义，绑定走内联旧路径） */
  setEventDefinitions: (definitions) => {
    set((draft: EditorState) => {
      draft.eventDefinitions = definitions;
    });
  },

  getEventDefinitions: () => get().eventDefinitions,

  /** 新增站点事件定义（网站级资产；与 dataSource 同款撤销账） */
  addEventDefinition: (definition) => {
    const base: SceneEventDefinition = {
      id: `evt_def_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      name: i18n.t("store:config.name_1"),
    };
    const created: SceneEventDefinition = {
      ...base,
      ...definition,
      id: definition?.id ?? base.id,
      name: definition?.name?.trim() || base.name,
    };
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.eventDefinitions = [...draft.eventDefinitions, created];
      useDirtyStore.getState().markDirty();
    });
    return created;
  },

  updateEventDefinition: (id, updates) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.eventDefinitions = draft.eventDefinitions.map((d) => (d.id === id ? { ...d, ...updates } : d));
      useDirtyStore.getState().markDirty();
    });
  },

  removeEventDefinition: (id) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.eventDefinitions = draft.eventDefinitions.filter((d) => d.id !== id);
      useDirtyStore.getState().markDirty();
    });
  },

  addDataSource: (source) => {
    const base = createDefaultDataSource(source?.name);
    const created = { ...base, ...source, id: source?.id ?? base.id };
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.dataSources = [...draft.dataSources, created];
      useDirtyStore.getState().markDirty();
    });
    return created;
  },

  updateDataSource: (id, updates, opts) => {
    if (!opts?.silent) get().pushHistory("update");
    set((draft: EditorState) => {
      draft.dataSources = draft.dataSources.map((d) => (d.id === id ? { ...d, ...updates } : d));
      useDirtyStore.getState().markDirty();
    });
  },

  removeDataSource: (id) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      draft.dataSources = draft.dataSources.filter((d) => d.id !== id);
      useDirtyStore.getState().markDirty();
    });
  },

  /**
   * 根据内容自动适配画布高度（网页模式）。
   * 宽度固定为断点宽度；高度 = max(最小高度, 内容底部)，画布底边始终贴合最底部的内容。
   * 内容恰好贴底时高度不变——满高组件（如侧边栏）稳定贴底，不会触发"追底"。
   */
  fitCanvasHeightToContent: () => {
    const state = get();
    const bpConfig = getBreakpointConfig(state.activeBreakpoint);
    const fixedW = bpConfig.canvasWidth;
    const minH = Math.max(MIN_CANVAS_H, state.canvasConfig.minHeight);
    const contentBottom = Math.round(computeContentBottom(state.components, state.activeBreakpoint));
    const newHeight = Math.min(MAX_CANVAS_H, Math.max(minH, contentBottom));

    if (newHeight === state.canvasConfig.height) return;

    set((draft: EditorState) => {
      draft.canvasConfig.height = newHeight;
      draft.canvasConfig.width = fixedW;
      useDirtyStore.getState().markDirty();
    });
  },

  setActiveBreakpoint: (bp) => {
    set({ activeBreakpoint: bp });
    // 网页模式：宽度 = 断点宽度，高度 = 自动适配内容
    const config = getBreakpointConfig(bp);
    set((draft: EditorState) => {
      draft.canvasConfig.width = config.canvasWidth;
      // 修正超出宽度的组件位置
      for (const comp of draft.components) {
        const compRight = comp.transform.x + (comp.transform.width || 0);
        if (compRight > config.canvasWidth) {
          comp.transform.x = Math.max(0, config.canvasWidth - (comp.transform.width || 0));
        }
      }
      useDirtyStore.getState().markDirty();
    });
    // 高度自动适配
    setTimeout(() => get().fitCanvasHeightToContent(), 0);
  },
  };
}
