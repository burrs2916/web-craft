import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Typography,
  Button,
  Chip,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  List,
  ListItemButton,
  ListItemAvatar,
  ListItemText,
  Avatar,
  LinearProgress,
  Alert,
  Snackbar,
} from '@mui/material';
import {
  GlobeIcon,
  GlobeHemisphereWestIcon,
  LinkIcon,
  PlusIcon,
  RocketLaunchIcon,
  PlayIcon,
  StopIcon,
  XIcon,
  ArrowLeftIcon,
} from '@phosphor-icons/react';
import { getSite } from '../../core/services/cms.service';
import { previewStart, previewStop } from '../../core/services/cms.service';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useSceneStore } from '../../store/sceneStore';
import { publishBuildAndDeploy, publishScene, buildProject } from '../../services/codegenService';
import { resolveSceneFramework } from '../../services/frameworkPreference';
import { isPublishCancelledError } from '../../services/codegenGuard';
import { usePublishConflictConfirm } from '../../hooks/usePublishConflictConfirm';
import { logger } from '../../utils/logger';
import type { Site, SiteSummary } from '../../proto';
import type { SceneDSL } from '../../types/scene';

interface SiteContentDialogProps {
  open: boolean;
  site: SiteSummary | null;
  onClose: () => void;
  /** 绑定/部署变更后通知列表刷新 */
  onChanged?: () => void;
}

/**
 * 网站内容管理弹窗（具体业务弹窗）：
 * 只管「绑定哪个网站 + 部署到服务器 + 本地预览」一件事，
 * 不含 SSH 终端 / 文件管理 / 环境准备等服务器运维（那些在运维中心）。
 */
export function SiteContentDialog({ open, site, onClose, onChanged }: SiteContentDialogProps) {
  const { scenes, bindSite } = useSceneStore();
  const publishConflict = usePublishConflictConfirm();

  const [siteDetail, setSiteDetail] = useState<Site | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /// 弹窗内两态：false = 绑定/部署主视图；true = 选择场景列表
  const [pickingScene, setPickingScene] = useState(false);

  // 部署（codegen 全链路）
  const [deployBusy, setDeployBusy] = useState(false);
  const [deployProgress, setDeployProgress] = useState<{ phase: string; message: string; percent: number } | null>(null);

  // 本地预览
  const [preview, setPreview] = useState<{ baseUrl: string; port: number } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewBuildProgress, setPreviewBuildProgress] = useState<{ message: string; percent: number } | null>(null);

  const siteId = site?.id ?? '';

  // 打开时加载站点详情；关闭时重置内部状态
  useEffect(() => {
    if (!open || !siteId) {
      setSiteDetail(null);
      setPickingScene(false);
      setError(null);
      setPreview(null);
      return;
    }
    getSite(siteId)
      .then(setSiteDetail)
      .catch((e) => setError(String(e)));
  }, [open, siteId]);

  const remotePath = useMemo(() => {
    try {
      return JSON.parse(siteDetail?.deploy_config_json || '{}').remote_path || '';
    } catch {
      return '';
    }
  }, [siteDetail?.deploy_config_json]);

  // 绑定到当前站点的场景
  const boundScene = useMemo<SceneDSL | null>(() => {
    if (!scenes || scenes.length === 0 || !siteId) return null;
    return scenes.find((s) => s.metadata?.boundSiteId === siteId) ?? null;
  }, [scenes, siteId]);

  // 可选的已发布场景
  const publishedScenes = useMemo<SceneDSL[]>(() => {
    if (!scenes || scenes.length === 0) return [];
    return scenes.filter((s) => s.status === 'published');
  }, [scenes]);

  const hasServer = !!site?.connection_id;

  // ─── 绑定 / 解绑 ───
  const handleSelectScene = useCallback(async (sceneId: string) => {
    if (!siteId) return;
    try {
      await bindSite(sceneId, siteId);
      setPickingScene(false);
      setToast('已绑定到选定的网站');
      onChanged?.();
    } catch (e) {
      setError(`绑定场景失败: ${e}`);
    }
  }, [siteId, bindSite, onChanged]);

  const handleUnbindScene = useCallback(async () => {
    if (!boundScene) return;
    try {
      await bindSite(boundScene.id, null);
      setToast('已解绑场景');
      onChanged?.();
    } catch (e) {
      setError(`解绑失败: ${e}`);
    }
  }, [boundScene, bindSite, onChanged]);

  // ─── 部署（publish → build → deploy） ───
  const handleDeploy = useCallback(async () => {
    if (!boundScene || deployBusy) return;
    setDeployBusy(true);
    setDeployProgress(null);
    setError(null);
    try {
      const framework = resolveSceneFramework(boundScene);
      await publishConflict.guard((confirmed) =>
        publishBuildAndDeploy(
          boundScene,
          framework,
          (phase, progress) => setDeployProgress({ phase, message: progress.message, percent: progress.percent }),
          { overwriteConfirmed: confirmed },
        ),
      );
      setToast('网站部署完成');
      onChanged?.();
      getSite(siteId).then(setSiteDetail).catch(() => undefined);
    } catch (e) {
      if (isPublishCancelledError(e)) {
        setToast('已取消发布：你的项目文件未被改动');
      } else {
        setError(`网站部署失败: ${e}`);
        logger.error('SiteContentDialog', `publishBuildAndDeploy failed: ${e}`);
      }
    } finally {
      setDeployBusy(false);
      setDeployProgress(null);
    }
  }, [boundScene, deployBusy, publishConflict.guard, onChanged, siteId]);

  // ─── 本地预览（dist 缺失时自动构建后重试） ───
  const togglePreview = useCallback(async () => {
    if (previewBusy || !siteId) return;
    setPreviewBusy(true);
    setError(null);
    try {
      if (preview) {
        await previewStop(siteId);
        setPreview(null);
        setToast('预览已停止');
      } else {
        try {
          const info = await previewStart(siteId);
          setPreview({ baseUrl: info.baseUrl, port: info.port });
          await openUrl(info.baseUrl).catch(() => undefined);
        } catch (previewErr) {
          const errMsg = String(previewErr);
          if (
            errMsg.includes('dist not found') ||
            errMsg.includes('please build first') ||
            errMsg.includes('No such file') ||
            errMsg.includes('本地构建产物不存在') ||
            errMsg.includes('先完成站点构建')
          ) {
            if (!boundScene) throw new Error('请先绑定网站，再预览');
            setPreviewBuildProgress({ message: '生成工程脚手架...', percent: 5 });
            const framework = resolveSceneFramework(boundScene);
            await publishConflict.guard((confirmed) =>
              publishScene(boundScene, { framework, overwriteConfirmed: confirmed }),
            );
            setPreviewBuildProgress({ message: '正在构建...', percent: 15 });
            const result = await buildProject(boundScene, framework, (p) => {
              setPreviewBuildProgress({ message: p.message, percent: 15 + Math.round(p.percent * 0.8) });
            });
            if (!result.success) throw new Error(`构建失败: ${result.error ?? '未知错误'}`);
            setPreviewBuildProgress(null);
            const info = await previewStart(siteId);
            setPreview({ baseUrl: info.baseUrl, port: info.port });
            await openUrl(info.baseUrl).catch(() => undefined);
          } else {
            throw previewErr;
          }
        }
      }
    } catch (e) {
      if (isPublishCancelledError(e)) {
        setToast('已取消：你的项目文件未被改动');
      } else {
        setError(String(e));
      }
    } finally {
      setPreviewBusy(false);
      setPreviewBuildProgress(null);
    }
  }, [preview, previewBusy, siteId, boundScene, publishConflict.guard]);

  const handleClose = useCallback(() => {
    if (deployBusy || previewBusy) return; // 忙时不允许关，避免状态悬挂
    onClose();
  }, [deployBusy, previewBusy, onClose]);

  if (!site) return null;

  return (
    <>
      <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 1.5 }}>
          {pickingScene && (
            <IconButton size="small" onClick={() => setPickingScene(false)} sx={{ ml: -1 }}>
              <ArrowLeftIcon size={16} />
            </IconButton>
          )}
          <Typography variant="subtitle1" sx={{ fontWeight: 700, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {pickingScene ? '选择网站' : site.name}
          </Typography>
          {!pickingScene && site.domain ? (
            <Chip label={site.domain} size="small" variant="outlined" sx={{ height: 20, fontSize: 10.5, maxWidth: 160 }} />
          ) : null}
          <IconButton size="small" onClick={handleClose} disabled={deployBusy || previewBusy}>
            <XIcon size={16} />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ pt: 2, display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 160 }}>
          {pickingScene ? (
            /* ─── 选择场景视图 ─── */
            publishedScenes.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 4 }}>
                <Typography variant="body2" color="text.secondary">
                  暂无已发布的网站，请先在编辑器中发布场景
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
                      secondary={scene.description || `更新于 ${new Date(scene.updatedAt).toLocaleDateString('zh-CN')}`}
                    />
                    {boundScene?.id === scene.id ? (
                      <Chip label="当前" size="small" color="primary" variant="outlined" />
                    ) : null}
                  </ListItemButton>
                ))}
              </List>
            )
          ) : boundScene ? (
            /* ─── 已绑定：主视图 ─── */
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <LinkIcon size={14} weight="bold" style={{ color: 'text.secondary' }} />
                <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
                  {boundScene.name || boundScene.id}
                </Typography>
                {boundScene.status === 'published' ? (
                  <Chip label="已发布" size="small" color="success" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
                ) : (
                  <Chip label="草稿" size="small" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
                )}
              </Box>
              {siteDetail?.local_workdir ? (
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  工作目录：{siteDetail.local_workdir}
                </Typography>
              ) : null}
              {remotePath ? (
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                  服务器路径：{remotePath}
                </Typography>
              ) : null}

              {deployProgress ? (
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                    {deployProgress.phase}：{deployProgress.message}
                  </Typography>
                  <LinearProgress variant="determinate" value={deployProgress.percent} sx={{ mt: 0.5 }} />
                </Box>
              ) : null}
              {previewBuildProgress ? (
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                    {previewBuildProgress.message}
                  </Typography>
                  <LinearProgress variant="determinate" value={previewBuildProgress.percent} sx={{ mt: 0.5 }} />
                </Box>
              ) : null}

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={deployBusy ? <CircularProgressIcon /> : <RocketLaunchIcon size={14} weight="bold" />}
                  onClick={handleDeploy}
                  disabled={deployBusy || !hasServer}
                  sx={{ fontWeight: 600 }}
                >
                  {deployBusy ? '部署中…' : '部署到服务器'}
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  color={preview ? 'success' : 'primary'}
                  startIcon={preview ? <StopIcon size={14} weight="bold" /> : <PlayIcon size={14} weight="bold" />}
                  onClick={togglePreview}
                  disabled={previewBusy || deployBusy}
                  sx={{ textTransform: 'none' }}
                >
                  {previewBuildProgress ? `构建中 ${previewBuildProgress.percent}%` : preview ? '停止预览' : '本地预览'}
                </Button>
                <Box sx={{ flex: 1 }} />
                <Button variant="text" size="small" onClick={() => setPickingScene(true)} sx={{ textTransform: 'none', color: 'text.secondary' }}>
                  更换
                </Button>
                <Button variant="text" size="small" onClick={handleUnbindScene} sx={{ textTransform: 'none', color: 'text.disabled' }}>
                  解绑
                </Button>
              </Box>
              {!hasServer && (
                <Typography variant="caption" color="text.disabled" sx={{ fontSize: 11 }}>
                  ※ 部署需要先给站点绑定服务器（编辑站点里设置）
                </Typography>
              )}
            </>
          ) : (
            /* ─── 未绑定：占位 ─── */
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, py: 3 }}>
              <Box sx={{ p: 1, borderRadius: 1.5, bgcolor: 'action.hover' }}>
                <GlobeHemisphereWestIcon size={26} weight="thin" style={{ color: 'text.secondary' }} />
              </Box>
              <Typography variant="body2" color="text.secondary">
                尚未绑定网站 — 选择一个已发布的场景到此站点
              </Typography>
              <Button
                variant="outlined"
                size="small"
                startIcon={<PlusIcon size={14} weight="bold" />}
                onClick={() => setPickingScene(true)}
              >
                选择网站
              </Button>
            </Box>
          )}

          {error && (
            <Alert severity="error" onClose={() => setError(null)} sx={{ mt: 0.5 }}>
              {error}
            </Alert>
          )}
        </DialogContent>
      </Dialog>

      <Snackbar
        open={!!toast}
        autoHideDuration={2500}
        onClose={() => setToast(null)}
        message={toast ?? ''}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
}

function CircularProgressIcon() {
  return (
    <Box
      component="span"
      sx={{
        width: 14,
        height: 14,
        borderRadius: '50%',
        border: 2,
        borderColor: 'currentColor',
        borderTopColor: 'transparent',
        display: 'inline-block',
        animation: 'spin 0.8s linear infinite',
        '@keyframes spin': { to: { transform: 'rotate(360deg)' } },
      }}
    />
  );
}
