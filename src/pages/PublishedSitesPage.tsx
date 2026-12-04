import i18n from "../core/i18n";
import { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  CircularProgress,
  Card,
  CardContent,
  CardActions,
  Chip,
  Alert,
  Snackbar,
  IconButton,
  Grid,
  Tooltip,
} from '@mui/material';
import PublishIcon from '@mui/icons-material/Publish';
import { useNavigate } from 'react-router-dom';
import {
  ArrowClockwiseIcon,
  PencilSimpleIcon,
  TrashIcon,
  GlobeHemisphereWestIcon,
  BrowserIcon,
} from '@phosphor-icons/react';
import { useSceneStore } from '../store/sceneStore';
import type { SceneDSL } from '../types/scene';
import { EditWebsiteInfoDialog } from '../components/EditWebsiteInfoDialog';
import { UnpublishIcon } from '../components/UnpublishIcon';

/// 已发布网站页面：列出所有 status=published 的场景。
/// 部署入口统一收敛到「站点」页面，这里只提供编辑/取消发布/信息维护。
export function PublishedSitesPage() {
  const navigate = useNavigate();
  const { scenes, isLoading, loadScenes, unpublishScene, deleteScene, setActiveScene } = useSceneStore();
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' } | null>(null);
  const [editDialog, setEditDialog] = useState<{ open: boolean; scene: SceneDSL | null }>({ open: false, scene: null });

  const publishedScenes = scenes.filter((s) => s.status === 'published');

  const refresh = useCallback(async () => {
    await loadScenes();
  }, [loadScenes]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleEdit = (scene: SceneDSL) => {
    setEditDialog({ open: true, scene });
  };

  const handleOpenBuilder = (scene: SceneDSL) => {
    // 与「我的网站」的「编辑网站」按钮同行为：激活场景并进入可视化编辑器
    setActiveScene(scene.id);
    navigate('/editor');
  };

  const handleUnpublish = async (scene: SceneDSL) => {
    try {
      await unpublishScene(scene.id);
      setSnack({ msg: i18n.t(`pages:PublishedSitesPage.t_1`, { p0: scene.name }), severity: 'success' });
    } catch (err) {
      setSnack({ msg: i18n.t(`pages:PublishedSitesPage.t_2`, { p0: err }), severity: 'error' });
    }
  };

  const handleDelete = async (scene: SceneDSL) => {
    try {
      await deleteScene(scene.id);
      setSnack({ msg: i18n.t(`pages:PublishedSitesPage.t_3`, { p0: scene.name }), severity: 'success' });
    } catch (err) {
      setSnack({ msg: i18n.t(`pages:PublishedSitesPage.t_4`, { p0: err }), severity: 'error' });
    }
  };

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box sx={{ p: 3, height: '100%', overflow: 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3 }}>
        <PublishIcon sx={{ fontSize: 28, color: '#34D399' }} />
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          {i18n.t(`pages:PublishedSitesPage.t_10`)}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>
          ({publishedScenes.length})
        </Typography>
        <Box sx={{ flexGrow: 1 }} />
        <Button
          startIcon={<ArrowClockwiseIcon size={18} />}
          onClick={() => void refresh()}
          size="small"
          variant="outlined"
        >
          {i18n.t(`pages:PublishedSitesPage.t_11`)}
        </Button>
      </Box>

      {publishedScenes.length === 0 ? (
        <Paper
          elevation={0}
          sx={{
            p: 6,
            textAlign: 'center',
            border: '1px dashed',
            borderColor: 'divider',
            borderRadius: 2,
          }}
        >
          <PublishIcon sx={{ fontSize: 48, color: '#94A3B8' }} />
          <Typography variant="body1" color="text.secondary" sx={{ mt: 2 }}>
            {i18n.t(`pages:PublishedSitesPage.t_12`)}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {i18n.t(`pages:PublishedSitesPage.t_13`)}
          </Typography>
          <Button
            variant="contained"
            startIcon={<PencilSimpleIcon size={18} />}
            onClick={() => navigate('/editor')}
            sx={{ mt: 2 }}
          >
            {i18n.t(`pages:PublishedSitesPage.t_14`)}
          </Button>
        </Paper>
      ) : (
        <Grid container spacing={2}>
          {publishedScenes.map((scene) => (
            <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={scene.id}>
              <Card
                sx={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  transition: 'box-shadow 0.2s',
                  '&:hover': { boxShadow: 6 },
                }}
              >
                <Box
                  sx={{
                    height: 160,
                    background: scene.thumbnail
                      ? scene.thumbnail.startsWith('data:') || scene.thumbnail.startsWith('linear-gradient(')
                        ? scene.thumbnail
                        : `url(${scene.thumbnail})`
                      : 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {!scene.thumbnail && (
                    <GlobeHemisphereWestIcon size={48} color="#475569" weight="fill" />
                  )}
                  <Chip
                    label={i18n.t("pages:PublishedSitesPage.s_5")}
                    size="small"
                    sx={{
                      position: 'absolute',
                      top: 8,
                      right: 8,
                      bgcolor: '#34D399',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: 11,
                    }}
                  />
                </Box>
                <CardContent sx={{ flexGrow: 1, pb: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }} noWrap>
                    {scene.name}
                  </Typography>
                  {scene.description && (
                    <Typography variant="body2" color="text.secondary" sx={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                    }}>
                      {scene.description}
                    </Typography>
                  )}
                  {scene.publishedAt && (
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                      {i18n.t(`pages:PublishedSitesPage.t_15`, { p0: new Date(scene.publishedAt * 1000).toLocaleString('zh-CN') })}
                    </Typography>
                  )}
                </CardContent>
                <CardActions sx={{ px: 2, pb: 2, gap: 0.75, alignItems: 'center' }}>
                  {/* 编辑网站 — 与「我的网站」的编辑按钮同行为：进入可视化编辑器 */}
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<BrowserIcon size={14} />}
                    onClick={() => handleOpenBuilder(scene)}
                    sx={{
                      borderRadius: 1.75,
                      textTransform: 'none',
                      fontWeight: 600,
                      fontSize: 12,
                    }}
                  >
                    {i18n.t(`pages:PublishedSitesPage.t_16`)}
                  </Button>
                  <Tooltip title={i18n.t("pages:PublishedSitesPage.s_6")}>
                    <IconButton size="small" onClick={() => handleUnpublish(scene)}>
                      <UnpublishIcon size={20} />
                    </IconButton>
                  </Tooltip>
                  <Box sx={{ flexGrow: 1, minWidth: 0 }} />
                  <Tooltip title={i18n.t("pages:PublishedSitesPage.s_7")}>
                    <IconButton size="small" onClick={() => handleEdit(scene)}>
                      <PencilSimpleIcon size={18} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={i18n.t("pages:PublishedSitesPage.s_8")}>
                    <IconButton size="small" color="error" onClick={() => handleDelete(scene)}>
                      <TrashIcon size={18} />
                    </IconButton>
                  </Tooltip>
                </CardActions>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}

      {/* 编辑网站信息对话框 */}
      <EditWebsiteInfoDialog
        open={editDialog.open}
        scene={editDialog.scene}
        onClose={() => setEditDialog({ open: false, scene: null })}
        onSaved={() => setSnack({ msg: i18n.t("pages:PublishedSitesPage.msg_9"), severity: 'success' })}
      />

      <Snackbar
        open={!!snack}
        autoHideDuration={3000}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={snack?.severity ?? 'info'}
          onClose={() => setSnack(null)}
          sx={{ width: '100%' }}
        >
          {snack?.msg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
