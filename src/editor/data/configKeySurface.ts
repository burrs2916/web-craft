/**
 * 组件「面板字段 → 实际占用 config 键」的展开表（2026-11-10 · 全量打通 · 层 1）。
 *
 * ## 为什么需要它
 *
 * `canvasops` 的 config 白名单原先只看 `defaultConfig ∪ configSchema[].key`。
 * 但面板上有三类字段**不满足**这个假设：
 *
 * ① **复合字段**：category-values / series-values / matrix-values 一个面板字段占**多个**
 *    config 键（配对键藏在 `pairKeys` / `seriesKeys` / `matrixKeys` 里，
 *    不在 `configSchema[].key`，也不一定在 `defaultConfig`）。
 *    例：柱状图 `seriesKeys.colors` → `config.seriesColors`，
 *    `defaultConfig` 里只有 categories/values/seriesName ⇒ 写 `seriesColors` 会被
 *    `gateConfig` 以 `key-not-in-schema` 丢弃 —— 面板能写，Agent 写不进。
 *
 * ② **图表接口映射**：chart-api-mapper 面板**绕过 field.key 直接写**
 *    `chartMapShape` 与 `chartMap<Role>` 族键（ChartApiMapper 用
 *    `roleConfigKey(role.key)` 现算键名）。这些键在全仓注册表里**没有任何声明** ——
 *    不是漏登记，是它们本来就由形状表推导出来。
 *
 * ③ **面板硬编码键**：avatarField / tableData / rowFilters / activeKey / activePaneId /
 *    activeTabId / cellOverrides / marks … 多数已在 `defaultConfig` 里（自动覆盖），
 *    但也有例外（如某些表格件的 `columns` 只在 configSchema 里）。
 *
 * 反方向也要管：**面板字段名 ≠ config 键**。
 * `multiSeries` / `pieData` / `funnelData` 这类复合数据编辑器的字段名只是面板入口身份，
 * 面板写的是它的配对键（`categories/values/seriesName/seriesColors`）——
 * 字段名本身既没人写也没人读，放行它 = 又一个假控件（Agent 写成功、画面不动）。
 * 所以虚拟键从可写键表里剔除，并在回包里点名（`virtual`）。
 *
 * ## 口径纪律
 *
 * 本模块**不复制任何常量** —— 复合键来自字段自身的声明，图表映射键来自
 * `chartMappingShapes.ts` 的形状表（零 import 的纯数据模块）。
 * 目的是让闸门与面板用**同一把尺**：面板能写出来的键，Agent 也必须能写；
 * 反之面板写不出来的键，Agent 也不该被诱导去写（避免假控件）。
 *
 * 位置放 `src/editor/data/`：字段定义的事实源在编辑器侧，canvasops 反向 import
 * （与 `editor/data/layoutModel` 同样的既有做法）。
 */

import type { ConfigField } from "../../types/editor";
import {
  CHART_MAP_SHAPES,
  CHART_SHAPE_OF_TYPE,
  roleConfigKey,
  shapeDef,
  type ChartMapShape,
} from "../chart/chartMappingShapes";

export interface ConfigKeySurface {
  /** 全部可写键（去重、稳定序） */
  keys: string[];
  /** 复合字段展开出的配对键（不在 defaultConfig 也不在 configSchema[].key 里） */
  expanded: string[];
  /** 面板绕过 field.key 直接写的硬编码键（chartMap* 族） */
  hardcoded: string[];
  /**
   * **虚拟字段键**：面板字段名只是编辑器的入口身份，它自己**不是** config 键 ——
   * 面板写的是配对键（如 `multiSeries` 写的是 `categories/values/seriesName/seriesColors`）。
   * 这些键不在 `keys` 里：写进去没有任何消费点（假控件）。
   */
  virtual: string[];
}

/**
 * 「多键数据编辑器」字段类型 —— 面板一个字段占多个 config 键。
 *
 * 这三种是**唯一**已知的面板字段名与 config 键不同名的字段类型；
 * 其余结构化编辑器（menu-items / table-editor / tree-editor …）都是把结构整体写进字段自己的键。
 */
const COMPOSITE_FIELD_TYPES = new Set(["category-values", "series-values", "matrix-values"]);

/**
 * 一个复合字段实际占用的 config 键。
 *
 * ⚠️ 只收**写目标**键，不收「形态描述」与「读来源」：
 * - `matrixKeys.shape` 是形状名（rows/grid/points/dataset），不是键；
 * - `matrixKeys.columnsFrom` 指向「从哪个同级 config 键取列名」（只读来源），不是写目标。
 */
export function compositeConfigKeysOf(field: ConfigField): string[] {
  const out: string[] = [];
  const pk = field.pairKeys;
  if (pk) {
    out.push(pk.labels, pk.values);
    if (pk.colors) out.push(pk.colors);
  }
  const sk = field.seriesKeys;
  if (sk) {
    out.push(sk.categories, sk.values, sk.names);
    if (sk.colors) out.push(sk.colors);
  }
  const mk = field.matrixKeys;
  if (mk) {
    for (const k of [mk.labels, mk.values, mk.names, mk.cols, mk.rowLabels, mk.cells]) {
      if (typeof k === "string" && k) out.push(k);
    }
  }
  return out;
}

/**
 * 图表接口映射面板会写的键。
 *
 * 形状**随组件类型走**：面板字段声明 `mapShape`（`ChartApiMapper` 面板自己也是这么读的），
 * 注册表侧由 `CHART_SHAPE_OF_TYPE` 认定同一个形状 ——
 * 契约锁 `chart-api-mapper-mount.test.ts` 保证两者**逐类型一致**，且一个类型只对应一个形状。
 *
 * 因此只放行**本类型自己那个形状**的角色键。放行全表并集是错的：
 * 那会让 Agent 往柱状图上写 `chartMapOpen`（K 线四价）这种
 * **面板根本问不出来、渲染端也不认**的键 —— 又造一个假控件。
 *
 * 面板实际写出的键只有两类：
 * - `chartMapShape`（结构型形状才落；name-value 形状不落，因为缺省就是它）
 * - `chartMap<Role>`（角色路径；键名 = `chartMap` + 角色名首字母大写）
 */
export function chartMapConfigKeysOf(type: string, fields: ConfigField[] | undefined): string[] {
  const mapper = (fields ?? []).find((f) => f?.type === "chart-api-mapper");
  if (!mapper) return [];

  const declared = typeof mapper.mapShape === "string" ? mapper.mapShape : undefined;
  const shape: ChartMapShape | undefined =
    declared && CHART_MAP_SHAPES[declared as ChartMapShape]
      ? (declared as ChartMapShape)
      : CHART_SHAPE_OF_TYPE[type];
  if (!shape) return [];

  const out = ["chartMapShape"];
  for (const role of shapeDef(shape).roles) out.push(roleConfigKey(role.key));
  return out;
}

/**
 * 该面板字段**实际写进 config 的键**。
 *
 * 普通字段 = 字段名自己；复合字段 = 它的配对键（字段名只是入口身份）。
 */
export function fieldWritesOf(field: ConfigField): string[] {
  const composite = compositeConfigKeysOf(field);
  return composite.length > 0 ? composite : [field.key];
}

/**
 * 该字段名是不是**虚拟键**（面板从不写它、也没有消费点读它）。
 *
 * 判定要同时满足四条，宁可漏判不可错判（错判 = 把真键踢出白名单，Agent 写不进去）：
 *  ① 字段类型是多键数据编辑器；
 *  ② 它声明了配对键（否则无从判断它写哪儿）；
 *  ③ 字段名本身不在配对目标里；
 *  ④ 字段名不在 defaultConfig 里（defaultConfig 有它 = 它是真键）。
 */
export function isVirtualFieldKey(field: ConfigField, defaultConfig?: Record<string, unknown>): boolean {
  if (!field || typeof field.key !== "string" || !field.key) return false;
  if (!COMPOSITE_FIELD_TYPES.has(String(field.type))) return false;
  const targets = compositeConfigKeysOf(field);
  if (targets.length === 0) return false;
  if (targets.includes(field.key)) return false;
  if (defaultConfig && Object.prototype.hasOwnProperty.call(defaultConfig, field.key)) return false;
  return true;
}

/**
 * 组件类型实际可写的 config 键全集。
 *
 * @param type 组件类型（用于推导图表映射键）
 * @param fields 该组件的 configSchema 原文
 * @param defaultConfig 该组件的默认配置（其键一律可写）
 */
export function configKeySurfaceOf(
  type: string,
  fields: ConfigField[] | undefined,
  defaultConfig?: Record<string, unknown>,
): ConfigKeySurface {
  const keys = new Set<string>();
  const expanded: string[] = [];
  const hardcoded: string[] = [];
  const virtual: string[] = [];

  for (const k of Object.keys(defaultConfig ?? {})) keys.add(k);

  for (const f of fields ?? []) {
    if (!f || typeof f.key !== "string" || !f.key) continue;
    // 虚拟字段键不进白名单 —— 面板不写它、渲染器也不读它，放行就是造一个假控件
    if (isVirtualFieldKey(f, defaultConfig)) {
      virtual.push(f.key);
    } else {
      keys.add(f.key);
    }
    for (const ck of compositeConfigKeysOf(f)) {
      if (!ck) continue;
      if (!keys.has(ck)) expanded.push(ck);
      keys.add(ck);
    }
  }

  for (const hk of chartMapConfigKeysOf(type, fields)) {
    if (!keys.has(hk)) hardcoded.push(hk);
    keys.add(hk);
  }

  return { keys: Array.from(keys), expanded, hardcoded, virtual };
}
