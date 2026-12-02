/**
 * URL / 文件名 slug —— ASCII 页面名的唯一词表（单一事实源）
 *
 * 为什么在 shared：文件名派生此前有三套副本（codegen/engine 的 slugify 保留中文、
 * codegen/scaffold 的 toKebabCase/page-N、editor/utils/menuItems 的私有 slugify），
 * 三者对同一个视图给出不同名字，站内页面链接因此断链。收敛的第一步是把
 * "路径 → ASCII slug" 这条规则本身做成一处事实源，供反推侧与建站产物侧共同消费。
 *
 * 分层定案（与 S2 `shared/themeVars.ts` 同款）：**shared 拥有实现，reverse 侧委托**。
 * `src/reverse/structure/slug.ts` 只 re-export 本文件，避免出现第二份规则。
 *
 * 规则（来自诊断文档 SiteMap 一节 L4）：
 *   /pricing      → pricing
 *   /             → home（根路径 / 入口页）
 *   /blog/hello   → blog-hello
 *   /产品/价格     → page-<N>（段内非 ASCII 字符剔除后为空则兜底）
 *   /a中文b       → ab（段内还有 ASCII 残留就保留残留）
 */

/** pathname → ASCII slug；不保证唯一（唯一化用 dedupeSlug） */
export function slugFromPathname(pathname: string, fallbackIndex = 1): string {
  // 防御：允许传入含 query/hash 的完整 path，先剥掉
  const clean = String(pathname ?? "").split("?")[0].split("#")[0];
  // %E4%BB%B7%E6%A0%BC 之类先解码再走 ASCII 过滤（脏编码原样返回，不让解码异常打断派生）
  const decoded = decodeURIComponentSafely(clean);
  const segments = decoded
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (segments.length === 0) return "home";

  const asciiSegments = segments
    .map((seg) =>
      seg
        .replace(/\.html?$/i, "") // 去 .html / .htm 后缀
        .toLowerCase()
        .replace(/[\s_]+/g, "-") // 空格/下划线 → 单横线（%20 已由上方解码还原为空格）
        .replace(/[^a-z0-9-]/g, "") // 段内全部非 ASCII 字符一律剔除（不只裁首尾）
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, ""), // 裁首尾横线
    )
    .filter((seg) => seg.length > 0);

  if (asciiSegments.length === 0) return `page-${fallbackIndex}`;
  return asciiSegments.join("-");
}

/** decodeURIComponent 的宽容包装：脏编码（孤立 %）不抛异常，原样返回 */
function decodeURIComponentSafely(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** slug 唯一化：撞名时追加 -2 / -3 …（taken 会被就地写入结果） */
export function dedupeSlug(slug: string, taken: Set<string>): string {
  let candidate = slug;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${slug}-${n}`;
    n += 1;
  }
  taken.add(candidate);
  return candidate;
}

/** 任意字符串 → PascalCase（"home page" → "HomePage"） */
export function toPascalCase(s: string): string {
  return s
    .split(/[\s\-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join("");
}

/** 任意字符串 → kebab-case（"Home Page" → "home-page"、"MyComponent" → "my-component"） */
export function toKebabCase(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase())
    .join("-");
}

/** 是否纯 ASCII（视图/图层名能否直接进文件名体系的判据） */
export function isAscii(s: string): boolean {
  return /^[\x00-\x7F]+$/.test(s);
}
