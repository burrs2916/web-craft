import { useCallback, useEffect, useMemo, useState } from "react";
import { useApiDataFetch } from "./useApiDataFetch";
import { useBoundDataConfig } from "./useBoundData";
import {
  buildLazyUrl,
  buildTreeFieldMap,
  collectBranchKeys,
  collectKeysByLevel,
  mergeLazyChildren,
  needsLazyLoad,
  normalizeTreePayload,
  resolveTreeData,
  type TreeFieldMap,
  type TreeNodeModel,
} from "../data/tableData";
import { readAuthEnabled } from "../data/authMode";
import { safeParseJSON } from "./useApiDataFetch";

/**
 * 树形控件·懒加载共享 hook（编辑区 15 个树变体共用，与发布端 treeRuntime 同口径）
 *
 * 把此前只有 `tree-async` 内置的「按需取子层」状态机下沉到这里，
 * 其余树变体（tree / tree-checkbox / tree-menu …）接一个 hook 即可获得同样的懒加载能力，
 * 不再逐个重写 fetch 逻辑。
 *
 * ⚠️ 易用性铁律（防回归）：未配置 `lazyUrl` 时，`lazyEnabled=false`，
 *    行为必须与「无懒加载」的原版树**逐字节一致**——
 *    - 箭头只在该节点「已有 children」时出现；无 children 且非 isLeaf 的普通节点仍显示叶子圆点；
 *    - 点击展开只切 expanded，不发任何请求。
 *    只有 `lazyUrl` 非空，才对「无 children 且非 isLeaf」的节点显示箭头并触发请求。
 *    因此箭头判据交由各 renderer 用 `canExpand = (有children) || (lazyEnabled && !isLeaf)` 计算，
 *    本 hook 不替 renderer 决定箭头，只提供 `lazyEnabled` 与 `toggle/retry`。
 *
 * 交互契约（与数据层 isTreeExpandable / needsLazyLoad / mergeLazyChildren 一致）：
 *  - 节点有 children → 直接展开（不请求）
 *  - 节点无 children 且非 isLeaf（且 lazyEnabled）→ 展开时按 lazyUrl 请求子层
 *  - 节点 isLeaf=true → 不展开、不请求
 *  - 请求中 → 不重复发同一节点请求；失败 → 点击重试
 *  - 请求回空也标记 loaded，避免反复请求
 */
export interface UseTreeLazyLoadArgs {
  config: Record<string, unknown>;
  expandLevel: number;
  disabled?: boolean;
}

export interface UseTreeLazyLoadResult {
  /** 归一后的树（含懒加载合并进来的子节点） */
  nodes: TreeNodeModel[];
  /**
   * 归一后的**原始树**（不含懒加载合并的子节点）。
   * 仅 lazy 合并会在 `nodes` 上增量叠加，而 `origin` 始终反映「数据源/配置」的真实结构。
   * draggable / editable 需要一份不受 lazy 合并影响的基准来播种并复位各自的 expanded/工作副本，
   * 否则展开节点触发 lazy 合并 → expanded 被重置 → 已展开节点莫名折叠（破坏编辑态）。
   */
  origin: TreeNodeModel[];
  /** 当前展开集合（键口径：根 "0"，子 "0-2"，与数据层同源）—— 标准展开 renderer 直接用 */
  expanded: Set<string>;
  /** 展开/折叠 + 按需触发懒加载；failed 节点打开时自动重试（标准展开 renderer 用） */
  toggle: (node: TreeNodeModel, key: string) => void;
  /**
   * 底层「按节点拉子层」入口（自定义展开 renderer 用）：合并进 nodes 并标记 loaded。
   * 内部自带 needsLazyLoad 守卫，非懒加载节点调用是 no-op，可放心在展开时调用。
   */
  loadChildren: (node: TreeNodeModel, key: string) => void;
  /** 该 key 是否正在加载 */
  isLoading: (key: string) => boolean;
  /** 该 key 是否加载失败（点击重试） */
  isFailed: (key: string) => boolean;
  /** 显式重试某个失败节点 */
  retry: (node: TreeNodeModel, key: string) => void;
  /** 是否开启了懒加载（配了 lazyUrl）；false 时箭头判据回落原版，行为零变化 */
  lazyEnabled: boolean;
  /**
   * 当前是否为接口模式（dataMode=api 或绑定了全局数据源）。
   * 树表格借此在编辑区实时跟随接口数据列（与发布端 P2 同口径）。
   */
  isApi: boolean;
  /**
   * 字段映射（接口返回字段名 ≠ 规范键时把后端字段映射到 TreeNodeModel）。
   * 树表格动态列推断需用它与 published 端一致地排除映射源键。
   */
  fieldMap: TreeFieldMap | undefined;
}

export function useTreeLazyLoad({
  config,
  expandLevel,
  disabled = false,
}: UseTreeLazyLoadArgs): UseTreeLazyLoadResult {
  // 根层数据源：与其它树类型同一套绑定语义（含全局数据源覆盖）
  const { isApi, effective, boundSource } = useBoundDataConfig(config);
  const eff = effective as Record<string, unknown>;

  const { data: fetched } = useApiDataFetch<unknown>({
    dataMode: isApi ? "api" : "static",
    staticData: eff.staticData != null && eff.staticData !== "" ? eff.staticData : undefined,
    apiPath: String(eff.apiPath ?? ""),
    apiUrl: String(eff.apiUrl ?? ""),
    apiMethod: String(eff.apiMethod ?? "GET") as "GET" | "POST",
    apiBody: eff.apiBody,
    apiHeaders: eff.apiHeaders,
    apiInterval: Number(eff.apiInterval ?? 0) || 0,
    apiDataPath: String(eff.apiDataPath ?? ""),
    authEnabled: readAuthEnabled(eff.authEnabled),
    dataSourceId: String(config.dataSourceId ?? ""),
  });

  /* 取数走**覆盖后**的配置（与发布端 codegen 同口径）：
     绑定了全局数据源时数据完全由源接管 —— 此前这里传裸 config，静态源绑定后
     编辑区仍渲染组件自带 data（i18n.t("editor:useTreeLazyLoad.s_1")，与 form 家族同根因）。
     ⚠️ deps 刻意不含 effective：它是 config+boundSource 的派生对象、每次渲染新标识，
     进 deps 会让 origin 每帧重算 → setNodes(origin) 每帧重置 → 懒合并的子层被冲掉。
     boundSource 是 store 对象，编辑数据源时标识变化 → 自然重算。 */
  const origin = useMemo(
    () => resolveTreeData({ config: eff, fetched, bound: !!boundSource }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, fetched, boundSource],
  );
  const [nodes, setNodes] = useState<TreeNodeModel[]>(origin);
  useEffect(() => setNodes(origin), [origin]);

  const defaultExpanded = useMemo(() => {
    const keys = expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel);
    return new Set<string>(keys);
  }, [origin, expandLevel]);

  const [expanded, setExpanded] = useState<Set<string>>(defaultExpanded);
  // 数据/展开层级变化时重置展开集合（否则旧键残留会串到新树上）
  useEffect(() => setExpanded(defaultExpanded), [defaultExpanded]);

  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());

  // 整树接口（自动派生子层地址）：根层走 apiUrl（dataMode=api）且未显式填子节点接口时，
  // 子层默认复用同一地址 + ?value={value} —— 这样「整棵树来自后台」只需填一个 apiUrl，
  // 且不会再踩手填 {key}/{value} 不匹配的坑。显式 lazyUrl 仍优先（子层在别的地址时覆盖）。
  const baseApi = String(eff.apiUrl ?? "").trim();
  const configuredLazy = String(config.lazyUrl ?? "").trim();
  const lazyUrl = configuredLazy.length > 0
    ? configuredLazy
    : isApi && baseApi
      ? `${baseApi}${baseApi.includes("?") ? "&" : "?"}value={value}`
      : "";
  const lazyMethod = String(config.lazyMethod ?? "GET").toUpperCase();
  const authEnabled = readAuthEnabled(eff.authEnabled);
  // 字段映射（接口返回字段名 ≠ 规范键时把后端字段映射到 TreeNodeModel）；全空为 undefined
  const fieldMap = buildTreeFieldMap(eff);
  const lazyEnabled = lazyUrl.trim().length > 0;

  /** 按需加载某节点的子节点 */
  const loadChildren = useCallback(
    async (node: TreeNodeModel, key: string) => {
      if (!needsLazyLoad(node) || !lazyUrl) return;
      setLoading((prev) => new Set(prev).add(key));
      setFailed((prev) => {
        if (!prev.has(key)) return prev;
        const n = new Set(prev);
        n.delete(key);
        return n;
      });
      try {
        const url = buildLazyUrl(lazyUrl, node, key);
        const headers: Record<string, string> = {};
        // 兼容两种存储形态：旧版手写 JSON 字符串、新版 map-editor 直接存对象
        const parsedHeaders = safeParseJSON(config.lazyHeaders, null);
        if (parsedHeaders && typeof parsedHeaders === "object" && !Array.isArray(parsedHeaders)) {
          Object.assign(headers, parsedHeaders as Record<string, string>);
        }
        if (authEnabled) {
          const token = (() => {
            try {
              return localStorage.getItem("token") ?? "";
            } catch {
              return "";
            }
          })();
          if (token) headers["Authorization"] = `Bearer ${token}`;
        }
        const init: RequestInit = { method: lazyMethod };
        if (lazyMethod !== "GET") {
          init.body = JSON.stringify({ key, value: node.value ?? "", label: node.label });
          headers["Content-Type"] = "application/json";
        }
        init.headers = headers;
        const resp = await fetch(url, init);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        // 归一 + 合并（走数据层，口径与发布端一致）；子节点同样按字段映射处理
        const kids = normalizeTreePayload(json, fieldMap);
        setNodes((prev) => mergeLazyChildren(prev, key, kids));
      } catch {
        setFailed((prev) => new Set(prev).add(key));
      } finally {
        setLoading((prev) => {
          const n = new Set(prev);
          n.delete(key);
          return n;
        });
      }
    },
    [lazyUrl, lazyMethod, authEnabled, config.lazyHeaders, fieldMap],
  );

  const retry = useCallback(
    (node: TreeNodeModel, key: string) => {
      void loadChildren(node, key);
    },
    [loadChildren],
  );

  const toggle = useCallback(
    (node: TreeNodeModel, key: string) => {
      if (disabled) return;
      const isOpen = expanded.has(key);
      if (isOpen) {
        setExpanded((prev) => {
          const n = new Set(prev);
          n.delete(key);
          return n;
        });
        return;
      }
      // 展开：先打开
      setExpanded((prev) => new Set(prev).add(key));
      // 失败态节点打开时优先重试（用户明确要的是"再试一次"）
      if (failed.has(key)) {
        void loadChildren(node, key);
        return;
      }
      // 否则按需懒加载
      if (needsLazyLoad(node)) void loadChildren(node, key);
    },
    [disabled, expanded, failed, loadChildren],
  );

  const isLoading = useCallback((key: string) => loading.has(key), [loading]);
  const isFailed = useCallback((key: string) => failed.has(key), [failed]);

  return { nodes, origin, expanded, toggle, loadChildren, isLoading, isFailed, retry, lazyEnabled, isApi, fieldMap };
}
