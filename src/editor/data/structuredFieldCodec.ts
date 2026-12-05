/**
 * 结构化字段的**编解码登记表**（2026-11-10 · 全量打通 · 层 2）
 *
 * ## 为什么要有这张表
 *
 * 路径写入（`canvasops/fieldPath.ts`）只管「怎么走到那一格」，不管「这一格整体怎么存」。
 * 后者是**逐字段类型**的事：菜单项存 JSON 字符串（还兼容老的纯文本行格式），
 * 树数据存 JSON 字符串 / 真数组 / 单根对象三种形态（由字段的 treeConfig 决定），
 * 表格数据又是另一种。抄一份必然漂移 —— 所以这里**逐类型复用面板/渲染器已有的解析器**，
 * 保证「Agent 改出来的形态 == 面板改出来的形态」。
 *
 * ## 纪律
 *
 * ① **只登记能确定往返的形态**。拿不准的（老格式、厂商私有形态）不登记 ——
 *    那时 `component_field_set` 会明确报错，让 Agent 改用 `component_config_set` 整键覆盖，
 *    而不是写出一个「看起来成功、实际没人读」的值。
 * ② **写入前先能读**：读不出来（老格式 / 非法 JSON）就报错，**不覆盖原值**。
 * ③ 编解码器不碰 config，只在「结构 ⇄ 存储值」之间转换。
 */

import i18n from "../../core/i18n";
import { parseMenuItems, serializeMenuItems, type MenuItem } from "../utils/menuItems";

/**
 * 字段的**最小结构视图**（执行器只带这几个字段，不带整个 ConfigField）。
 *
 * 为什么不用 ConfigField：执行器层刻意不 import 编辑器类型（避免耦合），
 * 所以这里定义一份结构兼容的最小形状 —— `types/editor.ts` 的 ConfigField
 * 天然满足它（treeConfig 的那几个布尔/字符串字段都在）。
 */
export interface StructuredFieldLike {
  key: string;
  type?: string;
  treeConfig?: {
    labelKey?: string;
    childrenKey?: string;
    emitParsed?: boolean;
    singleRoot?: boolean;
  };
}

export interface StructuredFieldCodec {
  /** 面板字段类型 */
  type: string;
  /** 该 codec 是否处理这个字段 */
  supports(field: StructuredFieldLike): boolean;
  /**
   * 存储值 → 结构（数组 / 对象）。
   * 返回 undefined = 这个存储形态读不出来（调用方据此报错，**不改原值**）。
   */
  parse(raw: unknown, field: StructuredFieldLike): unknown | undefined;
  /**
   * 结构 → 存储值（与面板写回的形态一致）。
   * `raw` = 改之前的存储值，用来保持「原形态」（串还是数组）。
   */
  serialize(structure: unknown, field: StructuredFieldLike, raw: unknown): unknown;
}

/** 菜单项（导航栏 / 侧边栏）：面板同一把尺 —— parseMenuItems / serializeMenuItems */
const MENU_ITEMS_CODEC: StructuredFieldCodec = {
  type: "menu-items",
  supports: (field) => field?.type === "menu-items",
  parse: (raw) => {
    // parseMenuItems 兼容三种输入：JSON 串 / 纯文本行 / 已是数组。
    // 纯文本行会被规范化成 JSON —— 与面板 MenuItemsEditor 同一口径。
    const items = parseMenuItems(raw);
    return items as MenuItem[];
  },
  serialize: (structure) => serializeMenuItems(structure as MenuItem[]),
};

/**
 * 树数据：面板 TreeListEditor 的三种写回形态。
 *
 * 形态由字段的 `treeConfig` 决定（缺省 = 写回 JSON 字符串）：
 *  - `emitParsed: true` → 写回**真数组**（矩形树图 / 旭日图：渲染层把 config.data 当数组用）
 *  - `singleRoot: true` → 写回**单个根对象**（树图 echart-tree）
 *  - 缺省 → 写回 **JSON 字符串**
 *
 * ⚠️ singleRoot 的「原值是串就写数组」这条老规则照抄面板（TreeListEditor 的 emit），
 * 不能自作主张改口径。
 */
const TREE_EDITOR_CODEC: StructuredFieldCodec = {
  type: "tree-editor",
  supports: (field) => field?.type === "tree-editor",
  parse: (raw, field) => {
    const cfg = field.treeConfig ?? {};
    let value: unknown = raw;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return [];
      try {
        value = JSON.parse(trimmed);
      } catch {
        return undefined; // 非法 JSON：读不出来 ⇒ 报错，不覆盖
      }
    }
    if (Array.isArray(value)) return value;
    if (cfg.singleRoot && value && typeof value === "object") return [value];
    return undefined;
  },
  serialize: (structure, field, raw) => {
    const cfg = field.treeConfig ?? {};
    const next = Array.isArray(structure) ? structure : [];
    if (cfg.singleRoot) {
      const wasArray = typeof raw === "string" ? true : Array.isArray(raw);
      return wasArray ? next : next[0] ?? {};
    }
    return cfg.emitParsed ? next : JSON.stringify(next);
  },
};

/**
 * 通用 JSON 结构：只在**原值本来就是数组/对象**时启用。
 *
 * 为什么不也支持「原值是 JSON 字符串」：那样就得替每种字段类型决定序列化风格
 * （缩进？紧凑？），一旦与面板不一致就是「Agent 写的和用户写的长得不一样」，
 * 而这种差异极难排查。宁可不支持，让 Agent 改用整键覆盖。
 */
const JSON_STRUCTURE_CODEC: StructuredFieldCodec = {
  type: "json-structure",
  supports: (field) => {
    // 已经有专用 codec 的类型不走通用路径
    if (field?.type === "menu-items" || field?.type === "tree-editor") return false;
    return typeof field?.type === "string";
  },
  parse: (raw) => {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object") return raw;
    return undefined;
  },
  serialize: (structure, _field, raw) => {
    // 保持原形态：原值是数组/对象 ⇒ 直接写回结构；原值是别的（本 codec 不会命中）
    void raw;
    return structure;
  },
};

const CODECS: StructuredFieldCodec[] = [MENU_ITEMS_CODEC, TREE_EDITOR_CODEC, JSON_STRUCTURE_CODEC];

/** 该面板字段有没有可用的结构化编解码器 */
export function codecFor(field: StructuredFieldLike | undefined): StructuredFieldCodec | undefined {
  if (!field) return undefined;
  return CODECS.find((c) => c.supports(field));
}

/**
 * 字段结构化写入是否**可能**成功（读侧能否解析）。
 *
 * 读不出来 ⇒ 调用方报错并**保持原值不变**。
 */
export function parseStructuredField(
  field: StructuredFieldLike | undefined,
  raw: unknown,
): { ok: true; codec: StructuredFieldCodec; structure: unknown } | { ok: false; error: string } {
  const codec = codecFor(field);
  if (!codec || !field) {
    return { ok: false, error: i18n.t(`editor:structuredFieldCodec.t_2`, { p0: String(field?.type ?? i18n.t("editor:structuredFieldCodec.s_1")) }) };
  }
  const structure = codec.parse(raw, field);
  if (structure === undefined) {
    return {
      ok: false,
      error:
        i18n.t(`editor:structuredFieldCodec.t_3`, { p0: field.key, p1: codec.type }) +
        i18n.t(`editor:structuredFieldCodec.t_4`),
    };
  }
  return { ok: true, codec, structure };
}

/** 结构 → 存储值 */
export function serializeStructuredField(
  codec: StructuredFieldCodec,
  field: StructuredFieldLike,
  structure: unknown,
  raw: unknown,
): unknown {
  return codec.serialize(structure, field, raw);
}
