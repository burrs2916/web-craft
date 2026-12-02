import type {
  GeneratedPage,
  CodegenOptions,
  CodegenContext,
  AssembleParams,
} from "./types";
import type { SceneComponent } from "../types/editor";
import type { SceneDSL, SceneView } from "../types/scene";
import type { CanvasConfig } from "../types/canvasConfig";
import type { BackgroundStyle } from "./types";
import { componentWrapperStyle, canvasBackgroundToStyle, escapeHTML, REJECTION_GUARD_SCRIPT, joinScripts } from "./layout";
import { buildSceneThemeCSS } from "./shared/webstyles";
import { initBuiltinCodegens, getCodegen } from "./components";
import { normalizeCanvasConfig } from "../types/canvasConfig";
import { assembleVueHTML, assembleReactHTML, assembleAngularHTML } from "./frameworks";
import { generateEventsScript } from "./scaffold/events";
import { generateDataScript } from "./scaffold/data";
import { generateGlobalConfigScript } from "./scaffold/globalConfig";
import { buildViewportFitScript } from "./viewport";
import { viewFileMap, viewHtmlFile } from "../shared/viewFile";
import { ECHARTS_ASSET_PATH } from "./echartsAsset";
import { resolveComponentConfig } from "../editor/data/resolveComponentConfig";

let initialized = false;

function ensureInit(): void {
  if (!initialized) {
    initBuiltinCodegens();
    initialized = true;
  }
}

/**
 * 代码生成引擎入口
 *
 * 输入：SceneDSL（含 views、globalComponents 等）
 * 输出：GeneratedPage[]（每视图一个 HTML 文件）
 *
 * 流程：
 *   1. 遍历 scene.views，每个 view 生成一个 HTML 页面
 *   2. 对每个 view，遍历其 components，按 type 调用对应 codegen 函数
 *   3. 组件用绝对定位包装（position:absolute + left/top/width/height）
 *   4. 画布背景生成页面级 CSS
 *   5. 多视图 → 多页面，首页为 index.html
 */
export function generateHTML(
  scene: SceneDSL,
  options: CodegenOptions = { framework: "static-html", preview: false },
): GeneratedPage[] {
  ensureInit();

  // 入口/活动视图恒为产物首页（index.html）：视图数组顺序来自 slug 字母序或用户建站顺序，
  // 未必把入口页放首位，但 viewFile.ts 的契约是「首位恒 index.html」，且 activeViewId 即入口页
  // （反推导入 = 源站入口；普通建站 = 用户设定的首页）。把活动视图移到数组首位，文件名与
  // __WC_NAV_MAP 同源一致。仅当活动视图存在且不在首位时才重排，其余情况逐字节零变化。
  const ordered = orderViewsForOutput(scene);
  if (ordered.length === 0) {
    return [generateEmptyPage(scene)];
  }

  // 关键：构造 views 已重排的 orderedScene 供**全链路**消费 —— 页面文件名、__WC_NAV_MAP、
  // 以及 navbar/sidebar/link-button/treeRuntime 经 ctx.scene.views 派生的 viewPageHref
  // 全部取同一份顺序，避免「首页文件名改成 index.html 了、菜单还烘旧 href」的断链（同源/一把尺）。
  // active 已在首位（含无 activeViewId）时 ordered 就是原数组引用、orderedScene 就是原 scene，
  // 全链路逐字节零变化（存量产物零回归）。
  const orderedScene: SceneDSL = ordered === (scene.views ?? []) ? scene : { ...scene, views: ordered };

  return ordered.map((view, index) => {
    // 文件名单源（S3）：无 path 时与旧 slugify 逐字节一致；有 path 时按站内路径派生 slug
    const filename = viewHtmlFile(view, index);
    return generateViewPage(orderedScene, view, filename, options);
  });
}

/**
 * 把入口/活动视图移到数组首位，使其发布文件名为 index.html（viewFile.ts 契约：首位恒 index.html）。
 * 仅当 activeViewId 指向非空且不在首位的视图时才重排；无 activeViewId / 已是首位 / 找不到 → 原样返回。
 */
function orderViewsForOutput(scene: SceneDSL): SceneView[] {
  const views = scene.views ?? [];
  const activeId = scene.activeViewId;
  if (!activeId || views.length === 0) return views;
  const idx = views.findIndex((v) => v.id === activeId);
  if (idx <= 0) return views;
  const out = views.slice();
  const [active] = out.splice(idx, 1);
  out.unshift(active);
  return out;
}

/**
 * 构建 viewId → 发布文件名映射（与 generateHTML 的文件名规则一致，供导航动作运行时查表）
 */
function buildViewFileMap(views: SceneView[]): Record<string, string> {
  return viewFileMap(views);
}

/**
 * 生成单个视图对应的 HTML 页面
 */
function generateViewPage(
  scene: SceneDSL,
  view: SceneView,
  filename: string,
  options: CodegenOptions,
): GeneratedPage {
  const canvasConfig = normalizeCanvasConfig(view.canvasConfig ?? scene.canvasConfig);
  const components = view.components ?? [];
  const componentMap = new Map<string, SceneComponent>(
    components.map((c) => [c.id, c]),
  );

  // 构建 parentId → 子组件列表映射（按 parent.children 顺序排序）；隐藏的子组件不发布
  const childrenByParent = new Map<string, SceneComponent[]>();
  for (const comp of components) {
    if (comp.parentId && comp.visible !== false) {
      const siblings = childrenByParent.get(comp.parentId) ?? [];
      // 仅添加尚未加入的子组件
      if (!siblings.find((s) => s.id === comp.id)) {
        siblings.push(comp);
      }
      childrenByParent.set(comp.parentId, siblings);
    }
  }
  // 按 parent.children 顺序排序每个 siblings 数组
  for (const [pid, siblings] of childrenByParent) {
    const parent = componentMap.get(pid);
    const childIds = parent?.children ?? [];
    siblings.sort((a, b) => {
      const ia = childIds.indexOf(a.id);
      const ib = childIds.indexOf(b.id);
      return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
    });
  }

  const ctx: CodegenContext = {
    view,
    canvasConfig,
    scene,
    preview: options.preview,
    componentMap,
    childrenByParent,
    pageStyles: [],
    pageScripts: [],
    externalDeps: [],
    iconData: options.iconData,
    globalDataSources: Object.fromEntries((scene.dataSources ?? []).map((d) => [d.id, d])),
  };

  // 站点主题令牌（S2，账本第二十六轮）：scene.theme 存在时 :root{--wc-*} 落页面样式最前；
  // 无主题/残破主题 = 空串 = 零注入，老场景产物字节零变（孪生锁：__test__/scene-theme.test.ts）。
  const themeCss = buildSceneThemeCSS(scene.theme);
  if (themeCss) ctx.pageStyles.push(themeCss);

  const bgStyle = canvasBackgroundToStyle(canvasConfig.background);
  const bodyContent = generateBody(components, ctx, canvasConfig, bgStyle);

  // 生成事件脚本（预览模式下内联到页面）
  // Tier C（2026-11-14 · 双导航仲裁）：声明式 link 是跳转唯一真源。
  // 源组件已带 link+linkType（属性面板声明式跳转，发布端渲染 <a href>）时，其
  // onClick→navigate/switchView/navigateToScene 单动作事件绑定被去重丢弃，
  // 避免 <a href> 与事件监听器通道双触发 —— 与 event_actions_doc.navigationGuidance
  // / 编辑器事件面板双导航告警 / component_schema.navigation 三处同口径。
  // 序列步（actions[]）是显式复合行为，保留不动；无冲突场景零漂移（过滤是恒等操作）。
  const declarativeNavIds = new Set(
    components
      .filter((c) => {
        const cfg = (c.config ?? {}) as Record<string, unknown>;
        return (
          typeof cfg.link === "string" && cfg.link.trim() !== "" &&
          typeof cfg.linkType === "string" && cfg.linkType.trim() !== ""
        );
      })
      .map((c) => c.id),
  );
  const NAV_ACTIONS = new Set(["navigate", "switchView", "navigateToScene"]);
  const navConflict = (
    b: { sourceComponentId?: string; triggerSource?: string; targetAction?: string; actions?: Array<{ targetAction?: string }> },
    sourceIdOverride?: string,
  ): boolean => {
    const src = sourceIdOverride ?? String(b.sourceComponentId ?? "");
    if (!declarativeNavIds.has(src)) return false;
    if ((b.triggerSource ?? "interaction") !== "interaction") return false;
    if (b.actions && b.actions.length > 0) return false;
    return NAV_ACTIONS.has(String(b.targetAction ?? ""));
  };
  const eventResult = generateEventsScript([
    ...components.filter(c => c.visible !== false).flatMap(c =>
      (c.events ?? []).filter(e => e.enabled !== false && !navConflict(e, c.id))),
    ...((view.eventBindings ?? []).filter(e => e.enabled !== false && !navConflict(e))),
  ], { siteMode: scene.apiConfig?.siteMode, dataSources: scene.dataSources });
  if (eventResult.hasEvents) {
    ctx.pageScripts.push(eventResult.inlineScript);
  }

  // 页面适配（全端唯一逻辑，viewport.ts）：缺省 contain（2026-10-26 定案）；
  // 场景显式 fitMode='width-fill'（反推导入的文档流长页，S1/决策1A）时按宽铺满 + 纵向滚动。
  // 预览与发布行为一致。
  ctx.pageScripts.push(
    buildViewportFitScript(canvasConfig.background.type !== "video" ? bgStyle.css : "", canvasConfig.fitMode),
  );

  // 生成数据层脚本（预览模式下内联到页面）
  const dataResult = generateDataScript(view, scene);
  if (dataResult.hasData) {
    ctx.pageScripts.push(dataResult.inlineScript);
  }

  // ── 生成全局配置脚本（注入到 <head>，在所有页面脚本之前执行） ──
  let headScripts = generateGlobalConfigScript(scene, components);

  // ── 导航映射（A1b）：switchView/navigateToScene/openDialog 运行时查表跳转 ──
  // 产物为单场景静态站：views 映射覆盖同场景内切视图；scenes 映射仅含当前场景首页，
  // 跨场景导航（目标场景不在本产物内）由运行时诚实降级 warn。
  const viewFiles = buildViewFileMap(scene.views ?? []);
  const firstViewFile = Object.keys(viewFiles).length > 0 ? viewFiles[Object.keys(viewFiles)[0]] : "index.html";
  const sceneHome = (scene.activeViewId && viewFiles[scene.activeViewId]) || firstViewFile;
  headScripts += `\n  <script>window.__WC_NAV_MAP=${JSON.stringify({
    views: viewFiles,
    scenes: { [scene.id]: sceneHome },
    current: view.id,
  })};</script>`;

  // 含 echarts 组件时，<head> 预加载本地库（与 HTML 解析并行抓取+编译），配合 libScript 的
  // defer 缩短首屏出图延迟；全量本地包不裁剪，仅优化加载时机。预览合并单页恒用 ./assets，
  // 发布子页（非 index）升一级到 ../assets（与 libScript 路径规则一致）。
  const isEchartsType = (c: { type?: string }) => (c.type ?? "").startsWith("echart-");
  const sceneHasEcharts = options.preview
    ? (scene.views ?? []).some((v) => (v.components ?? []).some(isEchartsType))
    : components.some(isEchartsType);
  if (sceneHasEcharts) {
    const assetBase = options.preview ? "./" : (filename === "index.html" ? "./" : "../");
    headScripts += `\n  <link rel="preload" as="script" href="${assetBase}${ECHARTS_ASSET_PATH}">`;
  }

  const pageTitle = canvasConfig.metadata?.title || view.name || scene.name || "Untitled";

  // 根据框架选择对应的模板组装函数
  const assembleFn =
    options.framework === "vue" ? assembleVueHTML :
    options.framework === "react" ? assembleReactHTML :
    options.framework === "angular" ? assembleAngularHTML :
    assembleHTML;

  const html = assembleFn({
    title: pageTitle,
    description: canvasConfig.metadata?.description ?? "",
    keywords: canvasConfig.metadata?.keywords ?? [],
    favicon: canvasConfig.metadata?.favicon ?? "",
    fontFamily: canvasConfig.fontFamily,
    canvasWidth: canvasConfig.width,
    canvasHeight: canvasConfig.height,
    padding: canvasConfig.padding,
    maxWidth: canvasConfig.maxWidth,
    bgStyle,
    // body 背景与画布一致：窗口比例 ≠ 画布比例时露出的区域不再露硬编码暗色（背景一致）。
    // video 背景的 css 是定位声明不是背景，跳过（body 保持回退色）。
    bodyBackground: canvasConfig.background.type !== "video" ? bgStyle.css : "",
    bodyContent,
    pageStyles: ctx.pageStyles,
    pageScripts: ctx.pageScripts,
    externalDeps: ctx.externalDeps,
    preview: options.preview,
    headScripts,
  });

  return { filename, title: pageTitle, html, viewId: view.id };
}

/**
 * 生成 body 内容：画布容器 + 所有组件
 */
function generateBody(
  components: SceneComponent[],
  ctx: CodegenContext,
  canvasConfig: CanvasConfig,
  bgStyle: BackgroundStyle,
): string {
  const layers = ctx.view.layers ?? [];

  // Width-fill long pages: the editor's growable design-canvas height must NOT
  // dictate the browser document height. Emit a zero CSS floor and let the one
  // shared viewport-fit script derive the real page height from scrollHeight
  // and the viewport. `contain` keeps the exact historical `height` min-height
  // string so every existing scene stays byte-identical.
  const pageMinHeight = canvasConfig.fitMode === "width-fill"
    ? "min-height: 0"
    : `min-height: ${canvasConfig.height}px`;

  // 仅渲染顶级组件（无 parentId），子组件由父组件的 codegen 函数通过 ctx.childrenByParent 自行渲染
  const visibleComponents = components.filter((c) => c.visible !== false && !c.parentId);

  // 图层感知模式：按图层分组渲染
  if (layers.length > 1) {
    // 按图层 order 分组组件
    const componentsByLayer = new Map<string, SceneComponent[]>();
    for (const comp of visibleComponents) {
      const list = componentsByLayer.get(comp.layerId) ?? [];
      list.push(comp);
      componentsByLayer.set(comp.layerId, list);
    }

    // 按 layer order 生成每层的包装 div
    const sortedLayers = [...layers].sort((a, b) => a.order - b.order);
    const layerDivs = sortedLayers
      .filter((l) => l.visible)
      .map((layer) => {
        const layerComps = (componentsByLayer.get(layer.id) ?? [])
          .sort((a, b) => a.zIndex - b.zIndex);
        const layerHTML = layerComps
          .map((comp) => generateComponentHTML(comp, ctx))
          .join("\n    ");
        const opacity = layer.opacity !== 1 ? `; opacity: ${layer.opacity}` : "";
        const layerClass = layer.name.toLowerCase().replace(/\s+/g, "-");
        return `    <div class="layer layer-${layerClass}" style="position: absolute; inset: 0; pointer-events: none${opacity}">
      ${layerHTML}
    </div>`;
      });

    const pad = canvasConfig.padding;
    const innerStyles = [
      "position: relative",
      `width: ${canvasConfig.width}px`,
      pageMinHeight,
      `padding: ${pad.top}px ${pad.right}px ${pad.bottom}px ${pad.left}px`,
    ];

    if (bgStyle) {
      const bgCss = bgStyle.css;
      if (bgCss) {
        const isVideoBg = canvasConfig.background.type === "video" && canvasConfig.background.videoUrl;
        if (isVideoBg) {
          return `  <div class="page" data-design-width="${canvasConfig.width}" data-design-height="${canvasConfig.height}" style="${["position: relative", "overflow: hidden", `width: ${canvasConfig.width}px`, pageMinHeight].join("; ")}">
    ${bgStyle.html ?? ""}
    <div style="${innerStyles.join("; ")}; position: relative; z-index: 1">
    ${layerDivs.join("\n    ")}
    </div>
  </div>`;
        }
        innerStyles.unshift(bgCss);
      }
    }

    return `  <div class="page" data-design-width="${canvasConfig.width}" data-design-height="${canvasConfig.height}" style="${innerStyles.join("; ")}">
    ${layerDivs.join("\n    ")}
  </div>`;
  }

  // ── 单图层模式：沿用原有逻辑 ──
  visibleComponents.sort((a, b) => a.zIndex - b.zIndex);

  const componentHTML = visibleComponents
    .map((comp) => generateComponentHTML(comp, ctx))
    .join("\n    ");

  const pad = canvasConfig.padding;
  const innerStyles = [
    "position: relative",
    `width: ${canvasConfig.width}px`,
    pageMinHeight,
    `padding: ${pad.top}px ${pad.right}px ${pad.bottom}px ${pad.left}px`,
    "margin: 0 auto",
  ];

  if (bgStyle) {
    const bgCss = bgStyle.css;
    if (bgCss) {
      const isVideoBg = canvasConfig.background.type === "video" && canvasConfig.background.videoUrl;
      if (isVideoBg) {
        return `  <div class="page" data-design-width="${canvasConfig.width}" data-design-height="${canvasConfig.height}" style="${["position: relative", "overflow: hidden", `width: ${canvasConfig.width}px`, pageMinHeight].join("; ")}">
    ${bgStyle.html ?? ""}
    <div style="${innerStyles.join("; ")}; position: relative; z-index: 1">
    ${componentHTML}
    </div>
  </div>`;
      }
      innerStyles.unshift(bgCss);
    }
  }

  return `  <div class="page" data-design-width="${canvasConfig.width}" data-design-height="${canvasConfig.height}" style="${innerStyles.join("; ")}">
      ${componentHTML}
    </div>`;
}

/**
 * 生成单个组件的 HTML（含绝对定位包装）
 */
function generateComponentHTML(
  component: SceneComponent,
  ctx: CodegenContext,
): string {
  const codegenFn = getCodegen(component.type);
  const effective = withEffectiveConfig(component, ctx);

  if (!codegenFn) {
    return generateUnsupportedComponent(component, ctx);
  }

  const innerHTML = codegenFn(effective, ctx);
  const wrapperStyle = componentWrapperStyle(component);

  const dataAttrs = `data-component-id="${component.id}" data-component-type="${component.type}"`;

  return `    <div style="${wrapperStyle}" ${dataAttrs}>${innerHTML}</div>`;
}

/**
 * 计算组件的"有效配置"：当组件配置了 dataSourceId 且命中全局数据源时，
 * 用全局数据源的 data 配置覆盖组件本地配置，返回浅克隆组件。
 * 与编辑端 useApiDataFetch 的绑定语义一致（绑定后数据来自全局源，忽略自带配置），
 * 使 table/list/echarts 等自取数 codegen 在发布端自动消费全局数据源。
 */
function withEffectiveConfig(
  component: SceneComponent,
  ctx: CodegenContext,
): SceneComponent {
  // Read-side single source: panel/canvas/Agent API all resolve the same way.
  // If the editor registry has not been populated in this process, the resolver
  // degrades to a raw clone, keeping standalone codegen byte-compatible.
  const resolved = resolveComponentConfig(component.type, component.config ?? {});
  const raw = resolved;
  const sourceId = String(raw.dataSourceId ?? "");
  const gs = sourceId ? ctx.globalDataSources?.[sourceId] : undefined;
  if (!gs) return { ...component, config: raw };

  return {
    ...component,
    config: {
      ...raw,
      dataMode: gs.dataMode,
      staticData: gs.staticData,
      apiUrl: gs.apiUrl,
      apiPath: gs.apiPath,
      apiMethod: gs.apiMethod,
      apiDataPath: gs.apiDataPath,
      apiHeaders: gs.apiHeaders,
      apiBody: gs.apiBody,
      apiInterval: gs.apiInterval,
      authEnabled: gs.authEnabled,
    },
  };
}

/**
 * 生成子组件的 HTML（供容器组件 codegen 调用）。
 *
 * 与 generateComponentHTML 类似，但子组件的绝对定位基准是父组件的内容区（position: relative），
 * 而非画布。子组件的 left/top/width/height 保持与编辑器中一致（相对父组件内层 Box）。
 *
 * 递归：如果子组件自身也是容器（有自己的 children），其 codegen 可继续通过 ctx.childrenByParent 查找。
 */
export function generateChildHTML(
  component: SceneComponent,
  ctx: CodegenContext,
  /** 父容器要叠加的额外包装样式（如 z-index，用于叠在整卡覆盖链接之上）。省略 = 历史产物逐字不变。 */
  extraWrapperStyle?: string,
): string {
  const codegenFn = getCodegen(component.type);
  const effective = withEffectiveConfig(component, ctx);

  if (!codegenFn) {
    return `<div style="${componentWrapperStyle(component, extraWrapperStyle)}" data-component-id="${component.id}" data-component-type="${component.type}"></div>`;
  }

  const innerHTML = codegenFn(effective, ctx);
  const wrapperStyle = componentWrapperStyle(component, extraWrapperStyle);

  return `<div style="${wrapperStyle}" data-component-id="${component.id}" data-component-type="${component.type}">${innerHTML}</div>`;
}

/**
 * 生成子组件的 HTML（流式版，路线 C）。
 *
 * 与 generateChildHTML 的唯一区别：**不套绝对定位包装**。子件作为 grid/flex 的
 * 流式单元渲染（width:100%; height:100% 填满栅格单元），由父容器的 CSS grid 决定位置。
 * 用于 layout:"grid" 容器——子件不再按采集像素绝对定位，而是随宽自动换列。
 */
export function generateFlowChildHTML(
  component: SceneComponent,
  ctx: CodegenContext,
): string {
  const codegenFn = getCodegen(component.type);
  const effective = withEffectiveConfig(component, ctx);

  const innerHTML = codegenFn ? codegenFn(effective, ctx) : "";
  const dataAttrs = `data-component-id="${component.id}" data-component-type="${component.type}"`;

  return `<div style="width: 100%; height: 100%; box-sizing: border-box; pointer-events: auto" ${dataAttrs}>${innerHTML}</div>`;
}

/**
 * 不支持的组件生成占位符
 */
function generateUnsupportedComponent(
  component: SceneComponent,
  ctx: CodegenContext,
): string {
  if (ctx.preview) {
    const wrapperStyle = componentWrapperStyle(component);
    const placeholderStyle = "width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:rgba(255,152,0,0.1);border:1px dashed rgba(255,152,0,0.4);border-radius:4px;color:rgba(255,152,0,0.8);font-size:12px";
    return `    <div style="${wrapperStyle}" data-component-id="${component.id}" data-component-type="${component.type}" data-unsupported="true">
      <div style="${placeholderStyle}">${escapeHTML(component.type)} (codegen 待实现)</div>
    </div>`;
  }

  const wrapperStyle = componentWrapperStyle(component);
  return `    <div style="${wrapperStyle}" data-component-id="${component.id}" data-component-type="${component.type}"></div>`;
}

/**
 * 组装完整 HTML 文档（static-html 模式）
 */

function assembleHTML(p: AssembleParams): string {
  const headParts: string[] = [
    `  <meta charset="UTF-8">`,
    `  <meta name="viewport" content="width=device-width, initial-scale=1.0">`,
    `  <title>${escapeHTML(p.title)}</title>`,
  ];

  if (p.description) {
    headParts.push(`  <meta name="description" content="${escapeHTML(p.description)}">`);
  }

  if (p.keywords.length > 0) {
    headParts.push(`  <meta name="keywords" content="${escapeHTML(p.keywords.join(", "))}">`);
  }

  if (p.favicon) {
    headParts.push(`  <link rel="icon" href="${escapeHTML(p.favicon)}">`);
  }

  for (const dep of p.externalDeps) {
    headParts.push(`  <link rel="stylesheet" href="${dep}">`);
  }

  const bodyStyle = [
    "margin: 0",
    "padding: 0",
    `font-family: ${p.fontFamily}`,
    // 与画布同背景：预览窗口（contain 居中）与发布页露出的 body 区域不再出现色差
    p.bodyBackground ? p.bodyBackground : "background: #1a1a2e",
  ];

  const css = `
  * { box-sizing: border-box; }
  body { ${bodyStyle.join("; ")}; }
  ${p.bgStyle.css ? `.canvas-bg { ${p.bgStyle.css} }` : ""}
  ${p.pageStyles.join("\n  ")}
`;

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
${REJECTION_GUARD_SCRIPT}
${headParts.join("\n")}
  <style>
${css}
  </style>
${p.headScripts ?? ""}
</head>
<body>
${p.bodyContent}
${p.bgStyle.html ?? ""}
${p.pageScripts.length > 0 ? `<script>\n${joinScripts(p.pageScripts).replace(/<\/script/gi, "<\\/script")}\n  </script>` : ""}
</body>
</html>`;

  return p.preview ? html : minifyHTML(html);
}

/**
 * 生成空场景的占位页面
 */
function generateEmptyPage(scene: SceneDSL): GeneratedPage {
  return {
    filename: "index.html",
    title: scene.name || "Empty",
    html: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHTML(scene.name || "Empty")}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #1a1a2e; color: #888; display: flex; align-items: center; justify-content: center; min-height: 100vh; font-family: sans-serif; }
  </style>
</head>
<body>
  <div style="text-align: center">
    <h1>${escapeHTML(scene.name || "Empty Scene")}</h1>
    <p>No components to render.</p>
  </div>
</body>
</html>`,
    viewId: scene.activeViewId ?? "",
  };
}

/**
 * 简单的 HTML 压缩（去多余空白）
 */
function minifyHTML(html: string): string {
  return html
    .replace(/\n\s*\n/g, "\n")
    .replace(/  +/g, "  ");
}

/**
 * 视图名称 → URL 友好的文件名：实现已上收 `src/shared/viewFile.ts`（S3 单一事实源）。
 * 此处原有第一份私有 slugify（与 editor/utils/menuItems.ts 第二份、scaffold 第三份并存），
 * 三套规则对同一视图给出不同名字 → 中文页名的站内链接断链。禁止在这里再抄一份。
 */
