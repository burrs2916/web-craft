/**
 * 分页器 → 表格 的联动口径（编辑区与发布端唯一同源处）。
 *
 * ── 背景 ──
 * 「分页」在本仓库曾经是**两条从不接线**的轨道：
 *   1. 表格内建分页（`table.showPagination`）—— 会真的切数据；
 *   2. 独立 `pagination` 分页器组件 —— 能自由摆位、外观更全，但翻页只改自己
 *      `.is-active` 类，**从不与表格通信**，用户点了页码表格纹丝不动。
 *
 * 两条并存 = 分页器只是「好看的摆设」→ 产品定性：**分页不是独立组件，是表格的启动项**，
 * 独立分页器组件已删除。于是 `PAGE_CHANGE_EVENT` 这条发/收链路整体作废，
 * 本文件只剩分页参数名（`page`/`pageSize`）与翻页取数模式两份还活着的口径。
 *
 * ── 口径 ──
 * 事件名 / payload / 「分页模式」解析只在**这一处**定义；编辑区 import，
 * 发布端 codegen 用 `String(PAGE_CHANGE_EVENT)` 内联同一个常量，绝不各写一份字面量。
 */


/**
 * 表格的「分页来源」：内置分页 / 不分页。
 *
 * 老文档只有 `showPagination` 布尔，这里**不预置** `paginationMode`——
 * 缺省时按 `showPagination` 推导（true → builtin），老页面行为一字不动。
 *
 * ⚠️ 这里没有 external 这一档了：独立分页器组件（`type: "pagination"`）已从组件中心
 * 彻底删除（分页是表格的启动项，不是一个能独立使用的组件）。老 config 里可能还留着
 * `paginationMode: "external"` + `paginationTargetId`，但那个分页器组件已经不存在，
 * external 档**永远指不到任何东西** —— 保留它会让老页面变成「表格不画页码、也没人翻页」
 * 的死配置。这里统一降级为 builtin（表格画自己的页码、照旧能翻），
 * 真相由表格 schema 上 `showPagination` 字段的 diagnose 说出来（别让用户以为自己还在用外部分页器）。
 */
export type PaginationSource = "builtin" | "off";

export function readPaginationSource(c: Record<string, unknown> | null | undefined): PaginationSource {
  // "external" 与 "builtin" 一样按内置分页兜底；只有 "off" 与 showPagination=false 才真的不分页
  if (c?.paginationMode === "off") return "off";
  return c?.showPagination === true ? "builtin" : "off";
}

/**
 * 翻页取数方式：
 *   - client（默认）：一次性取全量，前端切页 —— 老行为，接口不用改；
 *   - server：翻页时把 `page`/`pageSize` 拼进请求参数重新取（服务端分页）。
 * 默认 client 是为了不悄悄改老页面的请求语义：接口没接分页参数时，
 * 默认改成 server 只会得到「翻页后越翻越少/越翻越乱」。
 */
export type PagingFetchMode = "client" | "server";

export function readPagingFetchMode(c: Record<string, unknown> | null | undefined): PagingFetchMode {
  return c?.pagingFetch === "server" ? "server" : "client";
}



/**
 * 「服务端翻页取数」的查询参数名 —— 面板 help、发布端 URL 拼接、编辑区 URL 拼接共用这一份。
 * 以前三者各写一份 "page" / "pageSize"，改个名字要改三处、漏一处就变成
 * 「编辑区带了参数、发布端没带」，排查起来极难。
 */
export const PAGE_QUERY_KEY = "page";
export const PAGE_SIZE_QUERY_KEY = "pageSize";

/** 服务端分页参数名（可由面板 pagerPageParam/pagerPageSizeParam 覆盖；缺省 = 老口径 page/pageSize） */
export interface PageParamKeys {
  page?: string;
  size?: string;
}

/** 参数名解析：config 缺省/清空时回落到老口径 —— 面板、编辑区 hook、发布端 codegen 共用这一份 */
export function readPageParamKeys(c: Record<string, unknown> | null | undefined): { page: string; size: string } {
  return {
    page: String(c?.pagerPageParam || PAGE_QUERY_KEY),
    size: String(c?.pagerPageSizeParam || PAGE_SIZE_QUERY_KEY),
  };
}

/** 给 URL 追加分页查询参数（已有 ? 时补 &）。页码/条数非法则原样返回。 */
export function appendPagingQuery(
  url: string,
  page?: number | null,
  pageSize?: number | null,
  keys?: PageParamKeys,
): string {
  if (!url) return url;
  const p = Math.floor(Number(page) || 1);
  const ps = Math.floor(Number(pageSize) || 1);
  if (!Number.isFinite(p) || !Number.isFinite(ps)) return url;
  const pk = keys?.page || PAGE_QUERY_KEY;
  const sk = keys?.size || PAGE_SIZE_QUERY_KEY;
  const sep = url.indexOf("?") >= 0 ? "&" : "?";
  const out = url + sep + pk + "=" + encodeURIComponent(String(p)) + "&" + sk + "=" + encodeURIComponent(String(ps));
  return out.length > 4096 ? url : out;
}

/** 上面那个函数的 JS 源码版：发布端注入产物，与编辑区逐字同口径（参数名在生成期烧进源码） */
export function appendPagingQueryRuntime(pageKey: string = PAGE_QUERY_KEY, sizeKey: string = PAGE_SIZE_QUERY_KEY): string {
  return (
    "  function wcAppendPagingQuery(url, page, pageSize){\n" +
    "    if (!url) return url;\n" +
    "    var p = Math.max(1, Math.floor(Number(page) || 1));\n" +
    "    var ps = Math.max(1, Math.floor(Number(pageSize) || 1));\n" +
    "    if (!isFinite(p) || !isFinite(ps)) return url;\n" +
    "    var sep = url.indexOf('" + "?" + "') >= 0 ? '&' : '" + "?" + "';\n" +
    "    var out = url + sep + " + JSON.stringify(pageKey) + " + '=' + encodeURIComponent(String(p)) + '&' + " + JSON.stringify(sizeKey) + " + '=' + encodeURIComponent(String(ps));\n" +
    "    return out.length > 4096 ? url : out;\n" +
    "  }\n"
  );
}



