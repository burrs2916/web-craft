import { resolveEffectiveDataConfig, type EffectiveSourceShape } from "../../shared/resolveDataConfig";
import { dataSourceIdOf } from "../../shared/dataSourceId";
import { isApiActive } from "./apiMode";

/**
 * 「组件绑定了全局数据源」这件事的**唯一解析入口** —— 编辑区与发布端都从这里拿 boundSource。
 *
 * ── 为什么必须收成一份 ──
 * 面板上「全局数据源」下拉（type `global-datasource`）把 id 写进 `config.dataSourceId`，
 * 之后取数配置**整体由那个源接管**（`resolveEffectiveDataConfig`：源没写的字段取默认值，
 * 不回退组件配置）。这条覆盖链路上只要有一环漏掉，用户就会遇到
 * 「我在属性栏选了数据源，组件纹丝不动」—— 属性栏说一套、画布和产物做另一套。
 *
 * 实测漏点不止一处：table 的编辑区与发布端、以及 15 个内容/布局类组件的发布端。
 * 这里把"查源"这件事只写一次，两端各挑一个形态（编辑区是数组、发布端是 Record）调用。
 */

/** 发布端 `ctx.globalDataSources`（id → 源） */
export function boundSourceFromMap(
  gds: Record<string, unknown> | undefined | null,
  dsId: string,
): EffectiveSourceShape | undefined {
  if (!dsId || !gds) return undefined;
  const hit = gds[dsId];
  if (hit == null || typeof hit !== "object") return undefined;
  return hit as EffectiveSourceShape;
}

/** 编辑区 `editorStore.dataSources`（源对象数组） */
export function boundSourceFromList(
  list: ReadonlyArray<{ id?: unknown } | EffectiveSourceShape> | undefined | null,
  dsId: string,
): EffectiveSourceShape | undefined {
  if (!dsId || !list) return undefined;
  for (const d of list) {
    if (d && String((d as { id?: unknown }).id ?? "") === dsId) return d as EffectiveSourceShape;
  }
  return undefined;
}

// 读取口径本身已下沉到 `shared/dataSourceId.ts`（唯一实现，见该文件说明）。
export { dataSourceIdOf };

/**
 * 覆盖解析：绑定了源就返回"源接管后"的配置，否则原样返回。
 * 发布端与编辑区通用 —— 编辑区渲染器用它算 `isApi`，发布端 codegen 用它判接口分支。
 */
export function resolveBoundConfig<T>(c: T, boundSource?: EffectiveSourceShape | null): T {
  return resolveEffectiveDataConfig(c, boundSource ?? null);
}

/**
 * 一站式解析（发布端 codegen 用）：组件配置 + `ctx.globalDataSources` → 覆盖后的配置 + 是否走接口。
 *
 * 光判出 `isApi` 还不够：取数字段（`apiUrl` / `apiMethod` / `apiHeaders` …）也必须读**覆盖后**的
 * 配置，否则会出现"判出来是接口、取数器拿的还是空地址"—— 请求打了个空 URL 然后静默失败。
 * 组件只要把 198~205 那几行取数口径从 `c.xxx` 换成 `eff.xxx` 即可。
 */
export function resolveBoundData(
  c: Record<string, unknown>,
  gds: Record<string, unknown> | undefined | null,
): { boundSource: EffectiveSourceShape | undefined; effective: Record<string, unknown>; isApi: boolean } {
  const dsId = dataSourceIdOf(c);
  const boundSource = boundSourceFromMap(gds, dsId);
  const effective = boundSource ? (resolveBoundConfig(c, boundSource) as Record<string, unknown>) : c;
  return { boundSource, effective, isApi: isApiActive(c, boundSource) };
}

/**
 * 一站式：组件配置 + 数据源集合（发布端传 ctx.globalDataSources / 编辑区传数组）→ 是否真的走接口。
 *
 * 两端都用它，就不存在"编辑区算一份、发布端算另一份"的分家。
 * 未绑定 / 源找不到时与 `isApiActive(c)` 等价（老行为不变）。
 */
export function resolveIsApiActive(
  c: unknown,
  sources: Record<string, unknown> | ReadonlyArray<{ id?: unknown }> | undefined | null,
): boolean {
  const dsId = dataSourceIdOf(c);
  if (!dsId) return isApiActive(c);
  const bound = Array.isArray(sources)
    ? boundSourceFromList(sources as ReadonlyArray<{ id?: unknown }>, dsId)
    : boundSourceFromMap(sources as Record<string, unknown> | undefined, dsId);
  return isApiActive(c, bound);
}
