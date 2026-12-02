/**
 * CanvasOpsHost —— AI ↔ 编辑器画布的常驻执行端（第四十四轮 · 刀 44 接通）。
 *
 * 补齐的正是此前缺失的"前端半"：Rust `canvas_ops` 工具发 `canvas-ops-request`，
 * 本组件把它交给纯执行器 `executeCanvasOps` 裁决并落到 editorStore 既有 action，
 * 再用命令 `canvas_ops_reply` 点对点回包（Rust 侧在途注册表 await 这个回包）。
 * 在它存在之前，AI 的每一次画布调用都只能等到 25s 超时（`WC_CANVAS_NO_EDITOR`）。
 *
 * 挂载位置：**只挂在网站编辑器窗口**（SceneEditor）。语义边界由 Rust 侧写死并在这里兑现——
 * 只作用于"编辑器当前打开的场景 + 活动视图"，不切页、不跨视图、不碰数据库与磁盘。
 *
 * 为什么写动作全部走 store 既有 action（而不是自己改 state）：
 * - `pushHistory` → 用户 Ctrl+Z 能撤销；
 * - `markDirty` → 编辑器自动保存链路（SceneEditor 1s 去抖）自然接管落库，
 *   本模块因此**没有**第二条写库通路；
 * - 图层级联、defaultChildren 展开、zIndex 计算、断点响应式等语义都在 store 里，
 *   自己实现一遍就是第二事实源（这条是本仓库的反推铁律）。
 */
import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { useEditorStore } from "../store/editorStore";
import { useDirtyStore } from "../store/editorStore/dirtyStore";
import type { SceneDSL } from "../types/scene";
import { useSceneStore } from "../store/sceneStore";
import { persistEditorStateToScene } from "../store/scenePersist";
import { deleteCheckpoint, getCheckpoint, listCheckpoints, saveAnchorCheckpoint, saveCheckpoint } from "../core/services/checkpoint.service";
import { mediaUpload, mediaImportRemote } from "../core/services/media.service";
import { agentSnapshotLabel, validateSnapshot } from "./snapshot";
import { applySnapshotToStore, captureSnapshot } from "./restore";
// 刀 74：asset_import 的裁决（参数合法 + 站点来源）住在 assetGate.ts —— 纯函数、可脱 Tauri 审。
import { runAssetImport } from "./assetGate";
// 刀 69 后本文件不再需要注册表/类型映射的 import —— 那些都随适配层进了 realCtx.ts。
import { executeCanvasOps, gateActionParams, resetWriteSideBreakpoint, type CanvasOpsReply, type CanvasOpsRequest } from "./executor";
import { getCanvasActionInvoker, gateInvokeAction, INVOKE_SAFE_ACTIONS, componentActionTypesOf } from "./invoker";
import { HOST_PING_EVENT, HOST_PONG_EVENT, type HostPing } from "./presence";
import { checkpointSourceOf } from "./source";
import { ORCHESTRATED_ACTIONS as ORCHESTRATED_NAMES, SCENE_WRITE_ACTIONS } from "./capabilities";
// Phase 9 (P0-3): publish/deploy closed loop — reuse the exact same Tauri commands
// the site wizard uses, never a second implementation of the deploy semantics.
import { listSites, deployCheck, listDeployments, deploySite } from "../core/services/cms.service";
// Architecture Phase 9 (P0-A): the reverse pipeline is now reachable from the
// external Agent API. Semantics stay in the pure reverseOps module; this host
// only wires the real Tauri commands / the wizard's deterministic pipeline.
import {
  gateReverseInspectArgs,
  gateReverseFromDirArgs,
  gateReverseRemapArgs,
  gateReverseApplyArgs,
  runReverseInspect,
  runReverseFromDir,
  runReverseRemap,
  runReverseApply,
  type ReverseDeps,
  type ReverseApplyDeps,
} from "./reverseOps";
import {
  startReverseCapture,
  getReverseCaptureStatus,
  closeReverseCapture,
  type ReverseCaptureStartInput,
} from "../reverse/capture/client";
// Phase 9 (P1): deterministic read-back of the published artefact. Reuse the
// SAME codegen chain as preview_open — never a second generator — and keep it
// side-effect free: no file writes, no preview window, no store mutation.
import { generateHTML } from "../codegen";
import { inferSiteMode } from "../codegen/shared/apiClient";
import type { CodegenFramework } from "../codegen/types";
import { combinePreviewPages, resolveSceneIcons } from "../services/codegenService";
import { isBackendDependentDefinition } from "../editor/data/backendRequirement";
import { resolveSceneFramework } from "../services/frameworkPreference";
import { inspectPreviewComputed, inspectPreviewDom } from "./previewArtifact";

/**
 * 执行器视角的适配层（toOps / layerToOps / registryDef / registryCatalog / buildCtx）
 * 第六十七轮 · 刀 69 移到 ./realCtx.ts —— 唯一原因是让同一条装配链能脱 Tauri 被测试驱动
 * （见 realCtx.ts 顶部说明）。本文件因此**只保留 Tauri 通路**：监听 request、编排异步动作
 * （检查点 / 素材 / 动作发射）、点对点回包。语义与搬迁前一字未改。
 */
import { buildCtx, type CanvasOpsHostProps } from "./realCtx";
import { componentRegistry } from "../editor/registryCore";
export type { CanvasOpsHostProps };

/* ────────────────── 刀 46：检查点（AI 写动作前的自动回滚点） ──────────────────
 * 为什么编排在 host 而不是执行器：执行器是**同步纯函数**（可脱 Tauri 单测），
 * 而检查点要读 DB（async invoke）并整份重建 store —— 那都是编排，不是语义裁决。
 * 词表仍由 Rust 单一事实源管着，非法动作到不了这里。
 */

/**
 * 会改动场景的写动作：执行前必须已存在一版可回退的快照。
 * 刀 47B 起视图类也在列 —— `addView/switchView` 会**清空历史栈**（views.ts:33/91），
 * 也就是说这些动作连 Ctrl+Z 都无法恢复，检查点是唯一的回退路径。
 */
const WRITE_ACTIONS = new Set<string>(SCENE_WRITE_ACTIONS);
const ORCHESTRATED_ACTIONS = new Set<string>(ORCHESTRATED_NAMES);

// 取景器住在 restore.ts（captureSnapshot）：AI 自动快照与用户手动存版必须同取景。

/**
 * 会话内撤销栈（scene_undo 用）：sceneId → 最近写动作的"写前快照"检查点 id 列表。
 * 模块级共享是安全的：栈键是 sceneId，恢复还有 sceneId 匹配闸门（WC_CP_SCENE_MISMATCH）。
 * 重启后栈清空 —— scene_undo 自动回退到检查点池里找"写前快照"兜底。
 */
const undoStacks = new Map<string, string[]>();

/** 撤销栈上限：与 agent 池深度（KEEP_AGENT=50）同量级，防会话超长时内存无限涨 */
const UNDO_STACK_CAP = 60;

/**
 * 恢复一个检查点到当前场景（checkpoint_restore / scene_undo 共用主流程）：
 * 读 payload → 校验 → 恢复前自动存版（恢复本身可撤销）→ 应用到编辑器。
 * 回包瘦身：只回元数据与 notes，**绝不回显 payload** —— 撤销的 token 成本 = 一次普通调用。
 */
async function restoreCheckpointById(sceneId: string, targetId: string, req: CanvasOpsRequest): Promise<CanvasOpsReply> {
  const base = { requestId: req.requestId, ok: true as const };
  const cp = await getCheckpoint(targetId);
  if (!cp) return { requestId: req.requestId, ok: false, error: `WC_CP_NOT_FOUND: 检查点 ${targetId} 不存在（先 checkpoint_list 看有哪些版本）` };
  if (cp.sceneId !== sceneId) return { requestId: req.requestId, ok: false, error: `WC_CP_SCENE_MISMATCH: 该检查点属于其他场景，拒绝恢复到当前场景` };
  const v = validateSnapshot(cp.payload);
  if (!v.ok) return { requestId: req.requestId, ok: false, error: v.error };
  const undoLabel = `恢复前自动存版 · ${cp.label}`;
  const guard = await saveCheckpoint({ sceneId, label: undoLabel, source: checkpointSourceOf(req.source), payload: captureSnapshot(undoLabel) }).catch(() => null);
  const notes = applySnapshotToStore(v.snapshot);
  if (v.notes.length > 0) notes.push(...v.notes);
  return { ...base, data: { restored: cp.id, restoredLabel: cp.label, guardCheckpoint: guard?.id ?? null, notes } };
}

/**
 * 发布成功 → 自动打"发布锚点"（source=anchor，分池裁剪中不被 agent/user 池挤占）。
 * 节流与失败兜底都在 saveAnchorCheckpoint（checkpoint.service）：60 秒内已创建过即跳过；
 * 锚点创建失败不阻断发布回包（fail-open，只少一版锚点，不少一条回执）。
 */
async function savePublishAnchor(sceneId: string, framework: string): Promise<string | null> {
  const label = `发布锚点 · ${framework}`;
  return saveAnchorCheckpoint(sceneId, label, captureSnapshot(label));
}

function argsOf(req: CanvasOpsRequest): Record<string, unknown> {
  return req.args && typeof req.args === "object" && !Array.isArray(req.args) ? (req.args as Record<string, unknown>) : {};
}

/** Query shape for the two read-only artefact actions; never reads args directly. */
interface ArtifactQuery {
  selector?: string;
  keys?: string[];
  maxNodes?: number;
  framework?: string;
}

/**
 * Shared implementation for preview_dom / preview_computed. It takes an
 * already-extracted query so each action's branch only consumes the argument
 * keys it actually declares in the capability registry (actionArgsParity
 * scans host.tsx branch-by-branch and would otherwise catch cross-consumption).
 * Zero side effects: no file writes, no preview window, no store mutation.
 */
async function previewArtifactReply(
  req: CanvasOpsRequest,
  sceneId: string,
  mode: "preview_dom" | "preview_computed",
  query: ArtifactQuery,
): Promise<CanvasOpsReply> {
  const scene = (useSceneStore.getState().scenes ?? []).find((s) => s.id === sceneId);
  if (!scene) {
    return { requestId: req.requestId, ok: false, error: `WC_PREVIEW_NO_SCENE: 场景 ${sceneId} 不在已载入列表（先用 scene_open / stage_editor）` };
  }
  try {
    const framework = resolveSceneFramework(
      scene,
      query.framework ? (query.framework as CodegenFramework) : undefined,
    );
    const iconData = await resolveSceneIcons(scene);
    const pages = generateHTML(scene, { framework, preview: true, iconData });
    const page = combinePreviewPages(pages);
    const facts = mode === "preview_dom"
      ? inspectPreviewDom(page.html, query)
      : inspectPreviewComputed(page.html, query);
    return {
      requestId: req.requestId, ok: true,
      data: {
        framework,
        filename: page.filename,
        viewCount: (scene.views ?? []).length,
        ...facts,
      },
    };
  } catch (e) {
    return { requestId: req.requestId, ok: false, error: `WC_PREVIEW_ARTIFACT_FAILED: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Reverse artifacts live under the active scene's bound workdir:
 * `{localWorkDir}/.webcraft/reverse/<jobId>/`. Reusing that root (instead of a
 * second invented location) keeps `reverse_job_*` commands, the wizard and the
 * built-in site_reverse tool reading the SAME files.
 */
function reverseWorkdirRoot(): string {
  const st = useSceneStore.getState();
  const scenes = (st.scenes ?? []) as unknown as Array<Record<string, unknown>>;
  const active = scenes.find((s) => s.id === st.activeSceneId) ?? scenes[0];
  const meta = (active?.metadata ?? {}) as Record<string, unknown>;
  return typeof meta.localWorkDir === "string" ? String(meta.localWorkDir) : "";
}

/**
 * reverse_apply 原地更新时允许被草稿替换的内容字段（身份字段一律保留：
 * id/name/metadata.categoryId/tags/thumbnail/status/publishedAt/绑定信息）。
 * 草稿没带的键不进 updates，避免 spread 把原值覆盖成 undefined。
 */
const REVERSE_APPLY_CONTENT_KEYS = [
  "views",
  "globalComponents",
  "editorComponents",
  "editorLayers",
  "activeViewId",
  "canvasConfig",
  "apiConfig",
  "theme",
  "dataSources",
] as const;

/** Real Tauri dependencies for the two reverse actions; every async side effect is injectable. */
function buildReverseDeps(root: string): ReverseDeps {
  const jobRoot = root || null;
  const artifactRead = async (jobId: string, rel: string): Promise<string | null> => {
    try {
      return await invoke<string>("reverse_artifact_read", { jobId, relPath: rel, jobRoot });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Missing artifact is a normal state (job not yet completed), not a failure.
      if (/not found|不存在|no such file|ENOENT/i.test(msg)) return null;
      throw e;
    }
  };
  return {
    workdirRoot: () => root,
    detectProject: (path) => invoke("site_detect_project", { path }),
    jobList: () => invoke("reverse_job_list"),
    jobScan: (jobId) => invoke("reverse_job_scan", { jobId, jobRoot }),
    artifactRead,
    startCapture: async (input) => ({ ...(await startReverseCapture(input as unknown as ReverseCaptureStartInput)) }),
    captureStatus: async (jobId) => ({ ...(await getReverseCaptureStatus(jobId)) }) as unknown as Record<string, unknown>,
    closeCapture: (jobId) => closeReverseCapture(jobId),
    runPipeline: async (jobId, workdirRoot, options) => {
      // Same three modules + same call order as ReversePipelineHost.runRequest:
      // one implementation, two consumers (wizard/AI tool and external agent).
      const [{ createJobIo }, { runDeterministicPipeline }, { createPipelineDeps }] = await Promise.all([
        import("../reverse/pipeline/artifactIo"),
        import("../reverse/pipeline/runPipeline"),
        import("../reverse/pipeline/registryBridge"),
      ]);
      const io = createJobIo(jobId, workdirRoot);
      const deps = await createPipelineDeps();
      // P2 资产内联：采集服务存活时把同源静态资源 fetch 成 data URI 写进 draft。
      // 仅 reverse_from_dir（有 capture 服务）传 assetBaseUrl；reverse_remap 不传 → 不内联。
      if (options?.assetBaseUrl) {
        const { makeLoopbackAssetResolver } = await import("../reverse/mapper/assetInline");
        deps.assetResolver = makeLoopbackAssetResolver(options.assetBaseUrl);
      }
      const out = await runDeterministicPipeline(
        { jobId, ...(options?.forceRuleRemap === true ? { forceRuleRemap: true } : {}) },
        io,
        deps,
      );
      // Flat, agent-readable facts. Never invent numbers the pipeline did not report.
      return {
        pages: out.ir.pages.length,
        views: out.scene.views?.length ?? 0,
        accepted: out.validation.stats.accepted,
        degraded: out.validation.stats.degraded,
        rejected: out.validation.stats.rejected,
        needsReview: out.report.needsReviewTotal,
        usedDiskBlocksMap: out.usedDiskBlocksMap,
        ruleRemapApplied: out.ruleRemapApplied,
        mergedLlmProposals: out.mergedLlmProposals,
        projectedUrlsRewritten: out.projectedUrlsRewritten,
        navLinksUpgraded: out.navLinksUpgraded,
        assetsInlined: out.assetsInlined,
        assetsFailed: out.assetsFailed,
        artifactsWritten: [...out.artifactsWritten],
      };
    },
    sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    now: () => Date.now(),
  };
}

// 恢复动作本身住在 restore.ts：AI 通道与编辑器按钮共用同一条路径（不可漂移）。

/** checkpoint_* 三个动作的应答（同步部分交给 executeCanvasOps 之外处理） */
async function handleOrchestratedAction(
  req: CanvasOpsRequest,
  sceneId: string | null,
  propsRef: { current: { sceneId: string | null; sceneName?: string } },
): Promise<CanvasOpsReply> {
  const base: CanvasOpsReply = { requestId: req.requestId, ok: true };
  const args = argsOf(req);

  // 刀 56（新任务·素材桥）：asset_import 把目标站的素材文件拷进**站点媒体库**
  // （media_upload 既有内核：哈希秒传、落 media/YYYY/MM/）。它不改当前场景，
  // 所以放在场景守卫之前 —— 但它必须有站点归属，没有站点就明确拒绝。
  // 刀 74：裁决（参数合法 + 站点来源）已抽到 assetGate.ts 纯函数，本文件只剩"放行后上传"
  // 这一段真 Tauri 编排 —— 闸门拒绝时连一次 media_upload 都不会发生，且可被测试数出来。
  if (req.action === "asset_import") {
    const gate = await runAssetImport(
      { args, sceneId, scenes: useSceneStore.getState().scenes ?? [] },
      mediaUpload,
      mediaImportRemote,
    );
    return { requestId: req.requestId, ...gate };
  }

  // Architecture Phase 9 (P0-A): reverse pipeline exposed to external agents.
  // Deliberately BEFORE the scene guard — reverse reads/writes the JOB dir, not
  // the live editor scene, and must work even when no scene is loaded. It only
  // needs a bound workdir to know where job artifacts live.
  if (
    req.action === "reverse_inspect" ||
    req.action === "reverse_from_dir" ||
    req.action === "reverse_remap" ||
    req.action === "reverse_apply"
  ) {
    const root = reverseWorkdirRoot();
    if (!root) {
      return {
        requestId: req.requestId, ok: false,
        error: "WC_REVERSE_NO_WORKDIR: 当前场景没有绑定工作目录（localWorkDir），反推产物无处落盘 —— 请先在「我的网站」给该站点指定工作目录",
      };
    }
    const deps = buildReverseDeps(root);
    if (req.action === "reverse_inspect") {
      const gate = gateReverseInspectArgs(args);
      if (!gate.ok) return { requestId: req.requestId, ok: false, error: gate.error };
      try {
        return { requestId: req.requestId, ok: true, data: await runReverseInspect(deps, gate.value) };
      } catch (e) {
        return { requestId: req.requestId, ok: false, error: `WC_REVERSE_INSPECT_FAILED: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    if (req.action === "reverse_from_dir") {
      const gate = gateReverseFromDirArgs(args);
      if (!gate.ok) return { requestId: req.requestId, ok: false, error: gate.error };
      try {
        const data = await runReverseFromDir(deps, gate.value);
        if (data.ok === false) {
          const { ok: _innerOk, error, ...rest } = data;
          return { requestId: req.requestId, ok: false, error: String(error), data: rest };
        }
        // 推进记忆语义（2026-11-18 纠偏）：记忆由**第三方 Agent 自己写**（调 memory_write），
        // 平台绝不代写——平台无法替 Agent 表达「它这一轮做了什么、下一步是什么」，
        // 代写出来的条目是噪音。回包里只提示 Agent 自行记录。
        return { requestId: req.requestId, ok: true, data: { ...data, reminder: "本轮反推完成：请自行调用 memory_write 记录进度（jobId、视图清单、下一步）。注意：IR 只是采集到的 DOM 骨架，source.json 的 localPath 指向构建产物仅供启动服务；全貌需直接读取 project.json.referenceDir 源码目录（路由/数据模块/组件模板），否则会遗漏源码里的业务数据与外链。" } };
      } catch (e) {
        return { requestId: req.requestId, ok: false, error: `WC_REVERSE_FROM_DIR_FAILED: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    if (req.action === "reverse_remap") {
      const gate = gateReverseRemapArgs(args);
      if (!gate.ok) return { requestId: req.requestId, ok: false, error: gate.error };
      try {
        const data = await runReverseRemap(deps, gate.value);
        if (data.ok === false) {
          const { ok: _innerOk, error, ...rest } = data;
          return { requestId: req.requestId, ok: false, error: String(error), data: rest };
        }
        return { requestId: req.requestId, ok: true, data };
      } catch (e) {
        return { requestId: req.requestId, ok: false, error: `WC_REVERSE_REMAP_FAILED: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    if (req.action === "reverse_apply") {
      const gate = gateReverseApplyArgs(args);
      if (!gate.ok) return { requestId: req.requestId, ok: false, error: gate.error };
      // 落库是 host 独有的副作用：复用向导同一条导入通道，不在这里另写一套
      // 解析 / 唯一化 / 元数据继承逻辑。reverseOps 只管闸门与诚实回包。
      const applyDeps: ReverseApplyDeps = {
        workdirRoot: () => root,
        artifactRead: deps.artifactRead,
        applySceneDraft: async (text, name, createNew) => {
          const { parseSceneDraftJson, prepareImportedScene } = await import("../reverse/pipeline/importScene");
          const draft = parseSceneDraftJson(text);
          if (!draft) throw new Error("scene.draft.json 解析失败：不是合法的反推场景草稿");
          const st = useSceneStore.getState();
          const scenes = st.scenes ?? [];
          const active = scenes.find((s) => s.id === st.activeSceneId) ?? null;
          const meta = active?.metadata ?? {};
          const prepared = prepareImportedScene(draft, {
            existingIds: new Set(scenes.map((s) => s.id)),
            name: name ?? draft.name,
            boundSiteId: typeof meta.boundSiteId === "string" ? meta.boundSiteId : null,
            localWorkDir: typeof meta.localWorkDir === "string" ? meta.localWorkDir : root,
            // P1-D 注册表终检：落库前全量普查组件类型 —— 反推产物不允许带编辑器
            // 不认识的 type 进画布（未知 type 原地降级 container + importNotes 留痕）
            registryHas: (t) => componentRegistry.has(t),
          });
          // 脏卡片治理（2026-11-20）：外部 Agent 对已绑定目录反推落库的默认语义是
          // "更新我的网站"，不是新建卡片。按 metadata.localWorkDir 匹配现有场景：
          // 唯一命中 → 原地更新（保留 id/name/metadata/boundSiteId/category/tags/
          // 发布状态，仅替换反推产物承载的内容字段）；多命中 → 拒绝不猜；零命中或
          // 显式 createNew:true → 新建（"新建网站→绑定目录→首次反推"的合法路径）。
          if (!createNew) {
            const matches = scenes.filter(
              (sc) => (sc.metadata as Record<string, unknown> | undefined)?.localWorkDir === root,
            );
            if (matches.length > 1) {
              throw new Error(
                `WC_REVERSE_IMPORT_AMBIGUOUS: 有 ${matches.length} 个场景绑定同一目录 ${root}（${matches.map((m) => m.name).join("、")}）。请先在「我的网站」清理重复卡片，本动作不推断落库目标`,
              );
            }
            if (matches.length === 0) {
              // 硬保证（2026-11-20）：Agent API 通道绝不静默新建卡片。零命中 =
              // 该目录没有已绑定的网站，落库无目标；新建必须由 Agent 显式声明
              // createNew:true（且过 create_scene 的一目录一活场景闸门）。
              throw new Error(
                `WC_REVERSE_IMPORT_NO_TARGET: 目录 ${root} 没有已绑定的网站卡，默认语义不新建卡片（防止产生冗余卡片）。若用户确实要求新建网站，请显式传 createNew:true 重试`,
              );
            }
            if (matches.length === 1) {
              const target = matches[0];
              // 内容字段按草稿实际携带逐键替换；草稿没带的键不传，避免把原值清空。
              // 审计链（metadata.reverse 含 importNotes/溯源）刷新为本次导入产物。
              const nextMetadata: Record<string, unknown> = { ...(target.metadata ?? {}) };
              if (prepared.metadata && typeof prepared.metadata.reverse === "object") {
                nextMetadata.reverse = prepared.metadata.reverse;
              }
              const updates: Record<string, unknown> = { metadata: nextMetadata };
              for (const k of REVERSE_APPLY_CONTENT_KEYS) {
                if (prepared[k] !== undefined) updates[k] = prepared[k];
              }
              await st.updateScene(target.id, updates as Partial<SceneDSL>);
              void st.loadScenes();
              return {
                sceneId: target.id,
                name: target.name,
                mode: "updated",
                viewCount: prepared.views?.length ?? 0,
                componentCount:
                  (prepared.views ?? []).reduce((n, v) => n + (v.components?.length ?? 0), 0) +
                  (prepared.globalComponents?.length ?? 0),
                note: "已原地更新绑定同目录的现有网站；未新建卡片，发布状态等身份字段原样保留",
              };
            }
          }
          const created = await st.createScene(prepared);
          void st.loadScenes();
          return {
            sceneId: created.id,
            name: created.name,
            mode: "created",
            viewCount: created.views?.length ?? 0,
            componentCount:
              (created.views ?? []).reduce((n, v) => n + (v.components?.length ?? 0), 0) +
              (created.globalComponents?.length ?? 0),
            note: "createScene 已把新场景设为活动场景（既有 store 语义）",
          };
        },
      };
      try {
        const data = await runReverseApply(applyDeps, gate.value);
        if (data.ok === false) {
          const { ok: _innerOk, error, ...rest } = data;
          return { requestId: req.requestId, ok: false, error: String(error), data: rest };
        }
        return { requestId: req.requestId, ok: true, data };
      } catch (e) {
        return { requestId: req.requestId, ok: false, error: `WC_REVERSE_APPLY_FAILED: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    // reverse_from_dir 已在本块上方独立分支处理（含成功后自动写推进记忆）。
    return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ACTION: 未知反推动作" };
  }

  // ───── 第十九轮：推进记忆（agent_memory_write/read，文件 IO 在 Rust 侧）─────
  // 与 reverse 同源取 workDir（活动场景 localWorkDir）；放在场景守卫之前，
  // 记忆写的是 {workDir}/agent-memory/，不触场景与数据库。两个动作各立分支
  // （actionArgsParity 的 host 扫描器按 req.action === 行切段，复合分支会串键）。
  if (req.action === "memory_write") {
    const root = reverseWorkdirRoot();
    if (!root) {
      return {
        requestId: req.requestId, ok: false,
        error: "WC_MEMORY_NO_WORKDIR: 当前场景没有绑定工作目录（localWorkDir），记忆无处落盘 —— 请先绑定站点工作目录",
      };
    }
    const content = typeof args.content === "string" ? args.content : "";
    if (!content.trim()) {
      return { requestId: req.requestId, ok: false, error: "WC_MEMORY_EMPTY: memory_write 需要 {content}（这一轮做了什么、改了什么、下一步）" };
    }
    try {
      const data = await invoke("agent_memory_write", {
        workDir: root,
        content,
        tag: typeof args.tag === "string" ? args.tag : undefined,
        date: typeof args.date === "string" ? args.date : undefined,
      });
      return { requestId: req.requestId, ok: true, data };
    } catch (e) {
      return { requestId: req.requestId, ok: false, error: `WC_MEMORY_FAILED: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  if (req.action === "memory_read") {
    const root = reverseWorkdirRoot();
    if (!root) {
      return {
        requestId: req.requestId, ok: false,
        error: "WC_MEMORY_NO_WORKDIR: 当前场景没有绑定工作目录（localWorkDir），记忆无处读取 —— 请先绑定站点工作目录",
      };
    }
    try {
      const data = await invoke("agent_memory_read", {
        workDir: root,
        date: typeof args.date === "string" ? args.date : undefined,
        latestOnly: args.latestOnly === true,
      });
      return { requestId: req.requestId, ok: true, data };
    } catch (e) {
      return { requestId: req.requestId, ok: false, error: `WC_MEMORY_FAILED: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  // Phase 9 (P0-3): publish/deploy closed loop for external agents.
  // Site-level operations (not scene writes) sit BEFORE the scene guard, like
  // asset_import / reverse ops. Rust guardrails still apply: site_deploy is
  // destructive -> confirm:true + auto checkpoint + audit.jsonl.
  if (
    req.action === "site_list" ||
    req.action === "site_deploy_check" ||
    req.action === "deployment_list" ||
    req.action === "site_deploy"
  ) {
    const siteId = typeof args.siteId === "string" ? args.siteId.trim() : "";
    if (req.action !== "site_list" && !siteId) {
      return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: 该动作需要 {siteId}（先用 site_list 取站点清单）" };
    }
    // Defensive double-check: Rust guardrails::check_confirm is authoritative.
    if (req.action === "site_deploy" && args.confirm !== true) {
      return { requestId: req.requestId, ok: false, error: "WC_GUARD_CONFIRM_REQUIRED: site_deploy 是破坏性动作，必须带 confirm:true" };
    }
    try {
      let data: unknown;
      if (req.action === "site_list") data = await listSites();
      else if (req.action === "site_deploy_check") data = await deployCheck(siteId);
      else if (req.action === "deployment_list") data = await listDeployments(siteId);
      else data = await deploySite(siteId);
      return { requestId: req.requestId, ok: true, data };
    } catch (e) {
      return { requestId: req.requestId, ok: false, error: `WC_DEPLOY_FAILED: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  if (!sceneId) return { requestId: req.requestId, ok: false, error: "WC_CANVAS_NO_SCENE: 编辑器没有载入场景" };

  // Phase 9 (P1-3): prove "my config change landed in the published HTML".
  // Deliberately TWO branches: each consumes only the args keys it declares in
  // the capability registry (see actionArgsParity.test.ts branch scanner).
  if (req.action === "preview_dom") {
    return previewArtifactReply(req, sceneId, "preview_dom", {
      selector: typeof args.selector === "string" ? args.selector : undefined,
      maxNodes: typeof args.maxNodes === "number" ? args.maxNodes : undefined,
      framework: typeof args.framework === "string" ? args.framework.trim() : undefined,
    });
  }
  if (req.action === "preview_computed") {
    return previewArtifactReply(req, sceneId, "preview_computed", {
      selector: typeof args.selector === "string" ? args.selector : undefined,
      keys: Array.isArray(args.keys) ? args.keys.filter((k): k is string => typeof k === "string") : undefined,
      framework: typeof args.framework === "string" ? args.framework.trim() : undefined,
    });
  }

  // ───── 2026-11-24 · P0 画布场景发布闭环：codegen_publish ─────
  // 把当前场景打包成静态产物写磁盘（generateHTML → write_publish_file）。
  // 纯 orchestrated：前端编排，和 preview_open 走同一条 codegen 链，零分叉。
  // 不做 nginx 部署、不绑站点——那是 site_deploy（CMS 站点实体）的事。
  if (req.action === "codegen_publish") {
    const wrap = (data: unknown) => ({ requestId: req.requestId, ok: true as const, data });
    const fail = (error: string) => ({ requestId: req.requestId, ok: false as const, error });

    // confirm 双保险（Rust guardrails 也会拦）
    if (args.confirm !== true) {
      return fail("WC_GUARD_CONFIRM_REQUIRED: codegen_publish 是破坏性动作（写磁盘），必须带 confirm:true");
    }
    const dir = typeof args.dir === "string" ? args.dir.trim() : "";
    if (!dir) return fail("WC_CANVAS_BAD_ARGS: codegen_publish 必填 {dir} — 产物写入目录");

    const activeScene = useSceneStore.getState().scenes.find((s) => s.id === sceneId);
    if (!activeScene) return fail(`WC_CANVAS_NO_SCENE: 编辑器当前打开的场景 ${sceneId} 已不在 store`);

    try {
      const framework = resolveSceneFramework(
        activeScene,
        typeof args.framework === "string" && args.framework.trim()
          ? (args.framework.trim() as CodegenFramework)
          : undefined,
      );
      const isPreview = args.preview === true;
      const force = args.force === true;

      // 刀 42：不自己造轮子 —— 和 preview_open 走同一条 generateHTML 链。
      const iconData = await resolveSceneIcons(activeScene);
      const pages = generateHTML(activeScene, { framework, preview: isPreview, iconData });

      // 刀 2d：write_publish_file 会自动做 adopted 写回保护 + 目录创建 + 相对路径安全
      const pageFiles: Array<{ filename: string; path: string; bytes: number }> = [];
      for (const p of pages) {
        const path: string = await invoke("write_publish_file", {
          dir,
          filename: p.filename,
          content: p.html,
          allowOverwrite: force,
        });
        pageFiles.push({ filename: p.filename, path, bytes: new Blob([p.html]).size });
      }

      const totalBytes = pageFiles.reduce((n, p) => n + p.bytes, 0);
      // 发布成功 = 已知良好状态 → 自动存一版锚点（60s 节流），回包带锚点 id
      const anchorCheckpointId = await savePublishAnchor(sceneId, framework);
      // 后端依赖组件降级清单：生效站点性质为 static 时产物端已降级（auth-guard 渲染 fallback、
      // login-form 渲染静态壳、callApi 降级为告警、form-container 的写提交降级为告警），
      // 回执如实列出 —— 用户看回执即知哪些组件没生效。判据用**生效值**（显式声明直接采纳，
      // auto 扫全站推断）—— 与产物端 globalConfig 同一推断函数，回执与产物不漂移。
      const declaredSiteMode = activeScene.apiConfig?.siteMode ?? "auto";
      const effectiveStatic = declaredSiteMode === "static" || declaredSiteMode === "dynamic"
        ? declaredSiteMode === "static"
        : inferSiteMode(activeScene) === "static";
      const degradedComponents = effectiveStatic
        ? (activeScene.views ?? []).flatMap((v) =>
          (v.components ?? [])
            .filter((c) => {
              if (isBackendDependentDefinition(componentRegistry.get(c.type))) return true;
              // 行为级降级：表单容器本体可用（收集/校验/GET），仅"提交到地址"在静态站降级
              const submitUrl = typeof c.config?.submitUrl === "string" ? String(c.config.submitUrl).trim() : "";
              return c.type === "form-container" && submitUrl !== "";
            })
            .map((c) => ({
              id: c.id, type: c.type, name: c.name, viewId: v.id, viewName: v.name,
              kind: c.type === "form-container" ? "submit" as const : "render" as const,
            })),
        )
        : [];
      const hasSubmitDegrade = degradedComponents.some((d) => d.kind === "submit");
      const degradedNote = effectiveStatic
        ? hasSubmitDegrade
          ? "静态站降级（siteMode=static）：认证组件渲染降级、callApi 不发请求、表单提交降级为告警（收集/校验/GET 跳转仍可用）"
          : "后端依赖组件已降级渲染（siteMode=static）：认证 / 提交联动未生效"
        : "";
      return wrap({
        dir,
        framework,
        minified: !isPreview,
        pages: pageFiles,
        pageCount: pageFiles.length,
        totalBytes,
        ...(anchorCheckpointId ? { anchorCheckpointId } : {}),
        ...(degradedComponents.length > 0
          ? {
            degradedComponents,
            degradedNote,
          }
          : {}),
        scene: { id: activeScene.id, name: activeScene.name, published: activeScene.status === "published" },
        nextActions: [
          "site_list 看已绑定站点",
          "site_deploy 把产物部署到服务器（需要先绑 site）",
        ],
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // adopted 写回冲突有结构化错误，不折叠成 generic
      if (msg.includes("WC_ADOPTED_CONFLICT") || msg.includes("WC_WRITES_PROTECTED")) {
        return fail(`WC_CODEGEN_CONFLICT: ${msg}`);
      }
      return fail(`WC_CODEGEN_PUBLISH_FAILED: ${msg}`);
    }
  }

  // ───── 2026-11-24 · P2: 图标库查询（icon_list） ─────
  // 外部 Agent 选 icon 字段值（link-button / backtop 等组件）前先查可用图标。
  // 纯只读，invoke Rust icon 命令，不暴露 upload/delete（需要文件二进制）。
  if (req.action === "icon_list") {
    const wrap = (data: unknown) => ({ requestId: req.requestId, ok: true as const, data });
    const fail = (error: string) => ({ requestId: req.requestId, ok: false as const, error });
    try {
      const [groups, icons] = await Promise.all([
        invoke<any[]>("list_icon_groups"),
        invoke<any[]>("list_custom_icons", { groupId: null }),
      ]);
      return wrap({
        groups: groups ?? [],
        icons: icons ?? [],
        totalIcons: (icons ?? []).length,
        totalGroups: (groups ?? []).length,
        note: "用 icons[].id 作为 component_update.icon 字段值（link-button / backtop / icon-button 等）。upload/delete 不对外暴露——需要文件二进制或破坏性操作。",
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return fail(`WC_ICON_LIST_FAILED: ${msg}`);
    }
  }

  // 刀 50b：action_invoke —— 按编辑器的**事件触发同一条动作链**发射一次组件动作。
  // 刻意放在场景守卫之后：动作只允许落在"编辑器当前打开场景的活动视图"里的真实组件；
  // 名单裁决在 canvasops/invoker.ts，参数校验复用注册表闸门（同一事实源），
  // 这里绝不自己实现动作语义。
  if (req.action === "action_invoke") {
    const componentId = typeof args.componentId === "string" ? args.componentId.trim() : "";
    const actionName = typeof args.action === "string" ? args.action.trim() : "";
    if (!componentId || !actionName) {
      return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: action_invoke 需要 {componentId, action, params?}（动作名词表见 event_actions_doc）" };
    }
    const comp = useEditorStore.getState().getComponent(componentId);
    if (!comp) {
      return { requestId: req.requestId, ok: false, error: `WC_CANVAS_NOT_FOUND: 组件 ${componentId} 不在当前场景的活动视图里（component_list 可查）` };
    }
    if (comp.locked) {
      return { requestId: req.requestId, ok: false, error: `WC_CANVAS_LOCKED: 组件 ${componentId} 已锁定 —— 锁定是用户明确的不可改动指令，动作直调同样拒绝` };
    }
    const verdict = gateInvokeAction(actionName, comp.type);
    if (verdict.kind === "unknown") {
      const types = componentActionTypesOf(actionName);
      return {
        requestId: req.requestId,
        ok: false,
        error: types
          ? `WC_ACTION_UNKNOWN: "${actionName}" 是组件动作，只对 ${types.join("/")} 成立；目标组件 ${componentId} 是 ${comp.type}（event_actions_doc 有全表）`
          : `WC_ACTION_UNKNOWN: "${actionName}" 不是内置动作，也不是 ${comp.type} 支持的组件动作（event_actions_doc 有全表）。未知名会落进引擎 default 被当成组件属性写进 config —— 那个形态不接受`,
      };
    }
    if (verdict.kind === "denied") {
      return { requestId: req.requestId, ok: false, error: `WC_ACTION_DENIED: ${actionName} —— ${verdict.reason}。可即时直调 = ${INVOKE_SAFE_ACTIONS.join("/")}` };
    }
    const paramsGate = gateActionParams(actionName, args.params, comp.type);
    if (paramsGate.errors.length > 0) {
      return { requestId: req.requestId, ok: false, error: `WC_CANVAS_BAD_ARGS: ${paramsGate.errors.join("；")}` };
    }
    const invoker = getCanvasActionInvoker();
    if (!invoker) {
      return { requestId: req.requestId, ok: false, error: "WC_CANVAS_NO_INVOKER: 编辑器运行期引擎未挂载（这个窗口不是完整打开的网站编辑器）—— 请让用户打开编辑器；不得改用其它通道兜底" };
    }
    try {
      invoker(componentId, actionName, paramsGate.value);
    } catch (err) {
      return { requestId: req.requestId, ok: false, error: `WC_ACTION_FAILED: ${err instanceof Error ? err.message : String(err)}` };
    }
    return {
      requestId: req.requestId,
      ok: true,
      data: {
        invoked: { componentId, action: actionName, params: paramsGate.value ?? {} },
        ...(paramsGate.droppedKeys.length > 0 ? { droppedKeys: paramsGate.droppedKeys } : {}),
        notes: [
          "已按事件触发的同一条动作链发射一次；droppedKeys 是参数被注册表闸门忽略的项（不影响发射本身，需如实向用户说明）",
          "部分动作异步落地（toggleVisible/toggleData/setVariable 走微任务）：声称生效前先用 component_get/overview 回读",
          "本动作不建立任何持久交互 —— 要让行为留在发布产物里，用 event_bind 配置绑定",
          "视觉类动作（hide/show/setData 等）改的是场景内存态，进 Ctrl+Z 撤销栈；setVariable 写场景变量，不在撤销范围",
          "组件动作（openModal/closeModal/openDrawer/closeDrawer/switchTab）只改目标组件自身显隐/切换，参数是条目 id（modalId/drawerId/tabId，见 event_actions_doc 的 params.source），不是组件 id",
        ],
      },
    };
  }

  if (req.action === "scene_open") {
    const id = typeof args.sceneId === "string" ? args.sceneId.trim() : "";
    if (!id) return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: scene_open 需要 {sceneId}（先用 scene_list 看有哪些）" };
    const target = useSceneStore.getState().scenes.find((sc) => sc.id === id);
    if (!target) return { requestId: req.requestId, ok: false, error: `WC_CANVAS_NOT_FOUND: 场景 ${id} 不存在（scene_list 里有全部可编辑场景）` };
    if (id === sceneId) {
      return {
        requestId: req.requestId,
        ok: true,
        data: { openedSceneId: id, openedSceneName: target.name, previousSceneId: sceneId, alreadyOpen: true, notes: ["该场景已经在编辑器里打开，本次未做切换"] },
      };
    }

    const dirtyBefore = useDirtyStore.getState().isDirty;
    const previous = sceneId;

    // P1-8：**切场前先把当前场景的改动落库，并等它落定**。
    // 原先的切场落库写在 SceneEditor 的 effect 里（fire-and-forget，没人等），
    // 于是本回包说「切好了」时旧场景可能还没落库 —— 外部 Agent 紧接着
    // scene_read（读持久化真相）会读到旧数据、切回旧场景会丢改动。
    // 现在落库失败 ⇒ **不切换**（fail-closed）：宁可放弃切换，也不得谎报已切换。
    const persist = await persistEditorStateToScene(sceneId);
    if (!persist.ok) {
      return {
        requestId: req.requestId,
        ok: false,
        error:
          `WC_CANVAS_SCENE_SAVE_FAILED: 未切换场景 —— 当前场景 ${sceneId} 的改动落库失败：${persist.error}（改动仍在编辑器里，没有丢；请先修复存储问题，或让用户在编辑器里手动保存后重试）`,
      };
    }

    useSceneStore.getState().setActiveScene(id);
    // P0 响应式断点：切场时 reset canvasops 写侧默认断点覆写 —— 不同场景可能有不同断点基准，
    // 避免上一场景遗留的覆写导致新场景的几何写入落到错误的断点上。
    resetWriteSideBreakpoint();

    // SceneEditor 的切换效应会「先把上一场景落库 → 再装载新场景」（SceneEditor.tsx:260-284）。
    // 这里做有界等待，确保回包时编辑器真的停在新场景上，而不是"请求已发出"。
    const deadline = Date.now() + 4000;
    while (propsRef.current.sceneId !== id && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const opened = propsRef.current.sceneId === id;
    return {
      requestId: req.requestId,
      ok: opened,
      ...(opened
        ? {
            data: {
              openedSceneId: id,
              openedSceneName: target.name,
              previousSceneId: previous,
              previousSceneSaved: persist.saved,
              previousSceneSaveSkipped: persist.skipped ?? null,
              notes: [
                persist.saved
                  ? "切换前当前场景的改动已落库（等落定后才切）"
                  : dirtyBefore
                    ? "切换前当前场景无改动，未落库"
                    : "切换前无未保存改动",
                "切场会清空编辑器历史栈：如需回退请使用 checkpoint_restore（undo 栈不可跨场景恢复）",
                "组件/画布类动作现在作用于新场景 —— 执行前先 overview 核对",
              ],
            },
          }
        : { error: `WC_CANVAS_SCENE_SWITCH_TIMEOUT: 4s 内编辑器没有切到 ${id}（可能该窗口不在前台或场景装载失败），请让用户在「我的网站」里手动打开` }),
    };
  }

  if (req.action === "checkpoint_list") {
    const source = typeof args.source === "string" && args.source.trim() ? args.source.trim() : undefined;
    const rows = await listCheckpoints(sceneId, typeof args.limit === "number" ? args.limit : 50, source);
    // 统一快照目录（场景绑定了工作目录才有）：所有快照镜像都落这里，恢复走 DB 统一管理
    const workRoot = reverseWorkdirRoot();
    return {
      ...base,
      data: {
        checkpoints: rows,
        policy: { agent: 50, user: 20, anchor: 30 },
        ...(workRoot ? { snapshotDir: `${workRoot}/snapshots` } : {}),
        howToUse:
          "撤销最近写动作：scene_undo（steps 缺省 1，无需预先查询 id）；恢复指定版本：checkpoint_restore {id}，恢复前自动创建快照。" +
          "分池保留额度：agent 50 / user 20 / anchor 30；checkpoint_save {pin:true} 创建锚点。" +
          "快照纪律：写前快照由系统强制创建，调用方不得跳过；显式存版（user/anchor）前系统自动清理工作目录可再生产物，并同步镜像至统一快照目录",
      },
    };
  }

  if (req.action === "checkpoint_save") {
    // pin:true 是唯一能让检查点进入 anchor 池的通路（host 裁决）：source 字段
    // 对调用方不可自选 —— 否则外部可以把破坏性写入伪装成"发布锚点"。
    const isPin = args.pin === true;
    const label = typeof args.label === "string" && args.label.trim()
      ? args.label.trim()
      : isPin ? "锚点" : "AI 主动存版";
    const cp = await saveCheckpoint({
      sceneId,
      label,
      source: isPin ? "anchor" : checkpointSourceOf(req.source),
      payload: captureSnapshot(label),
    });
    return { ...base, data: { saved: cp.id, label: cp.label, ...(isPin ? { pinned: true } : {}), ...(cp.snapshotMirror ? { snapshotMirror: cp.snapshotMirror } : {}) } };
  }

  // checkpoint_delete —— 按 id 删检查点（锚点清理 / 误存版本清理）。
  // 刻意 destructive:false：删除检查点本身不应再触发执行前快照（递归存版
  // 无意义，且占用保留额度）。
  if (req.action === "checkpoint_delete") {
    const id = typeof args.id === "string" ? args.id.trim() : "";
    if (!id) return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: checkpoint_delete 需要 {id}" };
    const existing = await getCheckpoint(id);
    if (!existing) return { requestId: req.requestId, ok: false, error: `WC_CP_NOT_FOUND: 检查点 ${id} 不存在（先 checkpoint_list 看有哪些版本）` };
    await deleteCheckpoint(id);
    return { ...base, data: { deleted: id, deletedLabel: existing.label } };
  }

  // scene_undo —— 一键撤销最近 N 个 AI 写动作（steps 默认 1、上限 10）。
  // 撤销 = 回到对应写动作执行前的"写前快照"。回包瘦身不含 payload，token 成本
  // ≈ 一次普通调用；恢复前自动存版，撤销本身可再撤销（checkpoint_restore）。
  // 刻意 destructive:false：这是安全回退机制，再要求 confirm 会阻碍紧急回退。
  if (req.action === "scene_undo") {
    const steps = Math.max(1, Math.min(10, Number.isFinite(Number(args.steps)) ? Number(args.steps) : 1));
    // 1) 会话内撤销栈优先：精确对应最近 steps 个写动作
    let stack = [...(undoStacks.get(sceneId) ?? [])];
    if (stack.length === 0) {
      // 2) 栈空（应用刚重启 / 新会话）：兜底从检查点池找"写前快照/AI 编辑前"版
      const rows = await listCheckpoints(sceneId, 60, "agent").catch(() => []);
      stack = rows
        .filter((r) => r.label.startsWith("写前快照") || r.label.startsWith("AI 编辑前"))
        .map((r) => r.id);
    }
    if (stack.length === 0) {
      return { requestId: req.requestId, ok: false, error: "WC_UNDO_EMPTY: 没有可撤销的 AI 写动作（本会话还没有写动作，或撤销额度已用尽）。checkpoint_list 可看全部历史版本。" };
    }
    let undone = 0;
    let lastReply: CanvasOpsReply | null = null;
    while (stack.length > 0 && undone < steps) {
      const targetId = stack[stack.length - 1];
      const r = await restoreCheckpointById(sceneId, targetId, req);
      if (r.ok) {
        stack.pop();
        undone += 1;
        lastReply = r;
        continue;
      }
      // 检查点被池裁剪（NOT_FOUND）→ 跳过它继续往前找；其他错误直接终止上报
      if (String(r.error).includes("WC_CP_NOT_FOUND")) {
        stack.pop();
        continue;
      }
      lastReply = r;
      break;
    }
    undoStacks.set(sceneId, stack);
    if (undone === 0) {
      return lastReply ?? { requestId: req.requestId, ok: false, error: "WC_UNDO_EMPTY: 没有可撤销的 AI 写动作。" };
    }
    const d = (lastReply!.data ?? {}) as Record<string, unknown>;
    return {
      ...base,
      data: {
        ...d,
        undone,
        requested: steps,
        ...(undone < steps ? { partial: true, note: `撤销了 ${undone} 步（请求 ${steps} 步，更早的撤销点已不在池内）` } : {}),
        nextActionTip: undone > 0 ? "复核画布状态确认撤销结果；不满足预期可继续 scene_undo，或 checkpoint_restore 至更早版本" : undefined,
      },
    };
  }

  // checkpoint_restore
  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return { requestId: req.requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: checkpoint_restore 需要 {id}" };
  return restoreCheckpointById(sceneId, id, req);
}

async function reply(payload: CanvasOpsReply): Promise<void> {
  // 回包失败 = 工具侧已超时或被其他窗口抢先应答（Rust resolve 幂等），无须重试，也不应打扰用户
  try {
    await invoke("canvas_ops_reply", { payload });
  } catch {
    /* noop：见上 */
  }
}

export function CanvasOpsHost({ sceneId, sceneName, disabled }: CanvasOpsHostProps) {
  /** 同 requestId 只执行一次（多窗口/事件重投递的兜底；Rust 侧另有 remove 幂等） */
  const handled = useRef(new Set<string>());
  /** 本轮会话内已为哪个场景创建过"AI 执行前"快照（一次编辑会话一版，避免每次写入都新增一条记录） */
  const snapshotted = useRef<string | null>(null);
  /** 写动作计数（写前快照 label 编号用；每窗口独立；换场景重置） */
  const writeCount = useRef<{ sid: string | null; n: number }>({ sid: null, n: 0 });
  // props 每帧新值 → 用 ref 传给事件回调，避免每次重挂监听器
  const propsRef = useRef({ sceneId, sceneName });
  propsRef.current = { sceneId, sceneName };

  useEffect(() => {
    if (disabled) return;
    let unlisten: UnlistenFn | null = null;
    let disposed = false;

    void listen<CanvasOpsRequest>("canvas-ops-request", async (e) => {
      const req = e.payload;
      if (!req?.action) return;
      const key = req.requestId;
      if (key && handled.current.has(key)) return;
      if (key) {
        handled.current.add(key);
        if (handled.current.size > 200) handled.current.clear(); // 只防内存无限长，不影响正确性
      }
      // P0-1 修复：写动作必须经由 windowLabel 精确投递到单一窗口；未带 target 的写动作一律拒收。
      // 否则无 target 时 Rust 会整进程广播，多个编辑器窗口各执行一次写、互相覆盖 = 跨站误写。
      // 只读动作保持可广播（首窗应答即被采纳，幂等无副作用）。内置反推台始终带 windowLabel，不受影响。
      if (WRITE_ACTIONS.has(req.action) && !req.target) {
        await reply({
          requestId: req.requestId,
          ok: false,
          error:
            "WC_CANVAS_TARGET_REQUIRED: 写动作必须定向到单一编辑器窗口；不带目标会被整进程广播、" +
            "多个站点各写一次（跨站误写）。先 window_list 看有哪些窗口，再把目标窗口 label 发过来：" +
            "HTTP /canvas-ops 放请求体顶层 target 字段（形如 {\"action\":...,\"args\":{...},\"target\":\"main\"}），" +
            "MCP 工具调用放 windowLabel 参数。",
        });
        return;
      }
      let res: CanvasOpsReply;
      try {
        if (ORCHESTRATED_ACTIONS.has(req.action)) {
          res = await handleOrchestratedAction(req, propsRef.current.sceneId, propsRef);
        } else {
          const sid = propsRef.current.sceneId;
          if (WRITE_ACTIONS.has(req.action) && sid) {
            // 每个写动作执行前都保存一版"写前快照" = **每一步都有撤销点**。
            // agent 池 50 版 ≈ 最近 50 步可回退；scene_undo / 回包 undo 句柄都指向它。
            // 首次写入：无法保存则不执行（fail-closed，"没有回滚通路就不修改场景"）；
            // 后续写：存版失败 fail-open 继续执行，但回包注明本步无撤销点
            //（DB 故障不应阻塞 Agent，但也不得虚报撤销能力）。
            const isFirstWrite = snapshotted.current !== sid;
            const writeNo = (writeCount.current.sid === sid ? writeCount.current.n : 0) + 1;
            const label = isFirstWrite ? agentSnapshotLabel(req.action) : `写前快照 · ${req.action} #${writeNo}`;
            let undoHandle: { checkpointId: string; label: string } | null = null;
            let undoNote: string | null = null;
            try {
              const cp = await saveCheckpoint({ sceneId: sid, label, source: checkpointSourceOf(req.source), payload: captureSnapshot(label) });
              undoHandle = { checkpointId: cp.id, label: cp.label };
              snapshotted.current = sid;
              if (writeCount.current.sid !== sid) writeCount.current = { sid, n: 0 };
              writeCount.current.n = writeNo;
              const stack = undoStacks.get(sid) ?? [];
              stack.push(cp.id);
              if (stack.length > UNDO_STACK_CAP) stack.splice(0, stack.length - UNDO_STACK_CAP);
              undoStacks.set(sid, stack);
            } catch (err) {
              if (isFirstWrite) {
                res = {
                  requestId: req.requestId,
                  ok: false,
                  error:
                    `WC_CP_SNAPSHOT_FAILED: 无法保存编辑前自动检查点（${err instanceof Error ? err.message : String(err)}），` +
                    "本次改动已放弃 —— 没有回滚通路时不修改场景。",
                };
                await reply(res);
                return;
              }
              undoNote = `本步写前快照保存失败（${err instanceof Error ? err.message : String(err)}），该步暂无撤销点；上一撤销点仍可用（scene_undo）`;
            }
            res = executeCanvasOps(req, buildCtx(propsRef.current));
            // 回包带撤销句柄：Agent 立刻知道怎么撤，不用先 checkpoint_list 查 id
            if (res.ok) {
              const prevData = (res.data ?? {}) as Record<string, unknown>;
              res = {
                ...res,
                data: {
                  ...prevData,
                  ...(undoHandle ? { undo: undoHandle } : {}),
                  ...(undoNote ? { undoNote } : {}),
                },
              };
            }
          } else {
            res = executeCanvasOps(req, buildCtx(propsRef.current));
          }
        }
      } catch (err) {
        res = {
          requestId: req.requestId,
          ok: false,
          error: `WC_CANVAS_HOST: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      await reply({ ...res, requestId: req.requestId });
    }).then((un) => {
      if (disposed) un();
      else unlisten = un;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [disabled]);

  /**
   * 刀 59：执行端在场探针（pong）。
   *
   * 存在的理由是一条死锁：`scene_open` 自己也是 canvas_ops，得由本组件应答 —— 而本组件
   * 只在编辑器窗口装着。用户在「我的网站」进入反推入口时，没有任何 host 在场，AI 的第一次
   * 调用只能等 25s 超时。工作台需要一个**比超时更快**的机制判断"是否有执行端可应答"。
   *
   * 为什么 pong 必须由这里发出：其他途径（数窗口、看路由、猜 store）判断出的"编辑器好像开着"
   * 都不等于"canvas_ops 有人应答"。由此发出 = 可应答的组件确认自身在场。
   *
   * 纪律：
   * - **没有场景就不应答**。空编辑器窗口无法承接任何动作，冒充就位即属虚假状态
   *   （其后的每个写动作都会命中 WC_CANVAS_NO_SCENE）。
   * - 只回答在场与落点，不回答画布内容 —— 内容是 `overview` 的职权，本探针不读取。
   */
  useEffect(() => {
    if (disabled) return;
    let unlisten: UnlistenFn | null = null;
    let disposed = false;

    void listen<HostPing>(HOST_PING_EVENT, async (e) => {
      const requestId = typeof e.payload?.requestId === "string" ? e.payload.requestId.trim() : "";
      const sid = propsRef.current.sceneId;
      if (!requestId || !sid) return;
      let windowLabel = "";
      try {
        windowLabel = getCurrentWindow().label;
      } catch {
        /* 非 Tauri 环境（node 单测）拿不到窗口：留空，就位本身仍然成立 */
      }
      try {
        await emit(HOST_PONG_EVENT, {
          requestId,
          sceneId: sid,
          sceneName: propsRef.current.sceneName ?? "",
          windowLabel,
        });
      } catch {
        /* 发不出去 = 本就不是 Tauri 运行时，探针静默失效，绝不影响主链路 */
      }
    }).then((un) => {
      if (disposed) un();
      else unlisten = un;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [disabled]);

  return null;
}
