import { useCallback } from "react";
import {
  resolveNodeLink,
  nodeClickRecord,
  NODE_CLICK_EVENT,
  type NodeClickDetail,
} from "../data/tableData";
import type { TreeNodeModel } from "../data/tableData";
import type { ComponentRendererProps } from "../../types/editor";
import { useEventDispatcher } from "../context/SceneEditorContext";

/**
 * 树节点链接 hook（编辑区侧）—— 发布端 linkType 能力在画布内的对应实现。
 *
 * 为什么是 hook 而不是每份渲染器各写一遍：
 *   节点链接要铺到 10 类树 × 2 端 = 20 处实现。判据一旦各写一份，
 *   改口径（比如"独占"规则）就要改 20 个文件 —— 那是必然的漂移源。
 *   这里把「派发」收成一份，各渲染器只调 `fire(node, key)`；
 *   判据本身来自数据层 `resolveNodeLink`（与发布端同源）。
 *
 * ⚠️ **编辑区与发布端的有意差异**：
 *   编辑区在画布页内，链接真跳转会把用户带离编辑器；
 *   所以这里**不做任何导航/滚动/开面板**，只派发 `node-click` 源事件
 *   让宿主页面决定。判据口径（`resolveNodeLink`）与发布端同源。
 *   —— 对齐导航栏条目：动作执行交给运行时，编辑区只负责"点了什么"。
 *
 * 用法：
 *   const fireNodeAction = useTreeNodeAction(props);
 *   ...
 *   if (fireNodeAction(node, key)) return;   // 独占：不再连带展开折叠
 */
export function useTreeNodeAction(
  props: ComponentRendererProps,
): (node: TreeNodeModel, key: string) => boolean {
  const config = props.config as unknown as Record<string, unknown>;
  const openNewTab = config.openNewTab === true;
  const eventDispatcher = useEventDispatcher();

  return useCallback(
    (node: TreeNodeModel, key: string): boolean => {
      const act = resolveNodeLink(node, openNewTab);
      if (!act.exclusive) return false;

      const detail: NodeClickDetail = {
        label: node.label,
        value: String(node.value ?? ""),
        key,
        href: act.href,
        blank: act.blank,
        linkType: act.linkType,
        // P3：完整业务字段（剔除 children）—— 事件编排可取任意列值
        record: nodeClickRecord(node),
      };

      // 派发 node-click 源事件（事件 tab 可集中编排；页面跳转由宿主决定）
      eventDispatcher?.emitComponentEvent(props.componentId, NODE_CLICK_EVENT, detail);

      return true;
    },
    [openNewTab, eventDispatcher, props.componentId],
  );
}
