import i18n from "../../../core/i18n";
import type { EditorState, EditorActions } from "../types";
import type { EditorSet, EditorGet } from "../shared";
import { useDirtyStore } from "../dirtyStore";
import { componentRegistry } from "../../../editor/registry";
import { createDefaultSceneComponent, getLayerDescendants, nextComponentCode } from "../../../types/editor";
import type { SceneComponent } from "../../../types/editor";

let _configHistoryTimer: ReturnType<typeof setTimeout> | null = null;
let _transformHistoryTimer: ReturnType<typeof setTimeout> | null = null;
const TRANSFORM_HISTORY_DELAY = 400;

/**
 * 代号分配的扫描范围 = 全场景（活动视图 + 其余视图 + 全局组件），按 id 去重。
 * 只扫活动视图会跨视图重号：视图 A 已有 C-04 时在视图 B 加件又分到 C-04，
 * 外部 AI 报 "C-04" 就有两个候选。活动视图的 draft.components 与
 * views[active].components 通常是同一引用，去重后不会重复计数。
 */
export function allSceneComponents(draft: EditorState): SceneComponent[] {
  const seen = new Set<string>();
  const out: SceneComponent[] = [];
  const push = (list: SceneComponent[] | undefined) => {
    for (const c of list ?? []) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        out.push(c);
      }
    }
  };
  push(draft.components);
  for (const v of draft.views ?? []) push(v.components);
  push(draft.globalComponents);
  return out;
}

export function createComponentActions(set: EditorSet, get: EditorGet): Pick<EditorActions, "addComponent" | "removeComponent" | "updateComponent" | "updateComponentTransform" | "updateComponentConfig" | "updateComponentConfigPatch" | "batchUpdateComponent" | "applyRealtimeData" | "moveComponentToLayer" | "reorderComponent" | "duplicateComponent" | "getComponentsByLayer" | "getComponent" | "reparentComponent"> {
  return {
  addComponent: (type, layerId, position, parentId) => {
    const definition = componentRegistry.get(type);
    if (!definition) return null;

    const state = get();
    let targetLayerId: string | undefined = layerId;
      
    if (!targetLayerId) {
      targetLayerId = state.activeLayerId || undefined;
    }

    if (targetLayerId) {
      const targetLayer = state.layers.find(l => l.id === targetLayerId);
      if (targetLayer?.type === "group") {
        const firstChildLayer = state.layers.find(
          l => l.type === "layer" && l.parentId === targetLayerId
        );
        if (firstChildLayer) {
          targetLayerId = firstChildLayer.id;
        } else {
          targetLayerId = state.layers.find(l => l.type === "layer")?.id;
        }
      }
    }
      
    if (!targetLayerId && state.layers.length > 0) {
      targetLayerId = state.layers.find(l => l.type === "layer")?.id;
    }
      
    if (!targetLayerId) return null;

    // If adding to a parent container, inherit the parent's layerId
    if (parentId) {
      const parent = state.components.find(c => c.id === parentId);
      if (parent) {
        targetLayerId = parent.layerId;
      }
    }

    const component = createDefaultSceneComponent(definition, targetLayerId, position, parentId);

    get().pushHistory("add");

    set((draft: EditorState) => {
      const maxZ = draft.components
        .filter((c: SceneComponent) => c.layerId === targetLayerId)
        .reduce((max: number, c: SceneComponent) => Math.max(max, c.zIndex), 0);
      component.zIndex = maxZ + 1;
      // 编号带高水位 floor：删最大号后不回收（AI 旧引用不错位），发号后水位只增不减
      component.code = nextComponentCode(allSceneComponents(draft), draft.codeSeq);
      draft.codeSeq = Math.max(draft.codeSeq, Number(component.code) || 0);
      draft.components.push(component);
        
      // If has parent, add to parent's children array
      if (parentId) {
        const parentComp = draft.components.find((c: SceneComponent) => c.id === parentId);
        if (parentComp) {
          if (!parentComp.children) parentComp.children = [];
          parentComp.children.push(component.id);
        }
      }

      // 整块拖入：若组件定义了 defaultChildren 预置模板，自动创建子组件挂到其下
      const templates = definition.defaultChildren;
      if (templates && templates.length > 0) {
        const padX = Number(component.config.paddingX ?? 16);
        const padY = Number(component.config.paddingY ?? 12);
        const gap = 10;
        const contentW = Math.max(120, component.transform.width - padX * 2);
        let baseZ = maxZ + 1;
        let cursorY = padY;
        for (const tpl of templates) {
          const childDef = componentRegistry.get(tpl.type);
          if (!childDef) continue;
          baseZ += 1;
          const height = tpl.height ?? childDef.defaultSize.height ?? 56;
          const child = createDefaultSceneComponent(childDef, targetLayerId, { x: padX, y: cursorY }, component.id);
          child.zIndex = baseZ;
          child.transform.width = contentW;
          child.transform.height = height;
          child.config = JSON.parse(JSON.stringify({ ...childDef.defaultConfig, ...tpl.config }));
          child.code = nextComponentCode(allSceneComponents(draft), draft.codeSeq);
          draft.codeSeq = Math.max(draft.codeSeq, Number(child.code) || 0);
          draft.components.push(child);
          if (!component.children) component.children = [];
          component.children.push(child.id);
          cursorY += height + gap;
        }
      }
        
      draft.selection.selectedIds = [component.id];
      useDirtyStore.getState().markDirty();
    });

    // 网页模式：添加组件后自动增长画布高度
    setTimeout(() => get().fitCanvasHeightToContent(), 0);

    return component;
  },

  removeComponent: (id) => {
    get().pushHistory("delete");
    set((draft: EditorState) => {
      // Collect all descendant IDs for cascade delete
      const toDelete = new Set<string>([id]);
      const collectChildren = (parentId: string) => {
        for (const comp of draft.components) {
          if (comp.parentId === parentId) {
            toDelete.add(comp.id);
            collectChildren(comp.id);
          }
        }
      };
      collectChildren(id);
        
      // Remove from parent's children array
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (comp?.parentId) {
        const parent = draft.components.find((c: SceneComponent) => c.id === comp.parentId);
        if (parent?.children) {
          parent.children = parent.children.filter((cid: string) => cid !== id);
        }
      }
        
      draft.components = draft.components.filter((c: SceneComponent) => !toDelete.has(c.id));
      draft.selection.selectedIds = draft.selection.selectedIds.filter((sid: string) => !toDelete.has(sid));
      // 焦点格也归属被删组件（连同级联子件）→ 必须清，否则属性栏留个指向已删组件的幽灵日期
      if (draft.focusedCell && toDelete.has(draft.focusedCell.componentId)) {
        draft.focusedCell = null;
      }
      useDirtyStore.getState().markDirty();
    });

    // 网页模式：删除组件后自动收回多余高度（undo 会恢复快照高度，安全）
    setTimeout(() => get().fitCanvasHeightToContent(), 0);
  },

  updateComponent: (id, updates) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      const idx = draft.components.findIndex((c: SceneComponent) => c.id === id);
      if (idx !== -1) {
        Object.assign(draft.components[idx], updates);
        useDirtyStore.getState().markDirty();
      }
    });
  },

  reparentComponent: (payload) => {
    const comp = get().components.find((c: SceneComponent) => c.id === payload.id);
    if (!comp) return false;
    const oldParentId = comp.parentId ?? null;
    get().pushHistory("update");
    set((draft: EditorState) => {
      // 主体：parentId + layerId 继承新父 + 基线 x/y（调用方已按祖先链原点差换算好）
      const c = draft.components.find((x: SceneComponent) => x.id === payload.id);
      if (!c) return;
      c.parentId = payload.parentId;
      if (payload.parentId && payload.layerId) c.layerId = payload.layerId;
      c.transform.x = payload.x;
      c.transform.y = payload.y;
      // 旧父 children 登记移除（双向并集口径：children 残留 = 幽灵边，画布/产物照旧认父子）
      if (oldParentId) {
        const op = draft.components.find((x: SceneComponent) => x.id === oldParentId);
        if (op?.children) op.children = op.children.filter((id) => id !== payload.id);
      }
      // 新父 children 登记追加（去重防重复挂）
      if (payload.parentId) {
        const np = draft.components.find((x: SceneComponent) => x.id === payload.parentId);
        if (np) {
          np.children = (np.children ?? []).filter((id) => id !== payload.id);
          np.children.push(payload.id);
        }
      }
      useDirtyStore.getState().markDirty();
    });
    return true;
  },

  updateComponentTransform: (id, transform, bp) => {
    // bp 省略 = 跟随当前活动断点（既有行为）；显式给 bp = 强制写那个基准
    // （外部 Agent 要改桌面几何时，用户可能正停在 tablet 断点 —— 见 types.ts 的说明）。
    const target = bp ?? get().activeBreakpoint;
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (comp) {
        if (target === "desktop") {
          Object.assign(comp.transform, transform);
        } else {
          // tablet/mobile：写入 responsiveOverrides，只存覆盖值
          if (!comp.responsiveOverrides) comp.responsiveOverrides = {};
          if (!comp.responsiveOverrides[target]) comp.responsiveOverrides[target] = {};
          if (!comp.responsiveOverrides[target]!.transform) comp.responsiveOverrides[target]!.transform = {};
          Object.assign(comp.responsiveOverrides[target]!.transform!, transform);
        }
        useDirtyStore.getState().markDirty();
      }
    });
    // 网页模式：组件移动/缩放后自动增长画布高度
    setTimeout(() => get().fitCanvasHeightToContent(), 0);
    if (_transformHistoryTimer) clearTimeout(_transformHistoryTimer);
    _transformHistoryTimer = setTimeout(() => {
      get().pushHistory("update");
      _transformHistoryTimer = null;
    }, TRANSFORM_HISTORY_DELAY);
  },

  updateComponentConfig: (id, config) => {
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (comp) {
        comp.config = { ...comp.config, ...config };
        useDirtyStore.getState().markDirty();
      }
    });
    if (_configHistoryTimer) clearTimeout(_configHistoryTimer);
    _configHistoryTimer = setTimeout(() => {
      get().pushHistory("update");
      _configHistoryTimer = null;
    }, 300);
  },

  updateComponentConfigPatch: (id, patch) => {
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (!comp) return;
      const next: Record<string, unknown> = { ...comp.config };
      // 先删后写：同一个键既在 remove 又在 set 时，以 set 为准（写是显式意图，删是兜底）
      for (const k of patch.remove ?? []) delete next[k];
      Object.assign(next, patch.set ?? {});
      comp.config = next;
      useDirtyStore.getState().markDirty();
    });
    if (_configHistoryTimer) clearTimeout(_configHistoryTimer);
    _configHistoryTimer = setTimeout(() => {
      get().pushHistory("update");
      _configHistoryTimer = null;
    }, 300);
  },

  batchUpdateComponent: (id, updates) => {
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (!comp) return;
      if (updates.config) {
        comp.config = { ...comp.config, ...updates.config };
      }
      if (updates.transform) {
        Object.assign(comp.transform, updates.transform);
      }
      useDirtyStore.getState().markDirty();
    });
    if (_configHistoryTimer) clearTimeout(_configHistoryTimer);
    _configHistoryTimer = setTimeout(() => {
      get().pushHistory("update");
      _configHistoryTimer = null;
    }, 300);
  },

  // 实时数据写入：合并 config，但跳过 pushHistory / markDirty（实时馈送不是用户编辑，
  // 否则 4K 大屏每 tick 都会污染撤销栈、抖动保存状态并触发额外重渲染 → 卡顿）。
  applyRealtimeData: (id, data) => {
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (comp) {
        comp.config = { ...comp.config, ...data };
      }
    });
  },

  moveComponentToLayer: (id, layerId) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (!comp) return;
      // 连带整棵子树（2026-11 修）：子件随父渲染（useCanvasScene.ts:28 只把
      // `!parentId` 的件当根渲染），父子**必须同层**。只改父件的 layerId 会留下
      // 一颗雷：子件仍指向旧层，而 removeLayer 是按 layerId 连带删组件的
      // （layers.ts:56-58）—— 日后删旧层会把子件一起删掉，父件的孩子凭空消失。
      // 子树集合按 parentId 反查算，与执行器的 children 反查是两条独立实现。
      const subtree = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const c of draft.components) {
          if (c.parentId && subtree.has(c.parentId) && !subtree.has(c.id)) {
            subtree.add(c.id);
            grew = true;
          }
        }
      }
      for (const c of draft.components) {
        if (subtree.has(c.id)) c.layerId = layerId;
      }
      useDirtyStore.getState().markDirty();
    });
  },

  reorderComponent: (id, zIndex) => {
    get().pushHistory("update");
    set((draft: EditorState) => {
      const comp = draft.components.find((c: SceneComponent) => c.id === id);
      if (comp) {
        comp.zIndex = zIndex;
        useDirtyStore.getState().markDirty();
      }
    });
  },

  duplicateComponent: (id) => {
    const state = get();
    const comp = state.components.find((c: SceneComponent) => c.id === id);
    if (!comp) return null;

    // Recursively collect component and all descendants
    const collectSubtree = (rootId: string): SceneComponent[] => {
      const result: SceneComponent[] = [];
      const root = state.components.find((c: SceneComponent) => c.id === rootId);
      if (!root) return result;
      result.push(root);
      if (root.children) {
        for (const childId of root.children) {
          result.push(...collectSubtree(childId));
        }
      }
      return result;
    };

    const subtree = collectSubtree(id);
      
    // Create ID mapping: oldId -> newId
    const idMap = new Map<string, string>();
    for (const c of subtree) {
      idMap.set(c.id, `comp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`);
    }

    // Create new components with new IDs, remap parent-child relationships
    const newComps: SceneComponent[] = subtree.map(c => ({
      ...JSON.parse(JSON.stringify(c)),
      id: idMap.get(c.id)!,
      // 代号不随复制走：剥离后在下方按场景现状重新分配（编号只增不复用）
      code: undefined,
      name: c.id === id ? i18n.t(`store:components.t_1`, { p0: c.name }) : c.name,
      transform: {
        ...c.transform,
        x: c.transform.x + (c.id === id ? 20 : 0),
        y: c.transform.y + (c.id === id ? 20 : 0),
      },
      parentId: c.parentId ? (idMap.get(c.parentId) ?? null) : null,
      children: c.children?.map(cid => idMap.get(cid) ?? cid) ?? [],
    }));

    get().pushHistory("add");

    set((draft: EditorState) => {
      const scope = allSceneComponents(draft);
      // 带高水位 floor：复制出的新号不越过已发放号段（删最大号后不回收）
      for (const nc of newComps) nc.code = nextComponentCode([...scope, ...newComps], draft.codeSeq);
      draft.codeSeq = Math.max(draft.codeSeq, ...newComps.map((c) => Number(c.code) || 0));
      draft.components.push(...newComps);
      draft.selection.selectedIds = [newComps[0].id];
      useDirtyStore.getState().markDirty();
    });

    // 网页模式：复制组件后自动增长画布高度
    setTimeout(() => get().fitCanvasHeightToContent(), 0);

    return newComps[0];
  },

  getComponentsByLayer: (layerId) => {
    const state = get();
    const descendantIds = getLayerDescendants(state.layers, layerId);
    return state.components.filter((c: SceneComponent) => descendantIds.includes(c.layerId));
  },

  getComponent: (id) => {
    return get().components.find((c: SceneComponent) => c.id === id);
  },
  };
}
