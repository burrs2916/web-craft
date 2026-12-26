import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Box,
  Typography,
  Button,
  IconButton,
  CircularProgress,
  Chip,
  Tooltip,
  Snackbar,
  Alert,
  LinearProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  List,
  ListItemButton,
  ListItemAvatar,
  ListItemText,
  Avatar,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { listen } from '@tauri-apps/api/event';
import {
  ArrowLeftIcon,
  PlusIcon,
  GlobeIcon,
  RocketIcon,
  RocketLaunchIcon,
  LinkIcon,
  XIcon,
} from '@phosphor-icons/react';
import { getSite } from '../core/services/cms.service';
import { listConnections } from '../core/services/connection.service';
import { spawnTerminal } from '../core/services/terminal.service';
import { ensureServerEnvSetupAgent } from '../core/services/agent.service';
import { openAiCopilotWindow, openSftpWindow } from '../core/services/window.service';
import { requireProFeature } from '../features/licensing';
import { useConnectIntent } from '../features/terminal/connectIntent';
import { DeployDialog } from '../features/cms/DeployDialog';
import { previewStart, previewStop } from '../core/services/cms.service';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useSceneStore } from '../store/sceneStore';
import { publishBuildAndDeploy, publishScene, buildProject } from '../services/codegenService';
import { resolveSceneFramework } from '../services/frameworkPreference';
import { isPublishCancelledError } from '../services/codegenGuard';
import { usePublishConflictConfirm } from '../hooks/usePublishConflictConfirm';
import { logger } from '../utils/logger';
import type { Site, SshConnectionInfo, PtyConfig } from '../proto';
import type { ConnectionConfig } from '../proto';
import type { SceneDSL } from '../types/scene';
import {
  TerminalIcon,
  FolderOpenIcon as RemoteFolderIcon,
  WrenchIcon,
  PlayIcon,
  StopIcon,
  MonitorIcon as ServerIcon,
} from '@phosphor-icons/react';

/// 站点详情页：绑定已发布网站（Scene）→ 部署到远程服务器。
/// 服务器管理（终端/SFTP/环境检测）+ 本地预览 + 网站部署（codegen 全链路）。
///
/// 支持两种形态：
/// - standalone：路由独立页面（/sites/:id），顶部有返回按钮
/// - embedded：嵌入 Dialog 使用，由调用方传 siteId 和 onClose
export interface SiteDetailPageProps {
  /** 嵌入模式：从 SitesPage Dialog 打开时传入 */
  siteId?: string;
  /** 嵌入模式开关 — 隐藏返回按钮、不依赖路由 */
  embedded?: boolean;
  /** 嵌入模式关闭回调（Dialog 关闭时调用） */
  onClose?: () => void;
}

export function SiteDetailPage(props?: SiteDetailPageProps) {
  const routeSiteId = useParams().siteId ?? '';
  const siteId = props?.siteId ?? routeSiteId;
  const isEmbedded = !!props?.embedded;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  /// 独立窗口模式（?window=1）：隐藏"返回列表"按钮，窗口本身无返回语义
  const inStandaloneWindow = searchParams.get('window') === '1';
  const { t, i18n } = useTranslation('cms');
  const { scenes, bindSite } = useSceneStore();

  const [site, setSite] = useState<Site | null>(null);
  const [sshInfo, setSshInfo] = useState<SshConnectionInfo | null>(null);
  const [connectionName, setConnectionName] = useState<string>('');
  const [remotePath, setRemotePath] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [deployOpen, setDeployOpen] = useState(false);
  /// 本地预览当前会话；非空即运行中（含地址与端口）
  const [preview, setPreview] = useState<{ baseUrl: string; port: number } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  // 预览前自动构建的进度
  const [previewBuildProgress, setPreviewBuildProgress] = useState<{ message: string; percent: number } | null>(null);

  // 发布写回 diff 确认（刀 2d）：部署链与预览自动构建链共用同一守卫
  const publishConflict = usePublishConflictConfirm();

  // 网站部署（codegen 全链路）状态
  const [siteDeployBusy, setSiteDeployBusy] = useState(false);
  const [siteDeployProgress, setSiteDeployProgress] = useState<{ phase: string; message: string; percent: number } | null>(null);
  // 场景选择对话框
  const [sceneSelectOpen, setSceneSelectOpen] = useState(false);

  useEffect(() => {
    getSite(siteId)
      .then((s) => {
        if (!s) navigate('/sites', { replace: true });
        else {
          setSite(s);
          try {
            const deploy = JSON.parse(s.deploy_config_json || '{}');
            if (typeof deploy.remote_path === 'string') setRemotePath(deploy.remote_path);
          } catch {
            // 部署配置损坏时忽略，不影响列表功能
          }
        }
      })
      .catch((e) => setError(String(e)));
  }, [siteId, navigate]);

  // 部署成功后刷新站点（last_deployed_at 变化）
  const refreshSite = useCallback(() => {
    getSite(siteId)
      .then((s) => s && setSite(s))
      .catch(() => undefined);
  }, [siteId]);

  // 解析绑定服务器的 SSH 信息（终端/SFTP 联动用）
  useEffect(() => {
    if (!site?.connection_id) {
      setSshInfo(null);
      setConnectionName('');
      return;
    }
    listConnections()
      .then((conns) => {
        const conn: ConnectionConfig | undefined = conns.find((c) => c.id === site.connection_id);
        if (!conn) {
          setSshInfo(null);
          return;
        }
        setConnectionName(conn.name);
        try {
          setSshInfo(JSON.parse(conn.config_json));
        } catch {
          setSshInfo(null);
        }
      })
      .catch(() => setSshInfo(null));
  }, [site?.connection_id]);

  const openServerTerminal = useCallback(() => {
    if (!sshInfo || !site?.connection_id) return;
    useConnectIntent.getState().set({
      connectionType: 'ssh',
      ssh: sshInfo,
      name: connectionName || `${sshInfo.username}@${sshInfo.host}`,
      connectionId: site.connection_id,
    });
    navigate('/terminal');
  }, [sshInfo, site?.connection_id, connectionName, navigate]);

  const openServerFiles = useCallback(() => {
    if (!sshInfo) return;
    if (!requireProFeature('sftp')) return;
    void openSftpWindow(
      {
        host: sshInfo.host,
        port: sshInfo.port,
        username: sshInfo.username,
        authMethod: sshInfo.auth_method,
        privateKeyPath: sshInfo.private_key_path,
        password: sshInfo.password,
        connectionId: site?.connection_id ?? undefined,
      },
      (msg) => setError(msg),
    );
  }, [sshInfo, site?.connection_id]);

  // M-x1 环境剧本入口：建安装用 SSH 终端会话 → 播种环境安装助手 → 打开独立 AI 窗口。
  // AI 探测（nginx/systemd/端口/防火墙）→ 汇报征求同意 → 同意后安装，全程驱动该终端会话。
  const [envBusy, setEnvBusy] = useState(false);
  const prepareServerEnv = useCallback(async () => {
    if (!sshInfo || !site || envBusy) return;
    if (!requireProFeature('ai_copilot')) return;
    setEnvBusy(true);
    setError(null);
    try {
      const sessionId = `srv-env-${Date.now()}`;
      const config: PtyConfig = { rows: 24, cols: 80, connection_type: 'ssh', ssh: sshInfo };
      await spawnTerminal(sessionId, config);
      const agentId = await ensureServerEnvSetupAgent(undefined, i18n.language || 'zh-CN');
      await openAiCopilotWindow({
        scene: 'srvEnv',
        agentId,
        sessionId,
        host: sshInfo.host,
        username: sshInfo.username,
        siteName: site.name,
        remotePath: remotePath || undefined,
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setEnvBusy(false);
    }
  }, [sshInfo, site, remotePath, envBusy, i18n.language]);

  // AI 窗口安装完成事件：提示环境已就绪（窗口关闭重开均不重复触发，事件是即时的）。
  useEffect(() => {
    const un = listen('srv-env-setup-completed', () => {
      setToast(t('contents.env_ready_toast'));
    });
    return () => {
      un.then((fn) => fn());
    };
  }, [t]);

  // ─── 场景绑定 ───
  // 从 URL ?sceneId=xxx 读取场景 ID，自动绑定到当前站点
  const urlSceneId = searchParams.get('sceneId');

  // 从场景列表中找到绑定到当前站点的场景
  const boundScene = useMemo<SceneDSL | null>(() => {
    if (!scenes || scenes.length === 0) return null;
    return scenes.find((s) => s.metadata?.boundSiteId === siteId) ?? null;
  }, [scenes, siteId]);

  // 当 URL 携带 sceneId 时执行绑定（从 PublishedSitesPage 跳转过来）
  useEffect(() => {
    if (!urlSceneId || !siteId) return;
    let cancelled = false;
    (async () => {
      try {
        // bindSite 内部自动同步 localWorkDir
        await bindSite(urlSceneId, siteId);
        logger.info('SiteDetailPage', `Scene ${urlSceneId} bound to site ${siteId}`);
        if (!cancelled) {
          setToast(i18n.t("pages:SiteDetailPage.s_1"));
          navigate(`/sites/${siteId}`, { replace: true });
        }
      } catch (e) {
        if (!cancelled) {
          logger.error('SiteDetailPage', `bindSite failed: ${e}`);
          setError(i18n.t(`pages:SiteDetailPage.t_2`, { p0: e }));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [urlSceneId, siteId, bindSite, navigate]);

  // ─── 网站部署（codegen 全链路：publish → build → deploy） ───
  const handleSiteDeploy = useCallback(async () => {
    if (!boundScene || siteDeployBusy) return;
    setSiteDeployBusy(true);
    setSiteDeployProgress(null);
    setError(null);
    try {
      // guard：接管项目里将覆盖非本工具文件时先弹 diff 确认（刀 2d）；
      // 批准 → .orig 备份后覆盖并继续构建/部署，取消 → 整链作废且项目未动。
      // 框架跟随场景锁定模板（2026-11-23：写死 static-html 会用另一套产物
      // 覆盖本场景真实工程，并把静态多页产物部署上线 → 线上 404）。
      const deployFramework = resolveSceneFramework(boundScene);
      await publishConflict.guard((confirmed) =>
        publishBuildAndDeploy(
          boundScene,
          deployFramework,
          (phase, progress) => {
            setSiteDeployProgress({ phase, message: progress.message, percent: progress.percent });
          },
          { overwriteConfirmed: confirmed },
        ),
      );
      setToast(i18n.t("pages:SiteDetailPage.s_3"));
      refreshSite();
    } catch (e) {
      if (isPublishCancelledError(e)) {
        setToast(i18n.t("pages:SiteDetailPage.s_4"));
      } else {
        setError(i18n.t(`pages:SiteDetailPage.t_5`, { p0: e }));
        logger.error('SiteDetailPage', `publishBuildAndDeploy failed: ${e}`);
      }
    } finally {
      setSiteDeployBusy(false);
      setSiteDeployProgress(null);
    }
  }, [boundScene, siteDeployBusy, refreshSite, publishConflict.guard]);

  // ─── 场景选择 ───
  // 已发布场景列表（供用户在站点侧选择绑定）
  const publishedScenes = useMemo<SceneDSL[]>(() => {
    if (!scenes || scenes.length === 0) return [];
    return scenes.filter((s) => s.status === 'published');
  }, [scenes]);

  // 从对话框中选择场景并绑定
  const handleSelectScene = useCallback(
    async (sceneId: string) => {
      if (!site) return;
      try {
        // bindSite 内部会自动同步 scene.metadata.localWorkDir → site.local_workdir
        await bindSite(sceneId, siteId);
        logger.info('SiteDetailPage', `Scene ${sceneId} bound to site ${siteId}`);
        setSceneSelectOpen(false);
        setToast(i18n.t("pages:SiteDetailPage.s_6"));
      } catch (e) {
        setError(i18n.t(`pages:SiteDetailPage.t_7`, { p0: e }));
      }
    },
    [site, bindSite, siteId],
  );

  // 解绑当前场景
  const handleUnbindScene = useCallback(async () => {
    if (!boundScene) return;
    try {
      await bindSite(boundScene.id, null);
      logger.info('SiteDetailPage', `Scene ${boundScene.id} unbound from site ${siteId}`);
      setToast(i18n.t("pages:SiteDetailPage.s_8"));
    } catch (e) {
      setError(i18n.t(`pages:SiteDetailPage.t_9`, { p0: e }));
    }
  }, [boundScene, bindSite, siteId]);

  // 本地预览：启动并打开浏览器；再次点击停止。不依赖 SSH 服务器。
  // 若 dist 不存在，自动触发构建（publish + build，不含部署）后重试。
  const togglePreview = useCallback(async () => {
    if (previewBusy) return;
    setPreviewBusy(true);
    setError(null);
    try {
      if (preview) {
        await previewStop(siteId);
        setPreview(null);
        setToast(t('contents.preview_stopped'));
      } else {
        try {
          const info = await previewStart(siteId);
          setPreview({ baseUrl: info.baseUrl, port: info.port });
          await openUrl(info.baseUrl).catch(() => undefined);
        } catch (previewErr) {
          const errMsg = String(previewErr);
          // dist 不存在 → 自动构建后重试
          if (
            errMsg.includes('dist not found') ||
            errMsg.includes('please build first') ||
            errMsg.includes('No such file') ||
            errMsg.includes(i18n.t("pages:SiteDetailPage.s_10")) ||
            errMsg.includes(i18n.t("pages:SiteDetailPage.s_11"))
          ) {
            if (!boundScene) {
              throw new Error(i18n.t("pages:SiteDetailPage.s_12"));
            }
            // Phase 1: 生成脚手架（guard：接管项目冲突 → diff 确认后才写入，刀 2d）
            // 框架跟随场景锁定模板（2026-11-23：产物目录=英文工程名，一个场景一个
            // 产物目录；写死 static-html 会让另一条链路挤进同一目录并清掉真产物）。
            setPreviewBuildProgress({ message: i18n.t("pages:SiteDetailPage.message_13"), percent: 5 });
            const lockedFramework = resolveSceneFramework(boundScene);
            await publishConflict.guard((confirmed) =>
              publishScene(boundScene, { framework: lockedFramework, overwriteConfirmed: confirmed }),
            );
            // Phase 2: 构建
            setPreviewBuildProgress({ message: i18n.t("pages:SiteDetailPage.message_14"), percent: 15 });
            const buildResult = await buildProject(boundScene, lockedFramework, (p) => {
              setPreviewBuildProgress({ message: p.message, percent: 15 + Math.round(p.percent * 0.8) });
            });
            if (!buildResult.success) {
              throw new Error(i18n.t(`pages:SiteDetailPage.t_16`, { p0: buildResult.error ?? i18n.t('pages:SiteDetailPage.s_15') }));
            }
            setPreviewBuildProgress(null);
            // 构建完成 → 重试预览
            const info = await previewStart(siteId);
            setPreview({ baseUrl: info.baseUrl, port: info.port });
            await openUrl(info.baseUrl).catch(() => undefined);
          } else {
            throw previewErr;
          }
        }
      }
    } catch (e) {
      // 用户在 diff 确认弹窗点了「取消」：不是故障，一句话回执即可
      if (isPublishCancelledError(e)) {
        setToast(i18n.t("pages:SiteDetailPage.s_17"));
      } else {
        setError(String(e));
      }
    } finally {
      setPreviewBusy(false);
      setPreviewBuildProgress(null);
    }
  }, [preview, previewBusy, siteId, boundScene, t, publishConflict.guard]);

  if (!site) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress size={32} />
      </Box>
    );
  }

  return (
    <Box sx={{ p: isEmbedded ? 0 : 3, width: '100%' }}>
      {/* ─── 顶部：返回/关闭 + 站点标题 ─── */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: isEmbedded ? 2 : 3 }}>
        {isEmbedded ? (
          <IconButton onClick={() => props?.onClose?.()} size="small" sx={{ ml: -1 }}>
            <XIcon size={18} />
          </IconButton>
        ) : !inStandaloneWindow ? (
          <IconButton onClick={() => navigate('/sites')} size="small" sx={{ ml: -1 }}>
            <ArrowLeftIcon size={20} />
          </IconButton>
        ) : null}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {site.name}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.25 }}>
            {site.domain ? (
              <Chip icon={<GlobeIcon size={12} />} label={site.domain} size="small" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
            ) : null}
            {sshInfo ? (
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                {sshInfo.username}@{sshInfo.host}{remotePath ? ` → ${remotePath}` : ''}
              </Typography>
            ) : (
              <Typography variant="caption" color="text.disabled" sx={{ fontSize: 11 }}>
                {i18n.t(`pages:SiteDetailPage.t_32`)}
              </Typography>
            )}
          </Box>
        </Box>
      </Box>

      {/* ─── 卡片 1：网站绑定 + 部署（主工作流） ─── */}
      <Box
        sx={{
          mb: 2.5,
          borderRadius: 1.5,
          border: 1,
          borderColor: 'divider',
          overflow: 'hidden',
          bgcolor: 'background.paper',
        }}
      >
        {/* 卡片标题栏 */}
        <Box sx={{
          px: 2, py: 1.25,
          borderBottom: 1, borderColor: 'divider',
          bgcolor: 'action.hover',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 12.5 }}>
            {i18n.t(`pages:SiteDetailPage.t_33`)}
          </Typography>
          {boundScene?.status === 'published' ? (
            <Chip label={i18n.t("pages:SiteDetailPage.s_18")} size="small" color="success" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
          ) : boundScene ? (
            <Chip label={i18n.t("pages:SiteDetailPage.s_19")} size="small" color="default" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
          ) : null}
        </Box>

        {/* 卡片内容 */}
        {boundScene ? (
          <Box sx={{ p: 2 }}>
            {/* 绑定信息行 */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
              <LinkIcon size={14} weight="bold" style={{ color: 'text.secondary' }} />
              <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
                {boundScene.name || boundScene.id}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                {i18n.t(`pages:SiteDetailPage.t_34`, { p0: site.local_workdir })}
              </Typography>
            </Box>

            {/* 部署进度 */}
            {siteDeployProgress ? (
              <Box sx={{ mb: 1.5 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                  {siteDeployProgress.phase}：{siteDeployProgress.message}
                </Typography>
                <LinearProgress variant="determinate" value={siteDeployProgress.percent} sx={{ mt: 0.5 }} />
              </Box>
            ) : null}

            {/* 操作按钮：主部署 + 次预览 + 文本更换/解绑 */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Button
                variant="contained"
                size="small"
                startIcon={siteDeployBusy ? <CircularProgress size={14} color="inherit" /> : <RocketLaunchIcon size={15} weight="bold" />}
                onClick={handleSiteDeploy}
                disabled={siteDeployBusy || !sshInfo}
                sx={{ fontWeight: 600 }}
              >
                {siteDeployBusy ? i18n.t("pages:SiteDetailPage.s_20") : i18n.t("pages:SiteDetailPage.s_21")}
              </Button>
              <Button
                variant="outlined"
                size="small"
                color={preview ? 'success' : 'primary'}
                startIcon={preview ? <StopIcon size={14} weight="bold" /> : <PlayIcon size={14} weight="bold" />}
                onClick={togglePreview}
                disabled={previewBusy}
                sx={{ textTransform: 'none' }}
              >
                {previewBusy ? <CircularProgress size={14} sx={{ mr: 0.5 }} /> : null}
                {previewBuildProgress
                  ? i18n.t(`pages:SiteDetailPage.t_22`, { p0: previewBuildProgress.percent })
                  : preview ? i18n.t("pages:SiteDetailPage.s_23") : i18n.t("pages:SiteDetailPage.s_24")}
              </Button>
              <Box sx={{ flex: 1 }} />
              <Button variant="text" size="small" onClick={() => setSceneSelectOpen(true)} sx={{ textTransform: 'none', color: 'text.secondary' }}>
                {i18n.t(`pages:SiteDetailPage.t_35`)}
              </Button>
              <Button variant="text" size="small" onClick={handleUnbindScene} sx={{ textTransform: 'none', color: 'text.disabled' }}>
                {i18n.t(`pages:SiteDetailPage.t_36`)}
              </Button>
            </Box>
            {!sshInfo && (
              <Typography variant="caption" color="text.disabled" sx={{ fontSize: 11, mt: 1, display: 'block' }}>
                {i18n.t(`pages:SiteDetailPage.t_37`)}
              </Typography>
            )}
          </Box>
        ) : (
          <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ p: 0.75, borderRadius: 1, bgcolor: 'action.hover' }}>
              <GlobeIcon size={18} weight="bold" style={{ color: 'text.secondary' }} />
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
              {i18n.t(`pages:SiteDetailPage.t_38`)}
            </Typography>
            <Button
              variant="outlined"
              size="small"
              startIcon={<PlusIcon size={14} weight="bold" />}
              onClick={() => setSceneSelectOpen(true)}
            >
              {i18n.t(`pages:SiteDetailPage.t_39`)}
            </Button>
          </Box>
        )}
      </Box>

      {/* ─── 卡片 2：服务器管理 ─── */}
      <Box
        sx={{
          borderRadius: 1.5,
          border: 1,
          borderColor: 'divider',
          overflow: 'hidden',
          bgcolor: 'background.paper',
        }}
      >
        <Box sx={{
          px: 2, py: 1.25,
          borderBottom: 1, borderColor: 'divider',
          bgcolor: 'action.hover',
          display: 'flex', alignItems: 'center', gap: 1,
        }}>
          <ServerIcon size={14} weight="bold" style={{ color: 'primary.main' }} />
          <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 12.5 }}>
            {i18n.t(`pages:SiteDetailPage.t_40`)}
          </Typography>
        </Box>
        <Box sx={{ p: 2 }}>
          {sshInfo ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Tooltip title={i18n.t("pages:SiteDetailPage.s_25")} arrow>
                <span>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<TerminalIcon size={14} weight="bold" />}
                    onClick={openServerTerminal}
                    sx={{ textTransform: 'none' }}
                  >
                    {i18n.t(`pages:SiteDetailPage.t_41`)}
                  </Button>
                </span>
              </Tooltip>
              <Tooltip title={i18n.t("pages:SiteDetailPage.s_26")} arrow>
                <span>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<RemoteFolderIcon size={14} weight="bold" />}
                    onClick={openServerFiles}
                    sx={{ textTransform: 'none' }}
                  >
                    {i18n.t(`pages:SiteDetailPage.t_42`)}
                  </Button>
                </span>
              </Tooltip>
              <Tooltip title={i18n.t("pages:SiteDetailPage.s_27")} arrow>
                <span>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<WrenchIcon size={14} weight="bold" />}
                    onClick={prepareServerEnv}
                    disabled={envBusy}
                    sx={{ textTransform: 'none' }}
                  >
                    {envBusy ? <CircularProgress size={14} sx={{ mr: 0.5 }} /> : null}
                    {i18n.t("pages:SiteDetailPage.prepareEnv")}
                  </Button>
                </span>
              </Tooltip>
              <Box sx={{ flex: 1 }} />
              <Button
                variant="outlined"
                size="small"
                startIcon={<RocketIcon size={14} weight="bold" />}
                onClick={() => setDeployOpen(true)}
                sx={{ textTransform: 'none' }}
              >
                {i18n.t(`pages:SiteDetailPage.t_43`)}
              </Button>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Typography variant="body2" color="text.secondary">
                {i18n.t(`pages:SiteDetailPage.t_44`)}
              </Typography>
            </Box>
          )}
        </Box>
      </Box>

      {/* 场景选择对话框 */}
      <Dialog open={sceneSelectOpen} onClose={() => setSceneSelectOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{i18n.t("pages:SiteDetailPage.s_28")}</DialogTitle>
        <DialogContent dividers>
          {publishedScenes.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 4 }}>
              <Typography variant="body2" color="text.secondary">
                {i18n.t(`pages:SiteDetailPage.t_45`)}
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {publishedScenes.map((scene) => (
                <ListItemButton
                  key={scene.id}
                  onClick={() => handleSelectScene(scene.id)}
                  sx={{ borderRadius: 1, mb: 0.5 }}
                >
                  <ListItemAvatar>
                    <Avatar variant="rounded" src={scene.thumbnail || undefined}>
                      <GlobeIcon size={20} />
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={scene.name || scene.id}
                    secondary={scene.description || i18n.t(`pages:SiteDetailPage.t_29`, { p0: new Date(scene.updatedAt).toLocaleDateString('zh-CN') })}
                  />
                  {boundScene?.id === scene.id ? (
                    <Chip label={i18n.t("pages:SiteDetailPage.s_30")} size="small" color="primary" variant="outlined" />
                  ) : null}
                </ListItemButton>
              ))}
            </List>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSceneSelectOpen(false)}>{i18n.t("pages:SiteDetailPage.s_31")}</Button>
        </DialogActions>
      </Dialog>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <DeployDialog
        open={deployOpen}
        onClose={() => setDeployOpen(false)}
        site={site}
        sshInfo={sshInfo}
        onDeployed={refreshSite}
      />

      <Snackbar
        open={!!toast}
        autoHideDuration={2000}
        onClose={() => setToast(null)}
        message={toast ?? ''}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />

      {/* 发布写回 diff 确认（刀 2d）：冲突清单 + .orig 备份说明，确认后才覆盖 */}
      {publishConflict.dialog}
    </Box>
  );
}
