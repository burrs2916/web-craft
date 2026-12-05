import i18n from "../core/i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { generateHTML, generateProjectScaffold } from "../codegen";
import { collectCustomIconIds } from "../codegen/iconPipeline";
import type { GeneratedPage, CodegenFramework } from "../codegen/types";
import type { ProjectFile } from "../codegen/scaffold/types";
import type { SceneDSL } from "../types/scene";
import {
  cleanOutputDirArgs,
  resolveSceneFramework,
  type CodegenChain,
} from "./frameworkPreference";
import { resolveProjectDirName } from "../codegen/scaffold/utils";
import { withEchartsAsset } from "../codegen/echartsAsset";
import { iconsApi } from "./tauri";
import {
  parseWriteConflict,
  formatWriteConflictMessage,
  PublishConflictError,
  type WriteConflictDto,
} from "./codegenGuard";
import logger from "../utils/logger";

/**
 * 代码生成服务 — 预览、发布、构建和部署的业务编排层
 *
 * 预览：生成完整多文件工程 + CDN HTML（index.html 可即时预览，工程文件供查看编辑）
 * 发布：完整工程脚手架 → 写入 {localWorkDir}/{projectDirName}/（目录名=英文工程名，专业、可维护、可部署）
 * 构建：在 scaffold 目录运行 npm install + build → 产出 dist/（static-html 直接复制）
 * 部署：将 dist/ 上传到远端服务器（蓝绿部署 + Nginx 代理）
 *
 * 全链路：codegen → scaffold → build → dist/ → deploy
 */

const PREVIEW_FALLBACK_DIR = "web-craft-preview";

/**
 * 生成发布自检诊断文件（不进入页面）。
 * 排查"表单容器/监听组件的子组件在发布产物中缺失/不可见"时，
 * 该文件如实记录：每个 form-container 的真实 children 引用、每个表单字段的 parentId/visible/layerId。
 * 文件写入 {localWorkDir}/{framework}/_wc_debug_form.json。
 */
function buildFormDebugJson(scene: SceneDSL): string {
  const comps = (scene.views ?? []).flatMap((v) => v.components ?? []);
  const typeSet = new Set<string>();
  comps.forEach((c) => typeSet.add(c.type));
  const formContainers = comps
    .filter((c) => c.type === "form-container")
    .map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parentId ?? null,
      layerId: c.layerId,
      visible: c.visible !== false,
      childRefs: c.children ?? [],
      config: c.config ?? {},
    }));
  const fields = comps
    .filter((c) => /^(form-input|form-textarea|form-select|form-checkbox|form-radio|form-date|form-number|form-switch)$/.test(c.type))
    .map((c) => ({
      id: c.id,
      type: c.type,
      name: c.name,
      parentId: c.parentId ?? null,
      layerId: c.layerId,
      visible: c.visible !== false,
    }));
  return JSON.stringify(
    {
      totalComponents: comps.length,
      componentTypes: Array.from(typeSet).sort(),
      formContainerCount: formContainers.length,
      formFieldsCount: fields.length,
      formContainers,
      fields,
      hint:
        formContainers.length === 0
          ? i18n.t("services:codegenService.s_1")
          : fields.length === 0
            ? i18n.t("services:codegenService.s_2")
            : i18n.t("services:codegenService.s_3"),
    },
    null,
    2,
  );
}

/**
 * 预取场景引用的自定义图标（custom-{id} → data URL）
 * 批量接口只返回小图标，大图标按需单独取；非 Tauri 环境返回空表
 */
export async function resolveSceneIcons(scene: SceneDSL): Promise<Record<string, string>> {
  const ids = collectCustomIconIds(scene);
  if (ids.length === 0) return {};
  const out: Record<string, string> = {};
  try {
    const batch = await iconsApi.getCustomIconUrls();
    for (const id of ids) {
      const rawId = id.replace(/^custom-/, "");
      if (batch[rawId]) out[id] = batch[rawId];
    }
    await Promise.all(
      ids
        .filter((id) => !out[id])
        .map(async (id) => {
          try {
            const rawId = id.replace(/^custom-/, "");
            const url = await iconsApi.getCustomIconUrl(rawId);
            if (url) out[id] = url;
          } catch {
            // 单个图标缺失不影响整体生成
          }
        }),
    );
  } catch (error) {
    logger.warn("CodegenService", "resolveSceneIcons failed", { error });
  }
  return out;
}

/**
 * 获取场景绑定的本地工作目录（绝对路径），未设置则返回 null
 */
function getLocalWorkDir(scene: SceneDSL): string | null {
  const dir = scene.metadata?.localWorkDir;
  return typeof dir === "string" && dir.length > 0 ? dir : null;
}

/**
 * 生成成功后原子更新 workdir 级"活动模板"标记（第二十三轮）。
 *
 * 四个模板产物按 {workDir}/{framework}/ 隔离共存，但"当前用哪个"此前只有
 * scene.metadata.codegenFramework（场景级、藏 metadata、Agent 读不到）。
 * 标记写入后 project.json / preview_open 回包 / 部署 dist 解析都能读到全局事实。
 *
 * generation 权威关系（2026-11-28）：`.webcraft-manifest.json`（产物目录内，
 * clean_output_dir 每轮递增）是权威计数器，标记写入时 Rust 侧读取并沿用其值，
 * 避免两套计数器在同一动作链里各自 +1 漂移。outputDir 必须传本轮真实产物目录。
 *
 * 非致命：标记失败只记 warn，绝不阻断产物生成（元数据不该拖垮产物本身）。
 * 只在有 localWorkDir 时写（app_data 沙箱预览无 workDir，不落标记）。
 */
async function markActiveFramework(
  scene: SceneDSL,
  framework: CodegenFramework,
  chain: CodegenChain,
  outputDir?: string,
): Promise<void> {
  const workDir = getLocalWorkDir(scene);
  if (!workDir) return;
  try {
    await invoke("mark_active_framework", {
      workDir,
      framework,
      sceneId: scene.id,
      chain,
      outputDir: outputDir ?? null,
    });
  } catch (err) {
    logger.warn("CodegenService", "mark_active_framework failed (non-fatal)", { error: err, workDir, framework });
  }
}

/** 所有支持的框架列表（单一真源在 services/frameworkPreference.ts） */

/**
 * Clean the output directory with ownership facts attached.
 *
 * The Rust manifest records sceneId / chain / generation / baseHash so a write
 * belonging to a different scene or framework cannot silently wipe another
 * chain's artifacts. On mismatch Rust returns WC_WRITE_CONFLICT with a
 * structured report; publishScene feeds it into the existing diff-confirm
 * dialog and retries with allowOwnerChange=true only after explicit approval.
 * `clean_output_dir` is the single choke point — every chain calls it before
 * writing any file.
 */
async function prepareOutputDir(
  scene: SceneDSL,
  dir: string,
  framework: CodegenFramework,
  chain: CodegenChain,
  allowOwnerChange: boolean,
  force: boolean = false,
): Promise<void> {
  try {
    await invoke("clean_output_dir", cleanOutputDirArgs(scene, dir, framework, chain, allowOwnerChange, force));
  } catch (err) {
    // Ownership mismatch is reported with the same wire shape as a foreign-file
    // conflict, so the existing diff-confirm dialog can present it unchanged.
    const conflict = parseWriteConflict(err);
    if (conflict) throw new PublishConflictError([conflict]);
    throw err;
  }
}

/**
 * 历史产物目录迁移（2026-11-23 目录=英文工程名）：
 * 旧约定产物在 {workDir}/{framework}/（如 web_test/react/），新约定改为
 * {workDir}/{projectDirName}/（如 web_test/burrs-web/）。预览/发布前
 * best-effort mv 整目录改名（保留用户产物内容），目标已存在 / 旧目录不存在
 * / IO 失败均为正常状态，绝不阻断主流程。
 */
async function migrateLegacyProductDir(
  scene: SceneDSL,
  framework: CodegenFramework,
): Promise<void> {
  const workDir = getLocalWorkDir(scene);
  if (!workDir) return;
  const dirName = resolveProjectDirName(scene);
  if (dirName === framework) return; // 目录名恰好等于模板名，无需迁移
  const legacyDir = `${workDir}/${framework}`;
  const targetDir = `${workDir}/${dirName}`;
  try {
    await invoke("rename_scene_workdir", { oldPath: legacyDir, newPath: targetDir });
    logger.info("CodegenService", "legacy product dir migrated to project-name dir", {
      legacyDir,
      targetDir,
    });
  } catch {
    // 旧目录不存在 / 目标已存在：正常状态，静默继续
  }
}

/**
 * 计算预览输出目录
 * - 有 localWorkDir：{localWorkDir}/{projectDirName}/  （目录名=英文工程名，绝对路径）
 * - 无 localWorkDir：web-craft-preview/{sceneId}/{framework}  （app_data 沙箱内部路径，用户不可见）
 */
function resolvePreviewDir(scene: SceneDSL, framework: CodegenFramework): string {
  const workDir = getLocalWorkDir(scene);
  if (workDir) {
    return `${workDir}/${resolveProjectDirName(scene)}`;
  }
  return `${PREVIEW_FALLBACK_DIR}/${scene.id}/${framework}`;
}

/**
 * 计算发布输出目录（与预览同口径）
 * - 有 localWorkDir：{localWorkDir}/{projectDirName}/  （目录名=英文工程名，绝对路径）
 * - 无 localWorkDir：web-craft-preview/{sceneId}/{framework}  （app_data 沙箱内部路径）
 */
function resolvePublishDir(scene: SceneDSL, framework: CodegenFramework): string {
  const workDir = getLocalWorkDir(scene);
  if (workDir) {
    return `${workDir}/${resolveProjectDirName(scene)}`;
  }
  return `${PREVIEW_FALLBACK_DIR}/${scene.id}/${framework}`;
}

/**
 * 预览场景 — 生成 CDN 独立 HTML 并在本地打开
 *
 * 预览目录包含两部分：
 * 1. 完整多文件工程结构（package.json、src/、构建配置等）— 供查看和编辑
 * 2. CDN 独立 HTML（index.html）— 自包含、可即时通过 HTTP 服务器打开预览
 *
 * CDN HTML 作为 index.html 覆盖 scaffold 的 Vite 入口 index.html，
 * 这样用户既能即时预览效果，又能在目录中看到/编辑完整工程文件。
 *
 * @param framework 模板框架（vue/react/angular/static-html）
 * @param includeDebug 可选：附带 _wc_debug_form.json 自检诊断文件（默认不带）
 */
export async function previewScene(
  scene: SceneDSL,
  options?: {
    viewId?: string;
    framework?: CodegenFramework;
    includeDebug?: boolean;
    chain?: CodegenChain;
    allowOwnerChange?: boolean;
    /**
     * 测试态强势清空 foreign 目录（默认 false）。仅 Agent API preview_open
     * 显式 {force:true} 时透传；编辑器手动预览永远不带，保持写保护。
     */
    force?: boolean;
  },
): Promise<{ pages: GeneratedPage[]; previewUrl: string }> {
  // Single source of truth: explicit per-call override > scene.metadata > default.
  const framework = resolveSceneFramework(scene, options?.framework);
  const chain = options?.chain ?? "editor";
  const outputDir = resolvePreviewDir(scene, framework);
  // legacy 框架目录 → 英文工程名目录迁移（best-effort，绝不阻断）
  await migrateLegacyProductDir(scene, framework);
  logger.info("CodegenService", "previewScene start", {
    sceneId: scene.id,
    framework,
    chain,
    outputDir,
    viewCount: scene.views?.length ?? 0,
  });

  // 1. 清空输出目录，确保不残留旧文件（manifest 化清理，他人目录会被 Rust 侧拒绝）
  //    force=true 仅来自 Agent API 测试态显式授权，编辑器预览永远 false。
  await prepareOutputDir(scene, outputDir, framework, chain, options?.allowOwnerChange === true, options?.force === true);

  // 1b. 2026-11-23：产物目录 = {workDir}/{英文工程名}/，一个场景只有一个产物
  //     目录，"其他框架目录"的概念已退役；本场景目录以外的任何东西都不碰。

  // 2. 预取自定义图标（custom-{id} → data URL）
  const iconData = await resolveSceneIcons(scene);

  // 3. 生成完整多文件工程结构（scaffold，包含 Vite 入口 index.html）
  const scaffoldFiles = generateProjectScaffold(scene, framework, iconData);
  // 自检诊断文件：仅在显式开启时附带，预览产物保持干净
  if (options?.includeDebug) {
    scaffoldFiles.push({ path: "_wc_debug_form.json", content: buildFormDebugJson(scene) });
  }
  // echarts 组件场景：补写本地库文件（CDN 预览 HTML 与 scaffold 同目录，相对路径共用）
  const scaffoldFilesFull = withEchartsAsset(scaffoldFiles);

  // 4. 写入工程文件到框架根目录（与 publish 路径一致，确保 buildProject 可直接使用）
  // localWorkDir 模式下 outputDir 在用户目录内：同名他人文件会被 Rust 门禁拒绝
  // （app_data 沙箱预览不受影响），这里翻译成人话，绝不静默覆盖用户文件。
  try {
    for (const file of scaffoldFilesFull) {
      await invoke("write_preview_file", {
        dir: outputDir,
        filename: file.path,
        content: file.content,
      });
    }
  } catch (err) {
    const conflict = parseWriteConflict(err);
    if (conflict) {
      throw new Error(
        i18n.t(`services:codegenService.t_4`, { p0: formatWriteConflictMessage(conflict) }) +
          i18n.t(`services:codegenService.t_5`),
      );
    }
    throw err;
  }
  logger.info("CodegenService", "previewScene scaffold files written", {
    fileCount: scaffoldFilesFull.length,
    outputDir,
  });

  // 5. 生成 CDN 预览 HTML（自包含，可即时打开），合并为单个 preview.html
  const pages = generateHTML(scene, {
    framework,
    preview: true,
    iconData,
  });

  // 预览模式：将所有视图合并到单个 preview.html，支持 SPA 式内容切换
  const combinedPage = combinePreviewPages(pages);

  // viewId 模式：跳转到指定视图（合并后通过 URL hash 实现）
  if (options?.viewId) {
    const previewUrl = await writePreviewFiles([combinedPage], outputDir);
    await markActiveFramework(scene, framework, chain, outputDir);
    try { await invoke("open_in_finder", { dir: outputDir }); } catch {}
    return { pages: [combinedPage], previewUrl };
  }

  const previewUrl = await writePreviewFiles([combinedPage], outputDir);
  await markActiveFramework(scene, framework, chain, outputDir);

  // 预览目录也包含完整工程结构，打开 Finder 让用户可见
  try {
    await invoke("open_in_finder", { dir: outputDir });
  } catch (err) {
    logger.warn("CodegenService", "open_in_finder failed (non-fatal)", { error: err, dir: outputDir });
  }

  logger.info("CodegenService", "previewScene done", { pageCount: 1, previewUrl, outputDir });
  return { pages: [combinedPage], previewUrl };
}

/**
 * 发布场景 — 生成完整工程脚手架并写入输出目录
 *
 * 生成包含 package.json、构建配置、路由、页面骨架的完整前端工程，
 * 用户可进入目录执行 npm install && npm run dev 启动项目。
 *
 * 输出目录默认为场景绑定的 localWorkDir/{framework}/。
 *
 * @param framework 模板框架（vue/react/angular/static-html）
 * @param outputDir 可选的自定义输出目录，覆盖默认计算逻辑
 * @param includeDebug 可选：附带 _wc_debug_form.json 自检诊断文件（默认不带，排查组件缺失时手动开启）
 * @param overwriteConfirmed 可选：用户已在 diff 确认弹窗批准「保留原件并覆盖」。
 *   缺省 false —— 写入前先跑冲突预检，撞到非本工具文件抛 PublishConflictError，
 *   且抛错时尚未清理/写入任何字节（取消等价于没点过发布，刀 2d 契约）。
 */
export async function publishScene(
  scene: SceneDSL,
  options?: {
    framework?: CodegenFramework;
    outputDir?: string;
    includeDebug?: boolean;
    overwriteConfirmed?: boolean;
    chain?: CodegenChain;
    /** 测试态强势清空 foreign 目录（默认 false，仅 Agent 显式授权）。 */
    force?: boolean;
  },
): Promise<{ files: ProjectFile[]; outputDir: string }> {
  // Single source of truth: explicit per-call override > scene.metadata > default.
  const framework = resolveSceneFramework(scene, options?.framework);
  const chain = options?.chain ?? "editor";
  const confirmed = options?.overwriteConfirmed === true;
  const dir = options?.outputDir ?? resolvePublishDir(scene, framework);
  // legacy 框架目录 → 英文工程名目录迁移（仅默认目录模式；自定义 outputDir 不动用户路径）
  if (!options?.outputDir) {
    await migrateLegacyProductDir(scene, framework);
  }
  logger.info("CodegenService", "publishScene start", {
    sceneId: scene.id,
    framework,
    chain,
    outputDir: dir,
    overwriteConfirmed: confirmed,
  });

  // 1. 纯生成（不落盘、不清理）：预检必须发生在任何磁盘动作之前。
  //    生成对目录现状无依赖（纯函数 + 只读图标库），先清后清结果一致。
  const iconData = await resolveSceneIcons(scene);
  const files = generateProjectScaffold(scene, framework, iconData);
  // 自检诊断文件：仅在显式开启时附带（排查组件缺失用），正常发布产物保持干净
  if (options?.includeDebug) {
    files.push({
      path: "_wc_debug_form.json",
      content: buildFormDebugJson(scene),
    });
  }
  // echarts 组件场景：补写本地库文件（不再依赖 CDN）
  const filesFull = withEchartsAsset(files);

  // 2. 写前预检（刀 2d）：一次性列出全部「同名但非本工具生成」的冲突文件，
  //    交给 UI 弹 diff 确认。归属裁决与真实写入同一套 Rust 规则（decide_write），
  //    前端不建第二套判断；app_data 沙箱目录 Rust 侧天然零冲突。
  if (!confirmed) {
    const conflicts = await checkPublishConflicts(filesFull, dir, {
      sceneId: scene.id,
      framework,
      chain,
    });
    if (conflicts.length > 0) {
      logger.warn("CodegenService", "publish blocked by pre-write conflict check", {
        conflictCount: conflicts.length,
        rels: conflicts.map((c) => c.rel),
        dir,
      });
      throw new PublishConflictError(conflicts);
    }
  }

  // 3. 预检通过（或用户已确认）→ 清理 + 写入。
  //    清空输出目录，确保不残留旧文件（manifest 化清理，他人目录会被 Rust 侧拒绝）
  await prepareOutputDir(scene, dir, framework, chain, confirmed, options?.force === true);

  // 2026-11-23 目录=英文工程名后不再清理"其他框架目录"：一个场景只有一个产物
  // 目录，跨框架清理在该布局下只会误删同场景的历史产物（2026-11-23 实测把
  // legacy react/ 目录清空）；跨场景目录本就被 Rust 归属锁保护。

  // 用户确认过的冲突：allowOverwrite 触 Rust 侧「.orig 首备优先 + 覆盖写」
  await writeProjectFiles(filesFull, dir, confirmed);
  await markActiveFramework(scene, framework, chain, dir);

  // 生成完成后自动在文件管理器中打开目录，让用户立即可见
  try {
    await invoke("open_in_finder", { dir });
  } catch (err) {
    logger.warn("CodegenService", "open_in_finder failed (non-fatal)", { error: err, dir });
  }

  logger.info("CodegenService", "publishScene done", { fileCount: filesFull.length, outputDir: dir, framework });
  return { files: filesFull, outputDir: dir };
}

/**
 * 仅生成 HTML（不写入文件）— 供 UI 层直接使用（CDN 模式）
 */
export function generateSceneHTML(
  scene: SceneDSL,
  preview: boolean = false,
): GeneratedPage[] {
  return generateHTML(scene, {
    framework: resolveSceneFramework(scene),
    preview,
  });
}

// ── 文件写入 ──────────────────────────────────────────────

/**
 * 将多视图页面合并为单个 preview.html，支持 SPA 式内容切换。
 * 每个视图的 body 内容包裹在 <div data-view-id="xxx"> 中，
 * 菜单链接用 data-view-link="viewId" 触发 JS 切换。
 */
export function combinePreviewPages(pages: GeneratedPage[]): GeneratedPage {
  if (pages.length <= 1) {
    return { ...pages[0], filename: "preview.html" };
  }

  const firstPage = pages[0];

  // 提取每个页面的 body 内容（用 lastIndexOf 精确定位 </body>，避免被脚本中的字符串误导）
  const viewDivs = pages.map((page, i) => {
    const html = page.html;
    const bodyOpen = html.match(/<body[^>]*>/i);
    const bodyCloseIdx = html.lastIndexOf("</body>");
    let bodyContent = "";
    if (bodyOpen && bodyCloseIdx > bodyOpen.index!) {
      bodyContent = html.slice(bodyOpen.index! + bodyOpen[0].length, bodyCloseIdx).trim();
    }
    const viewId = page.viewId ?? `view-${i}`;
    const display = i === 0 ? "" : "display:none";
    return `  <div data-view-id="${viewId}" style="${display}">\n    ${bodyContent}\n  </div>`;
  });

  // 视图切换脚本（rejection guard 已在各框架模板 <head> 最早注入，这里不需要再重复）
  // ⚠️ 2026-11-20 修复「编辑区有 footer / 预览只有首页有」：
  // 非首页视图 div 初始 display:none → viewport fit 的隐藏守卫（viewport.ts:76）跳过，
  // 该页 .page 高度从未按内容撑开、贴底页脚占位也从未累加。切页原先只改 display，
  // 是 style 属性变更（非 childList/subtree、非 resize）→ fit 不重跑 → footer 塌陷不可见。
  // 统一修法：切页完成后派发 resize，复用 fit 已挂的 resize→schedule→rAF 链路重算当前页。
  // 这是通用修复 —— 一切依赖"内容自适应高度"的组件（footer/长内容/图表）切页后都会重算，
  // 不再只针对某一个组件打补丁。dispatch 同步、fit 经 rAF 延迟到下一帧，那时 display 已切换完毕。
  const switcherScript = `<script>(function(){function init(){var views=document.querySelectorAll('[data-view-id]');function switchTo(targetId){views.forEach(function(v){v.style.display=v.getAttribute('data-view-id')===targetId?'':'none'});try{window.dispatchEvent(new Event('resize'))}catch(e){}}document.addEventListener('click',function(e){var link=e.target.closest('[data-view-link]');if(!link)return;e.preventDefault();var targetId=link.getAttribute('data-view-link');switchTo(targetId);history.replaceState(null,'','#'+targetId)});window.addEventListener('hashchange',function(){var h=location.hash.slice(1);if(h)switchTo(h)});var initialHash=location.hash.slice(1);if(initialHash)switchTo(initialHash)}if(document.readyState!=='loading')init();else document.addEventListener('DOMContentLoaded',init)})()</script>`;

  // 用 lastIndexOf 精确替换 body 内容，避免正则非贪婪匹配被脚本字符串误导
  const bodyOpenMatch = firstPage.html.match(/<body[^>]*>/i);
  const bodyCloseIdx = firstPage.html.lastIndexOf("</body>");
  let combinedHtml: string;
  if (bodyOpenMatch && bodyCloseIdx > bodyOpenMatch.index!) {
    const before = firstPage.html.slice(0, bodyOpenMatch.index! + bodyOpenMatch[0].length);
    const after = firstPage.html.slice(bodyCloseIdx);
    combinedHtml = before + "\n" + viewDivs.join("\n") + "\n" + switcherScript + "\n" + after;
  } else {
    // fallback: 直接拼接
    combinedHtml = firstPage.html + "\n" + viewDivs.join("\n") + "\n" + switcherScript;
  }

  return {
    ...firstPage,
    filename: "preview.html",
    html: combinedHtml,
  };
}

/**
 * 写入预览文件到指定目录（CDN HTML 模式）
 */
async function writePreviewFiles(
  pages: GeneratedPage[],
  dir: string,
): Promise<string> {
  try {
    for (const page of pages) {
      await invoke("write_preview_file", {
        dir,
        filename: page.filename,
        content: page.html,
      });
    }

    const firstPage = pages[0];
    const previewUrl = await invoke<string>("get_preview_url", {
      dir,
      filename: firstPage.filename,
    });

    return previewUrl;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("CodegenService", "writePreviewFiles failed", { error: msg, dir });

    return `preview://${pages[0]?.filename ?? "index.html"}`;
  }
}

/**
 * 写入工程文件到输出目录（脚手架模式，支持嵌套路径）
 *
 * 每个文件的 path 是相对路径（如 "src/pages/Home.tsx"），
 * Rust 端 write_publish_file 会自动创建所需的父目录。
 */
async function writeProjectFiles(
  files: ProjectFile[],
  dir: string,
  allowOverwrite = false,
): Promise<void> {
  try {
    for (const file of files) {
      await invoke("write_publish_file", {
        dir,
        filename: file.path,
        content: file.content,
        allowOverwrite,
      });
    }
    logger.info("CodegenService", "writeProjectFiles done", { fileCount: files.length, dir });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 覆盖写冲突（adopted 写回保护）：转成结构化错误交给 diff 确认弹窗（刀 2d）。
    // 走到这里说明预检后被确认写入、或竞态窗口里新出现的同名他人文件；
    // 单文件冲突同样带完整 diff 报告，guard 确认后整段重试（幂等重放）。
    const conflict = parseWriteConflict(err);
    if (conflict) {
      logger.warn("CodegenService", "write blocked by foreign-file guard", {
        rel: conflict.rel,
        dir,
      });
      throw new PublishConflictError([conflict]);
    }
    logger.error("CodegenService", "writeProjectFiles failed", { error: msg, dir });
    throw new Error(`Failed to write project files: ${msg}`);
  }
}

/**
 * 发布预检 —— 写入前列出「会覆盖非本工具文件」的冲突清单（纯读，不落任何文件）。
 * adopted 接管项目发布前的 diff 确认弹窗（M4-B 向导批）以此为数据源。
 */
/** 仅生成（不落盘）：给"先给用户看冲突清单、再决定写不写"的调用方用（刀 89 工作台孪生出口）。 */
export async function previewPublishFiles(
  scene: SceneDSL,
  options?: { framework?: CodegenFramework },
): Promise<ProjectFile[]> {
  const iconData = await resolveSceneIcons(scene);
  return generateProjectScaffold(scene, resolveSceneFramework(scene, options?.framework), iconData);
}

/** Ownership facts forwarded to the Rust pre-write check (pure read, no disk writes). */
export interface OutputOwnerHint {
  sceneId: string;
  framework: CodegenFramework;
  chain: CodegenChain;
}

export async function checkPublishConflicts(
  files: ProjectFile[],
  dir: string,
  owner?: OutputOwnerHint,
): Promise<WriteConflictDto[]> {
  const raw = await invoke<unknown[]>("check_write_conflicts", {
    dir,
    files: files.map((f) => ({ filename: f.path, content: f.content })),
    ...(owner
      ? { sceneId: owner.sceneId, framework: owner.framework, chain: owner.chain }
      : {}),
  });
  return raw.filter(
    (c): c is WriteConflictDto =>
      typeof c === "object" && c !== null && typeof (c as WriteConflictDto).rel === "string",
  );
}

// ── Node.js 环境检查 ────────────────────────────────────────

export interface NodeCheckResult {
  nodeAvailable: boolean;
  npmAvailable: boolean;
  nodeVersion?: string;
  npmVersion?: string;
}

/**
 * 检查 Node.js 和 npm 是否可用
 */
export async function checkNodeAvailable(): Promise<NodeCheckResult> {
  return invoke<NodeCheckResult>("check_node_available");
}

// ── 构建管线 ────────────────────────────────────────────────

export interface BuildResult {
  success: boolean;
  framework: string;
  projectDir: string;
  distDir: string;
  fileCount: number;
  durationMs: number;
  error?: string;
  logs: string[];
}

export interface BuildProgress {
  step: string;
  message: string;
  percent: number;
}

/**
 * 构建项目 — 在 scaffold 目录运行 npm install + build，产出 dist/
 *
 * @param scene 场景
 * @param framework 框架
 * @param onProgress 构建进度回调
 * @returns 构建结果
 */
export async function buildProject(
  scene: SceneDSL,
  framework: CodegenFramework,
  onProgress?: (progress: BuildProgress) => void,
): Promise<BuildResult> {
  const workDir = getLocalWorkDir(scene);
  if (!workDir) {
    throw new Error(i18n.t("services:codegenService.s_6"));
  }

  const projectDirName = resolveProjectDirName(scene);
  const projectDir = `${workDir}/${projectDirName}`;
  const distDir = `${workDir}/${projectDirName}/dist`;

  logger.info("CodegenService", "buildProject start", { projectDir, framework, distDir });

  // 监听构建进度
  let unlisten: (() => void) | null = null;
  if (onProgress) {
    unlisten = await listen<BuildProgress>("build-progress", (event) => {
      onProgress(event.payload);
    });
  }

  try {
    const result = await invoke<BuildResult>("build_project", {
      dir: projectDir,
      framework,
      outputDist: distDir,
    });

    logger.info("CodegenService", "buildProject done", {
      success: result.success,
      fileCount: result.fileCount,
      durationMs: result.durationMs,
      distDir: result.distDir,
    });

    return result;
  } finally {
    if (unlisten) unlisten();
  }
}

// ── 全链路：发布 → 构建 → 部署 ──────────────────────────────

export interface FullPipelineResult {
  publish: { files: ProjectFile[]; outputDir: string };
  build: BuildResult;
  deployOutcome?: unknown;
}

/**
 * 全链路：生成脚手架 → 构建 → 部署
 *
 * 1. publishScene: 生成完整工程到 {localWorkDir}/{framework}/
 * 2. buildProject: npm install + build → {localWorkDir}/dist/
 * 3. site_deploy: 上传 dist/ 到远端服务器（蓝绿部署 + Nginx）
 *
 * @param scene 场景
 * @param framework 框架
 * @param onProgress 进度回调（含 build 和 deploy 阶段）
 * @param options 可选：overwriteConfirmed —— 用户已在 diff 确认弹窗批准覆盖（刀 2d）
 * @returns 全链路结果
 */
export async function publishBuildAndDeploy(
  scene: SceneDSL,
  framework: CodegenFramework,
  onProgress?: (phase: "publish" | "build" | "deploy", progress: { step: string; message: string; percent: number }) => void,
  options?: { overwriteConfirmed?: boolean },
): Promise<FullPipelineResult> {
  // Phase 1: 发布（生成脚手架）
  onProgress?.("publish", { step: "publish", message: i18n.t("services:codegenService.message_7"), percent: 5 });
  const publishResult = await publishScene(scene, { framework, overwriteConfirmed: options?.overwriteConfirmed });
  onProgress?.("publish", { step: "publish-done", message: i18n.t("services:codegenService.message_8"), percent: 10 });

  // Phase 2: 构建
  onProgress?.("build", { step: "build-start", message: i18n.t("services:codegenService.message_9"), percent: 15 });
  const buildResult = await buildProject(scene, framework, (p) => {
    // 构建进度映射到 15%-80%
    const adjusted = {
      step: p.step,
      message: p.message,
      percent: 15 + Math.round(p.percent * 0.65),
    };
    onProgress?.("build", adjusted);
  });

  if (!buildResult.success) {
    throw new Error(i18n.t(`services:codegenService.t_11`, { p0: buildResult.error ?? i18n.t("services:codegenService.s_10") }));
  }

  // Phase 3: 部署（调用 site_deploy 命令）
  // 获取绑定的 siteId
  const siteId = scene.metadata?.boundSiteId as string | undefined;
  if (siteId) {
    onProgress?.("deploy", { step: "deploy-start", message: i18n.t("services:codegenService.message_12"), percent: 85 });
    try {
      const deployOutcome = await invoke("site_deploy", { siteId });
      onProgress?.("deploy", { step: "deploy-done", message: i18n.t("services:codegenService.message_13"), percent: 100 });
      return { publish: publishResult, build: buildResult, deployOutcome };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("CodegenService", "deploy failed", { error: msg });
      throw new Error(i18n.t(`services:codegenService.t_14`, { p0: msg }));
    }
  }

  // 无绑定站点 → 只返回构建结果
  onProgress?.("deploy", { step: "skip", message: i18n.t("services:codegenService.message_15"), percent: 100 });
  return { publish: publishResult, build: buildResult };
}
