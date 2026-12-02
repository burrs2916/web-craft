import { inferSiteMode } from "../../codegen/shared/apiClient";

/**
 * 站点性质解析的**纯函数**出口（编辑器画布 / 事件引擎 / 预览与产物 globalConfig 同口径）。
 *
 * 三端一致的关键约束：
 * - 显式声明（static/dynamic）直接采纳，两端零歧义；
 * - auto 推断共用 codegen `inferSiteMode`（scene 是产物端真源；编辑器侧结构不同，
 *   由本函数把 store 形状归一成 scene 形状再喂给同一推断函数，不建第二份推断逻辑）；
 * - **活动视图旧副本排除**：编辑器 store 里活动视图的组件存两份 —— 活态
 *   `components`（新）与 `views[activeViewId].components`（懒同步旧副本）。推断若
 *   双扫，刚删掉的 API 组件仍会让画布判 dynamic 而产物判 static —— 三端漂移。
 *   因此编辑器侧必须传 activeViewId + activeComponents，本函数排除旧副本、以活态为准；
 *   scene 侧（flush 后的完整 views）不传 activeViewId，全量扫描。
 */
export interface SiteModeEffectiveInput {
  siteMode?: string;
  dataSources?: unknown[];
  /** 编辑器活动视图活态组件（scene 场景不传，组件已在 views 里） */
  activeComponents?: unknown[];
  views?: Array<{ id?: string; components?: unknown[] | null }>;
  globalComponents?: unknown[];
  /** 活动视图 id：其 views[i].components 为懒同步旧副本，排除以免双扫漂移 */
  activeViewId?: string;
}

export interface SiteModeEffectiveResult {
  declared: "static" | "dynamic" | "auto";
  effective: "static" | "dynamic";
  source: "explicit" | "inferred";
}

export function resolveEffectiveSiteMode(input: SiteModeEffectiveInput): SiteModeEffectiveResult {
  const declared = (input.siteMode ?? "auto") as SiteModeEffectiveResult["declared"];
  if (declared === "static" || declared === "dynamic") {
    return { declared, effective: declared, source: "explicit" };
  }
  // 编辑器侧：排除活动视图旧副本，以活态 components 为准；scene 侧：views 全量扫描
  const viewsForInfer = (input.views ?? [])
    .filter((v) => !(input.activeViewId && v?.id === input.activeViewId && input.activeComponents))
    .map((v) => ({ components: v?.components ?? [] }));
  if (input.activeComponents) {
    viewsForInfer.unshift({ components: input.activeComponents });
  }
  viewsForInfer.push({ components: input.globalComponents ?? [] });
  const effective = inferSiteMode({ dataSources: input.dataSources ?? [], views: viewsForInfer }) as
    | "static"
    | "dynamic";
  return { declared, effective, source: "inferred" };
}
