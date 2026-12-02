/**
 * ReverseStagingHost —— 主窗口的控制面受理端（刀 59 + 架构 Phase 6）。
 *
 * 只挂在主窗口（AppLayout）。独立窗口（含「AI 反推工作台」本身）不渲染 AppLayout，
 * 因此天然收不到自己的请求，不需要额外的窗口标签判断。
 *
 * 受理两类请求，共用同一条 emit/ack 线路形状：
 *  1. stage_editor  —— 把落点场景打开。补的缺口：执行端 CanvasOpsHost 只活在
 *     SceneEditor 里，而 scene_open 又必须经过它，主窗口得先从外面把场景打开。
 *  2. preview_open  —— 生成预览产物并打开 preview-* 窗口。补的缺口：
 *     preview_screenshot 的像素捕获只认以 preview / live 开头的窗口，而这类窗口原先
 *     只有两个 UI 按钮能创建，外部 Agent 无法自助完成「复刻 → 截图 → 视觉比对」。
 *
 * 边界（刻意不做的事）：
 * - 不确认"就位"。受理回执只说"我收到了"，就位由 CanvasOpsHost 的 pong 单独说话。
 * - 不猜落点。stage 的 payload 里没有 sceneId 就直接忽略；preview_open 才允许省略
 *   sceneId 并退回当前活动场景（这是有明确语义的缺省，不是猜）。
 * - 不接管编辑。stage 只切活动场景与路由；preview_open 只做 codegen 产物与开窗。
 *   唯一例外：生成前调 flushActiveSceneSave 把编辑器已置脏的内存态落库。这不是新增
 *   写入路径，只是把 SceneEditor 那条 1s 去抖自动保存提前到「读 DB 副本」之前 ——
 *   否则外部 Agent 连续写组件后立刻 preview_open，codegen 会拿到去抖窗口内的旧场景
 *   （实测丢最后 4 件）。口径与人手点预览的 handleSave 共用 sceneSave.ts 单一真源。
 */
import { useEffect } from "react";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useNavigate } from "react-router-dom";
import { useSceneStore } from "../store/sceneStore";
import { flushActiveSceneSave } from "../editor/sceneSave";
import logger from "../utils/logger";
import { previewScene } from "../services/codegenService";
import { resolveSceneFramework, readSceneFramework } from "../services/frameworkPreference";
import type { CodegenFramework } from "../codegen/types";
import { openPreviewWindow } from "../core/services/window.service";
import {
  PREVIEW_OPEN_ACK_EVENT,
  PREVIEW_OPEN_EVENT,
  STAGE_ACK_EVENT,
  STAGE_EVENT,
  type PreviewOpenAck,
  type PreviewOpenRequest,
  type StageAck,
  type StageRequest,
} from "../canvasops/presence";

export function ReverseStagingHost() {
  const navigate = useNavigate();

  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];
    let disposed = false;
    const register = (un: UnlistenFn) => {
      if (disposed) un();
      else unlisteners.push(un);
    };

    const ack = async (event: string, payload: StageAck | PreviewOpenAck) => {
      try {
        await emit(event, payload);
      } catch {
        /* 非 Tauri 环境：回执发不出去，调用方靠超时自己判断 */
      }
    };

    // ── 1) stage_editor：把落点场景打开 ────────────────────────────────
    void listen<StageRequest>(STAGE_EVENT, async (e) => {
      const req = e.payload;
      const sceneId = typeof req?.sceneId === "string" ? req.sceneId.trim() : "";
      const requestId = typeof req?.requestId === "string" ? req.requestId : "";
      if (!requestId || !sceneId) return; // 没有落点 = 无从执行，不猜

      const store = useSceneStore.getState();
      let found = store.scenes.some((s) => s.id === sceneId);
      if (!found) {
        // 主窗口的场景列表可能还没刷（新建/别的窗口刚落的库）：刷一次再看，仍没有才是真没有
        await store.loadScenes().catch(() => undefined);
        found = useSceneStore.getState().scenes.some((s) => s.id === sceneId);
      }
      if (!found) {
        await ack(STAGE_ACK_EVENT, { requestId, ok: false, sceneId, error: "WC_STAGING_SCENE_NOT_FOUND" });
        return;
      }

      // 已经在编辑器路由上时 navigate 是空操作；不在时这一跳和人手点「打开编辑器」同形。
      // 若当前场景有未保存改动，SceneEditor 的切换效应会先把上一场景落库（SceneEditor.tsx:260-288）。
      useSceneStore.getState().setActiveScene(sceneId);
      navigate("/editor");
      await ack(STAGE_ACK_EVENT, { requestId, ok: true, sceneId });
    }).then(register);

    // ── 2) preview_open：生成产物并打开 preview-* 窗口 ─────────────────
    void listen<PreviewOpenRequest>(PREVIEW_OPEN_EVENT, async (e) => {
      const req = e.payload;
      const requestId = typeof req?.requestId === "string" ? req.requestId : "";
      if (!requestId) return;

      const store = useSceneStore.getState();
      const sceneId =
        (typeof req.sceneId === "string" ? req.sceneId.trim() : "") || store.activeSceneId || "";
      if (!sceneId) {
        await ack(PREVIEW_OPEN_ACK_EVENT, {
          requestId, ok: false, sceneId: "", error: "WC_PREVIEW_NO_ACTIVE_SCENE",
        });
        return;
      }

      // Phase 8：先强制落库，再刷新 DB 缓存。canvas_ops 写动作改的是 editorStore，
      // 自动保存去抖 1000ms；只在「找不到场景」时才 loadScenes 会拿清理前的旧场景，
      // 而只在 preview 前 loadScenes（Phase 7）仍会读到来不及落库的旧副本 ——
      // 实测外部 Agent 连写 26 件后立刻 preview_open，关于页最后 4 件没进产物。
      // flush 只在置脏 + 场景对得上 + 编辑器已装载视图时才写，否则零副作用。
      // 失败不阻断预览：退回 loadScenes 的既有行为，但如实留日志。
      try {
        await flushActiveSceneSave(sceneId);
      } catch (err) {
        logger.warn("ReverseStagingHost", "flush before preview failed, falling back to DB cache", {
          sceneId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      // Phase 7 的无条件刷新保留：即便没有脏态（别的窗口刚落的库）也要读到最新 DB 副本。
      await store.loadScenes().catch(() => undefined);
      let scene = useSceneStore.getState().scenes.find((s) => s.id === sceneId);
      if (!scene) {
        scene = store.scenes.find((s) => s.id === sceneId);
      }
      if (!scene) {
        await ack(PREVIEW_OPEN_ACK_EVENT, {
          requestId, ok: false, sceneId, error: "WC_PREVIEW_SCENE_NOT_FOUND",
        });
        return;
      }

      try {
        const viewId = typeof req.viewId === "string" ? req.viewId.trim() : "";
        const framework =
          typeof req.framework === "string" && req.framework.trim()
            ? (req.framework.trim() as CodegenFramework)
            : undefined;
        // 第三十三轮模板锁定：场景已绑定模板（新建时一次定死）时，显式 framework
        // ≠ 绑定值 → 拒收。省略 framework 参数即按锁定模板生成。
        const boundFramework = readSceneFramework(scene);
        if (boundFramework && framework && framework !== boundFramework) {
          await ack(PREVIEW_OPEN_ACK_EVENT, {
            requestId, ok: false, sceneId,
            error: `WC_PREVIEW_FRAMEWORK_LOCKED: 该网站模板已在创建时锁定为 ${boundFramework}，不能改用 ${framework} 生成（模板一次定死不再变更）。省略 framework 参数即按锁定模板生成。`,
          });
          return;
        }
        // 测试态强势清空：仅 Agent API 显式 force=true 才透传，默认 false 守写保护。
        // 编辑器手点预览不经过本 handler，永不带 force。
        const force = req.force === true;
        // 把实际采用的模板回传给外部 Agent：= 场景锁定模板（显式 framework 仅在
        // 场景未锁定时作为首次选择生效，不一致已被上面的 LOCKED 闸拒收）。
        const resolvedFramework = resolveSceneFramework(scene, framework);
        const { previewUrl } = await previewScene(scene, {
          chain: "agent",
          ...(viewId ? { viewId } : {}),
          // No explicit framework → codegen resolves the scene's persisted
          // template, so the Agent API and the manual editor emit the same one.
          ...(framework ? { framework } : {}),
          ...(force ? { force } : {}),
        });
        const firstView = scene.views?.[0];
        const cw = firstView?.canvasConfig?.width ?? scene.canvasConfig?.width ?? 1920;
        const ch = firstView?.canvasConfig?.height ?? scene.canvasConfig?.height ?? 1080;
        const win = await openPreviewWindow({
          url: previewUrl,
          sceneId: scene.id,
          sceneName: scene.name,
          width: cw,
          height: ch,
        });
        // 回真实的 label，调用方不必自己按 sceneName 推导（中文会被安全化成一串 '-'）。
        await ack(PREVIEW_OPEN_ACK_EVENT, {
          requestId,
          ok: true,
          sceneId: scene.id,
          framework: resolvedFramework,
          windowLabel: win?.label ?? "",
          previewUrl,
        });
      } catch (err) {
        await ack(PREVIEW_OPEN_ACK_EVENT, {
          requestId,
          ok: false,
          sceneId,
          error: `WC_PREVIEW_GENERATE: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }).then(register);

    return () => {
      disposed = true;
      for (const un of unlisteners) un();
    };
  }, [navigate]);

  return null;
}

export default ReverseStagingHost;
