import i18n from "../../core/i18n";
/**
 * 面包屑数据映射工具（零依赖纯函数）
 *
 * 编辑态渲染器（BreadcrumbRenderer）与发布态代码生成（codegen/components/breadcrumb.ts）
 * 共用同一套解析逻辑：从接口响应/静态数据解包出面包屑项数组，并对齐两端行为，
 * 保证"编辑器所见即发布所得"。
 */

export interface BreadcrumbItem {
  label: string;
  href: string;
  icon?: string;
  newTab?: boolean;
  /**
   * 链接类型（2026-11-19 视图收口）：与 cardLink.ts 四键契约同词汇；
   * "page" = 站内切视图（发布端 resolveCardLink 解析真实视图文件）；
   * 缺省/非法值归一 "url"，历史 config 行为逐字节一致。
   */
  linkType?: "page" | "url" | "anchor";
  /** 反推溯源：目标视图未生成时发布端回退源站 URL */
  sourceUrl?: string;
}

/**
 * 响应自定义字段映射：接口里的字段不一定叫 label/href/icon/newTab，
 * 用户可在属性栏指定真实字段名（支持点路径，如 nested.title）。
 */
export interface BreadcrumbMapping {
  labelField?: string;
  hrefField?: string;
  iconField?: string;
  newTabField?: string;
}

export const DEFAULT_CRUMB_ITEMS: BreadcrumbItem[] = [
  { label: i18n.t("editor:breadcrumbsData.label_1"), href: "", icon: "material:home" },
  { label: i18n.t("editor:breadcrumbsData.label_2"), href: "", icon: "material:folder" },
  { label: i18n.t("editor:breadcrumbsData.label_3"), href: "", icon: "material:article" },
];

/** 取对象字段，支持点路径 */
function pick(obj: Record<string, unknown>, path: string): unknown {
  if (!path) return undefined;
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc == null || typeof acc !== "object") return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

/** 单个原始项 -> 标准 BreadcrumbItem（应用字段映射，带默认别名兜底） */
function mapItem(item: unknown, mapping: BreadcrumbMapping, index: number): BreadcrumbItem {
  if (item == null || typeof item !== "object") {
    return { label: i18n.t(`editor:breadcrumbsData.t_4`, { p0: index + 1 }), href: "" };
  }
  const obj = item as Record<string, unknown>;
  const label =
    pick(obj, mapping.labelField ?? "") ?? obj.label ?? obj.text ?? obj.title ?? obj.name ?? i18n.t(`editor:breadcrumbsData.t_5`, { p0: index + 1 });
  const href = pick(obj, mapping.hrefField ?? "") ?? obj.href ?? obj.link ?? obj.url ?? obj.path ?? "";
  const icon = pick(obj, mapping.iconField ?? "") ?? obj.icon ?? obj.iconName ?? undefined;
  const newTab = mapping.newTabField ? pick(obj, mapping.newTabField) === true : obj.newTab === true;
  const linkTypeRaw = String(obj.linkType ?? "url");
  return {
    label: String(label),
    href: String(href),
    icon: icon != null ? String(icon) : undefined,
    newTab,
    linkType: (["page", "url", "anchor"] as readonly string[]).includes(linkTypeRaw)
      ? (linkTypeRaw as "page" | "url" | "anchor")
      : "url",
    sourceUrl: String(obj.sourceUrl ?? "").trim(),
  };
}

function parseArray(input: unknown[], mapping: BreadcrumbMapping): BreadcrumbItem[] {
  return input.map((item, i) => mapItem(item, mapping, i));
}

function parseJsonOrLines(input: string, mapping: BreadcrumbMapping): BreadcrumbItem[] {
  const trimmed = input.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parseArray(parsed, mapping);
    } catch {
      // fall through
    }
  }
  const lines = trimmed.split("\n").map((s) => s.trim()).filter(Boolean);
  if (lines.length > 0) return lines.map((label) => ({ label, href: "" }));
  return [];
}

/**
 * 从静态数据 / 接口响应中解包出面包屑项数组。
 * 支持：数组 / JSON 字符串 / 每行一个的面包屑文本 / 对象（内含常见数组键）。
 * 返回渲染与发布共用的标准项结构；无法解析时返回空数组（不含默认项，由调用方决定兜底）。
 */
export function parseBreadcrumbItems(input: unknown, mapping: BreadcrumbMapping = {}): BreadcrumbItem[] {
  if (input == null) return [];

  // 数组
  if (Array.isArray(input)) return parseArray(input, mapping);

  // 字符串：JSON 数组 或 每行一个
  if (typeof input === "string") return parseJsonOrLines(input, mapping);

  // 对象：尝试常见数组键（不再遍历任意键，避免取错字段）
  if (typeof input === "object") {
    const obj = input as Record<string, unknown>;
    for (const key of ["items", "list", "breadcrumbs", "crumbs", "data"]) {
      const v = obj[key];
      if (Array.isArray(v)) return parseArray(v, mapping);
    }
    // 纯对象单条（如 {label, href}）当作一条
    if (obj.label != null || obj.text != null || obj.title != null) {
      return [mapItem(obj, mapping, 0)];
    }
  }
  return [];
}