import i18n from "../../core/i18n";
import type { SceneDataSource } from "../../types/scene";

/**
 * 端点 → 接口定义 的引用解析（单一事实源）。
 *
 * 本站具体 API 一律先在 API Tab「接口定义」处定义（scene.dataSources），
 * 再由三处消费方引用：
 *   - 认证组件端点（auth-login-form config.endpoints[].dataSourceId）
 *   - 事件动作 callApi（binding.params.dataSourceId）
 *   - 数据组件绑定（component.config.dataSourceId，既有通路）
 * 解析优先级：接口定义引用（活引用，随定义刷新）> 手填路径（向后兼容存量场景）。
 * 纯函数模块：编辑器预览、执行闸门与 codegen 共用，不建第二份解析逻辑。
 */

/** 解析结果：path 为完整 URL 或相对路径（相对路径由消费方按全局 baseUrl 拼接） */
export interface ResolvedEndpoint {
  path: string;
  method: string;
}

/** 端点引用方的最小形状（auth endpoint 与 callApi params 共用） */
export interface EndpointRefLike {
  dataSourceId?: string;
  path?: string;
  method?: string;
  /** 认证端点的类型标记（login/refresh/logout/userInfo/...），callApi 无此键 */
  endpointType?: string;
}

/** 从接口定义取端点地址：完整 URL 优先（apiUrl），否则相对路径（apiPath） */
export function endpointOfDataSource(ds: SceneDataSource | undefined): ResolvedEndpoint | undefined {
  if (!ds || ds.dataMode !== "api") return undefined;
  const path = ds.apiUrl || ds.apiPath || "";
  if (!path) return undefined;
  return { path, method: ds.apiMethod ?? "GET" };
}

/**
 * 端点地址解析：dataSourceId 指向的接口定义优先，定义缺失/未配路径时回落手填 path。
 * 返回 undefined = 引用与手填都不可用（消费方按"未配置端点"处理）。
 * 手填回落时 method 保留原值（未填则空串，消费方按各自缺省回退，不冒认 GET）。
 */
export function resolveEndpointRef(
  ep: EndpointRefLike | undefined,
  dataSources: SceneDataSource[] | undefined,
): ResolvedEndpoint | undefined {
  if (!ep) return undefined;
  const refId = typeof ep.dataSourceId === "string" ? ep.dataSourceId : "";
  if (refId) {
    const fromDs = endpointOfDataSource(dataSources?.find((d) => d.id === refId));
    if (fromDs) return fromDs;
  }
  const path = typeof ep.path === "string" ? ep.path.trim() : "";
  if (path) return { path, method: ep.method ?? "" };
  return undefined;
}

/** 按端点类型在（已解析）端点列表中查找 —— 与 codegen findEndpoint 同语义 */
export function findResolvedEndpoint(
  endpoints: EndpointRefLike[] | undefined,
  endpointType: string,
  dataSources: SceneDataSource[] | undefined,
): ResolvedEndpoint | undefined {
  return resolveEndpointRef(
    endpoints?.find((e) => e.endpointType === endpointType),
    dataSources,
  );
}

/** 接口定义下拉选项（label 带 method+地址预览）：供端点/callApi 的引用选择复用 */
export function apiDataSourceOptions(
  dataSources: SceneDataSource[] | undefined,
): Array<{ label: string; value: string }> {
  return (dataSources ?? [])
    .filter((d) => d.dataMode === "api")
    .map((d) => ({
      label: i18n.t(`editor:endpointRef.t_2`, { p0: d.name, p1: d.apiMethod ?? "GET", p2: d.apiUrl || d.apiPath || i18n.t("editor:endpointRef.s_1") }),
      value: d.id,
    }));
}

/**
 * 相对路径拼全局根地址（完整 URL 豁免）——预览端与产物 `__wc_buildUrl` 同语义
 *（apiClient resolveUrl：仅绝对 URL 豁免，相对路径一律拼 base）。
 * 编辑器预览没有产物运行时，用全局配置的 baseUrl 手工拼，保证三端同一地址。
 */
export function withApiBase(url: string, baseUrl: string | undefined): string {
  const u = (url ?? "").trim();
  if (!u || /^(https?:)?\/\//i.test(u) || !baseUrl) return u;
  return `${baseUrl.replace(/\/+$/, "")}/${u.replace(/^\/+/, "")}`;
}
