/**
 * 响应字段映射契约 —— 一处定义、三方可导的叶子模块。
 *
 * 解决的问题：第三方接口返回 `{name, pic, href}`，组件约定吃 `title/image/link`
 * —— `apiDataPath` 只能"取子树"，不能"对齐字段名"。映射挂在**全局数据源**上
 * （`SceneDataSource.responseMapping`），绑定组件自动生效：
 *   - 编辑端单点：useApiDataFetch 在 apiDataPath 提取后应用（数据源预览同源）；
 *   - 发布端：dataLoader 骨架（apiDoFetch 两个分支）+ scaffold/data.ts 绑定通道。
 *
 * 语义（无侵入）：映射**只做别名追加，不删原始键** —— 对方传什么结构都照收，
 * 组件按自己的约定字段名取值；sourcePath 缺失时跳过该项（不写 undefined）。
 * 数组逐条映射、单对象整体映射、标量原样透传。
 *
 * LEAF：无 React / store / codegen 依赖；发布端经 RESPONSE_MAPPING_RUNTIME_JS
 * 把同一份语义内联进产物脚本（两端不漂移由 parity 测试锁定）。
 */

export interface ResponseMappingItem {
  /** 响应内取值路径（点号路径，如 "user.name"；条目内相对路径） */
  sourcePath: string;
  /** 目标字段名（组件约定键，如 "title"） */
  targetKey: string;
}

/** 从嵌套对象按点号路径取值（与 useApiDataFetch 的 getNestedValue 同语义，单源收编） */
export function getPathValue(obj: unknown, path: string): unknown {
  if (!path || obj == null) return undefined;
  let cur: unknown = obj;
  for (const p of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/**
 * 宽容解析：数组条目 {sourcePath,targetKey} 必须都是非空字符串，脏条目丢弃不抛错；
 * 一个有效条目都没有 → undefined（调用方按"无映射"处理，产物零漂移）。
 */
export function normalizeResponseMapping(raw: unknown): ResponseMappingItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ResponseMappingItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const sp = typeof o.sourcePath === "string" ? o.sourcePath.trim() : "";
    const tk = typeof o.targetKey === "string" ? o.targetKey.trim() : "";
    if (sp && tk) out.push({ sourcePath: sp, targetKey: tk });
  }
  return out.length > 0 ? out : undefined;
}

/** 单条对象映射：保留原始键 + 追加映射别名（sourcePath 缺失跳过） */
function mapOne(item: unknown, mapping: ResponseMappingItem[]): unknown {
  if (item == null || typeof item !== "object") return item;
  const src = item as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) out[k] = src[k];
  for (const m of mapping) {
    const v = getPathValue(src, m.sourcePath);
    if (v !== undefined) out[m.targetKey] = v;
  }
  return out;
}

/** 应用映射：无映射/标量原样返回；数组逐条、对象整体。恒等变换零漂移。 */
export function applyResponseMapping<T>(data: T, mapping?: ResponseMappingItem[]): T {
  if (!mapping || mapping.length === 0 || data == null || typeof data !== "object") return data;
  if (Array.isArray(data)) return (data as unknown[]).map((it) => mapOne(it, mapping)) as unknown as T;
  return mapOne(data, mapping) as T;
}

/**
 * 发布端运行时同语义实现（内联进 dataLoader / scaffold 脚本）。
 * 约定：不含反引号与 ${ 字面量（可安全内嵌外层模板字符串）；
 * 挂 window 前为局部函数名 __wcApplyMapping，由注入方决定是否暴露到 window。
 */
export const RESPONSE_MAPPING_RUNTIME_JS = `function __wcApplyMapping(data, mapping) {
  if (!mapping || !mapping.length || data == null || typeof data !== "object") return data;
  function __wcMapOne(item) {
    if (item == null || typeof item !== "object") return item;
    var out = {};
    for (var k in item) { if (Object.prototype.hasOwnProperty.call(item, k)) out[k] = item[k]; }
    for (var i = 0; i < mapping.length; i++) {
      var m = mapping[i];
      if (!m || !m.targetKey || !m.sourcePath) continue;
      var cur = item, parts = String(m.sourcePath).split(".");
      for (var p = 0; p < parts.length; p++) {
        if (cur == null || typeof cur !== "object") { cur = undefined; break; }
        cur = cur[parts[p]];
      }
      if (cur !== undefined) out[m.targetKey] = cur;
    }
    return out;
  }
  if (Array.isArray(data)) { var arr = []; for (var i = 0; i < data.length; i++) arr.push(__wcMapOne(data[i])); return arr; }
  return __wcMapOne(data);
}`;
