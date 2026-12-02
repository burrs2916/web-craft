/**
 * 脚手架工具函数 — 视图名转换、画布配置提取
 */

import type { SceneDSL, SceneView } from "../../types/scene";
import type { CanvasConfig } from "../../types/canvasConfig";
import type { CanvasBackground, SceneComponent } from "../../types/editor";
import { canvasBackgroundToStyle } from "../layout";
import { isAscii, toKebabCase, toPascalCase } from "../../shared/slug";
import { viewFileHash, viewRouteHash, viewRoutePath, viewScaffoldNames } from "../../shared/viewFile";
import type { ViewScaffold, ScaffoldContext, LayerScaffold } from "./types";
import { generateViewBody, type PageLinkFor } from "./components";
import { generateEventsScript } from "./events";
import { generateDataScript } from "./data";
import { generateScaffoldResponsiveCSS } from "./responsive";

/**
 * SPA 导航映射注入（scaffold 根 index.html 专用）。
 *
 * 背景（2026-11-26 云端跳转事故）：事件系统的 switchView / navigateToScene /
 * openDialog 运行时查 `window.__WC_NAV_MAP` 后 `window.location.href = 目标`。
 * engine.ts 静态多页产物（CDN 预览）会在 <head> 注入「文件名版」NAV_MAP，有效；
 * 但 React/Vue/Angular/Svelte 脚手架是 **SPA 单页**（产物只有 index.html），
 * 之前从不注入 NAV_MAP → 运行时查表落空 → **静默降级，点了没反应**。
 *
 * SPA 的正确目标形态是 hash 路由路径（`#/about`），不是文件名 ——
 * `location.href = "#/about"` 只改 hash，HashRouter / useHash 接管渲染目标视图。
 * `hashFor` 由各模板提供（React/Vue/Angular 用 routePath，Svelte 用 fileName hash）。
 */
export function buildSpaNavMapScript(scene: SceneDSL, views: ViewScaffold[], hashFor: (v: ViewScaffold) => string): string {
  const map = {
    views: Object.fromEntries(views.map((v) => [v.id, hashFor(v)])),
    scenes: { [scene.id]: "#/" },
    current: views[0]?.id ?? "",
  };
  return `<script>window.__WC_NAV_MAP=${JSON.stringify(map)};</script>`;
}

/**
 * SPA 站内链接生成器（href 重写用，与 NAV_MAP hashFor 同一把尺）：
 * - routeHashLinkFor：React/Vue/Angular —— `#/routePath`（首页 `#/`）
 * - fileHashLinkFor：Svelte —— `#/fileName`（routes 键是 fileName）
 * NAV_MAP 与 navbar href 必须同形态，否则查表跳转与链接点击行为分叉。
 */
export const routeHashLinkFor: PageLinkFor = (v, i) => viewRouteHash(v, i);
export const fileHashLinkFor: PageLinkFor = (v, i) => viewFileHash(v, i);

/**
 * 将 CanvasBackground 对象或字符串统一转为 CSS background 值（不含属性名）
 *
 * 返回纯值如 "#ffffff"、"linear-gradient(to bottom, #a, #b)"，
 * 生成器中用 `background: ${value};` 拼接。
 */
function backgroundToCSS(bg: CanvasBackground | string | undefined): string {
  if (!bg) return "#1a1a2e";
  if (typeof bg === "string") return bg;
  // canvasBackgroundToStyle 返回 "background: xxx" 或 "background-color: xxx"
  // 提取纯值部分，使生成器可以写 "background: ${value}"
  const css = canvasBackgroundToStyle(bg).css || "#1a1a2e";
  // 去掉 "background:" 或 "background-color:" 前缀
  const match = css.match(/^background(?:-color)?:\s*(.+)$/);
  if (match) return match[1];
  // 多属性情况（image），提取第一个 background 属性的值
  const firstPart = css.split(";")[0].trim();
  const multiMatch = firstPart.match(/^background(?:-\w+)?:\s*(.+)$/);
  if (multiMatch) return multiMatch[1];
  return css;
}

/**
 * 从视图名派生组件名、文件名与路由路径（S3：命名与路由走 `shared/viewFile` 单源）
 * - 视图带 `path`（反推导入的站内路径）→ 文件名/路由/静态产物文件名同一 ASCII slug；
 * - 视图无 `path` → 沿用既有规则：ASCII 名走 Pascal/kebab，中文名走 Page{N}/page-{N}，
 *   产物字节零变化。
 */
export function deriveViewInfo(view: SceneView, index: number, scene: SceneDSL): ViewScaffold {
  const canvasConfig = view.canvasConfig ?? scene.canvasConfig;
  const width = canvasConfig?.width ?? 1920;
  const height = canvasConfig?.height ?? 1080;
  const background = backgroundToCSS(canvasConfig?.background);
  const fontFamily = canvasConfig?.fontFamily ?? "system-ui, sans-serif";

  const { componentName, fileName } = viewScaffoldNames(view, index);
  return {
    id: view.id,
    name: view.name,
    // S3-B 参数化：原样透传 view.path，静态页文件路径由 viewHtmlFile 用它与链接
    // 同一把尺派生 —— 不在这里做任何命名猜测（改文件名规则只改 viewFile.ts 一处）。
    path: view.path,
    componentName,
    fileName,
    routePath: viewRoutePath(view, index),
    index,
    canvasWidth: width,
    canvasHeight: height,
    canvasBackground: background,
    canvasFontFamily: fontFamily,
    // favicon 是视图级元数据：多页静态站每页需带各自 canvasConfig.metadata.favicon，
    // 与 engine 单页 assemble（含 link rel=icon）保持同口径，不能只在 preview.html 有。
    favicon: canvasConfig?.metadata?.favicon ?? "",
    // 页面标题同口径：视图级 metadata.title 直接透传，发布端 <title> 消费；
    // 空串 = 未设置，走既有 `${name} - ${projectName}` 拼装（字节零变化）。
    title: canvasConfig?.metadata?.title ?? "",
  };
}

/**
 * 从 SceneDSL 提取所有视图的脚手架信息
 */
export function deriveViews(scene: SceneDSL): ViewScaffold[] {
  const views = scene.views ?? [];
  if (views.length === 0) {
    // 兜底：无视图时生成一个默认首页
    return [deriveViewInfo(
      { id: "default", name: "Home", components: [], layers: [] },
      0,
      scene,
    )];
  }
  return views.map((v, i) => deriveViewInfo(v, i, scene));
}

/**
 * 从全局画布配置提取信息
 *
 * fitMode（S1/决策1A）：站点级呈现模式取入口视图（views[0]）的配置 ——
 * 与 width/height/background 同源同语义（脚手架全站共享一份 main.js）。
 */
export function getGlobalCanvasConfig(scene: SceneDSL): {
  width: number;
  height: number;
  background: string;
  fontFamily: string;
  fitMode?: "contain" | "width-fill";
} {
  const cfg: CanvasConfig | undefined =
    scene.views?.[0]?.canvasConfig ?? scene.canvasConfig;
  return {
    width: cfg?.width ?? 1920,
    height: cfg?.height ?? 1080,
    background: backgroundToCSS(cfg?.background),
    fontFamily: cfg?.fontFamily ?? "system-ui, sans-serif",
    fitMode: cfg?.fitMode === "width-fill" ? "width-fill" : undefined,
  };
}

/**
 * 产物目录名单源（2026-11-23：目录名 = 英文工程名）。
 *
 * 产物写入 {localWorkDir}/{projectDirName}/，不再按代码模板名（react/vue/…）
 * 分类 —— 技术栈在建站时一次定死（metadata.codegenFramework），属于内部实现
 * 细节，不暴露给目录结构。取值与 buildContext.projectName 严格同口径：
 * metadata.projectSlug → scene.name 归一化 → 默认 "web-craft-project"。
 */
export function resolveProjectDirName(scene: Pick<SceneDSL, "name" | "metadata">): string {
  const slugRaw = scene.metadata?.projectSlug;
  const slug = typeof slugRaw === "string" ? slugRaw.trim() : "";
  const rawName = slug || scene.name || "web-craft-project";
  // 转为合法 npm 包名/目录名：只保留 a-z0-9，其余替换为短横线，去掉首尾短横线
  return (
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
  ) || "web-craft-project";
}

/**
 * 从 SceneDSL 构建脚手架上下文
 *
 * projectName 保证是合法的 npm 包名（小写字母、数字、短横线）。
 * 项目名是用户资产标识，绝不取代码模板/框架名（react/vue 等）。
 */
export function buildContext(
  scene: SceneDSL,
  framework: ScaffoldContext["framework"],
  iconData?: Record<string, string>,
): ScaffoldContext {
  return {
    scene,
    framework,
    projectName: resolveProjectDirName(scene),
    projectDescription: scene.description || "",
    iconData,
  };
}

/**
 * HTML 转义
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 从 HTML 中提取内联 <script> 标签内容
 *
 * React/Vue/Angular 使用 dangerouslySetInnerHTML/v-html/[innerHTML] 注入组件 HTML，
 * 这些方式不会执行 <script> 标签。需要将脚本提取出来单独注入。
 *
 * @returns 清理后的 HTML（不含 script 标签）+ 提取出的脚本内容数组
 */
export function extractInlineScripts(
  html: string,
  opts: { keepExternal?: boolean } = {},
): { html: string; scripts: string[]; external: string[] } {
  const scripts: string[] = [];
  const external: string[] = [];
  // 匹配 <script>...</script>（含属性）和 <style>...</style>
  // 只提取 script，保留 style
  const cleaned = html.replace(
    /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
    (match: string, content: string) => {
      const trimmed = content.trim();
      const isExternal = /<script\b[^>]*\bsrc=/i.test(match);
      if (isExternal) {
        // 外链 script（如 echarts CDN）：keepExternal 时保留在 HTML 中（静态页可直接执行）；
        // 否则收集到 external 由框架层注入 index.html（v-html/innerHTML 不执行 script）
        if (opts.keepExternal) return match;
        external.push(match);
        return '';
      }
      if (trimmed) {
        scripts.push(trimmed);
      }
      return ''; // 移除 script 标签
    },
  );
  return { html: cleaned, scripts, external };
}

/**
 * 从脚本数组中提取共享交互脚本（带 __wc*Init 防重标记）
 *
 * navbar/sidebar/tabs/pane/anchor/modal/drawer 等公共交互脚本均以
 * `(function(){if(window.__wcXxxInit)return;window.__wcXxxInit=true;...})()`
 * IIFE 形式生成。受让每视图独立的 ctx.pageScripts 影响，跨视图会各自携带
 * 同一份逻辑（如 navbar 脚本在 N 个视图出现 N 次）。
 *
 * 此处按防重标记名去重：
 * - shared：全站唯一的公共交互脚本（生成 src/scripts/shared-ui.js）
 * - rest：视图特有/组件特有脚本（auth 登录流程、自定义逻辑等），
 *   留在各页 page-scripts-{view}.js 中（scaffold 三框架）
 *
 * @param scripts 单个视图的页面脚本数组
 * @returns shared 为去重后的共享脚本；rest 为其余脚本（保持原顺序）
 */
const SHARED_INIT_MARKER_RE = /__wc[A-Za-z]+Init/;

export function extractSharedScripts(scripts: string[]): { shared: string[]; rest: string[] } {
  const shared: string[] = [];
  const rest: string[] = [];
  const seen = new Set<string>();
  for (const s of scripts) {
    const marker = s.match(SHARED_INIT_MARKER_RE)?.[0];
    if (marker) {
      // 共享脚本：同一标记只保留第一份（其余跨视图重复丢弃）
      if (!seen.has(marker)) {
        seen.add(marker);
        shared.push(s);
      }
    } else {
      // 视图特有脚本：原样保留
      rest.push(s);
    }
  }
  return { shared, rest };
}

/**
 * 从视图派生图层脚手架信息
 *
 * 将 SceneView 中的 layers（LayerNode[]）和 components（按 layerId 分组）
 * 转换为 LayerScaffold[]，供脚手架生成器按图层拆分代码。
 *
 * 规则：
 * - 图层名 ASCII → PascalCase 组件名 / kebab-case 文件名
 * - 图层名非 ASCII（中文等）→ Layer{N} / layer-{n}
 * - 不可见图层或无组件的图层仍保留（生成空占位或跳过由生成器决定）
 * - 嵌套图层（group 类型有 children）在此处扁平化处理
 *
 * @returns LayerScaffold[]，按 order 升序排列。当视图只有 0-1 个图层时返回空数组（表示无需分层）。
 */
export function deriveLayers(view: SceneView): LayerScaffold[] {
  const layers = view.layers ?? [];
  if (layers.length <= 1) return [];

  // 按组件的 layerId 分组
  const componentsByLayer = new Map<string, SceneComponent[]>();
  for (const comp of view.components ?? []) {
    const list = componentsByLayer.get(comp.layerId) ?? [];
    list.push(comp);
    componentsByLayer.set(comp.layerId, list);
  }

  // 按 order 排序
  const sorted = [...layers].sort((a, b) => a.order - b.order);

  let nonAsciiIndex = 0;
  return sorted.map((layer) => {
    if (layer.name && isAscii(layer.name)) {
      const componentName = toPascalCase(layer.name);
      const fileName = toKebabCase(layer.name);
      return {
        id: layer.id,
        name: layer.name,
        componentName,
        fileName,
        order: layer.order,
        visible: layer.visible,
        opacity: layer.opacity,
        components: componentsByLayer.get(layer.id) ?? [],
        isDefault: layer.isDefault ?? false,
        isBackground: layer.isBackground ?? false,
      };
    }

    // 非 ASCII 名（中文等），用 Layer{N} 命名
    nonAsciiIndex++;
    return {
      id: layer.id,
      name: layer.name,
      componentName: `Layer${nonAsciiIndex}`,
      fileName: `layer-${nonAsciiIndex}`,
      order: layer.order,
      visible: layer.visible,
      opacity: layer.opacity,
      components: componentsByLayer.get(layer.id) ?? [],
      isDefault: layer.isDefault ?? false,
      isBackground: layer.isBackground ?? false,
    };
  });
}

/**
 * 外部脚本按 src 去重（echarts CDN 等每页/每站只注入一次）
 */
export function dedupeExternalScripts(external: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of external) {
    const m = tag.match(/src=["']([^"']+)["']/i);
    const key = m ? m[1] : tag;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
  }
  return result;
}

/**
 * 统一骨架：为单个视图准备所有产物（HTML/CSS/事件脚本/数据脚本/共享脚本分离）。
 *
 * 四个 SPA scaffold（vue/react/angular/svelte）的 views 循环体里
 * 这 15 行逐字相同，只有注释里 DOM 挂载方式（v-html / dangerouslySetInnerHTML）不同
 * ——那属于消费阶段的框架差异，不在这里。
 *
 * 静态引擎 static-html 也走这条，只是 spaRoutes 传 false。
 *
 * 三层分离架构提示：
 *   - dataResult 自带 hasData / module / initDataLayer，消费方直接写文件即可
 *   - eventResult 自带 hasEvents / module / initEvents，消费方直接写文件即可
 *   - 数据/事件脚本内部统一走 window.__wc_http.request，不再内联 fetch
 */
export interface PreparedViewArtifacts {
  sceneView: SceneView | undefined;
  body: ReturnType<typeof generateViewBody> | null;
  rawHTML: string;
  cleanedHTML: string;
  componentStyles: string[];
  responsiveCss: string;
  eventResult: ReturnType<typeof generateEventsScript>;
  dataResult: ReturnType<typeof generateDataScript>;
  inlineScripts: string[];
  externalScripts: string[];
  /** body.scripts + inlineScripts（未分离共享前） */
  allScripts: string[];
  viewSharedScripts: string[];
  viewRestScripts: string[];
}

export function prepareViewArtifacts(
  view: ViewScaffold,
  scene: SceneDSL,
  iconData?: Record<string, string>,
  linkFor?: PageLinkFor,
): PreparedViewArtifacts {
  const sceneView = scene.views?.find((sv) => sv.id === view.id);
  const body = sceneView ? generateViewBody(sceneView, scene, iconData, linkFor) : null;
  const rawHTML = body?.html ?? "";
  const componentStyles = body?.styles ?? [];
  const responsiveCss = generateScaffoldResponsiveCSS(sceneView?.components ?? []);
  const eventResult = generateEventsScript(body?.events ?? [], { siteMode: scene.apiConfig?.siteMode, dataSources: scene.dataSources });
  const dataResult = sceneView
    ? generateDataScript(sceneView, scene)
    : { hasData: false, inlineScript: "", module: "", bindingCount: 0 };

  // 从 rawHTML 提取内联脚本（v-html / dangerouslySetInnerHTML / innerHTML / {@html} 都不执行 <script>）
  const { html: cleanedHTML, scripts: inlineScripts, external: externalScripts } = extractInlineScripts(rawHTML);
  const allScripts = [...(body?.scripts ?? []), ...inlineScripts];
  // 分离公共交互脚本（带 __wc*Init 防重标记 → 全站共享）vs 视图特有脚本
  const { shared: viewSharedScripts, rest: viewRestScripts } = extractSharedScripts(allScripts);

  return {
    sceneView, body, rawHTML, cleanedHTML, componentStyles, responsiveCss,
    eventResult, dataResult, inlineScripts, externalScripts, allScripts,
    viewSharedScripts, viewRestScripts,
  };
}
