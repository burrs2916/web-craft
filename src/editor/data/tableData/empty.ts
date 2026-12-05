import i18n from "../../../core/i18n";
/**
 * 表格空态文案口径（编辑区 `TableRenderer` 的两处空态共用这一份）。
 *
 * 为什么收成函数：空态有**两个出口**（① `showNothing` 整表占位 ② tbody 里 `colSpan` 的空态行），
 * 早期两处各写各的 —— tbody 那处写了「loading → error → 配置空态文案」三态，
 * 整表占位那处却写死 `isApi ? "加载中…" : emptyText`，
 * 结果接口没配地址 / 站点静态模式禁用 / 请求超时(loading 永远 true) 时，整表永远停在「加载中…」。
 * 按项目铁律「同批字面量必漂移 → 收成纯函数」，两处都改成调这一个函数。
 *
 * 三态顺序：**错误 → 加载中 → 配置的空态文案**。
 * 为什么错误优先：loading 是"请求回来了没有"，error 是"请求到底怎么回事"。
 * 出错时若还按 loading 先判，一旦 loading 因为超时/取消没能复位就又变回「永远加载中」
 * （这正是本函数要消灭的现象）。而重新拉取时 doFetch 会先 setError(null) 再 setLoading(true)，
 * 所以正确的重试流程照样能显示「加载中…」，不会把错误误挡掉。
 */
export function tableEmptyText(o: {
  /** 是否为接口（动态）模式 */
  isApi: boolean;
  /** 请求进行中 */
  loading?: boolean;
  /** 接口错误文案（空串/null = 无错误） */
  apiError?: string | null;
  /** 面板配置的空态文案 */
  emptyText: string;
}): string {
  if (o.isApi && o.apiError) return o.apiError;
  if (o.isApi && o.loading) return i18n.t("editor:empty.s_1");
  return o.emptyText;
}
