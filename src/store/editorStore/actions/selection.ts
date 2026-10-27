import type { EditorState, EditorActions } from "../types";
import type { EditorSet, EditorGet } from "../shared";
import logger from "../../../utils/logger";
import type { SceneComponent } from "../../../types/editor";

export function createSelectionActions(set: EditorSet, get: EditorGet): Pick<EditorActions, "selectComponent" | "selectTreeNode" | "deselectAll" | "selectAll" | "setHoveredComponent" | "getSelectedComponents" | "setFocusedCell"> {

  /**
   * 焦点是否还指向当前选中的组件 —— 不一致就地清空。
   *
   * 为什么必须清：focusedCell 是**纯 UI 态**，不进场景文件也不进历史。
   * 用户点完日历某天（焦点 = A 日历的 12-25），随后改选 B 日历 —— 属性栏
   * 若还拿着 A 的日期，就会显示「正在配置 12-25」而画的是 B 日历，纯幽灵状态。
   */
  const clearStaleFocus = (draft: EditorState) => {
    if (!draft.focusedCell) return;
    if (!draft.selection.selectedIds.includes(draft.focusedCell.componentId)) {
      draft.focusedCell = null;
    }
  };

  return {
  selectComponent: (id, multi = false) => {
    set((draft: EditorState) => {
      if (multi) {
        const idx = draft.selection.selectedIds.indexOf(id);
        if (idx !== -1) {
          draft.selection.selectedIds.splice(idx, 1);
        } else {
          draft.selection.selectedIds.push(id);
        }
        draft.selection.isMultiSelect = true;
      } else {
        draft.selection.selectedIds = [id];
        draft.selection.isMultiSelect = false;
      }
      clearStaleFocus(draft);
    });
  },

  deselectAll: () => {
    set((draft: EditorState) => {
      draft.selection.selectedIds = [];
      draft.selection.isMultiSelect = false;
      draft.focusedCell = null;
    });
  },

  selectTreeNode: (componentId, path) => {
    set((draft: EditorState) => {
      if (path == null) {
        delete draft.selectedTreeNodes[componentId];
      } else {
        draft.selectedTreeNodes[componentId] = path;
      }
    });
  },

  selectAll: () => {
    set((draft: EditorState) => {
      draft.selection.selectedIds = draft.components.map((c: SceneComponent) => c.id);
      draft.selection.isMultiSelect = true;
    });
  },

  setHoveredComponent: (id) => {
    logger.debug("EditorStore", "setHoveredComponent", { id });
    set((draft: EditorState) => {
      draft.selection.hoveredId = id;
    });
  },

  getSelectedComponents: () => {
    const state = get();
    return state.components.filter((c: SceneComponent) => state.selection.selectedIds.includes(c.id));
  },

  setFocusedCell: (cell) => {
    set((draft: EditorState) => {
      draft.focusedCell = cell;
    });
  },
  };
}
