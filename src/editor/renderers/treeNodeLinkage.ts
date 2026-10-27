import { useEditorStore } from "../../store/editorStore";

/**
 * 画布 ↔ 属性面板 节点互选（树族通用）：
 *   - 画布侧：渲染器给可点击节点行标 `data-node-path`（label 路径），
 *     EditorCanvasComponent 的捕获拦截在编辑态收集点击 → store；
 *   - 面板侧：TreeListEditor 高亮/自动展开 store 里的路径；
 *   - 本 hook 供渲染器读回路径，做「面板→画布」方向的联动高亮。
 *
 * 路径口径 = label 路径（"父/子/孙"），与 TreeListEditor 的节点定位同源。
 *
 * ⚠️ 两条通道并存（2026-10-13，tree-checkbox 起）：
 *   除上述「data-node-path + 画布捕获」通道外，tree-checkbox 走**渲染器自报**通道——
 *   渲染器在自己的点击 handler 里调 `selectTreeNode(componentId, path)`，不标 data-node-path。
 *   原因：捕获通道会 preventDefault+stopPropagation 接管点击，而复选框树的勾选/展开
 *   是编辑态核心交互，被接管即整体封死（EditorCanvasComponent 捕获处的预警场景）。
 *   自报通道 = 点击行为分毫不变 + 联动照常；新增变体接联动前先评估点击语义是否会被捕获伤害。
 */
export function useLinkedNodePath(componentId?: string): string {
  return useEditorStore((st) => (componentId ? (st.selectedTreeNodes?.[componentId] ?? "") : ""));
}

/**
 * 联动高亮环：与组件自身选中态**解耦**（多选/勾选语义不被劫持），仅编辑态出现。
 * 用法：`...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {})`
 */
export const linkedNodeRing = (color: string): Record<string, string> => ({
  boxShadow: `0 0 0 2px ${color}`,
});
