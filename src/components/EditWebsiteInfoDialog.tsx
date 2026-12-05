import i18n from "../core/i18n";
import { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  CircularProgress,
  Alert,
  Chip,
} from '@mui/material';
import { useSceneStore } from '../store/sceneStore';
import type { SceneDSL } from '../types/scene';
import { sceneApi } from '../services/tauri/sceneApi';
import { logger } from '../utils/logger';
import { FloatingLabelField } from './FloatingLabelField';
import { FRAMEWORK_CARD_OPTIONS } from './codegen/FrameworkSelectDialog';
import { DEFAULT_CODEGEN_FRAMEWORK, readSceneFramework } from '../services/frameworkPreference';
import { resolveProjectDirName } from '../codegen/scaffold/utils';

/** 与 codegen buildContext 同口径的 npm 包名归一化（小写 + 非 a-z0-9 → 短横线）。 */
function toSlug(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// 8 个预设渐变封面
const COVER_GRADIENTS = [
  'linear-gradient(135deg, #6366F1 0%, #818CF8 100%)',
  'linear-gradient(135deg, #0EA5E9 0%, #38BDF8 100%)',
  'linear-gradient(135deg, #34D399 0%, #6EE7B7 100%)',
  'linear-gradient(135deg, #F59E0B 0%, #FCD34D 100%)',
  'linear-gradient(135deg, #EF4444 0%, #F87171 100%)',
  'linear-gradient(135deg, #8B5CF6 0%, #A78BFA 100%)',
  'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
  'linear-gradient(135deg, #EC4899 0%, #F472B6 100%)',
];

function getDefaultGradient(sceneId: string): string {
  let hash = 0;
  for (let i = 0; i < sceneId.length; i++) {
    hash = (hash * 31 + sceneId.charCodeAt(i)) | 0;
  }
  return COVER_GRADIENTS[Math.abs(hash) % COVER_GRADIENTS.length];
}

interface EditWebsiteInfoDialogProps {
  open: boolean;
  scene: SceneDSL | null;
  onClose: () => void;
  onSaved?: () => void;
}

export function EditWebsiteInfoDialog({ open, scene, onClose, onSaved }: EditWebsiteInfoDialogProps) {
  const updateScene = useSceneStore((s) => s.updateScene);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [cover, setCover] = useState<string>(COVER_GRADIENTS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 第三十四轮：编辑态只回显代码模板（新建时锁定的单卡，与新建的四选一严格区分）。
  // 绑定站点/工作目录不在此显示——绑定走网站列表专门的「绑定站点」按钮。
  const lockedFramework = readSceneFramework(scene);
  const framework = FRAMEWORK_CARD_OPTIONS.find(
    (f) => f.id === (lockedFramework ?? DEFAULT_CODEGEN_FRAMEWORK),
  ) ?? FRAMEWORK_CARD_OPTIONS[0];

  // 对话框打开时填充当前值
  useEffect(() => {
    if (open && scene) {
      setName(scene.name || '');
      setDescription(scene.description || '');
      setSlug(typeof scene.metadata?.projectSlug === 'string' ? scene.metadata.projectSlug : '');
      setCover(scene.thumbnail || getDefaultGradient(scene.id));
      setError(null);
    }
  }, [open, scene]);

  /**
   * 名称联动：目录改名（2026-11-23 用户要求）。
   * 若绑定目录的文件夹名恰好等于「旧名称」或「旧英文标识（原始/归一化形式）」，
   * 说明这个目录就是当年按名称建的 → 保存新名称后把磁盘目录一并 mv 过去，
   * 并同步 metadata.localWorkDir 与绑定站点的 local_workdir。
   * 用户自建的无关目录名不匹配任何旧值 → 绝不动（只改 DB）。
   */
  const syncWorkdirName = useCallback(async (savedScene: SceneDSL): Promise<void> => {
    if (!scene) return;
    const oldDir = typeof scene?.metadata?.localWorkDir === 'string' ? scene.metadata.localWorkDir : '';
    if (!oldDir) return;
    const sep = oldDir.lastIndexOf('/');
    if (sep <= 0 || sep === oldDir.length - 1) return;
    const oldDirName = oldDir.slice(sep + 1);
    const parent = oldDir.slice(0, sep);

    const oldName = (scene.name || '').trim();
    const oldSlugRaw = typeof scene.metadata?.projectSlug === 'string' ? scene.metadata.projectSlug.trim() : '';
    const oldSlugNorm = toSlug(oldSlugRaw);

    // 目录名与哪个旧值同源，新目录名就跟哪个新值
    let newDirName: string | null = null;
    if (oldName && oldDirName === oldName) {
      newDirName = (savedScene.name || '').trim();
    } else if (oldSlugRaw && (oldDirName === oldSlugRaw || oldDirName === oldSlugNorm)) {
      newDirName = toSlug(typeof savedScene.metadata?.projectSlug === 'string' ? savedScene.metadata.projectSlug : '');
    }
    if (!newDirName || newDirName === oldDirName || newDirName.includes('/')) return;

    const newDir = `${parent}/${newDirName}`;
    try {
      await sceneApi.renameWorkdir(oldDir, newDir);
    } catch (err) {
      console.warn('[EditWebsiteInfoDialog] workdir rename failed, binding kept at old path:', err);
      return;
    }

    // 目录挪好了：把绑定指到新路径（update_scene 会校验 + project 新 scene.json）
    try {
      await updateScene(savedScene.id, {
        metadata: { ...(savedScene.metadata ?? {}), localWorkDir: newDir },
      });
      // 双向同步的另一半：绑定站点跟着改 local_workdir
      const boundSiteId = savedScene.metadata?.boundSiteId;
      if (typeof boundSiteId === 'string' && boundSiteId) {
        try {
          const { getSite, updateSite } = await import('../core/services/cms.service');
          const site = await getSite(boundSiteId);
          if (site && site.local_workdir === oldDir) {
            await updateSite({ ...site, local_workdir: newDir });
          }
        } catch (err) {
          console.warn('[EditWebsiteInfoDialog] bound site local_workdir sync failed:', err);
        }
      }
    } catch (err) {
      console.warn('[EditWebsiteInfoDialog] localWorkDir rebinding failed:', err);
    }
  }, [scene, updateScene]);

  /**
   * 产物目录名 + 工程名联动（2026-11-23：目录名 = 英文工程名）。
   *
   * 产物目录不再按代码模板名（react/vue/…）分类 —— 技术栈建站时一次定死，
   * 目录名直接用英文工程名：{workDir}/{projectDirName}/。
   * 保存时依次触发：
   *  1) 目录 mv：旧产物目录（旧工程名目录 / legacy 框架目录如 react/）
   *     改名为新工程名目录（best-effort，目标已存在/旧目录不存在则跳过）；
   *  2) 产物内部工程名字段同步（package.json name / README 首行标题）。
   * projectDirName 计算与 codegen resolveProjectDirName 单源同口径。
   */
  const syncProductName = useCallback(async (savedScene: SceneDSL): Promise<void> => {
    if (!scene) return;
    const workDir = typeof savedScene.metadata?.localWorkDir === 'string' ? savedScene.metadata.localWorkDir : '';
    if (!workDir) return;
    const framework = readSceneFramework(savedScene) ?? DEFAULT_CODEGEN_FRAMEWORK;
    const dirName = resolveProjectDirName(savedScene);
    const targetDir = `${workDir}/${dirName}`;

    // 1) 产物目录改名联动：候选旧目录 = 旧工程名目录 → legacy 框架目录，只迁第一个命中的
    const oldDirName = resolveProjectDirName(scene);
    const candidates = Array.from(new Set([oldDirName, framework])).filter((n) => n && n !== dirName);
    for (const oldName of candidates) {
      try {
        await sceneApi.renameWorkdir(`${workDir}/${oldName}`, targetDir);
        logger.info('EditWebsiteInfoDialog', 'Product dir renamed', { from: `${workDir}/${oldName}`, to: targetDir });
        break; // 旧目录已就位，停止尝试其余候选
      } catch {
        // 旧目录不存在 / 目标已存在：正常状态，尝试下一个候选
      }
    }

    // 2) 产物内部工程名字段同步（幂等，目录不存在时 Rust 侧返回空 touched）
    try {
      const touched = await sceneApi.syncProjectName(targetDir, dirName);
      if (touched.length > 0) {
        logger.info('EditWebsiteInfoDialog', 'Product project name synced', { targetDir, projectName: dirName, touched });
      }
    } catch (err) {
      console.warn('[EditWebsiteInfoDialog] product project-name sync failed:', err);
    }
  }, [scene]);

  const handleSubmit = useCallback(async () => {
    if (!scene || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const nextSlug = slug.trim();
      const nextMetadata: Record<string, unknown> = { ...(scene.metadata ?? {}) };
      // 英文标识写回 metadata；清空即移除（回退 scene.name 转换的既有口径）
      if (nextSlug) nextMetadata.projectSlug = nextSlug;
      else delete nextMetadata.projectSlug;
      const updates: Partial<SceneDSL> = {
        name: name.trim(),
        description: description.trim() || undefined,
        thumbnail: cover || undefined,
        // 保全：绑定站点 / 工作目录 / 模板都挂在 metadata 上，保存时显式带回，
        // 避免"只改名字"的编辑把关键绑定信息抹掉（此处不显示，但仍须保全）。
        metadata: nextMetadata,
      };
      const savedScene = { ...scene, ...updates } as SceneDSL;
      await updateScene(scene.id, updates);
      // 目录 mv 联动：仅在名称/英文名真的变化时触发（mv 不可重复）
      const nameChanged = scene.name !== name.trim();
      const slugChanged = (typeof scene.metadata?.projectSlug === 'string' ? scene.metadata.projectSlug : '') !== slug.trim();
      if (nameChanged || slugChanged) {
        await syncWorkdirName(savedScene);
      }
      // 保存即联动：产物工程名同步是幂等操作，每次保存都触发——
      // 覆盖「英文名早已存进 DB 但产物还没被同步过」的历史场景（2026-11-23 用户实测）。
      await syncProductName(savedScene);
      onSaved?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[EditWebsiteInfoDialog] save failed:', msg);
      setError(msg);
    } finally {
      setSaving(false);
    }
  }, [scene, name, slug, description, cover, updateScene, syncWorkdirName, syncProductName, onSaved, onClose]);

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{i18n.t("components:EditWebsiteInfoDialog.s_1")}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: '20px !important' }}>
          {/* 网站名称 */}
          <FloatingLabelField
            label={i18n.t("components:EditWebsiteInfoDialog.s_2")}
            value={name}
            onChange={setName}
            placeholder={i18n.t("components:EditWebsiteInfoDialog.s_3")}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !saving) void handleSubmit();
            }}
          />

          {/* 英文标识（项目名）：与代码模板名彻底解耦，用户自定义 */}
          <FloatingLabelField
            label={i18n.t("components:EditWebsiteInfoDialog.s_4")}
            value={slug}
            onChange={setSlug}
            placeholder={i18n.t("components:EditWebsiteInfoDialog.s_5")}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !saving) void handleSubmit();
            }}
          />

          {/* 网站描述 */}
          <FloatingLabelField
            label={i18n.t("components:EditWebsiteInfoDialog.s_6")}
            value={description}
            onChange={setDescription}
            placeholder={i18n.t("components:EditWebsiteInfoDialog.s_7")}
            multiline
            rows={2}
          />

          {/* 代码模板回显（只读单卡；新建对话框是四选一，严格区分） */}
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              {i18n.t(`components:EditWebsiteInfoDialog.t_11`)}
            </Typography>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                px: 1.5,
                py: 1,
                borderRadius: 1.5,
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: framework.color,
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 800,
                  fontFamily: 'monospace',
                }}
              >
                {framework.logo}
              </Box>
              <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>
                  {framework.name}
                  <Typography component="span" variant="caption" sx={{ color: 'text.secondary', ml: 1 }}>
                    v{framework.version}
                  </Typography>
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                  {lockedFramework ? i18n.t("components:EditWebsiteInfoDialog.s_8") : i18n.t("components:EditWebsiteInfoDialog.s_9")}
                </Typography>
              </Box>
              {!lockedFramework && <Chip size="small" label={i18n.t("components:EditWebsiteInfoDialog.s_10")} sx={{ fontSize: 10, height: 20 }} />}
            </Box>
          </Box>

          {/* 封面预览 */}
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              {i18n.t(`components:EditWebsiteInfoDialog.t_12`)}
            </Typography>
            <Box
              sx={{
                width: '100%',
                height: 80,
                borderRadius: 1,
                background: cover,
                border: '1px solid',
                borderColor: 'divider',
              }}
            />
          </Box>

          {/* 渐变封面选择 */}
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              {i18n.t(`components:EditWebsiteInfoDialog.t_13`)}
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {COVER_GRADIENTS.map((g) => (
                <Box
                  key={g}
                  onClick={() => setCover(g)}
                  sx={{
                    width: 32,
                    height: 32,
                    borderRadius: 1,
                    background: g,
                    cursor: 'pointer',
                    border: cover === g ? '2px solid #1976d2' : '2px solid transparent',
                    transition: 'border-color 0.15s',
                    '&:hover': { opacity: 0.85 },
                  }}
                />
              ))}
            </Box>
          </Box>

          {error && (
            <Alert severity="error" sx={{ fontSize: 13 }}>
              {error}
            </Alert>
          )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} size="small" disabled={saving}>
          {i18n.t(`components:EditWebsiteInfoDialog.t_14`)}
        </Button>
        <Button
          onClick={() => void handleSubmit()}
          variant="contained"
          size="small"
          disabled={saving || !name.trim()}
          startIcon={saving ? <CircularProgress size={14} color="inherit" /> : null}
        >
          {i18n.t(`components:EditWebsiteInfoDialog.t_15`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
