/**
 * 树形控件：默认数据、解析、归一、展开键与计数。
 * 从 tableData.ts 迁出，仅做代码搬迁。
 */

import i18n from "../../../core/i18n";
import type { MenuLinkType } from "../../utils/menuItems";
import { type ColumnDef, inferColumnDefs } from "./columns";
import { getCompareFn } from "./rows";

export interface TreeNodeModel {
  label: string;
  value?: string;
  /** 可选自定义图标（Material 名 / 自定义图标 id），供图标管线消费 */
  icon?: string;
  disabled?: boolean;
  children?: TreeNodeModel[];
  /* ── 异步懒加载标记（tree-async 用，其余树类型不读这两个键 → 零影响）── */
  /** 声明为叶子：即便暂无 children 也不显示展开箭头（服务端告知"没有下级"） */
  isLeaf?: boolean;
  /** 子节点是否已加载。父节点有 children 但未 loaded → 展开时去请求 */
  loaded?: boolean;
  /** 跳转链接（tree-menu）：为空则点击只切换选中 */
  href?: string;
  /** 菜单图标（tree-menu）：与 icon 二选一，menuIcon 优先 */
  menuIcon?: string;
  /** 链接打开方式（tree-menu） */
  target?: "_self" | "_blank";
  /**
   * 链接类型（对齐水平/垂直导航栏的「条目自带」范式，见 utils/menuItems）：
   * 站内页面 / 内容面板 / 弹出框 / 抽屉 / 外部链接 / 锚点滚动。
   * 未声明但有 href → 归一化推断（#开头=anchor，否则=url）。
   */
  linkType?: MenuLinkType;
  /**
   * 任意业务字段（tree-table 用）。
   *
   * ⚠️ 树形表格需要在节点上挂**任意列字段**（size / type / meta / owner…），
   * 而固定字段列表无法表达。索引签名是这类"结构 + 开放数据"模型的必需能力 ——
   * 缺了它 treeCellText(node, "size") 在类型层面就不成立。
   * 其余树类型只读固定字段，不受这个开口影响。
   */
  [key: string]: unknown;
}

/** 未配置时的占位树（两端同一份，勿再各写一份） */

export const DEFAULT_TREE_DATA: TreeNodeModel[] = [
  {
    label: "src",
    children: [
      {
        label: "editor",
        children: [
          { label: "renderers", children: [{ label: "TreeRenderer.tsx" }] },
          { label: "registry.ts" },
        ],
      },
      {
        label: "codegen",
        children: [
          { label: "components", children: [{ label: "tree.ts" }] },
          { label: "store" },
        ],
      },
      { label: "store" },
    ],
  },
  {
    label: "public",
    children: [{ label: "index.html" }],
  },
];

/** 是否递归包含任何带 children 的节点（用于"是否显示展开箭头"这类判断） */

export function hasBranch(nodes: TreeNodeModel[]): boolean {
  return nodes.some((n) => !!(n.children && n.children.length > 0));
}

/** 静态 JSON 文本 → 树节点；解析失败返回空数组 */

export function parseTreeNodes(input: unknown): TreeNodeModel[] {
  if (Array.isArray(input)) return normalizeTreePayload(input);
  if (typeof input !== "string") return [];
  const trimmed = input.trim();
  if (!trimmed.startsWith("[")) return [];
  try {
    return normalizeTreePayload(JSON.parse(trimmed));
  } catch {
    return [];
  }
}

/**
 * 树字段映射（接口返回字段名 ≠ 规范键时，把后端字段映射到规范 TreeNodeModel）。
 * 全部可选：未配置则回落既有别名兼容（label|title|text|name、children|nodes|items）。
 * 仅接口模式生效（静态树由树编辑器产出规范键，不映射）。
 */
export interface TreeFieldMap {
  /** 节点标签取值键；不填则按 label|title|text|name 别名 */
  label?: string;
  /** 节点值(value)取值键；不填则 rec.value */
  value?: string;
  /** 子节点取值键；不填则 children|nodes|items */
  children?: string;
  /** 叶子判定(isLeaf)取值键；不填则 rec.isLeaf */
  isLeaf?: string;
}

/** 从组件 config 抽取字段映射（apiLabelField/apiValueField/apiChildrenField/apiLeafField），全空返回 undefined */
export function buildTreeFieldMap(config: Record<string, unknown>): TreeFieldMap | undefined {
  const label = config.apiLabelField ? String(config.apiLabelField) : undefined;
  const value = config.apiValueField ? String(config.apiValueField) : undefined;
  const children = config.apiChildrenField ? String(config.apiChildrenField) : undefined;
  const isLeaf = config.apiLeafField ? String(config.apiLeafField) : undefined;
  if (!label && !value && !children && !isLeaf) return undefined;
  return { label, value, children, isLeaf };
}

/**
 * 任意树数据 → 规范节点树（支持字段映射）。
 * 标签别名 label|title|text|name；子节点键 children|nodes|items；映射键优先于别名。
 * 无标签的节点被丢弃（与旧双端实现一致）。
 */

export function normalizeTreePayload(data: unknown, map?: TreeFieldMap): TreeNodeModel[] {
  if (!Array.isArray(data)) return [];
  const labelKeys = map?.label ? [map.label] : ["label", "title", "text", "name"];
  const valueKey = map?.value;
  const childrenKey = map?.children;
  const leafKey = map?.isLeaf;
  const mapNode = (raw: unknown): TreeNodeModel | null => {
    if (raw == null) return null;
    if (typeof raw === "string" || typeof raw === "number") {
      return { label: String(raw) };
    }
    if (typeof raw !== "object") return null;
    const rec = raw as Record<string, unknown>;
    // 标签：映射键优先，否则别名
    const label = map?.label ? rec[map.label] : (rec.label ?? rec.title ?? rec.text ?? rec.name);
    if (label == null || String(label) === "") return null;
    const node: TreeNodeModel = { label: String(label) };
    // 值：映射键优先，否则 rec.value
    const v = valueKey ? rec[valueKey] : rec.value;
    if (v != null) node.value = String(v);
    if (rec.icon != null) node.icon = String(rec.icon);
    if (rec.disabled != null) node.disabled = Boolean(rec.disabled);
    // 懒加载标记（tree-async）：isLeaf/loaded 必须透传，否则服务端声明的叶子标记会丢
    const leafVal = leafKey ? rec[leafKey] : rec.isLeaf;
    if (leafVal != null) node.isLeaf = Boolean(leafVal);
    if (rec.loaded != null) node.loaded = Boolean(rec.loaded);
    // 菜单字段（tree-menu）：href / menuIcon / target 必须透传 ——
    // ⚠️ 漏了 href 会让菜单点击**静默失效**（链接消失但没有任何报错），
    //    这类"字段丢失"最难发现，必须在这里显式列出。
    if (rec.href != null) node.href = String(rec.href);
    if (rec.menuIcon != null) node.menuIcon = String(rec.menuIcon);
    if (rec.target != null) node.target = rec.target as "_self" | "_blank";
    // 链接类型（对齐导航栏 linkType）：显式声明优先；未声明但有 href → 推断
    //（#开头 = 锚点滚动，否则 = 外部链接/站内链接），与 menuItems.normalItem 同口径
    if (typeof rec.linkType === "string") node.linkType = rec.linkType as MenuLinkType;
    else if (node.href) node.linkType = node.href.startsWith("#") ? "anchor" : "url";
    // 其余业务字段（tree-table 的 size/type/meta…）原样保留：
    // TreeNodeModel 已有索引签名，这里显式拷贝避免归一化把开放数据吃掉。
    for (const k of Object.keys(rec)) {
      if (k in node) continue;
      if (labelKeys.includes(k)) continue;
      if (k === "children" || k === "nodes" || k === "items") continue;
      if (childrenKey && k === childrenKey) continue;
      if (valueKey && k === valueKey) continue;
      if (leafKey && k === leafKey) continue;
      node[k] = rec[k];
    }
    const kidsRaw = childrenKey ? rec[childrenKey] : (rec.children ?? rec.nodes ?? rec.items);
    if (Array.isArray(kidsRaw)) {
      const mapped = kidsRaw.map(mapNode).filter((n): n is TreeNodeModel => n != null);
      if (mapped.length) node.children = mapped;
    }
    return node;
  };
  return data.map(mapNode).filter((n): n is TreeNodeModel => n != null);
}

/**
 * 树数据的最终取值口径。
 * 接口模式 → 只认接口数据（无数据则空树）；静态模式 → staticData 优先，其次内容组 data，
 * 全空则落默认占位树。
 */

export function resolveTreeData(o: {
  config: Record<string, unknown>;
  fetched?: unknown;
  /**
   * 绑定了全局数据源：数据完全由源接管 —— 空/解析失败**不回退**组件自带 data，
   * 也不回落演示数据（绑定空源 = 空态，而不是"纹丝不动显示组件自带数据"）。
   * 未绑定时省略本参数，链路与历史逐字节一致。
   */
  bound?: boolean;
}): TreeNodeModel[] {
  const { config, fetched } = o;
  const isApi = String(config.dataMode ?? "static") === "api";

  if (isApi) return normalizeTreePayload(fetched, buildTreeFieldMap(config));

  // 绑定全局数据源（静态）：源的 staticData 即全部数据
  if (o.bound) {
    let parsed: unknown = config.staticData;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = null;
      }
    }
    return normalizeTreePayload(parsed);
  }

  if (config.staticData != null && config.staticData !== "") {
    let parsed: unknown = config.staticData;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = null;
      }
    }
    const fromStatic = normalizeTreePayload(parsed);
    if (fromStatic.length > 0) return fromStatic;
  }

  const fromContent = parseTreeNodes(config.data);
  if (fromContent.length > 0) return fromContent;
  return DEFAULT_TREE_DATA;
}

/** 节点路径键（根为 "0"，子为 "0-2"）→ 默认展开集合；与两端渲染时使用的键完全一致 */

export function collectBranchKeys(nodes: TreeNodeModel[], prefix = ""): string[] {
  const keys: string[] = [];
  nodes.forEach((node, i) => {
    const key = `${prefix}${i}`;
    if (node.children && node.children.length > 0) {
      keys.push(key);
      // 子节点的键是「父键 + '-' + 索引」，与渲染器的 renderNode(child, `${key}-${i}`) 同口径
      keys.push(...collectBranchKeys(node.children, `${key}-`));
    }
  });
  return keys;
}

/** 按"默认展开层级"取应展开的键；level <= 0 表示不展开，>= 99 视为全部展开 */

export function collectKeysByLevel(
  nodes: TreeNodeModel[],
  expandLevel: number,
  prefix = "",
  depth = 1,
): string[] {
  const keys: string[] = [];
  if (expandLevel <= 0) return keys;
  nodes.forEach((node, i) => {
    const key = `${prefix}${i}`;
    if (node.children && node.children.length > 0 && depth <= expandLevel) {
      keys.push(key);
      keys.push(...collectKeysByLevel(node.children, expandLevel, `${key}-`, depth + 1));
    }
  });
  return keys;
}

/** 树节点总数（用于面板展示/空态判断） */

export function countTreeNodes(nodes: TreeNodeModel[]): number {
  return nodes.reduce((acc, n) => acc + 1 + (n.children ? countTreeNodes(n.children) : 0), 0);
}

/* ══════════════════════════════════════════════
 * 勾选级联内核（复选框树 / 多选树共用，两端同口径）
 *
 * 键路径口径与展开集合完全一致：根为 "0"，子为 "0-2"（见 collectBranchKeys）。
 * 勾选联动规则：
 *  - 勾选父 → 其**全部后代**勾选（自顶向下展开）
 *  - 勾选子 → 父节点状态由「所有子是否全勾」自动推导，勾全则父自动勾上，
 *    部分勾则父为**半选**（indeterminate）。不做「子全勾才勾父」的反向联动，
 *    避免用户逐个勾子时父节点状态反复跳变。
 * ══════════════════════════════════════════════ */

/** 某节点是否在勾选集合里 */
export function isTreeChecked(checked: Set<string>, key: string): boolean {
  return checked.has(key);
}

/**
 * 某节点（含自身）是否有任何后代被勾选 → 用于父节点半选态。
 * 效率：直接查 checked 集合里是否存在以 `${key}-` 为前缀的键。
 */
export function hasCheckedDescendant(checked: Set<string>, key: string): boolean {
  const prefix = `${key}-`;
  for (const k of checked) {
    if (k.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * 某节点是否「全勾」（用于父节点派生 checked 态，与发布端 tcAllChecked 同口径）。
 *  - 叶子：CHECKED[key] 为真即全勾；
 *  - 分支：全部子节点全勾（递归）才全勾——不短路 CHECKED[key]，
 *    否则取消某子后父仍显 checked（cascadeCheck 不反向加祖先，必走子推导）。
 * ⚠️ 与 codegen tcAllChecked 严格同构：键路径 / 子树口径一致，两端零漂移。
 */
export function isFullyChecked(
  checked: Set<string>,
  key: string,
  node: TreeNodeModel | undefined,
): boolean {
  const kids = node?.children ?? [];
  if (!kids.length) return checked.has(key);
  return kids.every((c, i) => isFullyChecked(checked, `${key}-${i}`, c));
}

/**
 * 勾选一个节点后的**级联**结果（返回新集合，不改入参）。
 * @param toggle true=勾上该节点并铺满全部后代；false=取消该节点并清空其全部后代
 */
export function cascadeCheck(
  nodes: TreeNodeModel[],
  key: string,
  toggle: boolean,
  current: Set<string>,
): Set<string> {
  const next = new Set(current);
  const parts = key.split("-");
  const idx = Number(parts[parts.length - 1]);
  const prefixParts = parts.slice(0, -1);
  const siblings = prefixParts.length ? descend(nodes, prefixParts) : nodes;
  const node = siblings[idx];
  if (!node) return next;

  /**
   * node 的**全部后代键**（不含 node 自身），逐级拼接真实 key。
   * 勾选与取消共用这一个函数 —— 两侧口径必须完全一致，
   * 否则会出现「勾上能选满、取消删不干净」这类最难查的残留。
   */
  const allDescendantKeys = (n: TreeNodeModel, p: string): string[] => {
    const out: string[] = [];
    (n.children ?? []).forEach((c, ci) => {
      const ck = `${p}${ci}`;
      out.push(ck);
      if (c.children && c.children.length) out.push(...allDescendantKeys(c, `${ck}-`));
    });
    return out;
  };

  if (toggle) {
    next.add(key);
    if (node.children) {
      // 勾选语义 = 「选中该子树全部」，故含所有后代（叶子也算）。
      allDescendantKeys(node, `${key}-`).forEach((k) => next.add(k));
    }
  } else {
    // 取消 = 清空该节点及其全部后代
    next.delete(key);
    if (node.children) {
      allDescendantKeys(node, `${key}-`).forEach((k) => next.delete(k));
    }
  }
  return next;
}

/** 按键路径下降取子数组（如 "0-2" → 第 0 个根的第 2 个子） */
function descend(nodes: TreeNodeModel[], parts: string[]): TreeNodeModel[] {
  let list = nodes;
  for (const part of parts) {
    const idx = Number(part);
    const node = list[idx];
    if (!node) return [];
    list = node.children ?? [];
  }
  return list;
}

/* ══════════════════════════════════════════════
 * 搜索过滤内核（tree-search 用，两端同口径）
 *
 * 规则（与主流树搜索一致）：
 *  - 节点标签**命中**关键字 → 保留该节点**及其整棵子树**
 *  - 节点自身不命中但**任一后代命中** → 保留该节点（作为父链），
 *    但只保留命中路径上的分支（剪掉无关子树）
 *  - 都不命中 → 剪掉
 *  - 空关键字 → 原样返回（不做过滤）
 * ══════════════════════════════════════════════ */

/**
 * 按关键字过滤树（返回新树，不改入参）。
 * @param keyword 关键字；空串 → 原样返回（引用同一数组）
 *
 * ⚠️ 必须**显式列出字段**、不能用 `Omit<TreeNodeModel, "children">`：
 *   TreeNodeModel 有索引签名（`[key: string]: unknown`，树形表格要挂任意列字段），
 *   `keyof` 变成 `string | number` → `Omit` 会把所有具名字段一起削掉，
 *   连必填的 `label` 也变可选 → 渲染器把它当 TreeNodeModel 传回时 TS2345。
 */
export type FilterTreeNode = {
  label: string;
  value?: string;
  icon?: string;
  disabled?: boolean;
  isLeaf?: boolean;
  loaded?: boolean;
  children?: FilterTreeNode[];
  [key: string]: unknown;
};

/**
 * 内置搜索过滤（树形表格 P1-4 + 跨列 P1-搜索 2026-10-21）。
 * 命中判据 = label 命中 **或** 任一 `fields` 数据列命中（跨列搜索）；`fields` 缺省空 → 仅 label
 * （tree-search / tree-select 等只搜节点名的场景不受影响）。命中项保留整棵子树 + 父链保留。
 */
export function filterTreeNodes(nodes: TreeNodeModel[], keyword: string, fields: string[] = []): FilterTreeNode[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return nodes as FilterTreeNode[];

  const fieldHit = (node: TreeNodeModel): boolean =>
    fields.some((f) => {
      const v = (node as Record<string, unknown>)[f];
      return v != null && String(v).toLowerCase().includes(kw);
    });

  const walk = (list: TreeNodeModel[]): FilterTreeNode[] => {
    const out: FilterTreeNode[] = [];
    for (const node of list) {
      const selfHit = node.label.toLowerCase().includes(kw) || fieldHit(node);
      const kids = node.children ? walk(node.children) : undefined;
      const kidHit = !!kids && kids.length > 0;
      if (selfHit || kidHit) {
        // 自身命中 → 保留**整棵**原子树（不只是过滤后的 kids）
        out.push(selfHit ? { ...node } : { ...node, children: kids });
      }
    }
    return out;
  };
  return walk(nodes);
}

/** 过滤后仍命中的节点键路径集合（用于"自动展开到命中项"）；跨列口径同 filterTreeNodes */
export function collectMatchedKeys(nodes: TreeNodeModel[], keyword: string, fields: string[] = []): string[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return [];
  const fieldHit = (node: TreeNodeModel): boolean =>
    fields.some((f) => {
      const v = (node as Record<string, unknown>)[f];
      return v != null && String(v).toLowerCase().includes(kw);
    });
  const keys: string[] = [];
  const walk = (list: TreeNodeModel[], prefix: string) => {
    list.forEach((node, i) => {
      const key = `${prefix}${i}`;
      if (node.label.toLowerCase().includes(kw) || fieldHit(node)) {
        keys.push(key);
        if (node.children) walk(node.children, `${key}-`);
        return;
      }
      if (node.children) {
        const before = keys.length;
        walk(node.children, `${key}-`);
        // 子树里有命中 → 自身作为父链也要展开
        if (keys.length > before && node.children.length) keys.push(key);
      }
    });
  };
  walk(nodes, "");
  return keys;
}

/* ══════════════════════════════════════════════
 * 编辑内核（tree-editable 用，两端同口径）
 *
 * 全部为**不可变纯函数**：返回新树，不改入参（与级联/过滤内核同一约定）。
 * 键路径口径不变：根 "0"，子 "0-2"。
 *
 * ⚠️ 索引漂移是本组操作的最大坑：数组增删会让后续兄弟的"键路径"整体位移，
 *   而键路径是展开/选中/编辑的定位依据。因此删节点时**只删自身、不动兄弟结构**
 *   （兄弟索引随数组重排自然前移，属预期）；改名只替换标签、键不变。
 * ══════════════════════════════════════════════ */

/** 按键路径取节点引用（找不到返回 null） */
export function getTreeNodeAt(nodes: TreeNodeModel[], key: string): TreeNodeModel | null {
  const parts = key.split("-");
  const idx = Number(parts[parts.length - 1]);
  const prefix = parts.slice(0, -1);
  const list = prefix.length ? descend(nodes, prefix) : nodes;
  return list[idx] ?? null;
}

/**
 * 路径复制（结构共享）。
 * ⚠️ 必须用条件展开而不是 `children: n.children ? [...] : undefined` ——
 *    后者会把 children 从「可选」变成「必有但可undefined」，与 TreeNodeModel
 *    的 `children?: TreeNodeModel[]` 不兼容（tsc TS2322），且复制出的节点
 *    多一个显式 undefined 键、与原始节点不再等价。
 */
function cloneList(list: TreeNodeModel[]): TreeNodeModel[] {
  return list.map((n) => (n.children ? { ...n, children: [...n.children] } : { ...n }));
}

/** 重命名某节点（返回新树；找不到 key 原样返回） */
export function renameTreeNode(
  nodes: TreeNodeModel[],
  key: string,
  label: string,
): TreeNodeModel[] {
  const parts = key.split("-");
  const idx = Number(parts[parts.length - 1]);
  const prefix = parts.slice(0, -1);
  const list = prefix.length ? descend(nodes, prefix) : nodes;
  if (!list[idx]) return nodes;
  // 复制路径上每一层（浅拷贝），只替换目标节点的 label
  const clone = cloneList(nodes);
  let cur = clone;
  for (const part of prefix) cur = cur[Number(part)].children!;
  cur[idx] = { ...cur[idx], label };
  return clone;
}

/**
 * 在某节点下**追加**一个子节点（返回新树）。
 * @param parentKey 父键；空串 / "root" 表示挂到根
 */
export function addTreeChild(
  nodes: TreeNodeModel[],
  parentKey: string,
  label: string,
): TreeNodeModel[] {
  const fresh: TreeNodeModel = { label };
  const clone = cloneList(nodes);
  if (!parentKey || parentKey === "root") return [...clone, fresh];
  const parts = parentKey.split("-");
  let cur = clone;
  for (const part of parts) {
    const next = cur[Number(part)];
    if (!next) return clone;
    // 中间层若是叶子，先补一个 children 容器再挂
    if (!next.children) next.children = [];
    cur = next.children;
  }
  cur.push(fresh);
  return clone;
}

/** 删除某节点及其整棵子树（返回新树；找不到原样返回） */
export function removeTreeNode(nodes: TreeNodeModel[], key: string): TreeNodeModel[] {
  const parts = key.split("-");
  const idx = Number(parts[parts.length - 1]);
  const prefix = parts.slice(0, -1);
  const list = prefix.length ? descend(nodes, prefix) : nodes;
  if (!list[idx]) return nodes;
  const clone = cloneList(nodes);
  let cur = clone;
  for (const part of prefix) cur = cur[Number(part)].children!;
  cur.splice(idx, 1);
  return clone;
}

/* ══════════════════════════════════════════════
 * 异步懒加载内核（tree-async 用，两端同口径）
 *
 * 交互契约：
 *  - 节点带children → 已有子节点，直接展开（无需请求）
 *  - 节点**无** children 但**非** isLeaf → 「可能还有下级」，展开时发请求
 *  - 节点 isLeaf=true → 服务端已声明无下级，**不显示展开箭头、永不请求**
 *  - 请求中→ loaded 仍未 true，避免重复发同一节点的请求
 * ══════════════════════════════════════════════ */

/** 该节点是否**可能**有下级（决定要不要显示展开箭头） */
export function isTreeExpandable(node: TreeNodeModel): boolean {
  if (node.isLeaf) return false;           // 服务端声明叶子 → 不可展开
  if (node.children && node.children.length) return true; // 已有子节点
  return true;                             // 无 children 且非叶子 → 待加载
}

/** 该节点是否需要发懒加载请求（无子节点 + 非叶子 + 尚未加载） */
export function needsLazyLoad(node: TreeNodeModel): boolean {
  if (node.isLeaf) return false;
  if (node.children && node.children.length) return false;
  return node.loaded !== true;
}

/**
 * 把一次请求回来的子节点合并进树（不可变，返回新树）。
 * 合并后该节点 `loaded: true` —— 空数组也标记已加载，
 * 否则"请求回空"会被当成"还没加载"而反复发请求。
 */
export function mergeLazyChildren(
  nodes: TreeNodeModel[],
  key: string,
  children: TreeNodeModel[],
): TreeNodeModel[] {
  const parts = key.split("-");
  const idx = Number(parts[parts.length - 1]);
  const prefix = parts.slice(0, -1);
  const list = prefix.length ? descend(nodes, prefix) : nodes;
  if (!list[idx]) return nodes;
  const clone = cloneList(nodes);
  let cur = clone;
  for (const part of prefix) cur = cur[Number(part)].children!;
  cur[idx] = {
    ...cur[idx],
    children,
    loaded: true,
    // 子节点为空 + 服务端未标isLeaf → 认定它就是叶子，别再显示箭头
    isLeaf: cur[idx].isLeaf ?? (children.length === 0 ? true : undefined),
  };
  return clone;
}

/** 取懒加载请求的 URL 模板（支持 {key} / {value} / {label} 占位，两端同口径） */
export function buildLazyUrl(
  template: string,
  node: TreeNodeModel,
  key: string,
): string {
  return template
    .replace(/\{key\}/g, encodeURIComponent(key))
    .replace(/\{value\}/g, encodeURIComponent(node.value ?? ""))
    .replace(/\{label\}/g, encodeURIComponent(node.label));
}

/* ══════════════════════════════════════════════
 * 移动内核（tree-draggable 用，两端同口径）
 *
 * 不可变纯函数（返回新树，不改入参）。键路径口径不变：根 "0"，子 "0-2"。
 *
 * ⚠️ 本组三个必须防住的坑：
 *  1. **禁止拖进自己的后代**（会造环 → 渲染死循环/栈溢出）；
 *  2. **同层前插的索引修正** —— 摘除源节点后，其前方兄弟已整体前移一位，
 *     目标索引必须 -1，否则插错位；
 *  3. **先摘再插**（不能先插后摘）—— 否则节点瞬时存在两份，键路径定位错乱。
 * ══════════════════════════════════════════════ */

/**
 * 某键是否为另一键的后代（含"自身"判定，用于防环）。
 *
 * ⚠️ **不能�� `startsWith(`${ancestor}-`)`** —— 键是**层级索引**，
 *   "1"（顶层第 2 个）和 "10"（顶层第 11 个）字符串上以 "1" 开头，
 *   但二者毫无祖先关系。用 startsWith 会把 "10-1" 误判为 "1" 的后代
 *   → 合法拖拽被误拦。必须按 "-" 分段逐级前缀比对。
 */
export function isTreeDescendant(key: string, maybeAncestor: string): boolean {
  if (key === maybeAncestor) return true;
  const a = maybeAncestor.split("-");
  const k = key.split("-");
  if (k.length <= a.length) return false;
  // 逐段相等才算祖先
  for (let i = 0; i < a.length; i++) if (a[i] !== k[i]) return false;
  return true;
}

/**
 * 移动一个节点到新位置（不可变，返回新树）。
 * @param fromKey 被移动节点的键路径
 * @param toParentKey 目标父键；"" 表示移到根层
 * @param toIndex 目标父下的插入序号
 * @returns 新树；非法操作（不存在 / 成环 / 目标父不存在）时**原样返回入参**
 */
export function moveTreeNode(
  nodes: TreeNodeModel[],
  fromKey: string,
  toParentKey: string,
  toIndex: number,
): TreeNodeModel[] {
  // ① 防环：不能拖进自己或自己的后代
  if (toParentKey && isTreeDescendant(toParentKey, fromKey)) return nodes;

  const fromParts = fromKey.split("-");
  const fromIdx = Number(fromParts[fromParts.length - 1]);
  const fromPrefix = fromParts.slice(0, -1);
  const fromList = fromPrefix.length ? descend(nodes, fromPrefix) : nodes;
  const source = fromList[fromIdx];
  if (!source) return nodes;

  // ② 摘出源节点（深拷贝该子树，切断原引用）
  const detached: TreeNodeModel = {
    ...source,
    children: source.children ? source.children.map((c) => ({ ...c })) : undefined,
  };
  const out = cloneList(nodes);
  let curFrom = out;
  for (const part of fromPrefix) curFrom = curFrom[Number(part)].children!;
  curFrom.splice(fromIdx, 1);

  // ③ 插入目标位置
  let targetList: TreeNodeModel[];
  if (!toParentKey) {
    targetList = out;
  } else {
    const toParts = toParentKey.split("-");
    const toPrefix = toParts.slice(0, -1);
    const toIdx = Number(toParts[toParts.length - 1]);
    const parentList = toPrefix.length ? descend(out, toPrefix) : out;
    /**
     * 目标父在 `out` 上的索引修正。
     *
     * 摘除源节点会让**位于它之前的同层兄弟**整体前移一位，因此当目标父与源
     * 节点位于**同一父下**且排在源之前时，其索引要 -1。
     *
     * ⚠️ 反例（必须修的坑）：根层 [A, B] 把 A 拖到 B 下（toParentKey="1"）。
     * 二者同属根层（父键都是""），摘除 A 后 out=[B]、B 索引变0；
     * 不修正就会 `!parent` → **拖拽静默失效**（函数返回原树，界面无反应）。
     * 判据必须用「父键相等」，而不是"目标索引 > 源索引"跨层比较。
     */
    const srcParentKey = fromPrefix.length ? fromPrefix.join("-") : "";
    const toParentKeyNorm = toPrefix.length ? toPrefix.join("-") : "";
    let parentIdx = toIdx;
    if (srcParentKey === toParentKeyNorm && fromIdx < toIdx) parentIdx = toIdx - 1;
    const parent = parentList[parentIdx];
    if (!parent) return nodes;
    if (!parent.children) parent.children = [];
    targetList = parent.children;
  }

  /**
   * 插入位置计算。顺序很关键：**先做同层索引修正，再钳制**。
   *
   * 背景：源节点已从树里摘除，源前方兄弟整体前移一位。
   * `toIndex` 是"摘除前"的目标位置语义，所以：
   *  - 同父且源在目标位之前（fromIdx < toIndex）→ 实际插入点 = toIndex - 1
   *  - 之后才是越界钳制；先钳制再修正会把末尾插入误算到中间
   *    （反例：3 元素里把第 0 个拖到"第 3 位"，钳制到 2 后再 -1 → 插到中间，位置错）。
   */
  const sameParent = (fromPrefix.length ? fromPrefix.join("-") : "") === toParentKey;
  let insertAt = sameParent && fromIdx < toIndex ? toIndex - 1 : toIndex;
  insertAt = Math.max(0, Math.min(insertAt, targetList.length));
  targetList.splice(insertAt, 0, detached);
  return out;
}

/* ══════════════════════════════════════════════
 * 拖拽移动·键路径配套（tree-draggable 键盘/鼠标移动共用）
 *
 * 键是**层级索引路径**（"1-0"）→ 节点移位后旧键全部漂移，
 * expanded/selected/焦点必须按同一套索引数学重映射，否则
 * 「拖完该折叠的展开、该展开的折叠、选中高亮错行」
 * （拖拽树特有：只读树不存在"数据变了键还指着旧位置"）。
 *
 * 发布端 interactScript 内联同款 JS（insertAtFor/remapKeys/newKeyOf），
 * 由 tree-draggable 行为级测试（node 沙箱 eval 产物脚本）钉住两端同口径。
 * ══════════════════════════════════════════════ */

/** 移动结果：新树 + 被移动节点的新键 + 实际插入位（供键重映射） */
export interface TreeMoveResult {
  nodes: TreeNodeModel[];
  /** 被移动节点在 nodes 上的新键 */
  newKey: string;
  /** 实际插入位（目标父 children 下的序号，已钳制） */
  at: number;
  /** 目标父键（"" = 根层） */
  toParentKey: string;
}

/**
 * 移动并算出新键（非法操作返回 null，语义与 moveTreeNode 一致）。
 * 插入位复算与 moveTreeNode 内部同口径：同父前移修正 → 越界钳制；
 * 目标层长度从**新树**上取（摘除后的真实长度），与内核所见一致。
 */
export function moveTreeNodeKeyed(
  nodes: TreeNodeModel[],
  fromKey: string,
  toParentKey: string,
  toIndex: number,
): TreeMoveResult | null {
  const next = moveTreeNode(nodes, fromKey, toParentKey, toIndex);
  if (next === nodes) return null;
  const fromParts = fromKey.split("-");
  const fromIdx = Number(fromParts[fromParts.length - 1]);
  const fromPrefix = fromParts.slice(0, -1);
  const sameParent = (fromPrefix.length ? fromPrefix.join("-") : "") === toParentKey;
  let at = sameParent && fromIdx < toIndex ? toIndex - 1 : toIndex;
  const targetList = toParentKey ? getTreeNodeAt(next, toParentKey)?.children ?? [] : next;
  /* 钳制上界是**摘除后**的长度（= 新树目标层长度 - 1，被移节点必在该层）——
     与 moveTreeNode 内部 targetList（摘除后）同口径；用插入后长度会把末尾插入算错一位 */
  const postRemovalLen = Math.max(0, targetList.length - 1);
  at = Math.max(0, Math.min(at, postRemovalLen));
  return { nodes: next, newKey: toParentKey ? `${toParentKey}-${at}` : `${at}`, at, toParentKey };
}

/**
 * 索引路径键重映射（单个键）。规则（按序匹配，前两条优先）：
 *  ① 被移动节点自身 → newKey；其子树内键 → 换前缀（相对结构不变）
 *  ② 源所在层排在源之后的兄弟 → 索引 -1（摘除后前移）
 *  ③ 目标层插入位及其之后 → 索引 +1（插入后后移）
 * ②③可叠加（同层重排时源层=目标层：先 -1 再 +1 得净效果）。
 */
export function remapTreeKey(
  key: string,
  fromKey: string,
  newKey: string,
  toParentKey: string,
  at: number,
): string {
  if (key === fromKey) return newKey;
  if (key.startsWith(`${fromKey}-`)) return `${newKey}${key.slice(fromKey.length)}`;
  const kParts = key.split("-");
  const kIdx = Number(kParts[kParts.length - 1]);
  const kParent = kParts.slice(0, -1).join("-");
  const fParts = fromKey.split("-");
  const fIdx = Number(fParts[fParts.length - 1]);
  const fParent = fParts.slice(0, -1).join("-");
  let idx = kIdx;
  if (kParent === fParent && kIdx > fIdx) idx -= 1;
  if (kParent === toParentKey && idx >= at) idx += 1;
  return kParent ? `${kParent}-${idx}` : `${idx}`;
}

/** 集合版重映射（expanded 等 Set<string> 用） */
export function remapTreeKeys(
  keys: Iterable<string>,
  fromKey: string,
  newKey: string,
  toParentKey: string,
  at: number,
): Set<string> {
  const out = new Set<string>();
  for (const k of keys) out.add(remapTreeKey(k, fromKey, newKey, toParentKey, at));
  return out;
}

/* ══════════════════════════════════════════════
 * 树形表格内核（tree-table 用，两端同口径）
 *
 * 树形表格 = 树的第一列（可展开）+ 右侧多列数据。
 * 关键点：树节点的**任意字段**都能作为单元格取值来源（除树结构字段外），
 * 所以取值口径必须明确：取 node[field]，缺字段回退空串。
 *
 * 复用现有表格列口径（ColumnDef / parseColumnDefs / visibleColumnDefs），
 * 不另造一套列模型 —— 口径收口。
 * ══════════════════════════════════════════════ */

/** 树形表格的一行（树节点 + 各列取值） */
export interface TreeTableRow {
  node: TreeNodeModel;
  /** 树键路径（与展开集合同源） */
  key: string;
  /** label 路径（"父/子/孙"）：与属性面板 TreeListEditor 的节点定位同口径，联动互选的桥梁 */
  path: string;
  /** 层级深度（根=0） */
  level: number;
  hasChildren: boolean;
  isOpen: boolean;
}

/** 树结构专用字段名：这些字段表示"树的形状"，不作为数据列取值 */
export const TREE_STRUCT_FIELDS = new Set(["label", "children", "nodes", "items", "isLeaf", "loaded"]);

/**
 * 取某节点某列的单元格文本。
 * @param field 列字段名；树结构字段（label 等）一律回退空串
 */
/**
 * 树形表格单元格取值（与发布端 buildRow 的 cellText 同口径）。
 *
 * 2026-10-21 P0-格式：可选传入列定义 `col`，按 type/format 做展示格式化
 * （对齐表格家族 formatCellDisplay：date 按 token 重排、number 按精度/percent、
 * boolean → 是/否）。未传 col 或列无 type/format → 纯 String 兜底（老行为不变）。
 */
export function treeCellText(node: TreeNodeModel, field: string, col?: ColumnDef): string {
  if (TREE_STRUCT_FIELDS.has(field)) return "";
  const rec = node as unknown as Record<string, unknown>;
  const raw = rec[field];
  if (raw == null) return "";
  if (col) {
    if (col.type === "boolean") {
      return raw === true || raw === "true" || raw === 1 ? i18n.t("editor:tree.s_1") : i18n.t("editor:tree.s_2");
    }
    const fmt = col.format != null ? String(col.format).trim() : "";
    if (fmt && col.type === "date" && typeof raw === "string") {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) {
        const pad = (x: number): string => (x < 10 ? "0" + x : "" + x);
        const tokens: Record<string, string> = {
          YYYY: "" + d.getFullYear(),
          MM: pad(d.getMonth() + 1),
          DD: pad(d.getDate()),
          HH: pad(d.getHours()),
          mm: pad(d.getMinutes()),
          ss: pad(d.getSeconds()),
        };
        let out = fmt;
        out = out.split("YYYY").join(tokens.YYYY);
        out = out.split("MM").join(tokens.MM);
        out = out.split("DD").join(tokens.DD);
        out = out.split("HH").join(tokens.HH);
        out = out.split("mm").join(tokens.mm);
        out = out.split("ss").join(tokens.ss);
        return out;
      }
    }
    if (fmt && col.type === "number") {
      const n = Number(raw);
      if (!Number.isNaN(n)) {
        if (/^\d+$/.test(fmt)) return n.toFixed(parseInt(fmt, 10));
        if (fmt === "percent") return (n * 100).toFixed(2) + "%";
        return n.toFixed(2);
      }
    }
  }
  if (typeof raw === "object") {
    // 对象/数组 → 取 label/name 兜底，避免显示 "[object Object]"
    const o = raw as Record<string, unknown>;
    const inner = o.label ?? o.name ?? o.title ?? o.text;
    return inner != null ? String(inner) : "";
  }
  return String(raw);
}

/**
 * 按展开集合把树压成"行 + 列值"的一维表（树形表格的数据源）。
 * @param columns 列定义（已过滤 visible）
 */
export function flattenTreeTable(
  nodes: TreeNodeModel[],
  expanded: Set<string>,
  columns: { field: string }[],
  prefix = "",
  level = 0,
  out: TreeTableRow[] = [],
  labelPath = "",
): TreeTableRow[] {
  nodes.forEach((node, i) => {
    const key = `${prefix}${i}`;
    const path = labelPath ? `${labelPath}/${String(node.label ?? "")}` : String(node.label ?? "");
    const hasChildren = !!(node.children && node.children.length);
    const isOpen = expanded.has(key);
    out.push({ node, key, path, level, hasChildren, isOpen });
    if (hasChildren && isOpen) {
      flattenTreeTable(node.children!, expanded, columns, `${key}-`, level + 1, out, path);
    }
  });
  void columns; // 列取值在渲染层按 field 取，此处只需树结构
  return out;
}

/** 树形表格的数据列字段（剔除树结构字段后的真实数据列） */
export function treeTableDataFields(columns: { field: string }[]): string[] {
  return columns.map((c) => c.field).filter((f) => !TREE_STRUCT_FIELDS.has(f));
}

/**
 * 从树数据推断树形表格的列定义（对齐表格家族 inferColumnDefs）。
 *
 * 遍历整棵树收集业务字段（**首见顺序**：父节点字段先、子节点新增字段追加到末尾），
 * 排除以下字段，使其不成列：
 *   - 树结构字段 TREE_STRUCT_FIELDS（label/children/nodes/items/isLeaf/loaded）
 *   - 树元字段（value/icon/menuIcon/href/target/linkType/disabled —— 这些是树控件
 *     的"形状/交互"信息，不是数据列）
 *   - 字段映射键（map 提供的 label/value/children/isLeaf 取值键；接口返回字段名
 *     经由映射后才进规范节点，这些源键不该成列）
 *
 * 每个保留字段取**首个非空值**样本，复用 inferColumnDefs 的 URL/图片/日期启发式
 * 推断 type/align。这样用户选了接口数据源后，无需手动列字段也能自动出列，
 * 再在面板微调标题/宽度/对齐/显隐。
 *
 * @param nodes 已归一化的树节点（TreeNodeModel[]）
 * @param map   可选字段映射；仅用于排除映射源键（防御性，归一化后源键通常已不在节点上）
 */
export function inferTreeColumnDefs(nodes: TreeNodeModel[], map?: TreeFieldMap): ColumnDef[] {
  const excluded = new Set<string>(TREE_STRUCT_FIELDS);
  for (const meta of ["value", "icon", "menuIcon", "href", "target", "linkType", "disabled"]) {
    excluded.add(meta);
  }
  if (map) {
    if (map.label) excluded.add(map.label);
    if (map.value) excluded.add(map.value);
    if (map.children) excluded.add(map.children);
    if (map.isLeaf) excluded.add(map.isLeaf);
  }

  const ordered: string[] = [];
  const sample = new Map<string, unknown>();

  const walk = (list: TreeNodeModel[]): void => {
    for (const node of list) {
      const rec = node as unknown as Record<string, unknown>;
      for (const k of Object.keys(rec)) {
        if (excluded.has(k)) continue;
        const v = rec[k];
        if (!ordered.includes(k)) {
          ordered.push(k);
          if (v != null && v !== "") sample.set(k, v);
        } else if (!sample.has(k) && v != null && v !== "") {
          sample.set(k, v);
        }
      }
      if (node.children && node.children.length) walk(node.children);
    }
  };
  walk(nodes);

  return ordered.map((field) => {
    const sampleRec = sample.has(field) ? { [field]: sample.get(field) } : null;
    const inferred = inferColumnDefs(sampleRec);
    return inferred.length
      ? inferred[0]
      : { field, header: field, type: "text" as const, align: "left" as const };
  });
}

/* ──────────────────────────────────────────────
 * 树形表格排序（tree-table 用，两端同口径）
 *
 * 排序是**纯行视图操作**：flatten 后的行数组按「父键」分组、组内排序，
 * 再从根组起 DFS 重建 —— row.key 保持原序路径（"0-2"）**不变**，
 * EXPAND/SEL/懒加载状态零漂移（彻底避开「索引键随排序位移」的家族老坑）。
 *
 * 算法要点：
 *  - 同父子行在 flatten 产物里**不连续**（中间夹着各自的子树），
 *    所以必须按 parentKey 分组，不能按连续段切；
 *  - 组间顺序由父组排序结果隐式决定（父行移动 → DFS 重建时其子树组
 *    跟着整体搬迁），父行恒先于其子树组；
 *  - 组内用稳定排序（同值保持原相对序）；
 *  - sortable 缺省按 false（parseColumnDefs 归一后恒为 boolean）——
 *    树形结构语义上同级排序才有意义，默认不排，面板显式开启才排
 *    （与「新能力默认保持老行为」一致）。
 * ────────────────────────────────────────────── */

/** 行键 → 父键（"0-2-1" → "0-2"；根层 "0" → ""） */
export function treeRowParentKey(key: string): string {
  const at = key.lastIndexOf("-");
  return at > 0 ? key.slice(0, at) : "";
}

export function sortTreeTableRows(
  rows: TreeTableRow[],
  columns: { field: string; type?: ColumnDef["type"]; sortable?: boolean }[],
  sortField: string,
  sortOrder: "asc" | "desc" | "none",
): TreeTableRow[] {
  if (sortOrder === "none" || !sortField) return rows;
  const col = columns.find((c) => c.field === sortField);
  if (!col || col.sortable === false) return rows;

  const compare = getCompareFn(sortField, col.type);
  const dir = sortOrder === "asc" ? 1 : -1;

  // 按父键分组（Map 插入序 = 组首次出现序；DFS 重建只依赖分组结构，不依赖插入序）
  const groups = new Map<string, TreeTableRow[]>();
  for (const r of rows) {
    const pk = treeRowParentKey(r.key);
    const list = groups.get(pk);
    if (list) list.push(r);
    else groups.set(pk, [r]);
  }
  // 组内稳定排序
  for (const list of groups.values()) {
    list.sort((a, b) => dir * compare(a.node, b.node));
  }
  // 从根组 "" DFS 重建：父行 → 其子树组（groups 里有该父键才会递归，
  // 未展开的父不会产生子行组 → 天然无子树可搬迁）
  const out: TreeTableRow[] = [];
  const visit = (groupKey: string): void => {
    const list = groups.get(groupKey);
    if (!list) return;
    for (const r of list) {
      out.push(r);
      visit(r.key);
    }
  };
  visit("");
  return out;
}

/* ══════════════════════════════════════════════
 * 选择器内核（tree-select / tree-cascader 用，两端同口径）
 *
 * 树形选择器的核心是「**选中键↔ 显示标签**」的互相推导：
 *  - 回显（配置态→视图）：键 → 节点 label
 *  - 采集（视图→提交态）：勾选的所有键
 *  - 路径回溯：选中的深层节点要在触发器上显示 "A / B / C"，
 *    否则用户不知道自己选了什么（这是树选择器最常见的体验缺陷）。
 * ══════════════════════════════════════════════ */

/** 按键路径取节点（找不到返回 null） */
export function nodeAtKey(nodes: TreeNodeModel[], key: string): TreeNodeModel | null {
  return getTreeNodeAt(nodes, key);
}

/**
 * 键 → 标签（回显）。找不到返回空串。
 */
export function treeKeyToLabel(nodes: TreeNodeModel[], key: string): string {
  return getTreeNodeAt(nodes, key)?.label ?? "";
}

/**
 * 键 → 祖先路径标签（形如 "根 / 子 / 孙"），用于触发器显示层级。
 * @param sep 分隔符，默认 " / "
 * @param fromRoot 是否包含根节点标签
 */
export function treeKeyToPath(
  nodes: TreeNodeModel[],
  key: string,
  sep = " / ",
  fromRoot = true,
): string {
  const parts = key.split("-");
  const labels: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    // 逐级下降取标签
    const prefix = parts.slice(0, i + 1).join("-");
    const node = getTreeNodeAt(nodes, prefix);
    if (!node) break;
    if (i > 0 || fromRoot) labels.push(node.label);
  }
  return labels.join(sep);
}

/**
 * 把默认选中键（配置态）解析成"存在的键"集合 —— 过滤掉数据里已不存在的键。
 * ⚠️ 不能直接信任配置里的键：数据源换了以后旧键会失效，
 *    留着会导致触发器显示空白（选中了一个不存在的节点）。
 * @returns 有效键集合
 */
export function resolveSelectedKeys(nodes: TreeNodeModel[], raw: string): Set<string> {
  const keys = raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  const valid = new Set<string>();
  for (const k of keys) {
    if (getTreeNodeAt(nodes, k)) valid.add(k);
  }
  return valid;
}

/** 已选键 → 显示文本（多选用分隔符拼接；空则回退 placeholder） */
export function selectedKeysToText(
  nodes: TreeNodeModel[],
  keys: Set<string>,
  sep = "、",
  fromRoot = false,
): string {
  const labels = [...keys]
    .map((k) => (fromRoot ? treeKeyToPath(nodes, k) : treeKeyToLabel(nodes, k)))
    .filter(Boolean);
  return labels.join(sep);
}

/* ══════════════════════════════════════════════
 * 导航菜单内核（tree-menu 用，两端同口径）
 *
 * 菜单与普通树的三点差异（都落在这几个函数里）：
 *  1. **选中路径高亮**：选中子项时，它的**所有祖先**都要保持高亮
 *     （后台侧边栏的通用观感；普通树只高亮自己）。
 *  2. **图标**：菜单项常带 icon，且叶子/父级都要能带。
 *  3. **链接**：菜单项可配 href，点击要能跳转；href 为空时只切换选中。
 * ══════════════════════════════════════════════ */

/** 菜单项（节点 + 菜单语义） */
export interface MenuItem extends TreeNodeModel {
  /** 菜单图标（Material 名 / 图标 id），普通树不用 */
  menuIcon?: string;
  /** 跳转链接；为空则只切换选中 */
  href?: string;
  /** 是否在新窗口打开 */
  target?: "_self" | "_blank";
}

/** 某键是否在选中键的**祖先链**上（含自身）→ 用于"选中路径高亮" */
export function isOnSelectedPath(key: string, selectedKey: string): boolean {
  if (!selectedKey) return false;
  if (key === selectedKey) return true;
  return selectedKey.startsWith(`${key}-`);
}

/** 选中项的祖先链键集合（含选中项自身）——用于菜单高亮 */
export function selectedPathKeys(selectedKey: string): string[] {
  if (!selectedKey) return [];
  const parts = selectedKey.split("-");
  const out: string[] = [];
  for (let i = 1; i <= parts.length; i++) out.push(parts.slice(0, i).join("-"));
  return out;
}

/** 取菜单项的链接（不可导航时返回空串） */
export function menuHref(item: MenuItem): string {
  return typeof item.href === "string" ? item.href : "";
}

/** 菜单是否可点击导航（有链接 或 有子项可展开） */
export function isMenuActionable(item: MenuItem): boolean {
  return menuHref(item) !== "" || !!(item.children && item.children.length);
}

/* ══════════════════════════════════════════════
 * 穿梭框内核（tree-transfer 用，两端同口径）
 *
 * 穿梭框 = 左右两栏 + 中间按钮组，核心是**两侧集合的同步运算**：
 *  - 移入/移出：按选中项的**键**搬运子树
 *  - 反选：右栏里"没勾选的"移回去
 *
 * ⚠️ 两处最容易写错：
 *  1. **搬运要按 key 定位、剪枝后再挂**，不能靠 label 匹配（同标签会搬错）；
 *  2. **空 children 的父节点要连同子树一起处理** —— 只搬"叶子"会让
 *     目录节点与其内容在两栏间分离。
 * ══════════════════════════════════════════════ */

/** 从树里摘出若干键对应的**整棵子树**，返回 { rest, moved } */
export function extractSubtrees(
  nodes: TreeNodeModel[],
  keys: Set<string>,
): { rest: TreeNodeModel[]; moved: TreeNodeModel[] } {
  const moved: TreeNodeModel[] = [];
  const walk = (list: TreeNodeModel[], prefix: string): TreeNodeModel[] => {
    const out: TreeNodeModel[] = [];
    list.forEach((node, i) => {
      const key = `${prefix}${i}`;
      if (keys.has(key)) {
        // 整棵子树跟着走（深拷贝，切断原引用）
        moved.push(node.children ? { ...node, children: node.children.map((c) => ({ ...c })) } : { ...node });
        return;
      }
      if (node.children) {
        const idx = moved.length; // 记录起点，递归结果里挑出本次新增的
        const kids = walk(node.children, `${key}-`);
        // 递归中若有子树被摘走，剩的 children 可能变空
        out.push(kids.length || node.children.length ? { ...node, children: kids } : { ...node, children: kids });
        void idx;
      } else {
        out.push({ ...node });
      }
    });
    return out;
  };
  const rest = walk(nodes, "");
  return { rest, moved };
}

/** 把若干节点挂到目标列表末尾（去重：同 label 已存在则跳过） */
export function appendNodes(
  target: TreeNodeModel[],
  incoming: TreeNodeModel[],
  dedupeByLabel = true,
): TreeNodeModel[] {
  if (!incoming.length) return target;
  const exist = new Set(target.map((n) => n.label));
  const add = incoming.filter((n) => !(dedupeByLabel && exist.has(n.label)));
  if (!add.length) return target;
  return [...target, ...add];
}

/**
 * 某列表下"未勾选"的键集合（反选用）。
 *
 * ⚠️ 父节点是否算"未勾选"，取决于它与**整棵子树**的状态，不能只看自身：
 *   - 自身已勾选 → 不算（用户已处理）
 *   - 整棵子树都没勾 → 算（反选时该父会带着子树整体搬走）
 *   - 子树有勾选、自身没勾 → **不算**：父已部分参与，反选搬它会造成重复搬运
 */
export function unselectedKeys(
  nodes: TreeNodeModel[],
  checked: Set<string>,
): Set<string> {
  const out = new Set<string>();
  const walk = (list: TreeNodeModel[], prefix: string): void => {
    list.forEach((node, i) => {
      const key = `${prefix}${i}`;
      if (checked.has(key)) {
        // 已勾选 → 自身与整棵子树都视为已处理，不再进反选集
        return;
      }
      if (node.children && node.children.length) {
        const anyChildChecked = node.children.some((_c, ci) => checked.has(`${key}-${ci}`));
        if (!anyChildChecked) {
          // 整棵子树都未勾 → 父键入反选集（搬运时会带子树）
          out.add(key);
          return; // 子键不必重复入集
        }
        // 子树有勾选 → 父不入集，但更深层可能还有整棵未勾的子树
        walk(node.children, `${key}-`);
        return;
      }
      out.add(key);
    });
  };
  walk(nodes, "");
  return out;
}

/** 左右两栏的初始分配：源树 → [左栏, 右栏] */
export function splitTransfer(
  source: TreeNodeModel[],
  rightKeys: Set<string>,
): { left: TreeNodeModel[]; right: TreeNodeModel[] } {
  const { rest, moved } = extractSubtrees(source, rightKeys);
  return { left: rest, right: moved };
}

/* ══════════════════════════════════════════════
 * 视觉增强内核（tree-icon / tree-badge / tree-rich 用，两端同口径）
 * ══════════════════════════════════════════════ */

/** 节点的展示图标名（icon 优先，其次 menuIcon；都没有返回空串） */
export function nodeIconName(node: TreeNodeModel): string {
  const raw = node.icon ?? node.menuIcon;
  return typeof raw === "string" ? raw.trim() : "";
}

/** 节点的徽标计数（badge/bagge/count 等，缺省或非法 → null） */
export function nodeBadgeCount(node: TreeNodeModel): number | null {
  const raw = node.badge ?? node.count;
  const n = typeof raw === "string" ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** 节点徽标文本（超阈值显示 99+，负数归零；无徽标返回空串） */
export function nodeBadgeText(node: TreeNodeModel, max = 99): string {
  const n = nodeBadgeCount(node);
  if (n == null) return "";
  if (n <= 0) return "0";
  return n > max ? `${max}+` : String(Math.floor(n));
}

/** 徽标色（显式 badgeColor 优先，其次按阈值语义：超限用告警色） */
export function nodeBadgeColor(node: TreeNodeModel, warnAt = 0, warnColor = "#FF5252", normalColor = "#FF5252"): string {
  const explicit = node.badgeColor;
  if (typeof explicit === "string" && explicit.trim()) return explicit;
  const n = nodeBadgeCount(node);
  if (n != null && warnAt > 0 && n >= warnAt) return warnColor;
  return normalColor;
}

/**
 * 富文本节点的描述项列表（tree-rich）：
 * 描述项键名兼容 descs/descriptions/extra（与发布端 descsOf 同口径）；
 * 值可为字符串或 { label, value } 对象。
 */
export interface RichDescItem {
  label: string;
  value: string;
}

/** 取富文本描述项（无则空数组） */
export function nodeRichDescs(node: TreeNodeModel): RichDescItem[] {
  const raw = node.descs ?? node.descriptions ?? node.extra;
  const list = Array.isArray(raw) ? raw : null;
  if (!list) return [];
  const out: RichDescItem[] = [];
  for (const it of list) {
    if (it == null) continue;
    if (typeof it === "string" || typeof it === "number") {
      out.push({ label: "", value: String(it) });
      continue;
    }
    if (typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const label = o.label ?? o.title ?? o.name;
    const value = o.value ?? o.text ?? o.content;
    if (value == null) continue;
    out.push({
      label: label != null ? String(label) : "",
      value: String(value),
    });
  }
  return out;
}

/* ══════════════════════════════════════════════
 * 节点动作内核（所有树的节点级动作声明，两端同口径）
 *
 * 设计（2026-10-13 重设计 · 经用户拍板「混合模型」）：
 *   节点除了"展开/折叠 + 选中高亮"，经常**本身就是可交互目标**（跳转 / 触发动作）。
 *   节点级声明两种行为：
 *     1. `href` —— 声明式跳转（与导航栏同范式，发布端渲真实 <a> / 调 window.open，编辑区只派发不真跳）
 *     2. `nodeAction` —— 结构化动作（完整动作目录：callApi / switchView / openDialog …），
 *        复用整套事件动作引擎（编辑区 EventBindingEngine + 发布端 execAction）。
 *
 *   ⚠️ 旧版 `action`（自由文本事件名）已废弃：它不在 BUILTIN_ACTIONS 里、事件 tab 绑不上，
 *      纯属无效字段。统一收敛为结构化 `nodeAction`。
 *
 *   节点点击还会派发 `node-click` 源事件（事件系统一等公民），事件 tab 可集中编排
 *   （"整棵树按 payload.value 调接口 / 切视图"等最强大、最灵活玩法）。
 *
 * ⚠️ 关键约束：**有 href / nodeAction 的节点点击时不能同时触发展开折叠** ——
 *   否则用户点一个链接会连带把树展开/收起，行为不可预期。
 * ══════════════════════════════════════════════ */

/** 节点链接判据（两端同口径，与导航栏 resolveMenuLink 同一 linkType 词汇） */
export interface NodeLink {
  /** 是否可点击（有链接可执行） */
  actionable: boolean;
  /** 链接类型（none = 无动作） */
  linkType: MenuLinkType;
  /**
   * 跳转地址（url = 完整 URL；anchor = "#id"；其余类型为空串 ——
   * pane/modal/drawer 走 data-pane-link 等属性交全局委托，page 由发布页映射解析）
   */
  href: string;
  /** 是否新窗口打开（仅 url 类型；节点 target 优先，未声明回落组件级 openNewTab） */
  blank: boolean;
  /** 该点击是否应**独占**（独占时不再切换展开/折叠与高亮） */
  exclusive: boolean;
}

/**
 * 解析某节点的链接 —— **纯节点级判据**，无组件模式参数。
 * @param openNewTab 链接是否新窗口打开（组件级默认值：仅作为「节点未声明 target 时」的历史兜底）
 *
 * ⚠️ 对齐导航栏「条目自带」范式（utils/menuItems）：
 *   - linkType 显式声明优先；未声明但有 href 的老数据按推断口径（#开头=anchor，否则=url）
 *   - 打开方式（target）以节点自己声明为准；未声明回落组件级 openNewTab（历史兜底）
 *   - 非法目标（类型有了但目标为空）= 未配，不存在"配了不生效"的中间态
 */
export function resolveNodeLink(
  node: { label?: unknown; linkType?: unknown; href?: unknown; target?: unknown; disabled?: boolean },
  openNewTab = false,
): NodeLink {
  if (node.disabled) return { actionable: false, linkType: "none", href: "", blank: false, exclusive: false };
  const hrefRaw = typeof node.href === "string" ? node.href.trim() : "";
  const lt: MenuLinkType =
    node.linkType === "page" || node.linkType === "url" || node.linkType === "pane" ||
    node.linkType === "anchor" || node.linkType === "modal" || node.linkType === "drawer"
      ? node.linkType
      : hrefRaw
        ? (hrefRaw.startsWith("#") ? "anchor" : "url")
        : "none";
  const blank =
    node.target === "_blank" ? true : node.target === "_self" ? false : openNewTab;
  if (lt === "url" && hrefRaw) {
    return { actionable: true, linkType: "url", href: hrefRaw, blank, exclusive: true };
  }
  if (lt === "anchor" && hrefRaw) {
    // 老数据 href 可能以 # 开头（推断口径的来源），剥掉避免产出 "##id"
    const anchorId = hrefRaw.startsWith("#") ? hrefRaw.slice(1) : hrefRaw;
    return { actionable: true, linkType: "anchor", href: `#${anchorId}`, blank: false, exclusive: true };
  }
  if ((lt === "page" || lt === "pane" || lt === "modal" || lt === "drawer") && hrefRaw) {
    // page：编辑区/预览产 data-view-link，发布按页面映射解析文件名；
    // pane/modal/drawer：href 留空，由渲染层烘 data-*-link 交全局委托
    return { actionable: true, linkType: lt, href: "", blank: false, exclusive: true };
  }
  return { actionable: false, linkType: "none", href: "", blank: false, exclusive: false };
}

/** 节点点击派发的源事件名（事件系统一等公民，事件 tab 可集中编排） */
export const NODE_CLICK_EVENT = "node-click";

/** 节点点击载荷（两端结构一致） */
export interface NodeClickDetail {
  /** 节点标签 */
  label: string;
  /** 节点 value（业务主键） */
  value: string;
  /** 节点在树中的键路径 */
  key: string;
  /** 跳转地址（url / anchor 已解析；其余类型为空串） */
  href: string;
  /** 是否新窗口打开 */
  blank: boolean;
  /** 链接类型（与导航栏 MenuLinkType 同词汇） */
  linkType: MenuLinkType;
  /**
   * 节点完整业务字段（浅拷贝、剔除 children；P3，2026-10-21）。
   * 事件编排（条件表达式 / callApi body）可取任意列值，如 detail.record.size。
   * 两端同口径：发布端烘 data-record（actAttrsOf）/ 编辑端直接带 node（useTreeNodeAction），
   * 语义都来自本函数 —— 勿在各端另写拷贝逻辑。
   */
  record: Record<string, unknown>;
}

/**
 * 节点点击 record：浅拷贝业务字段，剔除 children（子树是结构不是数据，且避免载荷膨胀）。
 * 编辑端 useTreeNodeAction 直接调用；发布端 actAttrsOf 按同语义烘 data-record JSON。
 */
export function nodeClickRecord(node: TreeNodeModel): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const rec = node as unknown as Record<string, unknown>;
  for (const k of Object.keys(rec)) {
    if (k === "children") continue;
    out[k] = rec[k];
  }
  return out;
}

/* ══════════════════════════════════════════════
 * 扁平化内核（tree-virtual 用，两端同口径）
 *
 * 虚拟滚动的本质：把「按展开状态折叠后的树」压成**一维可见行数组**，
 * 再只渲染可视窗口内的切片。所以 flatten 是虚拟化的地基 ——
 * 它必须与展开键口径（根 "0"、子 "0-2"）完全一致，否则展开/滚动会错位。
 * ══════════════════════════════════════════════ */

/** 扁平化后的可见行 */
export interface FlatTreeRow {
  node: TreeNodeModel;
  /** 该行的键路径（与展开集合同一套口径） */
  key: string;
  /** label 路径（"父/子/孙"）：与属性面板 TreeListEditor 的节点定位同口径，联动互选的桥梁 */
  path: string;
  /** 层级深度（根=0），用于缩进 */
  level: number;
  /** 是否有子节点（决定是否显示展开箭头） */
  hasChildren: boolean;
  /** 该行是否处于展开态 */
  isOpen: boolean;
  /** 是否为最后一行（虚拟列表可据此做底部留白判断） */
  isLast: boolean;
}

/**
 * 按展开集合把树压成一维可见行数组（不改入参）。
 * 折叠的子树整段跳过；未展开的父节点仍出现在结果里（它本身可见）。
 */
export function flattenTree(
  nodes: TreeNodeModel[],
  expanded: Set<string>,
  prefix = "",
  level = 0,
  out: FlatTreeRow[] = [],
  labelPath = "",
): FlatTreeRow[] {
  nodes.forEach((node, i) => {
    const key = `${prefix}${i}`;
    const path = labelPath ? `${labelPath}/${String(node.label ?? "")}` : String(node.label ?? "");
    const hasChildren = !!(node.children && node.children.length);
    const isOpen = expanded.has(key);
    out.push({ node, key, path, level, hasChildren, isOpen, isLast: false });
    if (hasChildren && isOpen) {
      flattenTree(node.children!, expanded, `${key}-`, level + 1, out, path);
    }
  });
  /**
   * 标记每行是否为本层最后一行。
   * 判据：**后面还有没有 level <= 本行 level 的行**（同层兄弟或更浅的祖先层）。
   * ⚠️ 更深的子节点（level > 本行）不算 —— src 后面跟着它的子节点 editor，
   *    但 src 仍是根层最后一行，不能因为子节点存在就判 false。
   */
  for (let i = 0; i < out.length; i++) {
    let last = true;
    for (let j = i + 1; j < out.length; j++) {
      if (out[j].level <= out[i].level) { last = false; break; }
    }
    out[i].isLast = last;
  }
  return out;
}

/**
 * 取虚拟滚动的可视切片。
 * @param rows 扁平化后的全部行（只用 length —— 泛型化供各树变体的行型复用，
 *             FlatTreeRow / TreeTableRow 等均可传入）
 * @param scrollTop 容器滚动位置
 * @param viewportH 容器可视高度
 * @param rowH 行高（px）
 * @param overscan 上下额外渲染行数（减少快速滚动白屏）
 * @param totalH 全部内容总高（= rows.length * rowH），超出部分用占位撑开
 */
export function virtualSlice<T>(
  rows: T[],
  scrollTop: number,
  viewportH: number,
  rowH: number,
  overscan = 2,
): { start: number; end: number; padTop: number; padBottom: number; totalH: number } {
  const h = Math.max(1, rowH);
  const totalH = rows.length * h;
  // 视口内第一条可见行；**必须钳制到 rows.length** —— 滚动值超界时
  // 不钳制会算出 start > rows.length，后面 rows.slice(start) 返回空、
  // 但 end 仍按 start+count 算 → 越界，且占位高度算错。
  const firstVisible = Math.floor(scrollTop / h);
  const first = Math.max(0, Math.min(firstVisible - overscan, Math.max(0, rows.length - 1)));
  const visibleCount = Math.ceil(viewportH / h) + overscan * 2;
  const end = Math.min(rows.length, first + visibleCount);
  return {
    start: first,
    end,
    // 顶部占位高度 = 被跳过的行数 * 行高
    padTop: first * h,
    // 底部占位高度 = 剩余行数 * 行高
    padBottom: Math.max(0, (rows.length - end) * h),
    totalH,
  };
}

/**
 * 取虚拟滚动的可视切片（**变高版**：tree-rich 描述项块高等行高不定的场景）。
 *
 * 与 virtualSlice（统一行高、纯乘法）不同：高度数组经前缀和 + 二分查找定位
 * 可视窗口 —— 与发布端 treeWindowRuntime 内核（__wPS 前缀和 + __wUpper 二分）同口径，
 * 两端切片数学一致性由测试契约锁定。
 * @param heights 与 rows 对齐的行高数组（虚位按 0 计，调用方保证 >0）
 */
export function virtualSliceHeights<T>(
  rows: T[],
  heights: number[],
  scrollTop: number,
  viewportH: number,
  overscan = 2,
): { start: number; end: number; padTop: number; padBottom: number; totalH: number } {
  const n = rows.length;
  const ps: number[] = [0];
  for (let i = 0; i < n; i++) ps.push(ps[i] + (heights[i] || 0));
  // 第一个「行顶 > x」的下标 = 完整落在 x 上方的行数
  const upper = (x: number) => {
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ps[mid] > x) hi = mid; else lo = mid + 1;
    }
    return lo;
  };
  const i0 = Math.max(0, upper(scrollTop) - 1);
  const j0 = Math.min(n, upper(scrollTop + viewportH));
  const start = Math.max(0, i0 - overscan);
  const end = Math.min(n, j0 + overscan);
  return { start, end, padTop: ps[start], padBottom: ps[n] - ps[end], totalH: ps[n] };
}

/** 整树节点总数（虚拟化不改变数据量，只改变渲染量） */
export function countFlatRows(rows: FlatTreeRow[]): number {
  return rows.length;
}

/* ══════════════════════════════════════════════
 * 4. 分页（pagination）
 * ══════════════════════════════════════════════ */
