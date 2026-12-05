import i18n from "../../core/i18n";
import type { ComponentCategory } from "../../types/component";

/** 内置"基础组件"分类 — 纯前端注入 */
const BASIC_CATEGORY: ComponentCategory = {
  id: "ccat_basic",
  name: i18n.t("store:builtinCategories.name_1"),
  icon: "text_fields",
  color: "#90CAF9",
  sortOrder: 10,
  description: i18n.t("store:builtinCategories.description_2"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"布局组件"分类 — 纯前端注入 */
const LAYOUT_CATEGORY: ComponentCategory = {
  id: "ccat_layout",
  name: i18n.t("store:builtinCategories.name_3"),
  icon: "view_quilt",
  color: "#A5D6A7",
  sortOrder: 15,
  description: i18n.t("store:builtinCategories.description_4"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"表单组件"分类 — 纯前端注入 */
const FORM_CATEGORY: ComponentCategory = {
  id: "ccat_form",
  name: i18n.t("store:builtinCategories.name_5"),
  icon: "input",
  color: "#CE93D8",
  sortOrder: 20,
  description: i18n.t("store:builtinCategories.description_6"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"认证组件"分类 — 纯前端注入 */
const AUTH_CATEGORY: ComponentCategory = {
  id: "ccat_auth",
  name: i18n.t("store:builtinCategories.name_7"),
  icon: "lock",
  color: "#FF7043",
  sortOrder: 25,
  description: i18n.t("store:builtinCategories.description_8"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"媒体组件"分类 — 纯前端注入 */
const MEDIA_CATEGORY: ComponentCategory = {
  id: "ccat_media",
  name: i18n.t("store:builtinCategories.name_9"),
  icon: "movie",
  color: "#FFD54F",
  sortOrder: 30,
  description: i18n.t("store:builtinCategories.description_10"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"外部嵌入"分类 — 纯前端注入 */
const EMBED_CATEGORY: ComponentCategory = {
  id: "ccat_embed",
  name: i18n.t("store:builtinCategories.name_11"),
  icon: "web",
  color: "#81D4FA",
  sortOrder: 35,
  description: i18n.t("store:builtinCategories.description_12"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"图表组件"分类 — 纯前端注入 */
const CHART_CATEGORY: ComponentCategory = {
  id: "ccat_chart",
  name: i18n.t("store:builtinCategories.name_13"),
  icon: "bar_chart",
  color: "#FFAB91",
  sortOrder: 40,
  description: i18n.t("store:builtinCategories.description_14"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"形状组件"分类 — 纯前端注入 */
const SHAPE_CATEGORY: ComponentCategory = {
  id: "ccat_shape",
  name: i18n.t("store:builtinCategories.name_15"),
  icon: "category",
  color: "#80DEEA",
  sortOrder: 50,
  description: i18n.t("store:builtinCategories.description_16"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"表格组件"分类 — 纯前端注入 */
const TABLE_CATEGORY: ComponentCategory = {
  id: "ccat_table",
  name: i18n.t("store:builtinCategories.name_17"),
  icon: "table_chart",
  color: "#AED581",
  sortOrder: 35,
  description: i18n.t("store:builtinCategories.description_18"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"树形组件"分类 — 纯前端注入（树是一大类，独立于表格） */
const TREE_CATEGORY: ComponentCategory = {
  id: "ccat_tree",
  name: i18n.t("store:builtinCategories.name_19"),
  icon: "account_tree",
  color: "#4DB6AC",
  sortOrder: 36,
  description: i18n.t("store:builtinCategories.description_20"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"装饰组件"分类 — 纯前端注入 */
const DECORATION_CATEGORY: ComponentCategory = {
  id: "ccat_decoration",
  name: i18n.t("store:builtinCategories.name_21"),
  icon: "auto_awesome",
  color: "#B39DDB",
  sortOrder: 45,
  description: i18n.t("store:builtinCategories.description_22"),
  createdAt: 0,
  updatedAt: 0,
};

/** 内置"图标组件"分类 — 纯前端注入 */
const ICON_CATEGORY: ComponentCategory = {
  id: "ccat_icon",
  name: i18n.t("store:builtinCategories.name_23"),
  icon: "star",
  color: "#F48FB1",
  sortOrder: 47,
  description: i18n.t("store:builtinCategories.description_24"),
  createdAt: 0,
  updatedAt: 0,
};

function ensureCategory(categories: ComponentCategory[], cat: ComponentCategory) {
  if (categories.some((c) => c.id === cat.id)) return;
  categories.push({ ...cat });
}

/** 注入全部内置分类（网站编辑器） */
export function ensureBuiltinCategories(categories: ComponentCategory[]) {
  ensureCategory(categories, BASIC_CATEGORY);
  ensureCategory(categories, LAYOUT_CATEGORY);
  ensureCategory(categories, FORM_CATEGORY);
  ensureCategory(categories, AUTH_CATEGORY);
  ensureCategory(categories, MEDIA_CATEGORY);
  ensureCategory(categories, EMBED_CATEGORY);
  ensureCategory(categories, TABLE_CATEGORY);
  ensureCategory(categories, TREE_CATEGORY);
  ensureCategory(categories, CHART_CATEGORY);
  ensureCategory(categories, ICON_CATEGORY);
  ensureCategory(categories, DECORATION_CATEGORY);
  ensureCategory(categories, SHAPE_CATEGORY);
}