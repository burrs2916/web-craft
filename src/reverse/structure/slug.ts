/**
 * view slug —— URL 路径 → ASCII 页面名
 *
 * **实现已上收到 `src/shared/slug.ts`（单一事实源），本文件只 re-export。**
 *
 * 为什么移走：文件名派生曾有三支互不一致的副本（`codegen/engine.ts` 的 slugify
 * 保留中文 → `首页.html`；`codegen/scaffold/utils.ts` 的 page-N；
 * `editor/utils/menuItems.ts` 的私有 slugify），中文页名的多页站在 scaffold 产物里
 * 必然断链。S3 把规则收进 shared 层，由 `src/shared/viewFile.ts` 统一消费
 * （分层定案与 S2 `shared/themeVars.ts` 一致：**shared 拥有实现，reverse 侧委托**）。
 *
 * 保留本模块的意义：反推侧的导入路径与既有测试不动（`siteIr.ts` 的 SiteMapPage.viewSlug
 * 规则说明仍指向这里），且 rule 的 L4 出处记录在下面这份历史注释里。
 *
 * 规则（来自诊断文档 SiteMap 一节）：
 *   /pricing      → pricing
 *   /             → home（根路径 / 入口页）
 *   /blog/hello   → blog-hello
 *   纯非 ASCII 路径 → page-<N>（调用方给序号，避免中文名进文件名体系）
 */

export {
  dedupeSlug,
  isAscii,
  slugFromPathname,
  toKebabCase,
  toPascalCase,
} from "../../shared/slug";
