import { useCallback, useEffect, useRef, useState, useMemo, type ReactNode } from 'react';
import i18n from '../core/i18n';
import {
  Box,
  Typography,
  Button,
  CircularProgress,
  Card,
  Paper,
  Alert,
  Snackbar,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  MenuItem,
  TextField,
  Tooltip,
  IconButton,
  Menu,
  ListItemIcon,
  ListItemText,
  Checkbox,
  FormControlLabel,
  InputAdornment,
  ToggleButton,
  ToggleButtonGroup,
  Stack,
  Divider,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useNavigate } from 'react-router-dom';
import {
  BrowserIcon,
  ArrowClockwiseIcon,
  PencilSimpleIcon,
  SparkleIcon,
  TrashIcon,
  GlobeHemisphereWestIcon,
  PlusIcon,
  DotsThreeIcon,
  LinkIcon,
  LinkBreakIcon,
  FolderOpenIcon,
  BrainIcon,
  HardDrivesIcon,
  EyeIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
  ListIcon,
  CheckCircleIcon,
  CalendarBlankIcon,
  StackIcon,
  LinkSimpleIcon,
  WrenchIcon,
} from '@phosphor-icons/react';
import SettingsIcon from '@mui/icons-material/Settings';
import PublishIcon from '@mui/icons-material/Publish';
import { UnpublishIcon } from '../components/UnpublishIcon';
import { useSceneStore } from '../store/sceneStore';
import { inferSiteMode } from '../codegen/shared/apiClient';
import { sceneApi } from '../services/tauri';
import type { SceneDSL } from '../types/scene';
import { createDefaultApiConfig } from '../types/scene';
import { listSites } from '../core/services/cms.service';
import { getBinding, unbindProject, writeAgentApiContract } from '../core/services/siteBinding.service';
import type { SiteBindingDto, SiteSummary } from '../proto';
import { SceneGlobalConfigDialog } from '../components/SceneGlobalConfigDialog';
import { EditWebsiteInfoDialog } from '../components/EditWebsiteInfoDialog';
import { FloatingLabelField } from '../components/FloatingLabelField';

import { openAiEditorWindow, openReverseStudioWindow, openSiteOpsWindow } from '../core/services/window.service';
import { recallSiteContext } from '../reverse/studio/studioPrefs';
import { open as openDirectoryDialog } from '@tauri-apps/plugin-dialog';
import { previewScene as codegenPreview, publishScene as codegenPublish } from '../services/codegenService';
import { openPreviewWindow } from '../core/services/window.service';
import { FrameworkSelectDialog, FRAMEWORK_CARD_OPTIONS } from '../components/codegen/FrameworkSelectDialog';
import { applySceneFramework } from '../services/sceneFramework';
import { readSceneFramework } from '../services/frameworkPreference';
import { resolveProjectDirName } from '../codegen/scaffold/utils';
import type { CodegenFramework } from '../codegen/types';
import { usePublishConflictConfirm } from '../hooks/usePublishConflictConfirm';
import { useFrameworkGuardConfirm } from '../hooks/useFrameworkGuardConfirm';
import { isPublishCancelledError } from '../services/codegenGuard';

const SAAS_ACCENT = '#6366F1';

/// 我的网站页面：统一管理所有网站（场景），支持新建、编辑、发布、绑定站点、部署。
export function WebsitesPage() {
  const navigate = useNavigate();
  const scenes = useSceneStore((s) => s.scenes);
  const updateScene = useSceneStore((s) => s.updateScene);
  const isLoading = useSceneStore((s) => s.isLoading);
  const init = useSceneStore((s) => s.init);
  const setActiveScene = useSceneStore((s) => s.setActiveScene);
  const createScene = useSceneStore((s) => s.createScene);
  const deleteScene = useSceneStore((s) => s.deleteScene);
  const publishScene = useSceneStore((s) => s.publishScene);
  const unpublishScene = useSceneStore((s) => s.unpublishScene);
  const bindSite = useSceneStore((s) => s.bindSite);
  const setLocalWorkDir = useSceneStore((s) => s.setLocalWorkDir);

  const [sites, setSites] = useState<SiteSummary[]>([]);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSlug, setCreateSlug] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  // 新建即锁定模板（四选一，无原生）。默认 React —— 用户最常用。
  const [createFramework, setCreateFramework] = useState<CodegenFramework>('react');
  // 站点性质在创建时声明：auto=按内容自动判定（缺省，字节零变化）；static/dynamic 显式落 apiConfig.siteMode。
  // 静态站不需要 baseUrl，动态站必须配 —— 这是 API/事件能不能正确设置的先决条件。
  const [createSiteMode, setCreateSiteMode] = useState<'auto' | 'static' | 'dynamic'>('auto');
  const [creating, setCreating] = useState(false);
  const [bindDialog, setBindDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });
  const [bindSiteId, setBindSiteId] = useState('');
  const [menuAnchor, setMenuAnchor] = useState<{ el: HTMLElement | null; sceneId: string | null }>({ el: null, sceneId: null });
  const [apiConfigDialog, setApiConfigDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });
  const [editDialog, setEditDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });
  const [previewing, setPreviewing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [frameworkDialogOpen, setFrameworkDialogOpen] = useState(false);
  const [pendingPreviewScene, setPendingPreviewScene] = useState<SceneDSL | null>(null);
  const [pendingPublishScene, setPendingPublishScene] = useState<SceneDSL | null>(null);
  // 发布写回 diff 确认（刀 2d）：adopted/外来文件冲突 → 弹窗批准后才覆盖写
  const publishConflict = usePublishConflictConfirm();
  // 第三十二轮审计：生成框架 ≠ 接管项目框架 → 建议性提醒（只提醒不拦截）
  const fwGuard = useFrameworkGuardConfirm();
  // 工作目录替换确认（2026-12-07）：WKWebView 的 window.confirm 被 dialog 插件
  // polyfill 转发到 Rust 侧不存在的 plugin:dialog|confirm（Command not found），
  // 且 polyfill 是 async 的返回 Promise 恒 truthy —— 确认框不弹却直接 adoptWorkdir。
  // 改用 MUI Dialog + resolver（与 fwGuard 同构）：真弹窗、真等待、取消真生效。
  const [workdirConfirm, setWorkdirConfirm] = useState<{ name: string; stamp: string } | null>(null);
  const workdirResolverRef = useRef<((ok: boolean) => void) | null>(null);
  const settleWorkdirConfirm = useCallback((ok: boolean) => {
    const resolve = workdirResolverRef.current;
    workdirResolverRef.current = null;
    setWorkdirConfirm(null);
    resolve?.(ok);
  }, []);
  const confirmWorkdirReplace = useCallback((name: string, stamp: string) => {
    return new Promise<boolean>((resolve) => {
      // 防御：上一问未收口 → 先按取消收敛，绝不悬挂
      workdirResolverRef.current?.(false);
      workdirResolverRef.current = resolve;
      setWorkdirConfirm({ name, stamp });
    });
  }, []);
  // 站点项目绑定（M5-B）：siteId → binding；文件夹菜单 / 绑定项目对话框
  const [bindings, setBindings] = useState<Record<string, SiteBindingDto>>({});
  // 解绑确认（M11 刀4）：清/留工作目录显式选择，adopted 缺省清
  const [unbindDialog, setUnbindDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });
  const [unbindClearDir, setUnbindClearDir] = useState(true);
  // SaaS 卡片视图：搜索 / 状态筛选 / 网格与列表切换（纯 UI，不触碰任何业务状态）
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'bound'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  // 目录绑定入口 = 「参考项目与工作目录」轻量独立窗口（openReverseStudioWindow）。
  // 原 reverseWizardOpen / wizardInitialJob / wizardBinding 状态与 pendingWizardJob 消费一并拆除。

  const refresh = useCallback(async () => {
    await Promise.all([
      init(),
      listSites().then(setSites).catch(() => {}),
    ]);
  }, [init]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 绑定信息缓存：为所有已绑定站点拉取 binding（卡片徽标 / 解绑菜单项消费）
  useEffect(() => {
    const ids = Array.from(
      new Set(
        scenes
          .map((s) => s.metadata?.boundSiteId as string | undefined)
          .filter((x): x is string => !!x),
      ),
    );
    if (ids.length === 0) {
      setBindings({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      ids.map(async (id) => {
        try {
          return [id, await getBinding(id)] as const;
        } catch {
          return null;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      const next: Record<string, SiteBindingDto> = {};
      for (const row of rows) if (row && row[1]) next[row[0]] = row[1];
      setBindings(next);
    });
    return () => {
      cancelled = true;
    };
  }, [scenes]);

  // 按状态分组：已发布在前，草稿在后
  const sortedScenes = useMemo(() => {
    return [...scenes].sort((a, b) => {
      if (a.status === 'published' && b.status !== 'published') return -1;
      if (a.status !== 'published' && b.status === 'published') return 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [scenes]);

  const draftCount = useMemo(() => scenes.filter((s) => s.status === 'draft').length, [scenes]);
  const publishedCount = useMemo(() => scenes.filter((s) => s.status === 'published').length, [scenes]);

  const showSnack = useCallback((msg: string, severity: 'success' | 'error' = 'success') => {
    setSnack({ msg, severity });
  }, []);

  const handleCreate = useCallback(async () => {
    const name = createName.trim() || i18n.t("pages:WebsitesPage.s_1");
    setCreating(true);
    try {
      // 第三十三轮：模板在新建时一次定死（四选一，无原生），写入单源
      // scene.metadata.codegenFramework；预览/发布直接消费，不再重选。
      // 英文标识（用户自定义）写入 metadata.projectSlug：codegen 脚手架的
      // 包名/目录名优先取它，与中文显示名、代码模板名彻底解耦。
      const slug = createSlug.trim();
      const scene = await createScene({
        name,
        description: createDesc.trim(),
        metadata: {
          codegenFramework: createFramework,
          ...(slug ? { projectSlug: slug } : {}),
        },
        // 只有显式选了 static/dynamic 才落 apiConfig；auto 缺省不落键（createDefaultScene 已给 auto）
        ...(createSiteMode !== 'auto'
          ? { apiConfig: { ...createDefaultApiConfig(), siteMode: createSiteMode } }
          : {}),
      });
      setCreateOpen(false);
      setCreateName('');
      setCreateSlug('');
      setCreateDesc('');
      setCreateSiteMode('auto');
      setActiveScene(scene.id);
      navigate('/editor');
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_22`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setCreating(false);
    }
  }, [createName, createSlug, createDesc, createFramework, createSiteMode, createScene, setActiveScene, navigate, showSnack]);

  const handleEdit = useCallback((scene: SceneDSL) => {
    setEditDialog({ open: true, scene });
  }, []);

  const handleOpenEditor = useCallback((scene: SceneDSL) => {
    void openAiEditorWindow({ sceneId: scene.id, sceneName: scene.name });
  }, []);

  const handlePreviewWithFramework = useCallback(async (framework: CodegenFramework) => {
    const picked = pendingPreviewScene;
    if (!picked) return;
    setFrameworkDialogOpen(false);
    // 第三十二轮：接管项目的框架 ≠ 所选生成框架 → 建议性提醒（取消=回到选框架，零写入）
    if (!(await fwGuard.ensureProceed(picked.metadata?.boundSiteId as string | undefined, framework))) return;
    setPreviewing(true);
    try {
      // Persist the template choice into the scene (single source of truth),
      // flush any unsaved editor state and rebuild from a fresh scene object.
      // The captured card scene can be seconds old; codegen must not read it.
      const scene = (await applySceneFramework(picked.id, framework)) ?? picked;
      const { previewUrl } = await codegenPreview(scene, { framework });
      const firstView = scene.views?.[0];
      const canvasW = firstView?.canvasConfig?.width ?? scene.canvasConfig?.width ?? 1920;
      const canvasH = firstView?.canvasConfig?.height ?? scene.canvasConfig?.height ?? 1080;
      await openPreviewWindow({
        url: previewUrl,
        sceneId: scene.id,
        sceneName: scene.name,
        width: canvasW,
        height: canvasH,
      });
      showSnack(i18n.t("pages:WebsitesPage.s_2"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showSnack(i18n.t(`pages:WebsitesPage.t_23`, { p0: msg }), 'error');
    } finally {
      setPreviewing(false);
      setPendingPreviewScene(null);
    }
  }, [showSnack, pendingPreviewScene, fwGuard.ensureProceed]);

  const handlePreview = useCallback((scene: SceneDSL) => {
    // 第三十三轮：模板在新建时已锁定 —— 已绑定模板直接生成，不再弹选择框；
    // 仅存量老场景（metadata 无 codegenFramework）首次使用时弹一次，选定后持久化锁定。
    const bound = readSceneFramework(scene);
    if (bound) {
      setPendingPreviewScene(scene);
      void handlePreviewWithFramework(bound);
      return;
    }
    setPendingPreviewScene(scene);
    setFrameworkDialogOpen(true);
  }, [handlePreviewWithFramework]);

  const handlePublishWithFramework = useCallback(async (framework: CodegenFramework) => {
    const picked = pendingPublishScene;
    if (!picked) return;
    setFrameworkDialogOpen(false);
    // 第三十二轮：接管项目框架 ≠ 所选发布框架 → 建议性提醒（取消=零改动）
    if (!(await fwGuard.ensureProceed(picked.metadata?.boundSiteId as string | undefined, framework))) {
      setPendingPublishScene(null);
      return;
    }
    setPublishing(true);
    try {
      // Same freshness contract as preview: persist template + flush + reload.
      const scene = (await applySceneFramework(picked.id, framework)) ?? picked;
      // 1. 通过 codegen 引擎生成完整工程到绑定的 {localWorkDir}/{英文工程名}/ 目录
      //    （2026-11-23：目录名=工程名，不再按模板名分类；framework 只是技术栈）
      //    guard：输出目录里有非本工具生成的同名文件时弹 diff 确认（刀 2d），
      //    批准 → 原件备份 .orig 后覆盖；取消 → 整段作废，项目未被改动。
      await publishConflict.guard((confirmed) =>
        codegenPublish(scene, { framework, overwriteConfirmed: confirmed }),
      );
      // 2. 更新场景状态为已发布
      await publishScene(scene.id);
      // 提示真实产物目录名（工程名），不显示模板名——否则用户以为发布到了 react/
      showSnack(i18n.t(`pages:WebsitesPage.t_24`, { p0: resolveProjectDirName(scene) }));
    } catch (err) {
      if (isPublishCancelledError(err)) {
        showSnack(i18n.t("pages:WebsitesPage.s_3"));
      } else {
        showSnack(i18n.t(`pages:WebsitesPage.t_25`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
      }
    } finally {
      setPublishing(false);
      setPendingPublishScene(null);
    }
  }, [pendingPublishScene, publishScene, showSnack, publishConflict.guard, fwGuard.ensureProceed]);

  const handlePublish = useCallback((scene: SceneDSL) => {
    // 同预览口径：锁定模板直用；存量老场景（无 codegenFramework）首次发布弹一次选择。
    const bound = readSceneFramework(scene);
    if (bound) {
      setPendingPublishScene(scene);
      void handlePublishWithFramework(bound);
      return;
    }
    setPendingPublishScene(scene);
    setFrameworkDialogOpen(true);
  }, [handlePublishWithFramework]);

  const handleUnpublish = useCallback(async (scene: SceneDSL) => {
    try {
      await unpublishScene(scene.id);
      showSnack(i18n.t("pages:WebsitesPage.s_4"));
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_26`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [unpublishScene, showSnack]);

  const handleDelete = useCallback(async (scene: SceneDSL) => {
    try {
      await deleteScene(scene.id);
      showSnack(i18n.t("pages:WebsitesPage.s_5"));
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_27`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [deleteScene, showSnack]);

  const handleOpenBind = useCallback((scene: SceneDSL) => {
    setBindSiteId((scene.metadata.boundSiteId as string) || '');
    setBindDialog({ open: true, scene });
  }, []);

  const handleSetWorkDir = useCallback(async (scene: SceneDSL) => {
    try {
      const selected = await openDirectoryDialog({ directory: true, multiple: false });
      if (typeof selected === 'string' && selected) {
        // The bound directory is the persisted source of truth. If it already
        // holds a site, adopt it instead of projecting the current canvas over
        // it (which would silently destroy the directory's data).
        let disk: Awaited<ReturnType<typeof sceneApi.readWorkdirScene>> = null;
        try {
          disk = await sceneApi.readWorkdirScene(selected);
        } catch (err) {
          showSnack(i18n.t(`pages:WebsitesPage.t_28`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
          return;
        }
        if (disk) {
          if (disk.sceneId !== scene.id) {
            showSnack(i18n.t(`pages:WebsitesPage.t_29`, { p0: disk.sceneId }), 'error');
            return;
          }
          const stamp = new Date(disk.updatedAt * 1000).toLocaleString();
          const ok = await confirmWorkdirReplace(disk.scene.name, stamp);
          if (!ok) return;
          await sceneApi.adoptWorkdir(scene.id, selected);
          await useSceneStore.getState().loadScenes();
        } else {
          await setLocalWorkDir(scene.id, selected);
        }
        // 设置工作目录即顺带把 Agent API 契约落进该目录（best-effort）。
        // 重设目录会重新执行本函数 → 契约随之重生成，满足"重新设置即重生成"。
        // 参考项目（只读源）绝不能传这里 —— 契约只进可写的工作目录。
        let contractMsg = '';
        try {
          await writeAgentApiContract(selected);
          contractMsg = i18n.t("pages:WebsitesPage.s_6");
        } catch (ce) {
          contractMsg = i18n.t(`pages:WebsitesPage.t_30`, { p0: ce instanceof Error ? ce.message : String(ce) });
        }
        showSnack(
          disk
            ? i18n.t(`pages:WebsitesPage.t_31`, { p0: selected, p1: contractMsg })
            : i18n.t(`pages:WebsitesPage.t_32`, { p0: selected, p1: contractMsg }),
        );
      }
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_33`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [setLocalWorkDir, showSnack, confirmWorkdirReplace]);

  // 站点卡片上的目录绑定按钮（与「工作目录」平级）。
  // 目录事实优先级：场景自设工作目录 > 站点 local_workdir > 上次记忆 > 空。
  // 场景常常没有 boundSiteId（只设了 localWorkDir），旧实现只认站点目录会让
  // 输出目录恒为空，工作台只能靠记忆兜底 —— 这里改回以场景真源为准。
  const openStudioForScene = (sceneId: string) => {
    const scene = scenes.find((x) => x.id === sceneId);
    const siteId = typeof scene?.metadata?.boundSiteId === "string" ? (scene.metadata.boundSiteId as string) : "";
    const site = sites.find((x) => x.id === siteId);
    const sceneWorkDir = (scene?.metadata?.localWorkDir as string | undefined)?.trim();
    const remembered = recallSiteContext(siteId);
    void openReverseStudioWindow({
      siteId: siteId || undefined,
      sceneId: scene?.id,
      siteName: scene?.name,
      domain: site?.domain,
      projectRoot: remembered?.projectRoot || undefined,
      outputDir: sceneWorkDir || site?.local_workdir?.trim() || remembered?.outputDir || undefined,
    }).catch((err) => showSnack(i18n.t(`pages:WebsitesPage.t_34`, { p0: err instanceof Error ? err.message : String(err) }), "error"));
  };

  /// 解绑确认（M11 刀4）：清不清工作目录是破坏性差异，必须显式选择；
  /// adopted 场景缺省勾选（项目根还给你，继续当托管输出目录是事故源）。
  const handleOpenUnbind = useCallback((scene: SceneDSL) => {
    const siteId = scene.metadata?.boundSiteId as string | undefined;
    if (!siteId) {
      showSnack(i18n.t("pages:WebsitesPage.s_7"), 'error');
      return;
    }
    setUnbindClearDir(true);
    setUnbindDialog({ open: true, scene });
  }, [showSnack]);

  const handleConfirmUnbind = useCallback(async () => {
    const scene = unbindDialog.scene;
    const siteId = scene?.metadata?.boundSiteId as string | undefined;
    if (!scene || !siteId) {
      setUnbindDialog({ open: false, scene: null });
      return;
    }
    try {
      const binding = await unbindProject(siteId, unbindClearDir);
      setBindings((prev) => ({ ...prev, [siteId]: binding }));
      setUnbindDialog({ open: false, scene: null });
      // 场景侧继承值同步已由命令侧落库（scene metadata），refresh 后 store 见新事实
      showSnack(
        unbindClearDir
          ? i18n.t("pages:WebsitesPage.s_8")
          : i18n.t("pages:WebsitesPage.s_9"),
      );
      void refresh();
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_35`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [unbindDialog.scene, unbindClearDir, showSnack, refresh]);

  const handleConfirmBind = useCallback(async () => {
    if (!bindDialog.scene) return;
    try {
      await bindSite(bindDialog.scene.id, bindSiteId || null);
      showSnack(bindSiteId ? i18n.t("pages:WebsitesPage.s_10") : i18n.t("pages:WebsitesPage.s_11"));
      setBindDialog({ open: false, scene: null });
    } catch (err) {
      showSnack(i18n.t(`pages:WebsitesPage.t_36`, { p0: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [bindDialog.scene, bindSiteId, bindSite, showSnack]);

  // 部署入口统一收敛到「站点」页面：这里只保留发布/预览，不再提供部署操作。

  const getBoundSite = useCallback((scene: SceneDSL): SiteSummary | undefined => {
    const sid = scene.metadata.boundSiteId as string;
    return sid ? sites.find((s) => s.id === sid) : undefined;
  }, [sites]);

  const boundCount = useMemo(
    () => scenes.filter((s) => !!(s.metadata?.boundSiteId as string | undefined)).length,
    [scenes],
  );

  const filteredScenes = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();
    return sortedScenes.filter((scene) => {
      if (statusFilter === 'published' && scene.status !== 'published') return false;
      if (statusFilter === 'draft' && scene.status !== 'draft') return false;
      if (statusFilter === 'bound' && !(scene.metadata?.boundSiteId as string | undefined)) return false;
      if (!keyword) return true;
      const site = getBoundSite(scene);
      const haystack = [
        scene.name,
        scene.description,
        site?.name,
        site?.domain,
        (scene.metadata?.localWorkDir as string | undefined) || '',
        (scene.metadata?.projectSlug as string | undefined) || '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [sortedScenes, searchTerm, statusFilter, sites, getBoundSite]);

  const runSceneAction = useCallback((action: (scene: SceneDSL) => void) => {
    const scene = scenes.find((s) => s.id === menuAnchor.sceneId);
    setMenuAnchor({ el: null, sceneId: null });
    if (scene) action(scene);
  }, [scenes, menuAnchor.sceneId]);

  const renderSceneCard = (scene: SceneDSL, mode: 'grid' | 'list') => {
    const isPublished = scene.status === 'published';
    const boundSite = getBoundSite(scene);
    const isDeployed = !!boundSite && isPublished;
    const binding = boundSite ? bindings[boundSite.id] : undefined;
    const adopted = binding?.bindingMode === 'adopted';
    const workDir = ((scene.metadata.localWorkDir as string | undefined) || binding?.outputDir || '').trim();
    const updatedAt = new Date((scene.updatedAt || 0) * 1000).toLocaleDateString('zh-CN');

    const statusChip = (
      <Box
        component="span"
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          px: 1.1,
          py: 0.4,
          borderRadius: 10,
          fontSize: 11,
          fontWeight: 700,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          color: isPublished ? '#047857' : '#B45309',
          bgcolor: isPublished ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.16)',
          border: '1px solid',
          borderColor: isPublished ? 'rgba(16,185,129,0.30)' : 'rgba(245,158,11,0.32)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <Box
          component="span"
          sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: isPublished ? '#10B981' : '#F59E0B' }}
        />
        {isPublished ? i18n.t("pages:WebsitesPage.s_12") : i18n.t("pages:WebsitesPage.s_13")}
      </Box>
    );

    const metaRow = (icon: ReactNode, text: string) => (
      <Tooltip title={text} placement="top" enterDelay={300}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
          <Box sx={{ display: 'flex', color: 'text.disabled', flexShrink: 0 }}>{icon}</Box>
          <Typography
            variant="caption"
            sx={{ color: 'text.secondary', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {text}
          </Typography>
        </Box>
      </Tooltip>
    );

    const primaryLabel = isPublished ? i18n.t("pages:WebsitesPage.s_14") : i18n.t("pages:WebsitesPage.s_15");
    const primaryIcon = isPublished ? (
      <EyeIcon size={14} />
    ) : (
      <PublishIcon sx={{ fontSize: 15 }} />
    );
    const handlePrimary = () => {
      if (isPublished) void handlePreview(scene);
      else void handlePublish(scene);
    };

    const preview = (
      <Box
        sx={{
          position: 'relative',
          width: mode === 'list' ? 124 : '100%',
          height: mode === 'list' ? 124 : 148,
          flexShrink: 0,
          borderBottom: mode === 'grid' ? '1px solid' : undefined,
          borderRight: mode === 'list' ? '1px solid' : undefined,
          borderColor: 'divider',
          background: (theme) =>
            theme.palette.mode === 'dark'
              ? 'linear-gradient(135deg, rgba(99,102,241,0.20) 0%, rgba(14,165,233,0.07) 100%)'
              : 'linear-gradient(135deg, rgba(99,102,241,0.10) 0%, rgba(14,165,233,0.04) 100%)',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.12) 1px, transparent 1px)',
            backgroundSize: '16px 16px',
            opacity: 0.35,
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            left: mode === 'list' ? 10 : 14,
            right: mode === 'list' ? 10 : 14,
            top: mode === 'list' ? 14 : 16,
            bottom: mode === 'list' ? 10 : 14,
            borderRadius: 1.75,
            bgcolor: 'background.paper',
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: '0 10px 24px rgba(15,23,42,0.10)',
            p: 1.1,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.8,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
            {['#F87171', '#FBBF24', '#34D399'].map((c) => (
              <Box key={c} sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: c }} />
            ))}
            <Box sx={{ ml: 'auto', width: 28, height: 4, bgcolor: 'divider', borderRadius: 2 }} />
          </Box>
          <Box sx={{ display: 'flex', gap: 0.8, flex: 1, minHeight: 0 }}>
            <Box
              sx={{
                flex: 1,
                bgcolor: alpha(SAAS_ACCENT, 0.07),
                borderRadius: 1,
                p: 0.8,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.5,
              }}
            >
              <Box sx={{ width: '72%', height: 5, bgcolor: alpha(SAAS_ACCENT, 0.35), borderRadius: 2 }} />
              <Box sx={{ width: '48%', height: 4, bgcolor: 'divider', borderRadius: 2 }} />
              <Box sx={{ width: '60%', height: 4, bgcolor: 'divider', borderRadius: 2 }} />
            </Box>
            <Box sx={{ width: 26, bgcolor: 'action.hover', borderRadius: 1 }} />
          </Box>
        </Box>
        {mode === 'grid' && <Box sx={{ position: 'absolute', left: 10, top: 10 }}>{statusChip}</Box>}
      </Box>
    );

    return (
      <Card
        key={scene.id}
        elevation={0}
        sx={{
          display: 'flex',
          flexDirection: mode === 'list' ? 'row' : 'column',
          borderRadius: 2.5,
          border: '1px solid',
          borderColor: 'divider',
          overflow: 'hidden',
          backgroundColor: 'background.paper',
          boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
          transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
          '&:hover': {
            transform: 'translateY(-2px)',
            borderColor: alpha(SAAS_ACCENT, 0.35),
            boxShadow: '0 14px 32px rgba(15,23,42,0.10)',
          },
        }}
      >
        {preview}
        <Box sx={{ p: 2, flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.35, mb: 0.4 }} noWrap>
                {scene.name}
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  fontSize: 12,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  minHeight: 32,
                }}
              >
                {scene.description || i18n.t("pages:WebsitesPage.s_16")}
              </Typography>
            </Box>
            {mode === 'list' && statusChip}
          </Box>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
            {(() => {
              // 站点性质徽章（自动识别）：显式声明直接采纳；auto 扫全站内容推断 —— 与编辑器
              // 顶栏徽章、Agent api_get 同一推断函数，三处口径一致
              const declared = scene.apiConfig?.siteMode ?? 'auto';
              const explicit = declared === 'static' || declared === 'dynamic';
              const effective = explicit ? declared : inferSiteMode(scene);
              const isStatic = effective === 'static';
              return (
                <Tooltip title={explicit ? i18n.t("pages:WebsitesPage.s_17") : i18n.t("pages:WebsitesPage.s_18")}>
                  <Box
                    component="span"
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.4,
                      px: 0.9,
                      py: 0.25,
                      borderRadius: 1.5,
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: isStatic ? '#B45309' : SAAS_ACCENT,
                      bgcolor: isStatic ? 'rgba(245,158,11,0.12)' : alpha(SAAS_ACCENT, 0.1),
                    }}
                  >
                    <BrowserIcon size={12} />
                    {isStatic ? i18n.t("pages:WebsitesPage.s_19") : i18n.t("pages:WebsitesPage.s_20")}
                    {!explicit && i18n.t("pages:WebsitesPage.s_21")}
                  </Box>
                </Tooltip>
              );
            })()}
            {binding && (
              <Tooltip
                title={
                  adopted
                    ? i18n.t("pages:WebsitesPage.s_22")
                    : i18n.t("pages:WebsitesPage.s_23")
                }
              >
                <Box
                  component="span"
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.4,
                    px: 0.9,
                    py: 0.25,
                    borderRadius: 1.5,
                    fontSize: 10.5,
                    fontWeight: 600,
                    color: adopted ? '#B45309' : 'text.secondary',
                    bgcolor: adopted ? 'rgba(245,158,11,0.12)' : 'action.hover',
                  }}
                >
                  {adopted ? <HardDrivesIcon size={12} /> : <FolderOpenIcon size={12} />}
                  {adopted ? `接管${binding.detectedFramework ? ` · ${binding.detectedFramework}` : ''}` : i18n.t("pages:WebsitesPage.s_24")}
                </Box>
              </Tooltip>
            )}
            {isDeployed && (
              <Box
                component="span"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  px: 0.9,
                  py: 0.25,
                  borderRadius: 1.5,
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: SAAS_ACCENT,
                  bgcolor: alpha(SAAS_ACCENT, 0.1),
                }}
              >
                {i18n.t(`pages:WebsitesPage.s_50`)}
              </Box>
            )}
          </Box>

          <Stack spacing={0.75} sx={{ mt: 1.25 }}>
            {boundSite && metaRow(<GlobeHemisphereWestIcon size={14} />, boundSite.domain || boundSite.name)}
            {workDir && metaRow(<FolderOpenIcon size={14} />, workDir)}
            {metaRow(<CalendarBlankIcon size={14} />, i18n.t(`pages:WebsitesPage.t_37`, { p0: updatedAt }))}
          </Stack>

          <Box
            sx={{
              mt: 'auto',
              pt: 1.5,
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              borderTop: '1px solid',
              borderColor: 'divider',
              flexWrap: 'wrap',
            }}
          >
            {/* 编辑网站 — 进入可视化编辑器（最高频，显式摆出来） */}
            <Button
              size="small"
              variant="outlined"
              startIcon={<BrowserIcon size={14} />}
              onClick={() => {
                setActiveScene(scene.id);
                navigate('/editor');
              }}
              sx={{
                borderRadius: 1.75,
                textTransform: 'none',
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              {i18n.t(`pages:WebsitesPage.s_51`)}
            </Button>

            {/* AI 编辑 — 打开 AI 对话编辑窗口 */}
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              startIcon={<SparkleIcon size={14} />}
              disabled={!scene.metadata.boundSiteId}
              onClick={() => handleOpenEditor(scene)}
              sx={{
                borderRadius: 1.75,
                textTransform: 'none',
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              {i18n.t(`pages:WebsitesPage.t_3`)}
            </Button>

            {/* 全局 API 配置 — 场景级 baseUrl / auth / headers / timeout */}
            <Button
              size="small"
              variant="outlined"
              startIcon={<SettingsIcon fontSize="inherit" sx={{ fontSize: 14 }} />}
              onClick={() => setApiConfigDialog({ open: true, scene })}
              sx={{
                borderRadius: 1.75,
                textTransform: 'none',
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              {i18n.t(`pages:WebsitesPage.t_4`)}
            </Button>

            {/* 动态主按钮：发布 / 预览（部署统一走「站点」页面） */}
            <Button
              size="small"
              variant="outlined"
              startIcon={primaryIcon}
              disabled={previewing || publishing}
              onClick={handlePrimary}
              sx={{
                borderRadius: 1.75,
                textTransform: 'none',
                fontWeight: 700,
                fontSize: 12,
              }}
            >
              {primaryLabel}
            </Button>

            {/* 更多操作 — 只留低频 */}
            <Tooltip title={i18n.t("pages:WebsitesPage.s_52")}>
              <IconButton
                size="small"
                onClick={(e) => setMenuAnchor({ el: e.currentTarget, sceneId: scene.id })}
                sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.75 }}
              >
                <DotsThreeIcon size={16} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      </Card>
    );
  };

  return (
    <Box
      sx={{
        p: { xs: 2, md: 3 },
        height: '100%',
        overflow: 'auto',
        background: (theme) =>
          theme.palette.mode === 'dark'
            ? 'linear-gradient(180deg, rgba(99,102,241,0.10) 0px, transparent 260px)'
            : 'linear-gradient(180deg, rgba(99,102,241,0.055) 0px, transparent 260px)',
      }}
    >
      {/* 页面 Hero：品牌标识 + 主操作 */}
      <Box
        sx={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 3,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          p: { xs: 2, md: 2.5 },
          mb: 2.5,
          boxShadow: '0 8px 28px rgba(15,23,42,0.05)',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            right: -70,
            top: -90,
            width: 240,
            height: 240,
            borderRadius: '50%',
            background: (theme) =>
              theme.palette.mode === 'dark'
                ? 'radial-gradient(circle, rgba(99,102,241,0.22), transparent 68%)'
                : 'radial-gradient(circle, rgba(99,102,241,0.12), transparent 68%)',
            pointerEvents: 'none',
          }}
        />
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
          <Box
            sx={{
              width: 46,
              height: 46,
              borderRadius: 2,
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
              background: `linear-gradient(135deg, ${SAAS_ACCENT} 0%, #818CF8 100%)`,
              boxShadow: '0 10px 24px rgba(99,102,241,0.28)',
              flexShrink: 0,
            }}
          >
            <BrowserIcon size={26} weight="fill" />
          </Box>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography
              sx={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: '0.14em',
                color: SAAS_ACCENT,
                textTransform: 'uppercase',
                mb: 0.3,
              }}
            >
              Site Workspace
            </Typography>
            <Typography sx={{ fontSize: { xs: 22, md: 26 }, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              {i18n.t(`pages:WebsitesPage.t_5`)}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 13, mt: 0.5 }}>
              {i18n.t(`pages:WebsitesPage.t_6`)}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Tooltip title={i18n.t("pages:WebsitesPage.s_18")}>
              <IconButton
                size="small"
                onClick={() => void refresh()}
                sx={{ width: 38, height: 38, border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}
              >
                <ArrowClockwiseIcon size={18} />
              </IconButton>
            </Tooltip>
            <Button
              variant="contained"
              startIcon={<PlusIcon size={16} weight="bold" />}
              onClick={() => setCreateOpen(true)}
              sx={{
                borderRadius: 2,
                textTransform: 'none',
                fontWeight: 700,
                px: 2,
                background: `linear-gradient(135deg, ${SAAS_ACCENT} 0%, #818CF8 100%)`,
                boxShadow: '0 8px 20px rgba(99,102,241,0.25)',
              }}
            >
              {i18n.t(`pages:WebsitesPage.t_7`)}
            </Button>
          </Box>
        </Box>
      </Box>

      {/* 概览指标卡 */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
          gap: 1.5,
          mb: 2.5,
        }}
      >
        {[
          { label: i18n.t("pages:WebsitesPage.label_25"), value: scenes.length, icon: <StackIcon size={19} />, color: SAAS_ACCENT },
          { label: i18n.t("pages:WebsitesPage.label_26"), value: publishedCount, icon: <CheckCircleIcon size={19} />, color: '#10B981' },
          { label: i18n.t("pages:WebsitesPage.label_27"), value: draftCount, icon: <CalendarBlankIcon size={19} />, color: '#F59E0B' },
          { label: i18n.t("pages:WebsitesPage.label_28"), value: boundCount, icon: <LinkSimpleIcon size={19} />, color: '#3B82F6' },
        ].map((stat) => (
          <Paper
            key={stat.label}
            elevation={0}
            sx={{
              p: 2,
              borderRadius: 2.5,
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              transition: 'border-color 0.18s ease, transform 0.18s ease',
              '&:hover': { transform: 'translateY(-2px)', borderColor: alpha(stat.color, 0.35) },
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box
                sx={{
                  width: 38,
                  height: 38,
                  borderRadius: 2,
                  display: 'grid',
                  placeItems: 'center',
                  color: stat.color,
                  bgcolor: alpha(stat.color, 0.11),
                  flexShrink: 0,
                }}
              >
                {stat.icon}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11, fontWeight: 600 }}>
                  {stat.label}
                </Typography>
                <Typography sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em' }}>
                  {stat.value}
                </Typography>
              </Box>
            </Box>
          </Paper>
        ))}
      </Box>

      {/* 工具栏：搜索 / 状态筛选 / 视图切换 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
        <TextField
          size="small"
          placeholder={i18n.t("pages:WebsitesPage.s_53")}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <MagnifyingGlassIcon size={16} color="#94A3B8" />
                </InputAdornment>
              ),
            },
          }}
          sx={{
            width: { xs: '100%', sm: 280 },
            '& .MuiOutlinedInput-root': { borderRadius: 2, bgcolor: 'background.paper' },
          }}
        />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
          {([
            { id: 'all', label: i18n.t("pages:WebsitesPage.label_29"), count: scenes.length },
            { id: 'published', label: i18n.t("pages:WebsitesPage.label_30"), count: publishedCount },
            { id: 'draft', label: i18n.t("pages:WebsitesPage.label_31"), count: draftCount },
            { id: 'bound', label: i18n.t("pages:WebsitesPage.label_32"), count: boundCount },
          ] as const).map((filter) => {
            const active = statusFilter === filter.id;
            return (
              <Button
                key={filter.id}
                size="small"
                onClick={() => setStatusFilter(filter.id)}
                sx={{
                  borderRadius: 2,
                  textTransform: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  px: 1.25,
                  color: active ? '#fff' : 'text.secondary',
                  bgcolor: active ? SAAS_ACCENT : 'transparent',
                  border: '1px solid',
                  borderColor: active ? SAAS_ACCENT : 'divider',
                  '&:hover': {
                    bgcolor: active ? SAAS_ACCENT : alpha(SAAS_ACCENT, 0.08),
                    borderColor: alpha(SAAS_ACCENT, 0.4),
                  },
                }}
              >
                {filter.label}
                <Box component="span" sx={{ ml: 0.6, opacity: 0.75, fontSize: 11 }}>
                  {filter.count}
                </Box>
              </Button>
            );
          })}
        </Box>
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11.5 }}>
          {i18n.t(`pages:WebsitesPage.t_38`, { p0: filteredScenes.length, p1: scenes.length })}
        </Typography>
        <ToggleButtonGroup
          value={viewMode}
          exclusive
          size="small"
          onChange={(_, value: 'grid' | 'list' | null) => value && setViewMode(value)}
          sx={{
            '& .MuiToggleButton-root': {
              width: 32,
              height: 32,
              border: '1px solid',
              borderColor: 'divider',
              color: 'text.secondary',
              '&.Mui-selected': { color: SAAS_ACCENT, bgcolor: alpha(SAAS_ACCENT, 0.1) },
            },
          }}
        >
          <ToggleButton value="grid" aria-label={i18n.t("pages:WebsitesPage.s_54")}>
            <SquaresFourIcon size={16} />
          </ToggleButton>
          <ToggleButton value="list" aria-label={i18n.t("pages:WebsitesPage.s_55")}>
            <ListIcon size={16} />
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {/* 加载态 */}
      {isLoading && scenes.length === 0 && (
        <Paper
          elevation={0}
          sx={{
            py: 8,
            borderRadius: 3,
            border: '1px solid',
            borderColor: 'divider',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <CircularProgress size={30} />
          <Typography variant="body2" color="text.secondary">
            {i18n.t(`pages:WebsitesPage.t_8`)}
          </Typography>
        </Paper>
      )}

      {/* 首次使用的 onboarding 空状态 */}
      {!isLoading && scenes.length === 0 && (
        <Paper
          elevation={0}
          sx={{
            borderRadius: 3,
            border: '1px dashed',
            borderColor: 'divider',
            bgcolor: 'background.paper',
            py: { xs: 5, md: 7 },
            px: 2,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          <Box
            sx={{
              width: 72,
              height: 72,
              borderRadius: 3,
              display: 'grid',
              placeItems: 'center',
              color: SAAS_ACCENT,
              bgcolor: alpha(SAAS_ACCENT, 0.1),
              mb: 2,
            }}
          >
            <BrowserIcon size={40} weight="light" />
          </Box>
          <Typography sx={{ fontSize: 19, fontWeight: 800, mb: 0.75 }}>{i18n.t("pages:WebsitesPage.s_56")}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 460, lineHeight: 1.7 }}>
            {i18n.t(`pages:WebsitesPage.t_9`)}
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
              gap: 1.5,
              mt: 3,
              maxWidth: 720,
              width: '100%',
            }}
          >
            {[
              { step: '01', title: i18n.t("pages:WebsitesPage.title_33"), desc: i18n.t("pages:WebsitesPage.desc_34") },
              { step: '02', title: i18n.t("pages:WebsitesPage.title_35"), desc: i18n.t("pages:WebsitesPage.desc_36") },
              { step: '03', title: i18n.t("pages:WebsitesPage.title_37"), desc: i18n.t("pages:WebsitesPage.desc_38") },
            ].map((item) => (
              <Box
                key={item.step}
                sx={{
                  textAlign: 'left',
                  p: 1.75,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: 'background.default',
                }}
              >
                <Typography sx={{ fontSize: 11, fontWeight: 800, color: SAAS_ACCENT, mb: 0.5 }}>{item.step}</Typography>
                <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.35 }}>{item.title}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.6 }}>
                  {item.desc}
                </Typography>
              </Box>
            ))}
          </Box>
          <Button
            variant="contained"
            startIcon={<PlusIcon size={16} weight="bold" />}
            onClick={() => setCreateOpen(true)}
            sx={{ mt: 3, borderRadius: 2, textTransform: 'none', fontWeight: 700 }}
          >
            {i18n.t(`pages:WebsitesPage.t_10`)}
          </Button>
        </Paper>
      )}

      {/* 筛选后无结果 */}
      {!isLoading && scenes.length > 0 && filteredScenes.length === 0 && (
        <Paper
          elevation={0}
          sx={{
            py: 7,
            borderRadius: 3,
            border: '1px dashed',
            borderColor: 'divider',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.25,
          }}
        >
          <MagnifyingGlassIcon size={40} weight="light" color="#94A3B8" />
          <Typography sx={{ fontWeight: 700 }}>{i18n.t("pages:WebsitesPage.s_57")}</Typography>
          <Typography variant="body2" color="text.secondary">
            {i18n.t(`pages:WebsitesPage.t_11`)}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setSearchTerm('');
              setStatusFilter('all');
            }}
            sx={{ borderRadius: 2, textTransform: 'none' }}
          >
            {i18n.t(`pages:WebsitesPage.t_12`)}
          </Button>
        </Paper>
      )}

      {/* 网站卡片：网格 / 列表 */}
      {filteredScenes.length > 0 && viewMode === 'grid' && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(2, minmax(0, 1fr))',
              xl: 'repeat(3, minmax(0, 1fr))',
            },
            gap: 2,
          }}
        >
          {filteredScenes.map((scene) => renderSceneCard(scene, 'grid'))}
        </Box>
      )}
      {filteredScenes.length > 0 && viewMode === 'list' && (
        <Stack spacing={1.5}>{filteredScenes.map((scene) => renderSceneCard(scene, 'list'))}</Stack>
      )}

      {/* 卡片「更多操作」统一菜单：所有低频但必要的操作收拢于此 */}
      <Menu
        open={!!menuAnchor.el}
        anchorEl={menuAnchor.el}
        onClose={() => setMenuAnchor({ el: null, sceneId: null })}
        slotProps={{
          paper: {
            sx: {
              minWidth: 224,
              borderRadius: 2.5,
              mt: 0.5,
              py: 0.75,
              boxShadow: '0 12px 36px rgba(15,23,42,0.16)',
              '& .MuiList-root': { py: 0 },
              // 菜单项统一呼吸感：间距/字号/图标对齐一次覆盖，免逐项手写
              '& .MuiMenuItem-root': {
                minHeight: 38,
                py: 0.9,
                gap: 1,
                fontSize: 13.5,
                borderRadius: 1.5,
                mx: 0.75,
                '& .MuiListItemIcon-root': { minWidth: 32 },
                '& .MuiListItemText-primary': { fontSize: 13.5 },
              },
              // 危险项（删除）：悬浮强化红色反馈，与其他操作明确区隔
              '& .MuiMenuItem-root.danger': {
                mt: 0.5,
                '&:hover': { bgcolor: 'rgba(239,68,68,0.08)' },
              },
            },
          },
        }}
      >
        {(() => {
          const scene = scenes.find((s) => s.id === menuAnchor.sceneId);
          const published = scene?.status === 'published';
          const site = scene ? getBoundSite(scene) : undefined;
          const binding = site ? bindings[site.id] : undefined;
          const adopted = binding?.bindingMode === 'adopted';
          return (
            <>
              {/* 卡片上已有的按钮（AI 编辑 / 预览 / 发布）不再重复进菜单 */}
              <MenuItem onClick={() => runSceneAction(handleEdit)}>
                <ListItemIcon><PencilSimpleIcon size={16} /></ListItemIcon>
                <ListItemText primary={i18n.t("pages:WebsitesPage.s_58")} />
              </MenuItem>
              <MenuItem disabled={!published} onClick={() => runSceneAction(handleOpenBind)}>
                <ListItemIcon><LinkIcon size={16} /></ListItemIcon>
                <ListItemText primary={site ? i18n.t("pages:WebsitesPage.s_39") : i18n.t("pages:WebsitesPage.s_40")} />
              </MenuItem>
              {/* 站点运维：与「绑定站点」同族 —— 绑定的 CMS 站点即云端真源（domain / connection_id /
                  deploy_config_json.remote_path），运维中心据此开环境检测 / 部署 / 脚本 / 终端。
                  未关联服务器连接时给出指路，不静默打开空窗。 */}
              {site && (
                <MenuItem
                  onClick={() => runSceneAction((s) => {
                    const st = getBoundSite(s);
                    if (!st) return;
                    if (!st.connection_id) {
                      showSnack(i18n.t("pages:WebsitesPage.s_41"), 'error');
                      return;
                    }
                    void openSiteOpsWindow({
                      siteId: st.id,
                      siteName: st.name,
                      connectionId: st.connection_id,
                      tab: 'env',
                    });
                  })}
                >
                  <ListItemIcon><WrenchIcon size={16} /></ListItemIcon>
                  <ListItemText primary={i18n.t("pages:WebsitesPage.s_25")} />
                </MenuItem>
              )}
              {published && (
                <MenuItem onClick={() => runSceneAction((s) => { void handleUnpublish(s); })}>
                  <ListItemIcon><UnpublishIcon size={16} /></ListItemIcon>
                  <ListItemText primary={i18n.t("pages:WebsitesPage.s_26")} />
                </MenuItem>
              )}
              <Divider sx={{ my: 0.75, mx: 1 }} />
              <MenuItem onClick={() => runSceneAction((s) => { void handleSetWorkDir(s); })}>
                <ListItemIcon><FolderOpenIcon size={16} /></ListItemIcon>
                <ListItemText primary={i18n.t("pages:WebsitesPage.s_27")} />
              </MenuItem>
              {adopted && (
                <MenuItem onClick={() => runSceneAction(handleOpenUnbind)}>
                  <ListItemIcon><LinkBreakIcon size={16} color="#F59E0B" /></ListItemIcon>
                  <ListItemText primary={i18n.t("pages:WebsitesPage.s_28")} />
                </MenuItem>
              )}
              <MenuItem onClick={() => runSceneAction((s) => openStudioForScene(s.id))}>
                <ListItemIcon><BrainIcon size={16} color="#A855F7" /></ListItemIcon>
                <ListItemText primary={i18n.t("pages:WebsitesPage.s_29")} />
              </MenuItem>
              <Divider sx={{ my: 0.75, mx: 1 }} />
              <MenuItem
                className="danger"
                sx={{ color: 'error.main' }}
                onClick={() => runSceneAction((s) => setDeleteDialog({ open: true, scene: s }))}
              >
                <ListItemIcon><TrashIcon size={16} color="#EF4444" /></ListItemIcon>
                <ListItemText primary={i18n.t("pages:WebsitesPage.s_30")} />
              </MenuItem>
            </>
          );
        })()}
      </Menu>

      {/* 编辑网站信息对话框 */}
      <EditWebsiteInfoDialog
        open={editDialog.open}
        scene={editDialog.scene}
        onClose={() => setEditDialog({ open: false, scene: null })}
        onSaved={() => showSnack(i18n.t("pages:WebsitesPage.s_42"))}
      />

      {/* 全局 API 配置对话框 */}
      <SceneGlobalConfigDialog
        open={apiConfigDialog.open}
        apiConfig={apiConfigDialog.scene?.apiConfig}
        onChange={(config) => {
          const sceneId = apiConfigDialog.scene?.id;
          if (sceneId) {
            void updateScene(sceneId, { apiConfig: config });
            showSnack(i18n.t("pages:WebsitesPage.s_43"));
          }
        }}
        onClose={() => setApiConfigDialog({ open: false, scene: null })}
      />

      {/* 新建网站对话框 */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{i18n.t("pages:WebsitesPage.s_31")}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: '20px !important' }}>
          <FloatingLabelField
            label={i18n.t("pages:WebsitesPage.s_32")}
            value={createName}
            onChange={setCreateName}
            placeholder={i18n.t("pages:WebsitesPage.s_33")}
            autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter' && !creating) void handleCreate(); }}
          />
          <FloatingLabelField
            label={i18n.t("pages:WebsitesPage.s_34")}
            value={createSlug}
            onChange={setCreateSlug}
            placeholder={i18n.t("pages:WebsitesPage.s_35")}
            onKeyDown={(e) => { if (e.key === 'Enter' && !creating) void handleCreate(); }}
          />
          <FloatingLabelField
            label={i18n.t("pages:WebsitesPage.s_36")}
            value={createDesc}
            onChange={setCreateDesc}
            placeholder={i18n.t("pages:WebsitesPage.s_37")}
            multiline
            rows={2}
          />
          {/* 站点性质：创建时声明，决定 API 全局配置怎么填、事件能不能取数 */}
          <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
              {i18n.t(`pages:WebsitesPage.t_13`)}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1 }}>
              {([
                { id: 'auto', label: i18n.t("pages:WebsitesPage.label_44"), hint: i18n.t("pages:WebsitesPage.hint_45") },
                { id: 'static', label: i18n.t("pages:WebsitesPage.label_46"), hint: i18n.t("pages:WebsitesPage.hint_47") },
                { id: 'dynamic', label: i18n.t("pages:WebsitesPage.label_48"), hint: i18n.t("pages:WebsitesPage.hint_49") },
              ] as const).map((opt) => {
                const selected = createSiteMode === opt.id;
                return (
                  <Box
                    key={opt.id}
                    onClick={() => setCreateSiteMode(opt.id)}
                    sx={{
                      cursor: 'pointer',
                      px: 1.5,
                      py: 1,
                      borderRadius: 1.5,
                      border: '1.5px solid',
                      borderColor: selected ? 'primary.main' : 'divider',
                      backgroundColor: selected ? 'action.selected' : 'transparent',
                      transition: 'all 0.15s ease',
                      '&:hover': { borderColor: 'primary.main' },
                    }}
                  >
                    <Typography sx={{ fontSize: 12.5, fontWeight: selected ? 700 : 500, lineHeight: 1.2 }}>{opt.label}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 9.5, lineHeight: 1.4, display: 'block', mt: 0.5 }}>
                      {opt.hint}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          </Box>
          {/* 第三十三轮：模板新建时一次定死（四选一，无原生），创建后不再变更 */}
          <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
              {i18n.t(`pages:WebsitesPage.t_14`)}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
              {FRAMEWORK_CARD_OPTIONS.map((fw) => {
                const selected = createFramework === fw.id;
                return (
                  <Box
                    key={fw.id}
                    onClick={() => setCreateFramework(fw.id)}
                    sx={{
                      cursor: 'pointer',
                      px: 1.5,
                      py: 1,
                      borderRadius: 1.5,
                      border: '1.5px solid',
                      borderColor: selected ? fw.color : 'divider',
                      backgroundColor: selected ? `${fw.color}14` : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      transition: 'all 0.15s ease',
                      '&:hover': { borderColor: fw.color },
                    }}
                  >
                    <Box
                      sx={{
                        width: 26,
                        height: 26,
                        borderRadius: '50%',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: fw.color,
                        color: '#fff',
                        fontSize: 13,
                        fontWeight: 800,
                        fontFamily: 'monospace',
                      }}
                    >
                      {fw.logo}
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>{fw.name}</Typography>
                      <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 10 }}>
                        v{fw.version}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)} size="small">{i18n.t("pages:WebsitesPage.s_38")}</Button>
          <Button
            onClick={() => void handleCreate()}
            variant="contained"
            size="small"
            disabled={creating}
            startIcon={creating ? <CircularProgress size={14} color="inherit" /> : null}
          >
            {i18n.t(`pages:WebsitesPage.t_15`)}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 绑定站点对话框 */}
      <Dialog open={bindDialog.open} onClose={() => setBindDialog({ open: false, scene: null })} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{i18n.t("pages:WebsitesPage.s_59")}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '16px !important' }}>
          {(() => {
            // 只显示已部署过的站点（有 last_deployed_at）
            const deployedSites = sites.filter(
              (s) => s.status === 'active' && s.last_deployed_at !== null,
            );
            const hasActiveButUndeployed = sites.some(
              (s) => s.status === 'active' && s.last_deployed_at === null,
            );
            if (deployedSites.length === 0) {
              return (
                <Alert severity="info">
                  {i18n.t("pages:WebsitesPage.undeployedEmpty")}
                  {hasActiveButUndeployed && (
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>
                      {i18n.t("pages:WebsitesPage.undeployedCount", { p0: sites.filter((s) => s.status === 'active' && !s.last_deployed_at).length })}
                    </Typography>
                  )}
                </Alert>
              );
            }
            return (
              <>
                <TextField
                  select
                  autoFocus
                  label={i18n.t("pages:WebsitesPage.s_60")}
                  value={bindSiteId}
                  onChange={(e) => setBindSiteId(e.target.value)}
                  size="small"
                  fullWidth
                  sx={{ mt: 0.5 }}
                >
                  <MenuItem value="">{i18n.t("pages:WebsitesPage.s_61")}</MenuItem>
                  {deployedSites.map((site) => (
                    <MenuItem key={site.id} value={site.id}>
                      {site.name}{site.domain ? ` (${site.domain})` : ''}
                    </MenuItem>
                  ))}
                </TextField>
                {hasActiveButUndeployed && (
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {i18n.t("pages:WebsitesPage.onlyDeployedHint", { p0: sites.filter((s) => s.status === 'active' && !s.last_deployed_at).length })}
                  </Typography>
                )}
              </>
            );
          })()}
          {bindDialog.scene && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {i18n.t(`pages:WebsitesPage.t_39`, { p0: bindDialog.scene.name })}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBindDialog({ open: false, scene: null })} size="small">{i18n.t("pages:WebsitesPage.s_62")}</Button>
          <Button onClick={() => void handleConfirmBind()} variant="contained" size="small">{i18n.t("pages:WebsitesPage.s_63")}</Button>
        </DialogActions>
      </Dialog>

      {/* 刀 89：folderMenu 弹层退役 —— 工作目录一点即设，接管解绑独立成键，不再有菜单导航层 */}

      {/* 解除项目绑定确认（M11 刀4）：清/留工作目录是破坏性差异，显式选择后再落库 */}
      <Dialog open={unbindDialog.open} onClose={() => setUnbindDialog({ open: false, scene: null })} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{i18n.t("pages:WebsitesPage.s_44")}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '12px !important' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            站点将回到托管模式。<Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>{i18n.t("pages:WebsitesPage.s_45")}</Box>
            {i18n.t(`pages:WebsitesPage.t_16`)}
          </Typography>
          {unbindDialog.scene && (() => {
            const siteId = unbindDialog.scene?.metadata?.boundSiteId as string | undefined;
            const dir = (unbindDialog.scene?.metadata?.localWorkDir as string)
              || (siteId ? bindings[siteId]?.outputDir : '')
              || '';
            return dir ? (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {i18n.t("pages:WebsitesPage.currentWorkdir")}<Box component="code" sx={{ fontSize: 11, wordBreak: 'break-all' }}>{dir}</Box>
              </Typography>
            ) : null;
          })()}
          <FormControlLabel
            control={<Checkbox size="small" checked={unbindClearDir} onChange={(e) => setUnbindClearDir(e.target.checked)} />}
            label={<Typography variant="body2">{i18n.t("pages:WebsitesPage.s_46")}</Typography>}
            sx={{ m: 0 }}
          />
          {!unbindClearDir && (
            <Alert severity="warning" sx={{ py: 0.5, fontSize: 12 }}>
              {i18n.t(`pages:WebsitesPage.t_1`)}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setUnbindDialog({ open: false, scene: null })} size="small">{i18n.t("pages:WebsitesPage.s_47")}</Button>
          <Button onClick={() => void handleConfirmUnbind()} variant="contained" size="small" color="warning">
            {i18n.t(`pages:WebsitesPage.t_17`)}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 删除网站确认（2026-11-20）：非物理删除，后果与可恢复路径显式披露 */}
      <Dialog open={deleteDialog.open} onClose={() => setDeleteDialog({ open: false, scene: null })} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>
          {i18n.t("pages:WebsitesPage.deleteSceneConfirm", { p0: deleteDialog.scene ? `“${deleteDialog.scene.name}”` : '' })}
        </DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '12px !important' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {i18n.t(`pages:WebsitesPage.t_18`)}
            <Box component="span" sx={{ fontWeight: 600, color: 'error.main' }}>{i18n.t("pages:WebsitesPage.s_48")}</Box>。
          </Typography>
          <Alert severity="info" sx={{ py: 0.5, fontSize: 12 }}>
            {i18n.t(`pages:WebsitesPage.t_2`)}
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialog({ open: false, scene: null })} size="small">{i18n.t("pages:WebsitesPage.s_49")}</Button>
          <Button
            onClick={() => {
              const scene = deleteDialog.scene;
              setDeleteDialog({ open: false, scene: null });
              if (scene) void handleDelete(scene);
            }}
            variant="contained"
            size="small"
            color="error"
          >
            {i18n.t(`pages:WebsitesPage.t_19`)}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={!!snack}
        autoHideDuration={3000}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={snack?.severity || 'info'}
          onClose={() => setSnack(null)}
          sx={{ borderRadius: 1 }}
        >
          {snack?.msg}
        </Alert>
      </Snackbar>

      {/* 预览加载中 */}
      <Dialog
        open={previewing}
        maxWidth="xs"
        slotProps={{
          paper: { sx: { borderRadius: 3, boxShadow: 0, backgroundColor: 'transparent' } },
          transition: { timeout: 200 },
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, py: 4 }}>
          <CircularProgress size={48} />
          <Typography variant="body2" color="text.secondary">
            {i18n.t(`pages:WebsitesPage.t_20`)}
          </Typography>
        </Box>
      </Dialog>

      {/* 框架选择对话框（预览和发布共用） */}
      <FrameworkSelectDialog
        open={frameworkDialogOpen}
        mode={pendingPublishScene ? 'publish' : 'preview'}
        currentFramework={readSceneFramework(pendingPublishScene ?? pendingPreviewScene) ?? undefined}
        onClose={() => {
          setFrameworkDialogOpen(false);
          setPendingPreviewScene(null);
          setPendingPublishScene(null);
        }}
        onSelect={(fw) => {
          if (pendingPreviewScene) {
            void handlePreviewWithFramework(fw);
          } else if (pendingPublishScene) {
            void handlePublishWithFramework(fw);
          }
        }}
      />

      {/* 发布中遮罩 */}
      <Dialog open={publishing} maxWidth="xs">
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, py: 4 }}>
          <CircularProgress size={48} />
          <Typography variant="body2" color="text.secondary">
            {i18n.t(`pages:WebsitesPage.t_21`)}
          </Typography>
        </Box>
      </Dialog>

      {/* 发布写回 diff 确认（刀 2d）：冲突清单 + .orig 备份说明，确认后才覆盖 */}
      {publishConflict.dialog}
      {fwGuard.dialog}
      {/* 工作目录替换确认：MUI Dialog 替代已损坏的 window.confirm（见 workdirConfirm 声明处注释） */}
      <Dialog open={workdirConfirm !== null} onClose={() => settleWorkdirConfirm(false)}>
        <DialogTitle sx={{ fontSize: 15 }}>{i18n.t('pages:WebsitesPage.s_27')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ maxWidth: 420, whiteSpace: 'pre-line' }}>
            {i18n.t('common:dialog.workdir_replace_confirm', {
              name: workdirConfirm?.name ?? '',
              stamp: workdirConfirm?.stamp ?? '',
            })}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => settleWorkdirConfirm(false)} variant="outlined" size="small" sx={{ textTransform: 'none' }}>
            {i18n.t('common:action.cancel')}
          </Button>
          <Button onClick={() => settleWorkdirConfirm(true)} color="warning" size="small" sx={{ textTransform: 'none' }}>
            {i18n.t('common:action.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}