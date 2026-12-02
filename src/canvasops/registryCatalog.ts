/**
 * canvasops/registryCatalog —— 把 157 个组件与 49 种字段类型翻译成 AI 能用的说明书（刀 49）。
 *
 * 这是 AI 反推链的前提条件：注册表中有 157 个组件定义，而规则版反推只会使用
 * 6 种语义件；把 157 份 `configSchema` 原文塞进 prompt 一定爆 token。所以这里做两件事：
 * 1. **目录**：一行一组件（类型 / 中文名 / 分类 / 注册表里真有的说明 / 默认尺寸 / 键数 / 键分档），
 *    分页 + 过滤，AI 先挑件再 `component_schema` 看细节；
 * 2. **字段类型说明**：`ConfigField.type` 的 49 个取值逐个标注"值长什么样 + 能不能盲写"。
 *
 * 两条诚实约束（不许在后续迭代里松口）：
 * - **不编造组件用途**：`description` 只从注册表取，没有就返回 null 并明确提示"别猜用途"；
 * - **不臆造字段形状**：属性面板那些 *-editor 复合编辑器**没有 JSON Schema**
 *   （只有 `diagnose` 回调，见 `types/editor.ts:351`），所以它们的档位是 `structured`，
 *   说明写"照抄同类实例"，而不是我猜一个结构给 AI。
 */
import type { ComponentDefinition, ConfigField } from "../types/editor";

/** 49 种字段类型的档位 */
export type FieldKind =
  /** 标量：number/text/select/color/toggle/slider/textarea/date —— 可以直接写值 */
  | "scalar"
  /** 纯 JSON：json / json-data —— 结构由该组件自己解释，写前先读同类实例 */
  | "json"
  /** 结构化编辑器产物（无 JSON Schema）：table-editor / tab-editor / tree-editor / *-values … */
  | "structured"
  /** 运行时绑定：设备 / 数据库表列 / 数据源 / 媒体文件 / 地图资源 —— 取值集合 AI 看不见 */
  | "runtime"
  /** 动作按钮：值由面板按钮触发写入，不是给人填的数据 */
  | "action"
  /** 标识符：图标名等 —— 合法集合来自运行时资源，倾向照抄同类实例 */
  | "identifier";

export interface FieldTypeDoc {
  kind: FieldKind;
  /** 值形状（能用一句话/一个示例说清的才写；说不清就写"见同类实例"） */
  valueShape: string;
  /** 给 AI 的操作提示（runtime/structured 档位必有） */
  hint?: string;
}

const RUNTIME_HINT = "取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。";
const STRUCTURED_HINT = "结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。";

/**
 * 49 项 = `types/editor.ts:326` 的 `ConfigField["type"]` 联合，逐项对齐（有一条一致性测试锁着）。
 * 分类依据来自源码注释与属性面板实现（`editor/panels/configEditors.tsx`、`chartTableEditors.tsx`）。
 */
export const FIELD_TYPE_DOCS: Record<string, FieldTypeDoc> = {
  number: { kind: "scalar", valueShape: "number（受 min/max/step 约束）" },
  text: { kind: "scalar", valueShape: "string" },
  select: { kind: "scalar", valueShape: "options[].value 之一；editable=true 时可自由输入" },
  color: { kind: "scalar", valueShape: "颜色字符串，建议 #RRGGBB（`rgb()` 会被产物层归一，但别依赖）" },
  toggle: { kind: "scalar", valueShape: "boolean" },
  slider: { kind: "scalar", valueShape: "number（min/max/step 必填于面板，写值仍按区间）" },
  textarea: { kind: "scalar", valueShape: "string（可多行）" },
  date: { kind: "scalar", valueShape: "日期字符串（面板日期控件的产出格式）" },
  json: { kind: "json", valueShape: "任意纯 JSON（禁函数 / 类实例 / NaN）", hint: "该组件自己解释含义；写前读同类实例。" },
  "json-data": { kind: "json", valueShape: "数据集形状通常由组件文档化属性优先；这里只放它接受的结构", hint: STRUCTURED_HINT },
  group: {
    kind: "structured",
    valueShape: "对象，子键见该字段的 fields[]（component_schema 递归展开全部嵌套层级）",
    hint: "按子键各自档位处理：标量子键可直写，复合子键仍需照抄同类实例。",
  },
  file: { kind: "runtime", valueShape: "媒体引用（id 或站点内路径）", hint: RUNTIME_HINT },
  "icon-picker": { kind: "identifier", valueShape: "图标名字符串", hint: "合法图标名来自运行时资源，照抄同类实例最稳。" },
  "metric-icon-picker": { kind: "identifier", valueShape: "指标图标名", hint: "同上：照抄同类实例。" },
  mapLibrary: { kind: "runtime", valueShape: "地图资源引用（mapType 见字段声明：cad/tile/blueprint/globe/heatmap）", hint: RUNTIME_HINT },
  datasource: { kind: "runtime", valueShape: "数据源标识", hint: RUNTIME_HINT },
  datafield: { kind: "runtime", valueShape: "数据字段名", hint: RUNTIME_HINT },
  deviceSelect: { kind: "runtime", valueShape: "单个设备标识", hint: RUNTIME_HINT },
  deviceMultiSelect: { kind: "runtime", valueShape: "设备标识数组（maxSelectable 可限数量）", hint: RUNTIME_HINT },
  tagMultiSelect: {
    kind: "runtime",
    valueShape: "标签名数组（选项由 dynamicOptions 从当前设备的 ProductTag 现取）",
    hint: RUNTIME_HINT,
  },
  dbTable: { kind: "runtime", valueShape: "库表名", hint: RUNTIME_HINT },
  dbColumn: { kind: "runtime", valueShape: "列名（columnFilter 可限 time/numeric）", hint: RUNTIME_HINT },
  dataSourceInfo: { kind: "runtime", valueShape: "数据源信息对象（由面板写入）", hint: RUNTIME_HINT },
  "global-datasource": { kind: "runtime", valueShape: "全局数据源引用（配合 datasource_* 动作）", hint: RUNTIME_HINT },
  action: { kind: "action", valueShape: "不是数据值：点击触发注册在 actionHandlers 的动作", hint: "别把它当可写属性。" },
  "button-action": { kind: "action", valueShape: "同上（按钮类组件的动作配置）", hint: "别当普通键写。" },
  keyValueMapping: { kind: "structured", valueShape: "键值对集合（面板双列编辑写入）", hint: STRUCTURED_HINT },
  "menu-items": { kind: "structured", valueShape: "菜单项数组（nested=true 时允许 children 子级）", hint: STRUCTURED_HINT },
  "pane-editor": { kind: "structured", valueShape: "面板项数组", hint: STRUCTURED_HINT },
  "tab-editor": { kind: "structured", valueShape: "标签页数组", hint: STRUCTURED_HINT },
  "list-editor": { kind: "structured", valueShape: "列表项数组", hint: STRUCTURED_HINT },
  "tree-editor": { kind: "structured", valueShape: "树节点数组（含层级）", hint: STRUCTURED_HINT },
  "cascader-options": { kind: "structured", valueShape: "级联选项树数组", hint: STRUCTURED_HINT },
  "map-editor": { kind: "structured", valueShape: "地图图层/点位集合", hint: STRUCTURED_HINT },
  "table-editor": { kind: "structured", valueShape: "表格行列集合（表头 + 行数组）", hint: STRUCTURED_HINT },
  "row-filters": { kind: "structured", valueShape: "行过滤条件数组", hint: STRUCTURED_HINT },
  "form-fields": { kind: "structured", valueShape: "表单字段描述数组", hint: STRUCTURED_HINT },
  "api-field-picker": { kind: "runtime", valueShape: "接口返回字段名", hint: RUNTIME_HINT },
  "api-columns-picker": { kind: "runtime", valueShape: "接口返回的列集合", hint: RUNTIME_HINT },
  "tree-api-columns-picker": { kind: "runtime", valueShape: "树形接口列集合", hint: RUNTIME_HINT },
  "chart-api-mapper": { kind: "runtime", valueShape: "接口→图表数据映射（形状由 mapShape 声明，缺省 name-value）", hint: RUNTIME_HINT },
  "calendar-day-editor": { kind: "structured", valueShape: "日历日配置", hint: STRUCTURED_HINT },
  "calendar-color-editor": { kind: "structured", valueShape: "日历配色配置", hint: STRUCTURED_HINT },
  "calendar-grid-editor": { kind: "structured", valueShape: "日历网格配置", hint: STRUCTURED_HINT },
  "calendar-basic-editor": { kind: "structured", valueShape: "日历基础配置", hint: STRUCTURED_HINT },
  "category-values": { kind: "structured", valueShape: "平行数组：categories / values（可含 colors 逐项配色，与类目等长）", hint: "仍是两个（或三个）平行数组，长度必须对齐。" },
  "series-values": { kind: "structured", valueShape: "多系列集合（系列名 + 各自数据 + 可选逐系列配色）", hint: STRUCTURED_HINT },
  "matrix-values": { kind: "structured", valueShape: "矩阵（行×列数值）", hint: STRUCTURED_HINT },
  "dataset-transform": { kind: "structured", valueShape: "数据加工步骤集合", hint: STRUCTURED_HINT },
};

export interface CatalogFieldBrief {
  key: string;
  label: string;
  type: string;
  kind: FieldKind;
}

export interface CatalogEntry {
  type: string;
  name: string;
  category: string;
  /** 注册表里真有的说明；没有就是 null（不编造） */
  description: string | null;
  defaultSize: { width: number; height: number } | null;
  keyCount: number;
  /** 可以安全直接写值的键（scalar） */
  scalarKeys: string[];
  /** 需要照抄同类实例的键（structured / json） */
  trickyKeys: string[];
  /** 不该凭空写值的键（runtime / action / identifier） */
  avoidKeys: string[];
  /** 是否自带数据源绑定能力（dataConfigMixin 注入） */
  dataBindable: boolean;
}

export function fieldTypeOf(f: ConfigField): { type: string; doc: FieldTypeDoc } {
  const type = typeof f?.type === "string" && f.type ? f.type : "text";
  return { type, doc: FIELD_TYPE_DOCS[type] ?? { kind: "structured", valueShape: "未在文档表中（新增字段类型），写前读同类实例", hint: STRUCTURED_HINT } };
}

/** 注册表定义 → 目录条目；`fields[]` 展开一层（group 的子键对 AI 判断有用）——
 * list-editor 的 itemFields 嵌套全量不在目录（保持轻量），由运行时 component_schema 递归提供。 */
export function buildCatalogEntry(def: ComponentDefinition): CatalogEntry {
  const scalarKeys: string[] = [];
  const trickyKeys: string[] = [];
  const avoidKeys: string[] = [];
  let keyCount = 0;

  const walk = (fields: ConfigField[] | undefined, depth: number) => {
    for (const f of fields ?? []) {
      if (!f || typeof f.key !== "string") continue;
      keyCount += 1;
      const { doc } = fieldTypeOf(f);
      if (doc.kind === "scalar") scalarKeys.push(f.key);
      else if (doc.kind === "structured" || doc.kind === "json") trickyKeys.push(f.key);
      else avoidKeys.push(f.key);
      if (depth < 1 && Array.isArray(f.fields) && f.fields.length > 0) walk(f.fields, depth + 1);
    }
  };
  walk(def.configSchema as ConfigField[] | undefined, 0);

  // defaultConfig 里可能有 schema 没声明的键（规则白名单同样收它们），目录里如实计入总数
  keyCount = Math.max(keyCount, Object.keys(def.defaultConfig ?? {}).length);

  const size = (def as { defaultSize?: { width?: number; height?: number } }).defaultSize;
  return {
    type: def.type,
    name: def.name ?? def.type,
    category: def.category ?? "uncategorized",
    description: typeof def.description === "string" && def.description.trim() ? def.description.trim() : null,
    defaultSize: size && typeof size.width === "number" && typeof size.height === "number" ? { width: size.width, height: size.height } : null,
    keyCount,
    scalarKeys: scalarKeys.slice(0, 24),
    trickyKeys: trickyKeys.slice(0, 16),
    avoidKeys: avoidKeys.slice(0, 16),
    dataBindable: Boolean((def as { dataConfigMixin?: boolean }).dataConfigMixin),
  };
}

export interface CatalogQuery {
  /** 在 type / name / category / description 上做小写子串匹配 */
  query?: string;
  category?: string;
  /** 只看"有标量键可写"的件（挑件时常用） */
  limit?: number;
  offset?: number;
}

export function filterCatalog(entries: CatalogEntry[], q: CatalogQuery) {
  const query = (q.query ?? "").trim().toLowerCase();
  const category = (q.category ?? "").trim().toLowerCase();
  let rows = entries;
  if (category) rows = rows.filter((e) => e.category.toLowerCase() === category || e.category.toLowerCase().includes(category));
  if (query) {
    rows = rows.filter((e) =>
      [e.type, e.name, e.category, e.description ?? ""].some((s) => String(s).toLowerCase().includes(query)),
    );
  }
  const total = rows.length;
  const limit = Math.max(1, Math.min(80, Number.isFinite(Number(q.limit)) ? Number(q.limit) : 40));
  const offset = Math.max(0, Number.isFinite(Number(q.offset)) ? Number(q.offset) : 0);
  return { total, limit, offset, items: rows.slice(offset, offset + limit) };
}

/** 分类聚合（AI 想先看"有哪些抽屉"再挑件时用） */
export function catalogCategories(entries: CatalogEntry[]) {
  const map = new Map<string, number>();
  for (const e of entries) map.set(e.category, (map.get(e.category) ?? 0) + 1);
  return Array.from(map.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}
