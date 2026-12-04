/**
 * 描述列表：默认项、解析、归一与补齐。
 * 从 tableData.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../../core/i18n";
import { posInt } from './util';

export interface DescriptionItem {
  label: string;
  value: string;
  /**
   * 该条的值文字色（2026-10-06 新增，**可选**）。
   * 空串 = 跟随全局 `valueColor`（老行为）。
   * 命名沿用 table 的 `rowColor` 口径，便于用户跨组件形成一致预期。
   */
  color?: string;
  /**
   * 该条的标签文字色（可选）。空串 = 跟随全局 `labelColor`。
   * 与 `color` 分开而不是一个「整条色」，是因为标签/值本来就能分别配。
   */
  labelColor?: string;
  /**
   * 该条整行的背景色（可选）。空串 = 跟随全局（标签底色 / 斑马纹）。
   */
  bg?: string;
}

/** 未配置时的占位内容（两端同一份，勿在渲染器/codegen 里再写一份） */

export const DEFAULT_DESCRIPTION_ITEMS: DescriptionItem[] = [
  { label: i18n.t("editor:description.label_1"), value: i18n.t("editor:description.value_2") },
  { label: i18n.t("editor:description.label_3"), value: "v0.7.0" },
  { label: i18n.t("editor:description.label_4"), value: "React + Tauri" },
  { label: i18n.t("editor:description.label_5"), value: "MIT" },
];

/**
 * 静态配置文本 → 描述项。支持三种写法（与面板 help 一致）：
 *   - JSON 数组 `[{"label":"a","value":"b"}]`
 *   - 每行 `标签: 值`（中英文冒号皆可）
 *   - 每行仅标签
 * 无有效配置时返回空数组（由调用方决定是否落默认值）。
 */

export function parseDescriptionItems(input: unknown): DescriptionItem[] {
  if (Array.isArray(input)) {
    return normalizeDescriptionPayload(input, (i) => i18n.t(`editor:description.t_6`, { p0: i + 1 }));
  }
  if (typeof input !== "string") return [];

  const trimmed = input.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return normalizeDescriptionPayload(parsed, (i) => i18n.t(`editor:description.t_7`, { p0: i + 1 }));
    } catch {
      /* 落到按行解析 */
    }
  }

  const lines = trimmed.split("\n").filter((l) => l.trim());
  return lines.map((line) => {
    const half = line.indexOf(":");
    const full = line.indexOf("：");
    const idx = half > 0 ? half : full;
    if (idx > 0) {
      return { label: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() };
    }
    return { label: line.trim(), value: "" };
  });
}

/**
 * 接口/静态数据 → 描述项。
 *   - 数组 → 每项取 label|name|key + value|text
 *   - 对象 → 逐字段展开为 `字段名 / 值`（嵌套对象跳过）
 * `fallbackLabel` 让两端对"数组里缺 label 的项"使用同一命名规则。
 */

export function normalizeDescriptionPayload(
  data: unknown,
  fallbackLabel?: (index: number) => string,
): DescriptionItem[] {
  const fb = fallbackLabel ?? (() => "");
  if (Array.isArray(data)) {
    const out: DescriptionItem[] = [];
    data.forEach((item, i) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const label = rec.label ?? rec.name ?? rec.key ?? fb(i);
      const value = rec.value ?? rec.text ?? "";
      const row: DescriptionItem = { label: String(label ?? ""), value: String(value ?? "") };
      // 逐条配色（可选）：只认「非空字符串」，空值一律留 undefined → 渲染端回落全局色。
      // ⚠️ 口径要两端一致（编辑区 / 编译期 / 运行时 collect 都用同一套判断）。
      const color = rec.color;
      if (typeof color === "string" && color.trim()) row.color = color;
      const labelColor = rec.labelColor;
      if (typeof labelColor === "string" && labelColor.trim()) row.labelColor = labelColor;
      const bg = rec.bg;
      if (typeof bg === "string" && bg.trim()) row.bg = bg;
      if (row.label || row.value) out.push(row);
    });
    return out;
  }
  if (data && typeof data === "object") {
    return Object.entries(data as Record<string, unknown>)
      .filter(([k]) => k.trim() !== "")
      .filter(([, v]) => typeof v !== "object" || v === null)
      .map(([k, v]) => ({ label: k, value: String(v ?? "") }));
  }
  return [];
}

/**
 * 描述列表数据的最终取值口径。
 * 「接口模式且已拿到数据」优先；否则静态数据；再否则内容组 items；全空则落默认占位。
 */

export function resolveDescriptionItems(o: {
  config: Record<string, unknown>;
  fetched?: unknown;
}): DescriptionItem[] {
  const { config, fetched } = o;
  const isApi = String(config.dataMode ?? "static") === "api";

  if (isApi) {
    const fromApi = normalizeDescriptionPayload(fetched);
    if (fromApi.length > 0) return fromApi;
  } else if (config.staticData != null && config.staticData !== "") {
    let parsed: unknown = config.staticData;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        /* 非 JSON，按文本解析 */
      }
    }
    const fromStatic =
      typeof parsed === "string"
        ? parseDescriptionItems(parsed)
        : normalizeDescriptionPayload(parsed ?? undefined);
    if (fromStatic.length > 0) return fromStatic;
  }

  const fromItems = parseDescriptionItems(config.items);
  if (fromItems.length > 0) return fromItems;
  return isApi ? [] : DEFAULT_DESCRIPTION_ITEMS;
}

/**
 * 水平布局下把条目补齐到**列数的整数倍**（编辑区与发布端共用这一份）。
 *
 * 补的是「条数」而不是「格子数」：渲染时每条数据会展开成**两个格子**
 * （标签格 + 值格），所以 `N 条 × 2 格 = N 组 × 2 轨`，正好铺满
 * `repeat(N, 标签列 值列)` 这个网格。
 *
 * ⚠️ 踩过的坑（2026-10-06 修）：渲染层当时没做「每条拆两格」，而是用
 * `i % 2 === 0` 判断"这格是标签还是值"，可它遍历的却是**每条一个对象**的数组
 * —— 于是第 2 格显示的是**第 2 条数据的值**，标签被顶掉：
 *   `产品名称 | 文超 | "" | —`（正确应是 `产品名称 | WebCraft | 作者 | 文超`）。
 * 我一度以为「补到 columns × 2」能修好它，那也是错的 —— 真正的修法是
 * **渲染层每条出两格**（见 DescriptionsRenderer / descriptionsCodegen 的 `cellsFor`）。
 * 补齐倍数只影响末尾填充，不该拿它掩盖渲染错位。
 */
export function padDescriptionItems(items: DescriptionItem[], columns: number): DescriptionItem[] {
  const cols = posInt(columns, 1);
  const padded = [...items];
  while (padded.length % cols !== 0) padded.push({ label: "", value: "" });
  return padded;
}

/* ══════════════════════════════════════════════
 * 3. 树形控件（tree）
 * ══════════════════════════════════════════════ */
