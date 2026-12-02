/**
 * Svelte 4 + Vite 工程脚手架生成器
 *
 * 生成完整的、可运行的 Svelte 4 + Vite 工程（与 vue.ts 同构分层）：
 *   - package.json（svelte 4, @sveltejs/vite-plugin-svelte, vite）
 *   - vite.config.js（svelte 插件；生成器用 .js 保持零 TS 构建依赖）
 *   - index.html（Vite 入口 + viewport fit 脚本）
 *   - src/main.js（经典 new App({ target }) 挂载）
 *   - src/App.svelte（手写 hash 路由：零第三方路由依赖，hash 语义与
 *     编辑器视图链接属性同尺）
 *   - src/pages/*.svelte（{@html} 嵌入组件 HTML + onMount 初始化脚本）
 *   - src/scripts/*（shared-ui / events / data / page-scripts，与四模板同源）
 *   - src/styles/*（global.css + pages/*.css，CSS/JS/HTML 分离同口径）
 *   - .env + src/api/*（前后端分离，与 react/vue/angular 同一把尺）
 */

import type { ProjectFile, ScaffoldContext, ScaffoldGenerator } from "./types";
import { deriveViews, getGlobalCanvasConfig, escapeHtml, deriveLayers, extractSharedScripts, dedupeExternalScripts, prepareViewArtifacts, buildSpaNavMapScript, fileHashLinkFor } from "./utils";
import { generateLayerHTML } from "./components";
import { generateProjectGlobalConfigScript } from "./globalConfig";
import { viewFileHash } from "../../shared/viewFile";
import { buildViewportFitScript } from "../viewport";
import { buildPageCSS, buildLayerCSS, buildSceneThemeCSS } from "../shared/webstyles";
import { buildEnvContent, buildHttpClientSource, buildApiIndexSource, buildApiModuleSkeleton } from "../shared/apiClient";

/** JS 字符串字面量转义（模板串 + ${} 双坑，与 vue.ts 同一处理） */
function jsString(raw: string): string {
  return raw.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

export const generateSvelteProject: ScaffoldGenerator = (ctx: ScaffoldContext): ProjectFile[] => {
  const { scene } = ctx;
  const views = deriveViews(scene);
  const canvas = getGlobalCanvasConfig(scene);
  const projectName = ctx.projectName;
  const projectDesc = ctx.projectDescription;

  const files: ProjectFile[] = [];

  // ── package.json ──────────────────────────────────────
  // Svelte 4：经典 new App({ target }) API，稳定且无需 Svelte 5 runes 迁移。
  files.push({
    path: "package.json",
    description: "依赖声明",
    content: JSON.stringify({
      name: projectName.toLowerCase().replace(/\s+/g, "-"),
      private: true,
      version: "0.1.0",
      type: "module",
      scripts: {
        dev: "vite",
        build: "vite build",
        preview: "vite preview",
      },
      dependencies: {
        svelte: "^4.2.19",
      },
      devDependencies: {
        "@sveltejs/vite-plugin-svelte": "^3.1.2",
        vite: "^5.4.0",
      },
    }, null, 2),
  });

  // ── vite.config.js ────────────────────────────────────
  files.push({
    path: "vite.config.js",
    description: "Vite 构建配置",
    content: [
      `import { defineConfig } from 'vite';`,
      `import { svelte } from '@sveltejs/vite-plugin-svelte';`,
      ``,
      `export default defineConfig({`,
      `  base: '/',`,
      `  plugins: [svelte()],`,
      `  server: {`,
      `    port: 3000,`,
      `    open: true,`,
      `  },`,
      `});`,
    ].join("\n"),
  });

  // ── .env（前后端分离 · 环境配置）─────────────────────
  files.push({
    path: ".env",
    description: "环境变量（API 基地址 / 鉴权头），服务器地址不写死进代码",
    content: buildEnvContent(),
  });

  // ── src/api（前后端分离 · 统一 http 客户端 + 业务接口入口）──
  files.push({
    path: "src/api/http.js",
    description: "统一 http 客户端（fetch 封装 + 拦截器：拼基地址/注入 token/统一错误）",
    content: buildHttpClientSource("js"),
  });
  files.push({
    path: "src/api/index.js",
    description: "类型化业务接口入口（表单提交/数据源统一走此层）",
    content: buildApiIndexSource("js", ctx.scene),
  });
  {
    const skel = buildApiModuleSkeleton("js");
    files.push({ path: skel.modulePath, description: "业务接口模块样板（L2 按域拆分：一个业务域一个文件）", content: skel.moduleContent });
    files.push({ path: skel.typesPath, description: "数据模型类型集中地（JSDoc @typedef 集中描述数据形状）", content: skel.typesContent });
  }

  // ── src/main.js ───────────────────────────────────────
  files.push({
    path: "src/main.js",
    description: "Svelte 应用入口",
    content: [
      `import App from './App.svelte';`,
      `import './styles/global.css';`,
      ``,
      `const app = new App({`,
      `  target: document.getElementById('app'),`,
      `});`,
      ``,
      `export default app;`,
    ].join("\n"),
  });

  // ── src/App.svelte（手写 hash 路由）────────────────────
  // 零第三方路由依赖：#/page-{fileName} → 页面组件。svelte-spa-router 的
  // hash 语义与此一致，但不引入额外依赖，防止 npm 拉取不可控。
  files.push({
    path: "src/App.svelte",
    description: "根组件（hash 路由）",
    content: [
      `<script>`,
      `import { onMount } from 'svelte';`,
      ...views.map((v) => `import ${v.componentName} from './pages/${v.componentName}.svelte';`),
      ``,
      `const routes = {`,
      ...views.map((v) => `  '${v.fileName}': ${v.componentName},`),
      `};`,
      ``,
      `const DEFAULT_PAGE = '${views[0]?.fileName ?? "page-1"}';`,
      ``,
      `let current = DEFAULT_PAGE;`,
      ``,
      `function readHash() {`,
      `  const h = (window.location.hash || '').replace(/^#\\/?/, '');`,
      `  current = routes[h] ? h : DEFAULT_PAGE;`,
      `}`,
      ``,
      `onMount(() => {`,
      `  readHash();`,
      `  window.addEventListener('hashchange', readHash);`,
      `  return () => window.removeEventListener('hashchange', readHash);`,
      `});`,
      `</script>`,
      ``,
      `{#key current}`,
      `  <svelte:component this={routes[current]} />`,
      `{/key}`,
    ].join("\n"),
  });

  // ── src/pages/*.svelte + src/scripts/* ────────────────
  // 全站公共交互脚本收集（navbar/pane/anchor 等带 __wc*Init 标记，跨视图去重为一份）
  const allProjectScripts: string[] = [];
  const allProjectExternalScripts: string[] = [];
  for (const v of views) {
    const p = prepareViewArtifacts(v, scene, ctx.iconData, fileHashLinkFor);
    const sceneView = p.sceneView;
    const cleanedHTML = p.cleanedHTML;
    const responsiveCss = p.responsiveCss;
    const eventResult = p.eventResult;
    const dataResult = p.dataResult;
    const externalScripts = p.externalScripts;
    const allScripts = p.allScripts;
    const viewSharedScripts = p.viewSharedScripts;
    const viewRestScripts = p.viewRestScripts;
    const componentStyles = p.componentStyles;
    allProjectExternalScripts.push(...externalScripts);
    allProjectScripts.push(...allScripts);

    if (eventResult.hasEvents) {
      files.push({
        path: `src/scripts/events-${v.fileName}.js`,
        description: `事件脚本: ${v.name}`,
        content: eventResult.module,
      });
    }
    if (dataResult.hasData) {
      files.push({
        path: `src/scripts/data-${v.fileName}.js`,
        description: `数据层脚本: ${v.name}`,
        content: dataResult.module,
      });
    }
    if (viewRestScripts.length > 0) {
      files.push({
        path: `src/scripts/page-scripts-${v.fileName}.js`,
        description: `页面交互脚本: ${v.name}`,
        content: [
          `// ${v.name} 视图特有交互脚本`,
          `// 由 web-craft 脚手架生成器自动生成`,
          `// 共享交互脚本（navbar/pane/anchor 等）已在 src/scripts/shared-ui.js 统一处理`,
          ``,
          `export function initPageScripts() {`,
          ...(viewRestScripts.map((s) => `  try { ${s} } catch(e) { console.warn('[page-scripts]', e); }`)),
          `}`,
        ].join("\n"),
      });
    }

    const hasShared = viewSharedScripts.length > 0;
    const hasRest = viewRestScripts.length > 0;
    const hasHooks = eventResult.hasEvents || dataResult.hasData || hasRest || hasShared;
    const scriptImports: string[] = [];
    if (hasShared) scriptImports.push(`import { initSharedUI } from '../scripts/shared-ui.js';`);
    if (eventResult.hasEvents) scriptImports.push(`import { initEvents } from '../scripts/events-${v.fileName}.js';`);
    if (dataResult.hasData) scriptImports.push(`import { initDataLayer } from '../scripts/data-${v.fileName}.js';`);
    if (hasRest) scriptImports.push(`import { initPageScripts } from '../scripts/page-scripts-${v.fileName}.js';`);

    const hookBody: string[] = [];
    if (hasHooks) {
      hookBody.push(``, `  onMount(() => {`);
      if (hasShared) hookBody.push(`    initSharedUI();`);
      if (hasRest) hookBody.push(`    initPageScripts();`);
      if (eventResult.hasEvents) hookBody.push(`    initEvents();`);
      if (dataResult.hasData) hookBody.push(`    initDataLayer();`);
      hookBody.push(`  });`);
    }

    // ── 图层感知模式 ──
    const layers = sceneView ? deriveLayers(sceneView) : [];
    const hasMultipleLayers = layers.length > 0;

    const pageCss = [
      buildPageCSS({
        name: v.fileName,
        width: v.canvasWidth,
        height: v.canvasHeight,
        background: v.canvasBackground,
      }),
      ...(hasMultipleLayers
        ? layers
            .filter((l) => l.visible)
            .map((l) => buildLayerCSS({ name: l.fileName, opacity: l.opacity }))
        : []),
      ...(componentStyles.length > 0 ? [``, ...componentStyles] : []),
      ...(responsiveCss.length > 0 ? [``, responsiveCss] : []),
    ].join("\n");
    files.push({
      path: `src/styles/pages/${v.componentName}.css`,
      description: `页面样式（CSS/JS/HTML 分离）: ${v.name}`,
      content: pageCss,
    });

    let pageBody: string[];
    if (hasMultipleLayers) {
      // 每个可见图层一个子组件（{@html} 嵌入），页面骨架按图层标签拼装
      const layerImports: string[] = [];
      const layerTags: string[] = [];
      for (const layer of layers) {
        if (!layer.visible) continue;
        const layerHTML = generateLayerHTML(layer.id, sceneView!, scene, ctx.iconData, fileHashLinkFor);
        files.push({
          path: `src/pages/${v.componentName}/layers/${layer.componentName}.svelte`,
          description: `图层组件: ${layer.name}`,
          content: [
            `<!--`,
            ` * ${layer.name} 图层`,
            ` * 所属视图: ${v.name} (视图 id: ${v.id})`,
            ` * 图层 id: ${layer.id}`,
            ` * 由 web-craft 脚手架生成器自动生成`,
            ` * 样式位于页面级 CSS: src/styles/pages/${v.componentName}.css（CSS/JS/HTML 分离）`,
            `-->`,
            `<div class="layer layer-${layer.fileName}">{@html layerHTML}</div>`,
            ``,
            `<script>`,
            `const layerHTML = \`${jsString(layerHTML)}\`;`,
            `</script>`,
          ].join("\n"),
        });
        layerImports.push(`import ${layer.componentName} from './layers/${layer.componentName}.svelte';`);
        layerTags.push(`  <${layer.componentName} />`);
      }

      pageBody = [
        `<div class="page page-${v.fileName}" data-design-width="${v.canvasWidth}" data-design-height="${v.canvasHeight}">`,
        ...layerTags,
        `</div>`,
        ``,
        `<script>`,
        `import '../../styles/pages/${v.componentName}.css';`,
        ...layerImports,
        ...scriptImports,
        `import { onMount } from 'svelte';`,
        ...hookBody,
        `</script>`,
      ];
    } else {
      pageBody = [
        `<div class="page page-${v.fileName}" data-design-width="${v.canvasWidth}" data-design-height="${v.canvasHeight}">`,
        `  <div class="components-layer">{@html componentHTML}</div>`,
        `</div>`,
        ``,
        `<script>`,
        `import '../../styles/pages/${v.componentName}.css';`,
        ...scriptImports,
        ...(hasHooks ? [`import { onMount } from 'svelte';`] : []),
        ``,
        `const componentHTML = \`${jsString(cleanedHTML)}\`;`,
        ...hookBody,
        `</script>`,
      ];
    }

    files.push({
      path: `src/pages/${v.componentName}.svelte`,
      description: `页面: ${v.name}`,
      content: [
        `<!--`,
        ` * ${v.name} 页面`,
        ` * 视图 id: ${v.id}`,
        ` * 由 web-craft 脚手架生成器自动生成`,
        ` * 页面样式: src/styles/pages/${v.componentName}.css（CSS/JS/HTML 分离）`,
        `-->`,
        ...pageBody,
      ].join("\n"),
    });
  }

  // ── index.html ───────────────────────────────────────
  // 必须在视图循环之后生成，以收集全站外部库（echarts CDN 等）
  const globalConfigScript = generateProjectGlobalConfigScript(scene);
  const externalScripts = dedupeExternalScripts(allProjectExternalScripts);
  // SPA 导航映射：switchView/navigateToScene/openDialog 运行时查表 → hash 路由跳转
  // （Svelte 路由键是 fileName，与 React/Vue/Angular 的 routePath 不同）
  const navMapScript = buildSpaNavMapScript(scene, views, (v) => viewFileHash(v, v.index));
  files.push({
    path: "index.html",
    description: "Vite 入口 HTML",
    content: [
      `<!DOCTYPE html>`,
      `<html lang="zh-CN">`,
      `  <head>`,
      `    <meta charset="UTF-8" />`,
      `    <meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
      `    <meta name="description" content="${escapeHtml(projectDesc)}" />`,
      `    <title>${escapeHtml(views[0]?.title || projectName)}</title>`,
      ...(globalConfigScript
        ? [`    <!-- 全局配置：API + 认证统一配置源（window.__WC_*） -->`, ...globalConfigScript.split("\n").map((l) => `    ${l}`)]
        : []),
      `    <!-- 导航映射：事件动作 switchView/navigateToScene 查表跳 hash 路由 -->`,
      `    ${navMapScript}`,
      ...(externalScripts.length > 0
        ? [`    <!-- 外部库（echarts CDN 等，组件渲染依赖） -->`, ...externalScripts.map((s) => `    ${s}`)]
        : []),
      `  </head>`,
      `  <body>`,
      `    <div id="app"></div>`,
      `    <script type="module" src="/src/main.js"></script>`,
      `    <script>`,
      buildViewportFitScript(canvas.background, canvas.fitMode),
      `    </script>`,
      `  </body>`,
      `</html>`,
    ].join("\n"),
  });

  // ── src/scripts/shared-ui.js（全站公共交互脚本，按 __wc*Init 标记去重）──
  const projectSharedScripts = extractSharedScripts(allProjectScripts).shared;
  if (projectSharedScripts.length > 0) {
    files.push({
      path: "src/scripts/shared-ui.js",
      description: "公共交互脚本（全站共享，防重复初始化）",
      content: [
        `// 公共交互脚本（navbar/sidebar/tabs/pane/anchor/modal/drawer）`,
        `// 由 web-craft 脚手架生成器自动生成`,
        `// 全站一份：带 __wc*Init 幂等守卫，跨视图/跨页面重复调用安全`,
        ``,
        `export function initSharedUI() {`,
        ...(projectSharedScripts.map((s) => `  try { ${s} } catch(e) { console.warn('[shared-ui]', e); }`)),
        `}`,
      ].join("\n"),
    });
  }

  // ── src/styles/global.css ─────────────────────────────
  // 站点主题令牌（S2）：有主题时 :root{--wc-*} 置于全局样式最前；无主题零注入。
  const themeCss = buildSceneThemeCSS(scene.theme);
  files.push({
    path: "src/styles/global.css",
    description: "全局样式",
    content: [
      ...(themeCss ? [themeCss, ``] : []),
      `* {`,
      `  margin: 0;`,
      `  padding: 0;`,
      `  box-sizing: border-box;`,
      `}`,
      ``,
      `html, body, #app {`,
      `  width: 100%;`,
      `  height: 100%;`,
      `}`,
      ``,
      `body {`,
      `  font-family: ${canvas.fontFamily};`,
      `  background: ${canvas.background};`,
      `  -webkit-font-smoothing: antialiased;`,
      `  -moz-osx-font-smoothing: grayscale;`,
      `}`,
      ``,
      `a {`,
      `  color: inherit;`,
      `  text-decoration: none;`,
      `}`,
    ].join("\n"),
  });

  // ── .gitignore ────────────────────────────────────────
  files.push({
    path: ".gitignore",
    description: "Git 忽略规则",
    content: [
      `node_modules`,
      `dist`,
      `dist-ssr`,
      `*.local`,
      `.DS_Store`,
    ].join("\n"),
  });

  // ── README.md ──────────────────────────────────────────
  files.push({
    path: "README.md",
    description: "项目说明",
    content: [
      `# ${projectName}`,
      ``,
      projectDesc ? `> ${projectDesc}` : `> 由 web-craft 脚手架生成器自动生成`,
      ``,
      `## 技术栈`,
      ``,
      `- Svelte 4`,
      `- Vite 5`,
      ``,
      `## 快速开始`,
      ``,
      `\`\`\`bash`,
      `npm install`,
      `npm run dev`,
      `npm run build`,
      `\`\`\``,
      ``,
      `## 视图 → 文件映射`,
      ``,
      ...views.map((v) => `- \`${v.routePath}\`（hash #/${v.fileName}）→ src/pages/${v.componentName}.svelte (${v.name})`),
    ].join("\n"),
  });

  return files;
};
