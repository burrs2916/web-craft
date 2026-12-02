/**
 * 视图 → 文件名 / 路由 / 站内链接的唯一派生源（S3）
 *
 * ## 为什么需要这个文件
 * 同一个视图"发布后叫什么"此前有三套互不一致的实现：
 *   1. `codegen/engine.ts` 的私有 `slugify()` —— 保留中文（`首页` → `首页.html`）；
 *   2. `codegen/scaffold/utils.ts` 的 `deriveViewInfo()` —— 非 ASCII 走 `page-N`；
 *   3. `editor/utils/menuItems.ts` 的私有 `slugify()` + `pageHref()` —— 跟 ① 同规则，
 *      被 navbar / 树族烘进 `data-href`。
 * 后果：`engine` 产物里存在 `首页.html`，而 scaffold 工程的路由是 `/page-2`，
 * 菜单里烘的却是 `首页.html` —— 中文页名的多页站在 scaffold 产物里必然断链。
 * 反推导入的站点天生多页 + 带导航（决策 3：同源多页 + 导航重建），因此这是前置项。
 *
 * ## 收敛策略（增量不破坏，与 S1 fitMode 同款）
 * - **视图没有 `path`**：各消费者继续拿到**自己原来那一套**结果（产物字节零变化）。
 *   两套 legacy 规则被集中到本文件里（`legacyStaticSlug` / `legacyScaffoldNames`），
 *   从"三处漂移"变成"一处并列"，将来要统一改名规则只需改这里；
 * - **视图有 `path`**：全部消费者归一到由 pathname 派生的同一个 ASCII slug，
 *   于是静态文件名、脚手架文件名、SPA 路由、菜单 `data-href` 四者互相对得上。
 * - 反推产物的 `view.path` 来自源站 URL，`view.name` 可以是中文标题（给人看的），
 *   文件名体系不再依赖给人看的那份。
 *
 * ## 铁律
 * 本文件是纯函数、零运行时依赖、不读写任何全局状态：产物链（codegen）与编辑区
 * 都必须调用同一份，禁止再出现第四份副本。
 */

import { isAscii, slugFromPathname, toKebabCase, toPascalCase } from "./slug";

/**
 * 参与文件名/路由/链接派生的最小视图形状。
 * 刻意不收整包 `SceneView`：codegen 侧（ctx.scene.views）与编辑区侧（页面下拉表）
 * 都能结构性满足它，避免共享层反向依赖编辑器类型。
 */
export interface ViewFileRef {
  id: string;
  /** 给人看的页面名（可中文） */
  name: string;
  /**
   * 站点内 URL 路径（S3 字段）。反推导入 = 源站 pathname；手工建站可不填。
   * 缺省（undefined / 空串 / 脏值）= 走该消费者原有的 legacy 命名规则。
   */
  path?: string;
}

/**
 * 净化 view.path：只在"确实像一个站内路径"时采纳，否则返回 null 让调用方走 legacy。
 *
 * 宁可少认一个 path，也不能让脏 path 产出一个指向不存在文件的链接：
 * 拒绝协议相对（`//host/...`）、外链（`scheme:`）、含 `..` 回溯、含反斜杠与控制字符。
 */
export function normalizeViewPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return null;
  if (trimmed.startsWith("//")) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null; // http: / mailto: 等外链
  // 去 query/hash 后取 path 部分
  const pathOnly = trimmed.split("?")[0].split("#")[0];
  if (!pathOnly) return null;
  const withSlash = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  if (withSlash.split("/").some((seg) => seg === "..")) return null;
  const collapsed = withSlash.replace(/\/{2,}/g, "/");
  // 裁尾斜杠（根路径除外），避免 /pricing/ 与 /pricing 产出两个名字
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
}

/** 有可用 path 时返回其 ASCII slug，否则 null（由调用方决定 legacy 分支） */
export function viewPathSlug(view: ViewFileRef, index: number): string | null {
  const path = normalizeViewPath(view.path);
  if (!path) return null;
  return slugFromPathname(path, index + 1);
}

/** legacy ①：engine / menuItems 那套（保留 CJK，产物已按此发布过，逐字节保持） */
export function legacyStaticSlug(name: string): string {
  return String(name ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "") || "page";
}

/** legacy ②：scaffold 那套（ASCII → Pascal/kebab；非 ASCII → Page{N}/page-{N}） */
export function legacyScaffoldNames(
  name: string,
  index: number,
): { componentName: string; fileName: string } {
  if (name && isAscii(name)) {
    return { componentName: toPascalCase(name), fileName: toKebabCase(name) };
  }
  const n = index + 1;
  return { componentName: `Page${n}`, fileName: `page-${n}` };
}

/**
 * 静态发布文件名（engine 直出/发布链 + 静态站产物内的页面文件名）。
 * 首页恒为 `index.html` —— 与既有产物一致，且 `view.path === "/"` 时语义自洽。
 */
export function viewHtmlFile(view: ViewFileRef, index: number): string {
  if (index === 0) return "index.html";
  const slug = viewPathSlug(view, index);
  return `${slug ?? legacyStaticSlug(view.name)}.html`;
}

/** 脚手架命名（组件名 + 文件名）：有 path 用 slug，否则原规则 */
export function viewScaffoldNames(
  view: ViewFileRef,
  index: number,
): { componentName: string; fileName: string } {
  const slug = viewPathSlug(view, index);
  if (slug) {
    // slug 恒非空（slugFromPathname 有 page-N 兜底），这里只防御手递空串
    return { componentName: toPascalCase(slug) || `Page${index + 1}`, fileName: slug };
  }
  return legacyScaffoldNames(view.name, index);
}

/** SPA 路由路径（vue-router / react-router / angular 路由） */
export function viewRoutePath(view: ViewFileRef, index: number): string {
  if (index === 0) return "/";
  const path = normalizeViewPath(view.path);
  if (path && path !== "/") return path;
  return `/${viewScaffoldNames(view, index).fileName}`;
}

/**
 * SPA hash 站内链接（React HashRouter / Vue createWebHashHistory / Angular useHash）。
 *
 * 回归背景（2026-11-26 云端跳转事故）：脚手架产物用 hash 路由，但 navbar 的
 * `<a href>` 被烘成 history 形态（`/zh/about`）—— 点击触发浏览器整页导航回
 * index.html，hash 仍是 `#/`，路由器永远渲染首页：编辑区/预览正常、云端
 * "地址在变、页面不动"。链接必须与路由器同形态：`#/` 或 `#/routePath`。
 */
export function viewRouteHash(view: ViewFileRef, index: number): string {
  const route = viewRoutePath(view, index);
  return route === "/" ? "#/" : `#${route}`;
}

/** SPA hash 站内链接（Svelte 手写 hash 路由：routes 键 = fileName） */
export function viewFileHash(view: ViewFileRef, index: number): string {
  return `#${viewScaffoldNames(view, index).fileName}`;
}

/**
 * 站内页面链接（`linkType: 'page'` 的 href）。
 *
 * 返回**与产物同目录布局一致的文件名**（`index.html` / `<slug>.html`）。
 * S3-B（2026-11-16 已解决）：脚手架 static-html 的子页布局已从 `pages/` 子目录
 * 收敛为根级平铺，页面文件路径同样消费 `viewHtmlFile` —— 链接端与文件端同一把尺，
 * 视图改名 / 改 path 后两端自动联动。此前 `pages/` 前缀漂移导致部署后点导航 404
 * （本地 preview.html 是 hash 切视图单页，掩盖了断链）。
 */
export function viewPageHref(targetId: string, pages: ViewFileRef[]): string {
  const idx = pages.findIndex((p) => p.id === targetId);
  if (idx < 0) return "#";
  return viewHtmlFile(pages[idx], idx);
}

/** viewId → 静态发布文件名映射（engine 的 __WC_NAV_MAP 用） */
export function viewFileMap(views: ViewFileRef[]): Record<string, string> {
  const map: Record<string, string> = {};
  views.forEach((v, i) => {
    map[v.id] = viewHtmlFile(v, i);
  });
  return map;
}
