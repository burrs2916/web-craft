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
import i18n from "../core/i18n";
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

const RUNTIME_HINT = i18n.t("canvasops:registryCatalog.s_1");
const STRUCTURED_HINT = i18n.t("canvasops:registryCatalog.s_2");

/**
 * 49 项 = `types/editor.ts:326` 的 `ConfigField["type"]` 联合，逐项对齐（有一条一致性测试锁着）。
 * 分类依据来自源码注释与属性面板实现（`editor/panels/configEditors.tsx`、`chartTableEditors.tsx`）。
 */
export const FIELD_TYPE_DOCS: Record<string, FieldTypeDoc> = {
  number: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_3") },
  text: { kind: "scalar", valueShape: "string" },
  select: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_4") },
  color: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_5") },
  toggle: { kind: "scalar", valueShape: "boolean" },
  slider: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_6") },
  textarea: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_7") },
  date: { kind: "scalar", valueShape: i18n.t("canvasops:registryCatalog.valueShape_8") },
  json: { kind: "json", valueShape: i18n.t("canvasops:registryCatalog.valueShape_9"), hint: i18n.t("canvasops:registryCatalog.hint_10") },
  "json-data": { kind: "json", valueShape: i18n.t("canvasops:registryCatalog.valueShape_11"), hint: STRUCTURED_HINT },
  group: {
    kind: "structured",
    valueShape: i18n.t("canvasops:registryCatalog.valueShape_12"),
    hint: i18n.t("canvasops:registryCatalog.hint_13"),
  },
  file: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_14"), hint: RUNTIME_HINT },
  "icon-picker": { kind: "identifier", valueShape: i18n.t("canvasops:registryCatalog.valueShape_15"), hint: i18n.t("canvasops:registryCatalog.hint_16") },
  "metric-icon-picker": { kind: "identifier", valueShape: i18n.t("canvasops:registryCatalog.valueShape_17"), hint: i18n.t("canvasops:registryCatalog.hint_18") },
  mapLibrary: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_19"), hint: RUNTIME_HINT },
  datasource: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_20"), hint: RUNTIME_HINT },
  datafield: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_21"), hint: RUNTIME_HINT },
  deviceSelect: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_22"), hint: RUNTIME_HINT },
  deviceMultiSelect: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_23"), hint: RUNTIME_HINT },
  tagMultiSelect: {
    kind: "runtime",
    valueShape: i18n.t("canvasops:registryCatalog.valueShape_24"),
    hint: RUNTIME_HINT,
  },
  dbTable: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_25"), hint: RUNTIME_HINT },
  dbColumn: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_26"), hint: RUNTIME_HINT },
  dataSourceInfo: { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_27"), hint: RUNTIME_HINT },
  "global-datasource": { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_28"), hint: RUNTIME_HINT },
  action: { kind: "action", valueShape: i18n.t("canvasops:registryCatalog.valueShape_29"), hint: i18n.t("canvasops:registryCatalog.hint_30") },
  "button-action": { kind: "action", valueShape: i18n.t("canvasops:registryCatalog.valueShape_31"), hint: i18n.t("canvasops:registryCatalog.hint_32") },
  keyValueMapping: { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_33"), hint: STRUCTURED_HINT },
  "menu-items": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_34"), hint: STRUCTURED_HINT },
  "pane-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_35"), hint: STRUCTURED_HINT },
  "tab-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_36"), hint: STRUCTURED_HINT },
  "list-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_37"), hint: STRUCTURED_HINT },
  "tree-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_38"), hint: STRUCTURED_HINT },
  "cascader-options": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_39"), hint: STRUCTURED_HINT },
  "map-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_40"), hint: STRUCTURED_HINT },
  "table-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_41"), hint: STRUCTURED_HINT },
  "row-filters": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_42"), hint: STRUCTURED_HINT },
  "form-fields": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_43"), hint: STRUCTURED_HINT },
  "api-field-picker": { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_44"), hint: RUNTIME_HINT },
  "api-columns-picker": { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_45"), hint: RUNTIME_HINT },
  "tree-api-columns-picker": { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_46"), hint: RUNTIME_HINT },
  "chart-api-mapper": { kind: "runtime", valueShape: i18n.t("canvasops:registryCatalog.valueShape_47"), hint: RUNTIME_HINT },
  "calendar-day-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_48"), hint: STRUCTURED_HINT },
  "calendar-color-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_49"), hint: STRUCTURED_HINT },
  "calendar-grid-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_50"), hint: STRUCTURED_HINT },
  "calendar-basic-editor": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_51"), hint: STRUCTURED_HINT },
  "category-values": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_52"), hint: i18n.t("canvasops:registryCatalog.hint_53") },
  "series-values": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_54"), hint: STRUCTURED_HINT },
  "matrix-values": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_55"), hint: STRUCTURED_HINT },
  "dataset-transform": { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_56"), hint: STRUCTURED_HINT },
};

export interface CatalogFieldBrief {
  key: string;
  label: string;
  type: string;
  kind: FieldKind;
}

export interface CatalogEntry {
  type: string;
  /**
   * 类型固定编号（注册顺序分配、终身不变，纯数字 1、2、3 …）。
   * 用户在面板卡片看到 01/02 后向 AI 报"02 号组件"，AI 用本字段反查 type 定位。
   * 缺省（fake ctx / 旧宿主）= 不知道，不猜。
   */
  typeNo?: number | null;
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
  return { type, doc: FIELD_TYPE_DOCS[type] ?? { kind: "structured", valueShape: i18n.t("canvasops:registryCatalog.valueShape_57"), hint: STRUCTURED_HINT } };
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
    typeNo: typeof def.typeNo === "number" ? def.typeNo : null,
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
