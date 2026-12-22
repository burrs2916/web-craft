import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";
import Tooltip from "@mui/material/Tooltip";
import IconButton from "@mui/material/IconButton";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Button from "@mui/material/Button";
import Snackbar from "@mui/material/Snackbar";
import UndoIcon from "@mui/icons-material/Undo";
import RedoIcon from "@mui/icons-material/Redo";
import SaveIcon from "@mui/icons-material/Save";
import PreviewIcon from "@mui/icons-material/Preview";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";

import PublishIcon from "@mui/icons-material/Publish";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import LayersIcon from "@mui/icons-material/Layers";
import SettingsIcon from "@mui/icons-material/Settings";
import WidgetsIcon from "@mui/icons-material/Widgets";
import BoltIcon from "@mui/icons-material/Bolt";
import DesktopWindowsIcon from "@mui/icons-material/DesktopWindows";
import TabletMacIcon from "@mui/icons-material/TabletMac";
import PhoneIphoneIcon from "@mui/icons-material/PhoneIphone";
import AppsIcon from "@mui/icons-material/Apps";
import ApiIcon from "@mui/icons-material/Api";
import { useCallback, useEffect, useState, useRef, memo } from "react";
import { useNavigate } from "react-router-dom";
import { EditorCanvas } from "./canvas/EditorCanvas";
import { EditorLayerPanelContent } from "./panels/EditorLayerPanel";
import { EditorPropertyPanelContent } from "./panels/EditorPropertyPanel";
import { EditorCanvasPanel } from "./panels/EditorCanvasPanel";
import { EventBindingPanel } from "./panels/EventBindingPanel";
import { EditorApiConfigPanel } from "./panels/EditorApiConfigPanel";

import { SceneTabBar } from "./components/SceneTabBar";
import { CanvasOpsHost } from "../canvasops/host";
/* 刀 53：AI 直控入口（对话面板内嵌在编辑器窗口里，与 CanvasOpsHost 同窗存活） */
import Drawer from "@mui/material/Drawer";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import { AgentChat } from "../features/agent/components/AgentChat";
import { handoffToAi } from "../store/aiHandoffStore";
import { buildSiteBuildBrief } from "../canvasops/aiBrief";
import { deleteCheckpoint, getCheckpoint, listCheckpoints, saveAnchorCheckpoint, saveCheckpoint, type CheckpointMeta } from "../core/services/checkpoint.service";
import { validateSnapshot } from "../canvasops/snapshot";
import { applySnapshotToStore, captureSnapshot } from "../canvasops/restore";
import HistoryIcon from "@mui/icons-material/History";
import { CheckpointHistoryMenu } from "./panels/CheckpointHistoryMenu";
import logger from "../utils/logger";
import { previewScene, publishScene as codegenPublish } from "../services/codegenService";
import { componentRegistry } from "./registry";
import { isBackendDependentDefinition } from "./data/backendRequirement";
import { useEffectiveSiteMode } from "./panels/apiPanelShared";
import { inferSiteMode } from "../codegen/shared/apiClient";
import { openPreviewWindow } from "../core/services/window.service";
import { FrameworkSelectDialog } from "../components/codegen/FrameworkSelectDialog";
import { applySceneFramework } from "../services/sceneFramework";
import { readSceneFramework } from "../services/frameworkPreference";
import { usePublishConflictConfirm } from "../hooks/usePublishConflictConfirm";
import { useFrameworkGuardConfirm } from "../hooks/useFrameworkGuardConfirm";
import { isPublishCancelledError } from "../services/codegenGuard";
import type { CodegenFramework } from "../codegen/types";
import { ComponentCenterPanel } from "./panels/ComponentCenterPanel";
import { PanelResizeHandle } from "./components/PanelResizeHandle";
import { clampNum } from "./data/cssDecls";
import { PerformanceMonitor } from "./monitors/PerformanceMonitor";
import { useEditorStore, useDirtyStore } from "../store/editorStore";
import { BREAKPOINTS, createDefaultLayer, ensureComponentCodes, maxComponentCode } from "../types/editor";
import { allSceneComponents } from "../store/editorStore/actions/components";
import i18n from "../core/i18n";
import { useSceneStore } from "../store/sceneStore";
import { persistEditorStateToScene } from "../store/scenePersist";
import { sceneApi } from "../services/tauri/sceneApi";
import { flushActiveSceneSave } from "./sceneSave";
import { useEditorShortcuts } from "./hooks/useEditorShortcuts";
import { SceneEditorProvider } from "./context/SceneEditorContext";

/** 左右栏均可鼠标拖拽调宽；宽度持久化到 localStorage，刷新后保持 */
const PANEL_WIDTHS_KEY = "webcraft:editor:panel-widths";
const LEFT_PANEL_MIN = 200;
const LEFT_PANEL_MAX = 480;
const RIGHT_PANEL_MIN = 280;
const RIGHT_PANEL_MAX = 600;

function loadPanelWidths(): { left: number; right: number } {
  const fallback = { left: 260, right: 300 };
  try {
    const raw = localStorage.getItem(PANEL_WIDTHS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { left?: unknown; right?: unknown };
    return {
      left: clampNum(parsed.left, fallback.left, LEFT_PANEL_MIN, LEFT_PANEL_MAX),
      right: clampNum(parsed.right, fallback.right, RIGHT_PANEL_MIN, RIGHT_PANEL_MAX),
    };
  } catch {
    return fallback;
  }
}

// 拖拽调宽时 SceneEditor 每帧重渲；这两个子树无 props 且自行订阅 store，
// 包 memo 防止画布/页签被 60fps 拖着一起重渲
const MemoSceneTabBar = memo(SceneTabBar);
const MemoEditorCanvas = memo(EditorCanvas);

export function SceneEditor() {
  useEditorShortcuts();
  const navigate = useNavigate();
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const isDirty = useDirtyStore((s) => s.isDirty);
  const selectedIds = useEditorStore((s) => s.selection.selectedIds);
  const canvasConfig = useEditorStore((s) => s.canvasConfig);
  const activeBreakpoint = useEditorStore((s) => s.activeBreakpoint);
  const setActiveBreakpoint = useEditorStore((s) => s.setActiveBreakpoint);
  const selectComponent = useEditorStore((s) => s.selectComponent);

  const activeSceneId = useSceneStore((s) => s.activeSceneId);
  const setActiveScene = useSceneStore((s) => s.setActiveScene);
  const scenes = useSceneStore((s) => s.scenes);
  const activeScene = scenes.find((s) => s.id === activeSceneId) ?? null;
  const publishScene = useSceneStore((s) => s.publishScene);
  const unpublishScene = useSceneStore((s) => s.unpublishScene);

  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [panelWidths, setPanelWidths] = useState<{ left: number; right: number }>(loadPanelWidths);
  // setter 内同步写 ref：mouseup 回调里持久化读 ref，不依赖 React 批处理 flush，最后一帧不丢
  const panelWidthsRef = useRef(panelWidths);
  panelWidthsRef.current = panelWidths;
  const setLeftPanelWidth = useCallback((w: number) => {
    panelWidthsRef.current = { ...panelWidthsRef.current, left: w };
    setPanelWidths(panelWidthsRef.current);
  }, []);
  const setRightPanelWidth = useCallback((w: number) => {
    panelWidthsRef.current = { ...panelWidthsRef.current, right: w };
    setPanelWidths(panelWidthsRef.current);
  }, []);
  const persistPanelWidths = useCallback(() => {
    try {
      localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(panelWidthsRef.current));
    } catch {
      /* 隐私模式等写入失败时忽略：仅本次会话内生效，不影响使用 */
    }
  }, []);
  const [rightPanelTab, setRightPanelTab] = useState<"property" | "layer" | "canvas" | "events" | "api">("property");
  // 站点性质（静态/动态）：顶栏常驻徽章 —— 用户随时看得到当前站在哪，点一下直达全局配置改判
  const siteModeInfo = useEffectiveSiteMode();
  // 从 API 面板跳转事件 Tab 时，需要高亮定位的事件绑定 id
  const [eventHighlightBindingId, setEventHighlightBindingId] = useState<string | null>(null);
  const [sceneMenuAnchor, setSceneMenuAnchor] = useState<HTMLElement | null>(null);
  const [viewportMenuAnchor, setViewportMenuAnchor] = useState<HTMLElement | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [frameworkDialogOpen, setFrameworkDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<'preview' | 'publish'>('preview');
  const publishConflict = usePublishConflictConfirm();
  // 第三十二轮审计：生成框架 ≠ 接管项目框架 → 建议性提醒（只提醒不拦截，取消=零写入）
  const fwGuard = useFrameworkGuardConfirm();

  useEffect(() => {
    if (selectedIds.length > 0) {
      setRightPanelOpen(true);
      setRightPanelTab("property");
    }
  }, [selectedIds]);

  const prevSceneIdRef = useRef<string | null>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSave = useCallback(async (explicit = false) => {
    if (!activeSceneId) return;
    try {
      // 与 Agent API preview_open 共用同一条落库口径；force 保留手动保存「没脏也写」的老行为
      await flushActiveSceneSave(activeSceneId, { force: true });
      // 显式保存成功 = 已知良好状态 → 打"手动保存锚点"（60s 节流在 service 内）。
      // 1s 去抖自动保存不打锚 —— 锚点只记用户的明确意图，不是每次输入的痕迹。
      if (explicit) {
        const label = i18n.t("editor:sceneEditor.anchorManualSave");
        void saveAnchorCheckpoint(activeSceneId, label, captureSnapshot(label));
      }
    } catch (err) {
      logger.error("SceneEditor", "Auto-save failed, keeping isDirty", { sceneId: activeSceneId, error: err });
    }
  }, [activeSceneId]);

  const handlePreview = useCallback(async (framework: CodegenFramework) => {
    if (!activeScene) return;
    setFrameworkDialogOpen(false);
    if (!(await fwGuard.ensureProceed(activeScene.metadata?.boundSiteId as string | undefined, framework))) return;
    setPreviewing(true);
    try {
      // Persist the chosen template into the scene truth source, flush unsaved
      // canvas edits, reload, then build from the fresh scene object.
      const freshScene = (await applySceneFramework(activeScene.id, framework)) ?? activeScene;
      // Same ownership guard as the publish path: previewScene throws
      // PublishConflictError when the output dir belongs to another scene
      // (clean_output_dir ownership lock). Approved retry replays with
      // allowOwnerChange=true; user cancel raises PublishCancelledError.
      const { previewUrl } = await publishConflict.guard((confirmed) =>
        previewScene(freshScene, { framework, allowOwnerChange: confirmed }),
      );
      const firstView = freshScene.views?.[0];
      const cw = firstView?.canvasConfig?.width ?? freshScene.canvasConfig?.width ?? 1920;
      const ch = firstView?.canvasConfig?.height ?? freshScene.canvasConfig?.height ?? 1080;
      await openPreviewWindow({
        url: previewUrl,
        sceneId: freshScene.id,
        sceneName: freshScene.name,
        width: cw,
        height: ch,
      });
    } catch (err) {
      if (isPublishCancelledError(err)) {
        logger.info("SceneEditor", "Preview cancelled at ownership confirm", { sceneId: activeScene.id });
      } else {
        logger.error("SceneEditor", "Preview failed", { error: err });
      }
    } finally {
      setPreviewing(false);
    }
  }, [activeScene, isDirty, fwGuard.ensureProceed, publishConflict.guard]);

  const handlePublishWithFramework = useCallback(async (framework: CodegenFramework) => {
    if (!activeScene) return;
    setFrameworkDialogOpen(false);
    if (!(await fwGuard.ensureProceed(activeScene.metadata?.boundSiteId as string | undefined, framework))) return;
    setPreviewing(true);
    try {
      // Same freshness + truth-source contract as preview.
      const freshScene = (await applySceneFramework(activeScene.id, framework)) ?? activeScene;
      // guard：输出目录有非本工具生成的同名文件时弹 diff 确认（刀 2d）；
      // 批准 → 原件备份 .orig 后覆盖，取消 → 抛 PublishCancelledError，项目零改动。
      await publishConflict.guard((confirmed) =>
        codegenPublish(freshScene, { framework, overwriteConfirmed: confirmed }),
      );
      await publishScene(activeScene.id);
      logger.info("SceneEditor", "Publish done", { sceneId: activeScene.id, framework });
      // 发布层闭环：静态站的后端依赖组件已降级渲染 —— 手动发布与 Agent 回执（degradedComponents）同口径，
      // 用户不点开回执也能在编辑器里看到降级清单。判据用生效站点性质（显式声明直接采纳，auto 推断），
      // 与产物端 globalConfig / Agent 回执同一推断函数；表单容器的写提交降级也如实列出。
      const declaredMode = freshScene.apiConfig?.siteMode ?? "auto";
      const isEffectiveStatic = declaredMode === "static" || declaredMode === "dynamic"
        ? declaredMode === "static"
        : inferSiteMode(freshScene) === "static";
      const degradedComps = isEffectiveStatic
        ? (freshScene.views ?? []).flatMap((v) =>
          (v.components ?? []).filter((c) =>
            isBackendDependentDefinition(componentRegistry.get(c.type)) ||
            (c.type === "form-container" && typeof c.config?.submitUrl === "string" && String(c.config.submitUrl).trim() !== "")
          ),
        )
        : [];
      if (degradedComps.length > 0) {
        const names = [...new Set(degradedComps.map((c) => c.name || c.type))].slice(0, 6).join(i18n.language.startsWith("zh") ? "、" : ", ");
        setCpNotice({ msg: i18n.t("editor:sceneEditor.publishDegraded", { count: degradedComps.length, names, etc: degradedComps.length > 6 ? i18n.t("editor:sceneEditor.etcSuffix") : "" }) });
      }
    } catch (err) {
      if (isPublishCancelledError(err)) {
        logger.info("SceneEditor", "Publish cancelled at writeback confirm", { sceneId: activeScene.id });
      } else {
        logger.error("SceneEditor", "Publish failed", { error: err });
      }
    } finally {
      setPreviewing(false);
    }
  }, [activeScene, isDirty, publishScene, publishConflict.guard, fwGuard.ensureProceed]);

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  useEffect(() => {
    if (isDirty && activeSceneId) {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        handleSaveRef.current();
      }, 1000);
    }
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [isDirty, activeSceneId]);

  // 编辑器打开时：保存防抖已在上方处理，此处无需额外初始化
  // （原设备/产品数据加载已移除，网站编辑器不需要 IoT 设备状态）

  // 组件代号兜底（挂载时执行一次）：场景可能在补号逻辑上线前就已加载进内存
  // （热更新不重跑上面的场景加载 effect），此时画布组件没有 code → 徽标永远不渲染。
  // 这里对内存态就地补号：只补不改（已有 code 不动），有变更则标脏走既有自动保存落库。
  useEffect(() => {
    const st = useEditorStore.getState();
    const changed = ensureComponentCodes(allSceneComponents(st), st.codeSeq);
    // 高水位校准：不低于现存最大号（热更新场景可能早于水位逻辑加载）
    const calib = Math.max(st.codeSeq, maxComponentCode(allSceneComponents(st)));
    if (changed || calib !== st.codeSeq) {
      useEditorStore.setState({ codeSeq: calib });
      if (changed) useDirtyStore.getState().markDirty();
    }
  }, []);

  useEffect(() => {
    if (!activeSceneId) return;

    const currentScene = useSceneStore.getState().scenes.find((s) => s.id === activeSceneId);
    if (!currentScene) return;

    if (prevSceneIdRef.current && prevSceneIdRef.current !== activeSceneId) {
      const prevSceneId = prevSceneIdRef.current;
      const prevScene = useSceneStore.getState().scenes.find((s) => s.id === prevSceneId);
      if (prevScene && useDirtyStore.getState().isDirty) {
        // P1-8：落库改走**共享入口** `persistEditorStateToScene`（唯一真源）。
        // 原先这里是内联的 fire-and-forget `updateScene(...).then(...)` —— 没人等它，
        // 于是外部 Agent 的 `scene_open` 回「切好了」时旧场景可能还没落库。
        // 外部通道现在会在切场前 **await 同一个函数**，失败就不切（fail-closed）。
        void persistEditorStateToScene(prevSceneId).then((r) => {
          if (!r.ok) {
            logger.error("SceneEditor", "Failed to save previous scene during switch", { sceneId: prevSceneId, error: r.error });
          }
        });
      }
    }

    prevSceneIdRef.current = activeSceneId;

    const state = useEditorStore.getState();
    state.clearScene();

    // 调试日志已移除：场景加载详情通过 logger 记录
    const hasViews = currentScene.views && currentScene.views.length > 0;
    const hasComponents = currentScene.editorComponents && currentScene.editorComponents.length > 0;
    const hasLayers = currentScene.editorLayers && currentScene.editorLayers.length > 0;

    if (hasViews) {
      logger.info("SceneEditor", "Loading scene with views", { sceneId: activeSceneId, viewCount: currentScene.views!.length, activeViewId: currentScene.activeViewId });
      const activeVId = currentScene.activeViewId || currentScene.views![0].id;
      // 第 4 参 = 场景持久化的编号高水位：删最大号后重开也不回收（AI 旧引用不错位）
      state.loadSceneWithViews(currentScene.views!, currentScene.globalComponents || [], activeVId, currentScene.codeSeq);
      // 同步全局 API 配置（v20 起可回读；无则保持 clearScene 后的缺省，不串台）
      if (currentScene.apiConfig) {
        state.setApiConfig(currentScene.apiConfig);
      }
      // 同步全局数据源与站点主题（S2）：缺省即"关闭/为空"，clearScene 已复位
      if (currentScene.dataSources) {
        state.setDataSources(currentScene.dataSources);
      }
      if (currentScene.eventDefinitions) {
        state.setEventDefinitions(currentScene.eventDefinitions);
      }
      if (currentScene.theme) {
        state.setSceneTheme(currentScene.theme);
      }
    } else if (hasComponents || hasLayers) {
      logger.info("SceneEditor", "Migrating legacy scene to views", { sceneId: activeSceneId, components: currentScene.editorComponents?.length || 0, layers: currentScene.editorLayers?.length || 0 });
      const defaultLayer = hasLayers ? currentScene.editorLayers! : [createDefaultLayer(i18n.t("editor:createDefaultLayer.s_3"), "layer", null, true)];
      const canvasConfig = currentScene.canvasConfig ? { ...currentScene.canvasConfig } : undefined;
      const views = [{ id: "default", name: currentScene.name || i18n.t("editor:sceneEditor.untitledPage"), components: currentScene.editorComponents || [], layers: defaultLayer, canvasConfig }];
      state.loadSceneWithViews(views, [], "default");
      // 同步全局 API 配置（v20 起可回读；无则保持 clearScene 后的缺省，不串台）
      if (currentScene.apiConfig) {
        state.setApiConfig(currentScene.apiConfig);
      }
      // 同步全局数据源与站点主题（S2）：缺省即"关闭/为空"，clearScene 已复位
      if (currentScene.dataSources) {
        state.setDataSources(currentScene.dataSources);
      }
      if (currentScene.eventDefinitions) {
        state.setEventDefinitions(currentScene.eventDefinitions);
      }
      if (currentScene.theme) {
        state.setSceneTheme(currentScene.theme);
      }
      state.setActiveLayer(defaultLayer.find((l: any) => l.isDefault)?.id || defaultLayer[0]?.id);
    } else {
      logger.info("SceneEditor", "Creating default scene", { sceneId: activeSceneId });
      const defaultLayer = createDefaultLayer(i18n.t("editor:createDefaultLayer.s_3"), "layer", null, true);
      const canvasConfig = currentScene.canvasConfig ? { ...currentScene.canvasConfig } : undefined;
      const views = [{ id: "default", name: currentScene.name || i18n.t("editor:sceneEditor.untitledPage"), components: [], layers: [defaultLayer], canvasConfig }];
      state.loadSceneWithViews(views, [], "default");
      // 同步全局 API 配置（v20 起可回读；无则保持 clearScene 后的缺省，不串台）
      if (currentScene.apiConfig) {
        state.setApiConfig(currentScene.apiConfig);
      }
      // 同步全局数据源与站点主题（S2）：缺省即"关闭/为空"，clearScene 已复位
      if (currentScene.dataSources) {
        state.setDataSources(currentScene.dataSources);
      }
      if (currentScene.eventDefinitions) {
        state.setEventDefinitions(currentScene.eventDefinitions);
      }
      if (currentScene.theme) {
        state.setSceneTheme(currentScene.theme);
      }
    }
  }, [activeSceneId]);

  /* 外部 Agent 写全局配置（api_set 走 Rust 原生直写 SQLite）后广播本事件：
   * 编辑器开着同一场景时必须重载 apiConfig，否则编辑器随后的整场景落库
   * 会用旧内存态静默覆盖 Agent 刚写入的配置（并发回写防线）。只重载 apiConfig
   * 这一个字段——Agent 的 api_set 只写 api_config 列，其余内存态不受影响。 */
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let alive = true;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("webcraft:api-config-updated", (event) => {
        const payload = event.payload as { sceneId?: string };
        if (!alive || !payload?.sceneId || payload.sceneId !== useSceneStore.getState().activeSceneId) return;
        void sceneApi
          .get(payload.sceneId)
          .then((scene) => {
            if (!scene?.apiConfig || useSceneStore.getState().activeSceneId !== payload.sceneId) return;
            useEditorStore.getState().setApiConfig(scene.apiConfig);
            logger.info("SceneEditor", i18n.t("editor:SceneEditor.s_1"), { sceneId: payload.sceneId });
          })
          .catch((err) => logger.error("SceneEditor", i18n.t("editor:SceneEditor.s_2"), { err: String(err) }));
      }),
    ).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  /* ────────────── 刀 46：场景检查点（版本回退保障） ──────────────
   * 摆在这里的理由：AI 直控画布 + 1 秒自动保存 + undo 覆盖不到主题/视图/数据源，
   * 用户必须有一条**不看 AI 脸色**的自救入口。恢复走 canvasops/restore 同一条路径，
   * 与 AI 的 checkpoint_restore 共用取景器和回放器，杜绝"两套恢复行为漂移"。 */
  const [cpAnchor, setCpAnchor] = useState<HTMLElement | null>(null);
  const [cpRows, setCpRows] = useState<CheckpointMeta[]>([]);
  const [cpBusy, setCpBusy] = useState(false);
  const [cpNotice, setCpNotice] = useState<{ msg: string; error?: boolean } | null>(null);

  /** 编辑器窗口没有全站 snackbar（既有失败提示走 logger + 保存链路自己的报错），
   *  这里只给检查点配一只自己的，避免为了提示去改既有提示链路。 */
  const cpSay = useCallback((msg: string, severity: "success" | "error" = "success") => {
    setCpNotice({ msg, error: severity === "error" });
    if (severity === "error") logger.error("SceneEditor", msg);
    else logger.info("SceneEditor", msg);
  }, []);

  const refreshCheckpoints = useCallback(async () => {
    if (!activeSceneId) return;
    try {
      // 50：agent 池本身就有 50 版（分池保留），20 会把列表截成"只有几版"的假象
      setCpRows(await listCheckpoints(activeSceneId, 50));
    } catch (err) {
      cpSay(i18n.t("editor:sceneEditor.cpReadFail", { error: err instanceof Error ? err.message : String(err) }), "error");
    }
  }, [activeSceneId, cpSay]);

  const handleCheckpointSave = useCallback(async () => {
    if (!activeSceneId) return;
    setCpBusy(true);
    try {
      const label = i18n.t("editor:sceneEditor.manualCheckpoint");
      await saveCheckpoint({ sceneId: activeSceneId, label, source: "user", payload: captureSnapshot(label) });
      cpSay(i18n.t("editor:sceneEditor.cpSaved"));
      await refreshCheckpoints();
    } catch (err) {
      cpSay(i18n.t("editor:sceneEditor.cpSaveFail", { error: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setCpBusy(false);
    }
  }, [activeSceneId, refreshCheckpoints, cpSay]);

  /** 打锚：把当前状态标进 anchor 池（不被自动裁剪，用户手里的"已知良好状态"） */
  const handleCheckpointAnchor = useCallback(async () => {
    if (!activeSceneId) return;
    setCpBusy(true);
    try {
      const label = i18n.t("editor:sceneEditor.anchorManual");
      const saved = await saveAnchorCheckpoint(activeSceneId, label, captureSnapshot(label));
      cpSay(saved ? i18n.t("editor:sceneEditor.anchorCreated") : i18n.t("editor:sceneEditor.anchorSkipped"));
      await refreshCheckpoints();
    } catch (err) {
      cpSay(i18n.t("editor:sceneEditor.anchorFail", { error: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setCpBusy(false);
    }
  }, [activeSceneId, refreshCheckpoints, cpSay]);

  /** 删锚（仅锚点行暴露）：锚点只能手动删，agent/user 池不给删除入口 */
  const handleCheckpointDelete = useCallback(async (cp: CheckpointMeta) => {
    if (!activeSceneId) return;
    setCpBusy(true);
    try {
      await deleteCheckpoint(cp.id);
      cpSay(i18n.t("editor:sceneEditor.cpDeleted", { label: cp.label }));
      await refreshCheckpoints();
    } catch (err) {
      cpSay(i18n.t("editor:sceneEditor.cpDeleteFail", { error: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setCpBusy(false);
    }
  }, [activeSceneId, refreshCheckpoints, cpSay]);

  const handleCheckpointRestore = useCallback(async (cp: CheckpointMeta) => {
    if (!activeSceneId) return;
    setCpBusy(true);
    try {
      const full = await getCheckpoint(cp.id);
      if (!full) {
        cpSay(i18n.t("editor:sceneEditor.cpGone"), "error");
        await refreshCheckpoints();
        return;
      }
      const v = validateSnapshot(full.payload);
      if (!v.ok) {
        // 恢复是破坏性动作：读不出来就一个字节都不动
        cpSay(i18n.t("editor:sceneEditor.cpReadErr", { error: v.error }), "error");
        return;
      }
      const guardLabel = i18n.t("editor:sceneEditor.preRestoreCheckpoint", { label: cp.label });
      await saveCheckpoint({ sceneId: activeSceneId, label: guardLabel, source: "user", payload: captureSnapshot(guardLabel) }).catch(() => null);
      const notes = applySnapshotToStore(v.snapshot);
      setCpAnchor(null);
      cpSay(i18n.t("editor:sceneEditor.cpRestored", { label: cp.label, notes: notes.join(" · "), extra: v.notes.length > 0 ? i18n.t("editor:sceneEditor.cpRestoredExtra", { notes: v.notes.join(i18n.language.startsWith("zh") ? "；" : "; ") }) : "" }));
    } catch (err) {
      cpSay(i18n.t("editor:sceneEditor.cpRestoreFail", { error: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setCpBusy(false);
    }
  }, [activeSceneId, refreshCheckpoints, cpSay]);

  /* ────────────── 刀 53：编辑器里的 AI 直控入口 ──────────────
   * 前面四十多轮把 AI 的手接上了（canvas_ops 37 个动作 + 检查点 + 批量事务），
   * 但用户界面上没有任何入口能让那只手动起来：AI 助手是整页路由，一跳过去
   * SceneEditor 就卸载、CanvasOpsHost 随之消失，AI 每次 canvas_ops 只能等到超时。
   * 所以这里把对话面板**放进编辑器窗口内**：host 与对话同窗存活，
   * 用户点一下就能看着 AI 自己读目录、自己在画布上搭、自己在对话里被改稿。
   * 纯新增：没有改动撤销/重做/保存/预览/发布任何既有链路。 */
  const [aiOpen, setAiOpen] = useState(false);
  const aiBriefSent = useRef(false);
  // 刀 53 修正：AI 抽屉相对编辑器根节点定位（top 避开 36px 工具栏），
  // 不再相对整个视口——否则会从视口顶部展开盖住右上角四个按钮。
  // 用 state 保存 ref：首次挂载后触发一次重渲染，让 Drawer 拿到 container。
  const [editorRootEl, setEditorRootEl] = useState<HTMLDivElement | null>(null);

  // 换场景 = 换落点：任务书要能重新投递一次，否则新场景点开只有空对话。
  useEffect(() => {
    aiBriefSent.current = false;
  }, [activeSceneId]);

  const handleAiBuild = useCallback(() => {
    if (!activeSceneId) return;
    // 顶部 AI 按钮即开关：已打开时再点就收起抽屉（不再投递任务书）。
    if (aiOpen) {
      setAiOpen(false);
      return;
    }
    setAiOpen(true);
    if (aiBriefSent.current) return;
    aiBriefSent.current = true;
    const views = activeScene?.views ?? [];
    handoffToAi(
      buildSiteBuildBrief({
        sceneId: activeSceneId,
        sceneName: activeScene?.name,
        viewCount: views.length,
        componentCount:
          views.reduce((n, v) => n + (v.components?.length ?? 0), 0) + (activeScene?.globalComponents?.length ?? 0),
        // 反推接管的站点会把目标目录写进 metadata —— 有就直接给 AI，用户不必再报一次路径
        sourceDir: (activeScene?.metadata?.localWorkDir as string | undefined) ?? null,
      }),
      {
        title: i18n.t("editor:sceneEditor.aiBuildTitle", { name: activeScene?.name ?? i18n.t("editor:sceneEditor.website") }),
        newConversation: true,
        stay: true,
        // 刀 78：构建简报整本给 AI，对话流只留一句人话。
        display: i18n.t("editor:sceneEditor.aiBuildDisplay", { name: activeScene?.name ?? activeSceneId, views: views.length }),
      },
    );
  }, [aiOpen, activeScene, activeSceneId]);

  return (
    <SceneEditorProvider>
    <Box
      ref={setEditorRootEl}
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        position: "relative",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          px: 1,
          flexShrink: 0,
          borderBottom: 1,
          borderColor: "divider",
          backgroundColor: (theme) =>
            theme.palette.mode === "dark"
              ? "rgba(18, 18, 24, 0.95)"
              : "rgba(255, 255, 255, 0.95)",
          gap: 0.5,
          height: 36,
          position: "relative",
          zIndex: 100,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
          <Tooltip title={i18n.t("editor:sceneEditor.undo")}>
            <span>
              <IconButton size="small" onClick={undo} disabled={!canUndo()}>
                <UndoIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={i18n.t("editor:sceneEditor.redo")}>
            <span>
              <IconButton size="small" onClick={redo} disabled={!canRedo()}>
                <RedoIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={i18n.t("editor:sceneEditor.save")}>
            <IconButton size="small" onClick={() => void handleSave(true)} color={isDirty ? "primary" : "default"}>
              <SaveIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          {/* 刀 46：检查点入口 —— 只新增按钮与菜单，不改动撤销/重做/保存任何既有行为。
              菜单本体抽成 panels/CheckpointHistoryMenu（分池呈现 + 打锚/删锚）。 */}
          <Tooltip title={i18n.t("editor:sceneEditor.checkpoint")}>
            <IconButton size="small" onClick={(e) => { setCpAnchor(e.currentTarget); void refreshCheckpoints(); }}>
              <HistoryIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          <CheckpointHistoryMenu
            open={Boolean(cpAnchor)}
            anchorEl={cpAnchor}
            onClose={() => setCpAnchor(null)}
            rows={cpRows}
            busy={cpBusy}
            onSave={() => void handleCheckpointSave()}
            onAnchor={() => void handleCheckpointAnchor()}
            onRestore={(cp) => void handleCheckpointRestore(cp)}
            onDelete={(cp) => void handleCheckpointDelete(cp)}
          />
        </Box>

        <Divider orientation="vertical" flexItem sx={{ mx: 0.5, height: 20 }} />

        {/* 场景管理下拉 */}
        <Box sx={{ display: "flex", alignItems: "center" }}>
          <Box
            onClick={(e) => setSceneMenuAnchor(e.currentTarget)}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              px: 1,
              py: 0.25,
              borderRadius: 0.5,
              cursor: "pointer",
              maxWidth: 200,
              "&:hover": { backgroundColor: "action.hover" },
            }}
          >
            <Typography
              variant="body2"
              noWrap
              sx={{ fontSize: 12, fontWeight: 500, color: "text.primary" }}
            >
              {activeScene?.name || i18n.t("editor:sceneEditor.noSceneSelected")}
            </Typography>
            {/* 站点性质徽章：静态/动态一目了然（auto 显示推断结果与来源）；点击直达 API Tab 全局配置改判 */}
            <Tooltip
              title={
                siteModeInfo.source === "explicit"
                  ? i18n.t("editor:sceneEditor.siteModeDeclared")
                  : i18n.t("editor:sceneEditor.siteModeInferred")
              }
            >
              <Chip
                label={
                  (siteModeInfo.effective === "static" ? i18n.t("editor:sceneEditor.staticSite") : i18n.t("editor:sceneEditor.dynamicSite")) +
                  (siteModeInfo.source === "inferred" ? i18n.t("editor:sceneEditor.inferredSuffix") : "")
                }
                size="small"
                onClick={() => { setRightPanelOpen(true); setRightPanelTab("api"); }}
                sx={{
                  height: 16,
                  fontSize: "0.6rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  color: siteModeInfo.effective === "static" ? "warning.main" : "primary.main",
                  borderColor: siteModeInfo.effective === "static" ? "warning.main" : "primary.main",
                }}
                variant="outlined"
              />
            </Tooltip>
            {activeScene?.status === "published" && (
              <Chip label={i18n.t("editor:sceneEditor.published")} size="small" sx={{ height: 16, fontSize: "0.6rem", fontWeight: 600 }} color="success" variant="outlined" />
            )}
            <ArrowDropDownIcon sx={{ fontSize: 16, color: "text.secondary" }} />
          </Box>
          <Menu
            open={Boolean(sceneMenuAnchor)}
            anchorEl={sceneMenuAnchor}
            onClose={() => setSceneMenuAnchor(null)}
            slotProps={{ paper: { sx: { minWidth: 220, maxHeight: 400 } } }}
          >
            {scenes.map((scene) => (
              <MenuItem
                key={scene.id}
                onClick={() => {
                  setActiveScene(scene.id);
                  setSceneMenuAnchor(null);
                }}
                selected={scene.id === activeSceneId}
                sx={{ display: "flex", alignItems: "center", gap: 1 }}
              >
                <Box sx={{ flex: 1, overflow: "hidden" }}>
                  <Typography variant="body2" noWrap sx={{ fontSize: 13, fontWeight: 500 }}>
                    {scene.name}
                  </Typography>
                  <Typography variant="caption" noWrap sx={{ display: "block", fontSize: 11, color: "text.secondary" }}>
                    {scene.status === "published" ? i18n.t("editor:sceneEditor.published") : i18n.t("editor:sceneEditor.draft")}
                  </Typography>
                </Box>
                {scene.id === activeSceneId && (
                  <Chip label={i18n.t("editor:sceneEditor.current")} size="small" color="primary" sx={{ height: 18, fontSize: "0.6rem" }} />
                )}
              </MenuItem>
            ))}
            <Divider />
            <MenuItem onClick={() => { setSceneMenuAnchor(null); navigate("/websites"); }}>
              <ListItemIcon><AppsIcon fontSize="small" /></ListItemIcon>
              <ListItemText primary={i18n.t("editor:sceneEditor.mySites")} />
            </MenuItem>
          </Menu>
        </Box>

        {/* 断点切换器：网页模式下宽度由断点固定 */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, ml: 0.5 }}>
          <Box
            onClick={(e) => setViewportMenuAnchor(e.currentTarget)}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              px: 1,
              py: 0.25,
              borderRadius: 0.5,
              cursor: "pointer",
              "&:hover": { backgroundColor: "action.hover" },
            }}
          >
            {(() => {
              const current = BREAKPOINTS.find((b) => b.id === activeBreakpoint);
              const IconComp =
                current?.id === "mobile" ? PhoneIphoneIcon :
                current?.id === "tablet" ? TabletMacIcon :
                DesktopWindowsIcon;
              return <>
                <IconComp sx={{ fontSize: 15, color: "text.secondary" }} />
                <Typography variant="body2" sx={{ fontSize: 12, fontWeight: 500, color: "text.primary" }}>
                  {current ? `${i18n.t(`editor:breakpoint.${current.id}`)} ${current.canvasWidth}px` : `${canvasConfig.width}px`}
                </Typography>
                <ArrowDropDownIcon sx={{ fontSize: 16, color: "text.secondary" }} />
              </>;
            })()}
          </Box>
          <Menu
            open={Boolean(viewportMenuAnchor)}
            anchorEl={viewportMenuAnchor}
            onClose={() => setViewportMenuAnchor(null)}
            slotProps={{ paper: { sx: { minWidth: 200 } } }}
          >
            {BREAKPOINTS.map((bp) => {
              const IconComp =
                bp.id === "mobile" ? PhoneIphoneIcon :
                bp.id === "tablet" ? TabletMacIcon :
                DesktopWindowsIcon;
              const isActive = bp.id === activeBreakpoint;

              return (
                <MenuItem
                  key={bp.id}
                  onClick={() => {
                    setActiveBreakpoint(bp.id);
                    setViewportMenuAnchor(null);
                  }}
                  selected={isActive}
                  sx={{ display: "flex", alignItems: "center", gap: 1 }}
                >
                  <IconComp sx={{ fontSize: 18, color: "text.secondary" }} />
                  <Typography variant="body2" sx={{ fontSize: 13 }}>
                    {i18n.t(`editor:breakpoint.${bp.id}`)}
                  </Typography>
                  <Typography variant="caption" sx={{ fontSize: 11, color: "text.disabled", ml: "auto" }}>
                    {bp.canvasWidth}px
                  </Typography>
                </MenuItem>
              );
            })}
          </Menu>
        </Box>

        <Box sx={{ flex: 1 }} />

        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
          {/* 刀 53：「让 AI 来搭」——只新增按钮与面板，撤销/重做/保存/预览/发布链路一字未动 */}
          <Tooltip title={i18n.t("editor:sceneEditor.aiBuild")}>
            <IconButton
              size="small"
              color={aiOpen ? "primary" : "default"}
              disabled={!activeSceneId}
              onClick={handleAiBuild}
              sx={{ backgroundColor: aiOpen ? "action.selected" : "transparent" }}
            >
              <SmartToyIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={leftPanelOpen ? i18n.t("editor:sceneEditor.collapseComponents") : i18n.t("editor:sceneEditor.expandComponents")}>
            <IconButton
              size="small"
              onClick={() => setLeftPanelOpen(!leftPanelOpen)}
              sx={{
                backgroundColor: leftPanelOpen ? "action.selected" : "transparent",
              }}
            >
              <WidgetsIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={i18n.t("editor:sceneEditor.preview")}>
            <IconButton
              size="small"
              disabled={previewing}
              onClick={() => {
                // 第三十三轮：模板已锁定 —— 直接用绑定模板生成；仅存量老场景
                //（metadata 无 codegenFramework）首次使用弹一次选择。
                const bound = readSceneFramework(activeScene);
                if (bound) {
                  setDialogMode('preview');
                  void handlePreview(bound);
                } else {
                  setDialogMode('preview');
                  setFrameworkDialogOpen(true);
                }
              }}
            >
              <PreviewIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          {activeScene && (
            <Tooltip title={activeScene.status === "published" ? i18n.t("editor:sceneEditor.unpublish") : i18n.t("editor:sceneEditor.publish")}>
              <IconButton
                size="small"
                onClick={async () => {
                  if (activeScene.status === "published") {
                    unpublishScene(activeScene.id);
                  } else {
                    if (isDirty) {
                      // 发布前保存 = 用户明确意图，算显式保存（打锚）
                      await handleSaveRef.current(true);
                    }
                    const bound = readSceneFramework(activeScene);
                    setDialogMode('publish');
                    if (bound) {
                      void handlePublishWithFramework(bound);
                    } else {
                      setFrameworkDialogOpen(true);
                    }
                  }
                }}
                color={activeScene.status === "published" ? "success" : "default"}
              >
                <PublishIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>

      {/* 刀 44（第四十四轮）：AI ↔ 画布执行端。挂在场景判断**之外**，
          这样i18n.t("editor:SceneEditor.s_3")时 AI 收到的是明确的 WC_CANVAS_NO_SCENE，而不是 25s 超时。 */}
      <CanvasOpsHost sceneId={activeSceneId} sceneName={activeScene?.name} />

      {/* 刀 53：AI 对话面板**必须在编辑器窗口内**，不能跳去 AI 助手页 —— 一跳路由，
          SceneEditor 卸载、CanvasOpsHost 消失，AI 的每一次画布操作都只能等到超时。
          persistent 变体不铺遮罩：用户可以一边看它说话，一边看画布在变。 */}
      <Drawer
        anchor="right"
        variant="persistent"
        open={aiOpen}
        container={editorRootEl}
        slotProps={{
          paper: {
            sx: {
              // 相对编辑器根节点定位，从工具栏下方（36px）展开，不盖住右上角四个按钮。
              position: "absolute",
              top: 36,
              height: "calc(100% - 36px)",
              width: 480,
              borderLeft: "1px solid",
              borderColor: "divider",
            },
          },
        }}
      >
        <Box sx={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
          <Box
            sx={{
              px: 1.5,
              py: 0.75,
              display: "flex",
              alignItems: "flex-start",
              gap: 1,
              borderBottom: "1px solid",
              borderColor: "divider",
              bgcolor: "action.hover",
            }}
          >
            <Typography variant="caption" sx={{ flex: 1, color: "text.secondary" }}>
              {i18n.t("editor:sceneEditor.aiEditing")}
            </Typography>
          </Box>
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <AgentChat />
          </Box>
        </Box>
      </Drawer>

      {/* 检查点自己的轻提示（不改动既有提示链路） */}
      <Snackbar
        open={Boolean(cpNotice)}
        autoHideDuration={4500}
        onClose={() => setCpNotice(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        message={cpNotice?.msg ?? ""}
      />

      {!activeSceneId ? (
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Box sx={{ textAlign: "center" }}>
            <LayersIcon sx={{ fontSize: 48, color: "text.disabled", mb: 2 }} />
            <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>
              {i18n.t("editor:sceneEditor.noSceneTitle")}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {i18n.t("editor:sceneEditor.noSceneHint")}
            </Typography>
            <Button variant="contained" onClick={() => navigate("/websites")}>
              {i18n.t("editor:sceneEditor.mySites")}
            </Button>
          </Box>
        </Box>
      ) : (
      <Box
        sx={{
          display: "flex",
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <ComponentCenterPanel
          collapsed={!leftPanelOpen}
          onToggle={() => setLeftPanelOpen(!leftPanelOpen)}
          width={panelWidths.left}
          onWidthChange={setLeftPanelWidth}
          onResizeEnd={persistPanelWidths}
        />

        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, overflow: "hidden" }}>
          <MemoSceneTabBar />
          <MemoEditorCanvas />
        </Box>

        {rightPanelOpen && (
          <Box
            sx={{
              width: panelWidths.right,
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              borderLeft: 1,
              borderColor: "divider",
              backgroundColor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(14, 14, 20, 0.92)"
                  : "rgba(248, 248, 252, 0.95)",
              backdropFilter: "blur(12px)",
              overflow: "hidden",
              position: "relative",
            }}
          >
            <PanelResizeHandle
              edge="left"
              width={panelWidths.right}
              minWidth={RIGHT_PANEL_MIN}
              maxWidth={RIGHT_PANEL_MAX}
              onWidthChange={setRightPanelWidth}
              onResizeEnd={persistPanelWidths}
            />
            {activeScene && (
              <Box
                sx={{
                  px: 1.5,
                  py: 1,
                  borderBottom: 1,
                  borderColor: "divider",
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  flexShrink: 0,
                }}
              >
                <Typography
                  variant="body2"
                  sx={{
                    fontWeight: 600,
                    fontSize: 13,
                    color: "text.primary",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    flex: 1,
                    minWidth: 0,
                  }}
                >
                  {activeScene.name}
                </Typography>
                <Chip
                  label={
                    activeScene.status === "draft"
                      ? i18n.t("editor:sceneEditor.draft")
                      : activeScene.status === "published"
                        ? i18n.t("editor:sceneEditor.published")
                        : i18n.t("editor:sceneEditor.archived")
                  }
                  size="small"
                  color={
                    activeScene.status === "published" ? "success" : "default"
                  }
                  variant="outlined"
                  sx={{ height: 20, fontSize: "0.65rem" }}
                />
              </Box>
            )}

            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                borderBottom: 1,
                borderColor: "divider",
                flexShrink: 0,
              }}
            >
              <Box
                onClick={() => setRightPanelTab("property")}
                sx={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 0.5,
                  py: 0.75,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: rightPanelTab === "property" ? 600 : 400,
                  color: rightPanelTab === "property" ? "primary.main" : "text.secondary",
                  borderBottom: rightPanelTab === "property" ? 2 : 0,
                  borderColor: "primary.main",
                  transition: "all 0.15s",
                  "&:hover": {
                    color: "primary.main",
                    backgroundColor: (theme: any) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.04)"
                        : "rgba(0,0,0,0.02)",
                  },
                }}
              >
                <SettingsIcon sx={{ fontSize: 14 }} />
                {i18n.t("editor:sceneTabs.property")}
              </Box>
              <Box
                onClick={() => setRightPanelTab("layer")}
                sx={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 0.5,
                  py: 0.75,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: rightPanelTab === "layer" ? 600 : 400,
                  color: rightPanelTab === "layer" ? "primary.main" : "text.secondary",
                  borderBottom: rightPanelTab === "layer" ? 2 : 0,
                  borderColor: "primary.main",
                  transition: "all 0.15s",
                  "&:hover": {
                    color: "primary.main",
                    backgroundColor: (theme: any) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.04)"
                        : "rgba(0,0,0,0.02)",
                  },
                }}
              >
                <LayersIcon sx={{ fontSize: 14 }} />
                {i18n.t("editor:sceneTabs.layer")}
              </Box>
              <Box
                onClick={() => setRightPanelTab("canvas")}
                sx={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 0.5,
                  py: 0.75,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: rightPanelTab === "canvas" ? 600 : 400,
                  color: rightPanelTab === "canvas" ? "primary.main" : "text.secondary",
                  borderBottom: rightPanelTab === "canvas" ? 2 : 0,
                  borderColor: "primary.main",
                  transition: "all 0.15s",
                  "&:hover": {
                    color: "primary.main",
                    backgroundColor: (theme: any) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.04)"
                        : "rgba(0,0,0,0.02)",
                  },
                }}
              >
                {i18n.t("editor:sceneTabs.canvas")}
              </Box>
              {/* 事件 Tab — 始终显示，无选中时展示全局事件图谱 */}
              <Box
                  onClick={() => setRightPanelTab("events")}
                  sx={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 0.5,
                    py: 0.75,
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: rightPanelTab === "events" ? 600 : 400,
                    color: rightPanelTab === "events" ? "primary.main" : "text.secondary",
                    borderBottom: rightPanelTab === "events" ? 2 : 0,
                    borderColor: "primary.main",
                    transition: "all 0.15s",
                    "&:hover": {
                      color: "primary.main",
                      backgroundColor: (theme: any) =>
                        theme.palette.mode === "dark"
                          ? "rgba(255,255,255,0.04)"
                          : "rgba(0,0,0,0.02)",
                    },
                  }}
                >
                  <BoltIcon sx={{ fontSize: 14 }} />
                  {i18n.t("editor:sceneTabs.events")}
                </Box>
              <Box
                onClick={() => setRightPanelTab("api")}
                sx={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 0.5,
                  py: 0.75,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: rightPanelTab === "api" ? 600 : 400,
                  color: rightPanelTab === "api" ? "primary.main" : "text.secondary",
                  borderBottom: rightPanelTab === "api" ? 2 : 0,
                  borderColor: "primary.main",
                  transition: "all 0.15s",
                  "&:hover": {
                    color: "primary.main",
                    backgroundColor: (theme: any) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.04)"
                        : "rgba(0,0,0,0.02)",
                  },
                }}
              >
                <ApiIcon sx={{ fontSize: 14 }} />
                API
              </Box>
            </Box>

            <Box sx={{ flex: 1, overflow: "auto", minHeight: 0, pt: 0.5, pb: 1 }}>
              {rightPanelTab === "property" ? (
                <EditorPropertyPanelContent
                  onNavigateToEvent={(bindingId) => {
                    // 属性面板「事件」区：bindingId 非空 = 定位既有绑定；null = 过去新建（源组件已按选中项预填）
                    if (bindingId) setEventHighlightBindingId(bindingId);
                    setRightPanelTab("events");
                  }}
                  onNavigateToApi={() => {
                    // 属性面板「API」区：API 面板自动用 selectedIds[0] 进入组件级接口编辑
                    setRightPanelTab("api");
                  }}
                />
              ) : rightPanelTab === "layer" ? (
                <EditorLayerPanelContent />
              ) : rightPanelTab === "events" ? (
                <EventBindingPanel
                  componentId={selectedIds.length > 0 ? selectedIds[0] : undefined}
                  highlightBindingId={eventHighlightBindingId}
                  onHighlightConsumed={() => setEventHighlightBindingId(null)}
                  onNavigateToApi={(compId) => {
                    selectComponent(compId);
                    setRightPanelTab("api");
                  }}
                />
              ) : rightPanelTab === "api" ? (
                <EditorApiConfigPanel
                  componentId={selectedIds.length > 0 ? selectedIds[0] : undefined}
                  onNavigateToEvent={(bindingId) => {
                    setEventHighlightBindingId(bindingId);
                    setRightPanelTab("events");
                  }}
                />
              ) : (
                <EditorCanvasPanel />
              )}
            </Box>
          </Box>
        )}

        <Box
          sx={{
            width: 24,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            backgroundColor: (theme) =>
              theme.palette.mode === "dark"
                ? "rgba(18, 18, 24, 0.4)"
                : "rgba(250, 250, 252, 0.6)",
            borderLeft: 1,
            borderColor: "divider",
            "&:hover": {
              backgroundColor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(255,255,255,0.06)"
                  : "rgba(0,0,0,0.04)",
            },
          }}
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
        >
          {rightPanelOpen ? (
            <ChevronRightIcon sx={{ fontSize: 14 }} />
          ) : (
            <ChevronLeftIcon sx={{ fontSize: 14 }} />
          )}
        </Box>
      </Box>
      )}
    </Box>
    <PerformanceMonitor />

    <FrameworkSelectDialog
      open={frameworkDialogOpen}
      mode={dialogMode}
      currentFramework={readSceneFramework(activeScene) ?? undefined}
      onClose={() => setFrameworkDialogOpen(false)}
      onSelect={(fw) => {
        if (dialogMode === 'publish') {
          void handlePublishWithFramework(fw);
        } else {
          void handlePreview(fw);
        }
      }}
    />

    {/* 发布写回 diff 确认（刀 2d）：冲突 + .orig 备份说明，确认后才覆盖 */}
    {publishConflict.dialog}
    {fwGuard.dialog}

    </SceneEditorProvider>
  );
}
