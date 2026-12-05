import i18n from "../core/i18n";
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { FolderOpenIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import { open as openDirectoryDialog } from '@tauri-apps/plugin-dialog';
import type { ProjectProbeDto, SiteBindingDto, SiteSummary } from '../proto';
import type { SceneDSL } from '../types/scene';
import { bindProject, detectProject } from '../core/services/siteBinding.service';

/// 绑定已有项目对话框（M5-B，账本 §6.2）。
///
/// 流程：选站点 → 选目录 → site_detect_project 预览（框架探测 + 外来文件标记）
/// → 选模式（managed 遇外来文件禁选）→ site_bind_project 落库。
/// 绑定语义：site.local_workdir = 项目根；adopted 固定 manifest_only，源码区只读。

interface BindProjectDialogProps {
  open: boolean;
  scene: SceneDSL | null;
  sites: SiteSummary[];
  onClose: () => void;
  /// 绑定成功回调：父层负责同步 scene 元数据 + 刷新 bindings 缓存
  onBound: (binding: SiteBindingDto, siteId: string) => void;
}

const FRAMEWORK_LABEL: Record<string, string> = {
  'static-html': i18n.t("components:BindProjectDialog.s_1"),
  vue: 'Vue',
  react: 'React',
  angular: 'Angular',
  '': i18n.t("components:BindProjectDialog.s_2"),
};

export function BindProjectDialog({ open, scene, sites, onClose, onBound }: BindProjectDialogProps) {
  const activeSites = sites.filter((s) => s.status === 'active');
  const sceneSiteId = (scene?.metadata?.boundSiteId as string | undefined) ?? '';

  const [siteId, setSiteId] = useState(sceneSiteId);
  const [path, setPath] = useState('');
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProjectProbeDto | null>(null);
  const [probeError, setProbeError] = useState('');
  const [mode, setMode] = useState<'managed' | 'adopted'>('adopted');
  const [binding, setBinding] = useState(false);
  const [bindError, setBindError] = useState('');

  // 打开时重置（目标站点默认取场景已绑定站点）
  useEffect(() => {
    if (open) {
      setSiteId(sceneSiteId);
      setPath('');
      setProbe(null);
      setProbeError('');
      setMode('adopted');
      setBindError('');
    }
  }, [open, sceneSiteId]);

  const runDetect = useCallback(async (dir: string) => {
    setProbing(true);
    setProbeError('');
    try {
      const p = await detectProject(dir);
      setProbe(p);
      // 有外来文件时强制 adopted（managed 会被后端拒绝，UI 先行反馈）
      if (p.foreignMarkers.length > 0) setMode('adopted');
    } catch (err) {
      setProbe(null);
      setProbeError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  }, []);

  const handlePick = useCallback(async () => {
    try {
      const selected = await openDirectoryDialog({ directory: true, multiple: false });
      if (typeof selected === 'string' && selected) {
        setPath(selected);
        await runDetect(selected);
      }
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : String(err));
    }
  }, [runDetect]);

  const handleBind = useCallback(async () => {
    if (!siteId || !path) return;
    setBinding(true);
    setBindError('');
    try {
      const result = await bindProject({ siteId, projectRoot: path, mode });
      onBound(result, siteId);
    } catch (err) {
      // Rust 侧报错已"讲人话"（含改法），原样展示
      setBindError(err instanceof Error ? err.message : String(err));
    } finally {
      setBinding(false);
    }
  }, [siteId, path, mode, onBound]);

  const foreign = probe?.foreignMarkers ?? [];
  const managedDisabled = foreign.length > 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{i18n.t("components:BindProjectDialog.s_3")}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {i18n.t(`components:BindProjectDialog.t_12`)}
        </Typography>

        {/* 目标站点 */}
        {sceneSiteId ? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {i18n.t(`components:BindProjectDialog.t_13`)}
            <Box component="span" sx={{ fontWeight: 600, color: 'text.primary', ml: 0.5 }}>
              {activeSites.find((s) => s.id === sceneSiteId)?.name ?? sceneSiteId}
            </Box>
          </Typography>
        ) : activeSites.length === 0 ? (
          <Alert severity="info">
            {i18n.t(`components:BindProjectDialog.t_14`)}
          </Alert>
        ) : (
          <TextField
            select
            label={i18n.t("components:BindProjectDialog.s_4")}
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            size="small"
            fullWidth
          >
            {activeSites.map((site) => (
              <MenuItem key={site.id} value={site.id}>
                {site.name}
                {site.domain ? ` (${site.domain})` : ''}
              </MenuItem>
            ))}
          </TextField>
        )}

        {/* 项目目录 */}
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <TextField
            label={i18n.t("components:BindProjectDialog.s_5")}
            value={path}
            slotProps={{ htmlInput: { readOnly: true } }}
            size="small"
            fullWidth
            placeholder={i18n.t("components:BindProjectDialog.s_6")}
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<FolderOpenIcon size={16} />}
            onClick={() => void handlePick()}
            sx={{ whiteSpace: 'nowrap', textTransform: 'none' }}
          >
            {i18n.t(`components:BindProjectDialog.t_15`)}
          </Button>
          {path && (
            <Button
              size="small"
              startIcon={probing ? <CircularProgress size={14} /> : <MagnifyingGlassIcon size={16} />}
              onClick={() => void runDetect(path)}
              disabled={probing}
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              {i18n.t(`components:BindProjectDialog.t_16`)}
            </Button>
          )}
        </Box>
        {probeError && <Alert severity="error">{probeError}</Alert>}

        {/* 探测结果 */}
        {probe && (
          <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, p: 1.5 }}>
            <Stack
              direction="row"
              spacing={1}
              sx={{ flexWrap: 'wrap', rowGap: 0.75, alignItems: 'center' }}
            >
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {i18n.t(`components:BindProjectDialog.t_17`)}
              </Typography>
              <Chip size="small" label={i18n.t(`components:BindProjectDialog.t_7`, { p0: FRAMEWORK_LABEL[probe.framework] ?? probe.framework })} />
              {probe.hasPackageJson && <Chip size="small" variant="outlined" label="package.json" />}
              {probe.hasIndexHtml && <Chip size="small" variant="outlined" label="index.html" />}
            </Stack>
            {foreign.length > 0 && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {i18n.t(`components:BindProjectDialog.t_18`, { p0: foreign.join('、') })}
              </Alert>
            )}
            {foreign.length === 0 && (
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75 }}>
                {i18n.t(`components:BindProjectDialog.t_19`)}
              </Typography>
            )}
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75 }}>
              可写区：产物将写入 <Box component="code" sx={{ fontSize: 11 }}>{probe.root}/{i18n.t("components:BindProjectDialog.s_8")}/</Box>
              {i18n.t(`components:BindProjectDialog.t_20`)}
            </Typography>
          </Box>
        )}

        {/* 模式选择 */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
            {i18n.t(`components:BindProjectDialog.t_21`)}
          </Typography>
          <RadioGroup value={mode} onChange={(e) => setMode(e.target.value as 'managed' | 'adopted')}>
            <Stack direction="row" spacing={2} divider={<Divider orientation="vertical" />} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                <Radio value="adopted" size="small" />
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {i18n.t(`components:BindProjectDialog.t_22`)}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {i18n.t(`components:BindProjectDialog.t_23`)}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                <Radio value="managed" size="small" disabled={managedDisabled} />
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: managedDisabled ? 'text.disabled' : 'text.primary' }}>
                    {i18n.t(`components:BindProjectDialog.t_24`)}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {managedDisabled ? i18n.t("components:BindProjectDialog.s_9") : i18n.t("components:BindProjectDialog.s_10")}
                  </Typography>
                </Box>
              </Box>
            </Stack>
          </RadioGroup>
        </Box>

        {bindError && <Alert severity="error">{bindError}</Alert>}
        {!path && siteId && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {i18n.t(`components:BindProjectDialog.t_25`)}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} size="small">{i18n.t("components:BindProjectDialog.s_11")}</Button>
        <Button
          onClick={() => void handleBind()}
          variant="contained"
          size="small"
          disabled={!siteId || !path || binding || probing}
          startIcon={binding ? <CircularProgress size={14} color="inherit" /> : null}
        >
          {i18n.t(`components:BindProjectDialog.t_26`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
