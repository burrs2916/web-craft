import { useEditorStore } from "../../store/editorStore";
import { boundSourceFromList, dataSourceIdOf, resolveBoundConfig } from "../data/boundData";
import { isApiActive } from "../data/apiMode";

/**
 * 组件「是否真的走接口」—— 把**全局数据源绑定**这一层算好，编辑区渲染器别自己再查 store。
 *
 * 背景：`useApiDataFetch` 内部固然做了覆盖解析，但那发生在 hook **调用内部**；
 * 而渲染器要在调用它**之前**就决定 `dataMode` 传什么（进而决定渲染分支、错误提示条件）。
 * 于是每个只能拿未覆盖的 `config` 先算一遍 —— 算错的代价是「组件按静态渲染、数据取回来了却不用」，
 * 或者「接口模式但地址是空的」被渲染成一条红字（table 就吃过这个）。
 *
 * 用法：
 * ```ts
 * const { isApi } = useBoundDataConfig(config);
 * const { data } = useApiDataFetch({ dataMode: isApi ? "api" : "static", ... });
 * ```
 */
export function useBoundDataConfig(c: unknown): {
  dsId: string;
  boundSource: { dataMode?: "static" | "api" | null; apiUrl?: string | null } | undefined;
  /** 覆盖解析后的取数配置（组件要读 apiUrl/apiPath 之类时用这个，别用裸 config） */
  effective: unknown;
  isApi: boolean;
} {
  const dataSources = useEditorStore((s) => s.dataSources);
  const dsId = dataSourceIdOf(c);
  const boundSource = dsId ? boundSourceFromList(dataSources, dsId) : undefined;
  return {
    dsId,
    boundSource,
    effective: boundSource ? resolveBoundConfig(c, boundSource) : c,
    isApi: isApiActive(c, boundSource),
  };
}
