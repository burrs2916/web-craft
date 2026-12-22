/**
 * GlobalConfigWindowPage — 场景级全局配置独立窗口
 *
 * 作为 Tauri WebviewWindow 独立窗口运行，通过 URL 参数接收 sceneId / sceneName。
 * 左侧分组导航 + 右侧表单（ApiConfigForm 按 section 分节渲染），顶部站点名 + 保存。
 *
 * 保存走 sceneStore.updateScene 落库，并广播 `webcraft:api-config-updated` 事件：
 * 主窗口（网站列表 / 编辑器画布）监听该事件热刷新，无需重开页面。
 * 复用已开窗口时 openGlobalConfigWindow 会 emitTo `global-config-open` 切换目标场景。
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import SettingsIcon from '@mui/icons-material/Settings';
import { listen, emit } from '@tauri-apps/api/event';
import { useSearchParams } from 'react-router-dom';
import { useSceneStore } from '../store/sceneStore';
import type { SceneApiConfig } from '../types/scene';
import { createDefaultApiConfig } from '../types/scene';
import { ApiConfigForm, API_CONFIG_SECTIONS, type ApiConfigSectionKey } from '../components/ApiConfigForm';
import logger from '../utils/logger';
import i18n from '../core/i18n';

interface GlobalConfigOpenPayload { sceneId: string; sceneName: string | null }

/** 老场景补齐新字段：缺省键回落默认值（shallow 合并，scene 显式值优先） */
function mergeWithDefaults(saved?: SceneApiConfig): SceneApiConfig {
  return { ...createDefaultApiConfig(), ...(saved ?? {}) };
}

export function GlobalConfigWindowPage() {
  const [searchParams] = useSearchParams();
  const initialSceneId = searchParams.get('sceneId');
  const [sceneName, setSceneName] = useState(searchParams.get('sceneName') || i18n.t('pages:GlobalConfigWindowPage.s_2'));

  const [activeSection, setActiveSection] = useState<ApiConfigSectionKey>('base');
  const [draft, setDraft] = useState<SceneApiConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [snack, setSnack] = useState<{ type: 'success' | 'error' | 'info'; msg: string } | null>(null);

  const sceneIdRef = useRef<string | null>(initialSceneId);
  const draftRef = useRef<SceneApiConfig | null>(null);
  draftRef.current = draft;

  /** 从 sceneStore 载入指定场景的全局配置草稿 */
  const loadDraft = useCallback((sceneId: string) => {
    const sceneStore = useSceneStore.getState();
    const apply = (cfg?: SceneApiConfig, name?: string) => {
      setDraft(mergeWithDefaults(cfg));
      if (name) setSceneName(name);
      setDirty(false);
    };
    const scene = sceneStore.scenes.find((s) => s.id === sceneId);
    if (scene) {
      apply(scene.apiConfig, scene.name);
      return;
    }
    sceneStore.loadScenes().then(() => {
      const s = useSceneStore.getState().scenes.find((x) => x.id === sceneId);
      if (s) {
        apply(s.apiConfig, s.name);
      } else {
        setDraft(null);
        setSnack({ type: 'error', msg: i18n.t('pages:GlobalConfigWindowPage.s_9') });
      }
    }).catch((err) => {
      logger.error('GlobalConfigWindowPage', 'loadScenes failed', { error: err });
      setSnack({ type: 'error', msg: i18n.t('pages:GlobalConfigWindowPage.s_8') });
    });
  }, []);

  // 初次载入
  useEffect(() => {
    if (initialSceneId) loadDraft(initialSceneId);
  }, [initialSceneId, loadDraft]);

  // 复用窗口被再次打开：切换目标场景
  useEffect(() => {
    const unlisten = listen<GlobalConfigOpenPayload>('global-config-open', (event) => {
      const { sceneId, sceneName: name } = event.payload;
      if (!sceneId) return;
      // 有未保存的修改时明示丢弃，不许静默吞掉用户的编辑
      if (draftRef.current && dirty) {
        setSnack({ type: 'info', msg: i18n.t('pages:GlobalConfigWindowPage.s_10') });
      }
      sceneIdRef.current = sceneId;
      loadDraft(sceneId);
      if (name) setSceneName(name);
    });
    return () => { unlisten.then((fn) => fn()); };
  }, [loadDraft, dirty]);

  const handleChange = useCallback((patch: Partial<SceneApiConfig>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  }, []);

  const handleSave = useCallback(async () => {
    const sceneId = sceneIdRef.current;
    const cfg = draftRef.current;
    if (!sceneId || !cfg) return;
    try {
      await useSceneStore.getState().updateScene(sceneId, { apiConfig: cfg });
      setDirty(false);
      setSnack({ type: 'success', msg: i18n.t('pages:GlobalConfigWindowPage.s_4') });
      // 广播给所有窗口：编辑器画布（已有监听）热重载 apiConfig，网站列表据此刷新。
      // 复用 Agent api_set 的既有通道 webcraft:api-config-updated，不另造事件。
      void emit('webcraft:api-config-updated', { sceneId }).catch((e) =>
        logger.warn('GlobalConfigWindowPage', 'api-config-updated emit failed', { error: e }),
      );
    } catch (err) {
      logger.error('GlobalConfigWindowPage', 'save failed', { error: err });
      setSnack({ type: 'error', msg: i18n.t('pages:GlobalConfigWindowPage.s_5') });
    }
  }, []);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {/* 顶部工具栏 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          py: 1,
          borderBottom: 1,
          borderColor: 'divider',
          bgcolor: 'action.hover',
          flexShrink: 0,
        }}
      >
        <SettingsIcon sx={{ fontSize: 18, color: 'primary.main' }} />
        <Typography variant="subtitle1" sx={{ fontWeight: 600, fontSize: 14 }}>
          {i18n.t('pages:GlobalConfigWindowPage.t_1')}
        </Typography>
        <Chip size="small" label={sceneName} variant="outlined" sx={{ height: 22, fontSize: 11, maxWidth: 220 }} />
        {dirty && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ml: 0.5 }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'warning.main' }} />
            <Typography variant="caption" sx={{ fontSize: 10, color: 'text.secondary' }}>
              {i18n.t('pages:GlobalConfigWindowPage.s_6')}
            </Typography>
          </Box>
        )}
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          variant="contained"
          onClick={handleSave}
          disabled={!dirty || !draft}
        >
          {i18n.t('pages:GlobalConfigWindowPage.s_3')}
        </Button>
      </Box>

      {/* 主体：左导航 + 右表单 */}
      {draft ? (
        <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <Box
            sx={{
              width: 150,
              borderRight: 1,
              borderColor: 'divider',
              py: 1.5,
              px: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: 0.5,
              flexShrink: 0,
              overflowY: 'auto',
            }}
          >
            {API_CONFIG_SECTIONS.map((s) => {
              const active = s.key === activeSection;
              return (
                <Box
                  key={s.key}
                  onClick={() => setActiveSection(s.key)}
                  sx={{
                    px: 1.5,
                    py: 0.75,
                    borderRadius: 1,
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: active ? 600 : 400,
                    bgcolor: active ? 'action.selected' : 'transparent',
                    color: active ? 'primary.main' : 'text.secondary',
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  {i18n.t(`components:ApiConfigForm.${s.labelKey}`)}
                </Box>
              );
            })}
          </Box>
          <Box
            sx={{
              flex: 1,
              overflowY: 'auto',
              px: 2.5,
              py: 1.5,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <ApiConfigForm value={draft} onChange={handleChange} section={activeSection} />
          </Box>
        </Box>
      ) : (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            {i18n.t('pages:GlobalConfigWindowPage.s_9')}
          </Typography>
        </Box>
      )}

      {/* 保存结果提示 */}
      <Snackbar
        open={!!snack}
        autoHideDuration={2600}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={snack?.type === 'success' ? 'success' : snack?.type === 'error' ? 'error' : 'info'} onClose={() => setSnack(null)}>
          {snack?.msg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
