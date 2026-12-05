import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import DeleteIcon from '@mui/icons-material/Delete';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import WidgetsIcon from '@mui/icons-material/Widgets';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';

import { useEditorStore } from '../../../store/editorStore';
import { componentRegistry } from '../../registry';
import { isComponentBlockedBySiteMode, SITE_MODE_STATIC_BLOCK_TEXT } from '../../data/backendRequirement';
import { useEffectiveSiteMode } from '../apiPanelShared';
import { useTranslation } from 'react-i18next';
import { getEffectiveTransform } from '../../../types/editor';
import { PanelWrapper } from '../../components/PanelWrapper';
import { CollapsibleSection } from '../property/CollapsibleSection';
import { fieldSx } from '../property/sharedStyles';
import { ComponentConfigPanel } from './ComponentConfigPanel';
import { ComponentStyleSection } from './ComponentStyleSection';
import { ComponentLinksSection } from '../ComponentLinksSection';
import { CompactNumberInput, ZIndexInput } from './inputs';

export { HANDLED_FIELD_TYPES, assertAllFieldTypesHandled } from './fieldTypes';

interface EditorPropertyPanelProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function EditorPropertyPanelContent({
  onNavigateToEvent,
  onNavigateToApi,
}: {
  /** bindingId 非空 → 切 Events Tab 高亮定位；null → 切过去新建（源组件预填） */
  onNavigateToEvent?: (bindingId: string | null) => void;
  /** 切 API Tab 并进入该组件接口编辑 */
  onNavigateToApi?: (compId: string) => void;
}) {
  const selectedIds = useEditorStore((s) => s.selection.selectedIds);
  const { t } = useTranslation();
  const components = useEditorStore((s) => s.components);
  const updateComponent = useEditorStore((s) => s.updateComponent);
  const updateComponentTransform = useEditorStore((s) => s.updateComponentTransform);
  const removeComponent = useEditorStore((s) => s.removeComponent);
  const duplicateComponent = useEditorStore((s) => s.duplicateComponent);
  const reorderComponent = useEditorStore((s) => s.reorderComponent);
  const activeBreakpoint = useEditorStore((s) => s.activeBreakpoint);
  // 后端依赖组件 × 静态站：属性面板如实提示"当前站点用不了"（装配层闭环，与面板置灰/产物降级同口径）
  const siteMode = useEditorStore((s) => s.apiConfig?.siteMode);
  const setApiConfig = useEditorStore((s) => s.setApiConfig);
  // 生效站点性质（显式声明直接采纳，auto 扫全站推断）——form-container 的行为级警示按生效值提示
  const { effective: effectiveSiteMode } = useEffectiveSiteMode();

  const selectedComponents = components.filter((c) => selectedIds.includes(c.id));

  if (selectedComponents.length === 0) {
    return (
      <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <Typography sx={{ fontWeight: 600, fontSize: 12 }}>{t('editor:propertyPanel.title')}</Typography>
        </Box>
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            p: 3,
            gap: 1,
          }}
        >
          <WidgetsIcon sx={{ fontSize: 28, color: 'text.disabled', opacity: 0.4 }} />
          <Typography sx={{ textAlign: 'center', fontSize: 11, color: 'text.secondary' }}>{t('editor:propertyPanel.emptyHint')}</Typography>
          <Typography sx={{ textAlign: 'center', fontSize: 9.5, color: 'text.disabled' }}>{t('editor:propertyPanel.emptyHintSub')}</Typography>
        </Box>
      </Box>
    );
  }

  const comp = selectedComponents[0];
  const definition = componentRegistry.get(comp.type);
  const hasConfig = (definition?.configSchema?.length ?? 0) > 0;
  const sameLayerComps = components.filter((c) => c.layerId === comp.layerId);
  const maxZIndex = sameLayerComps.reduce((max, c) => Math.max(max, c.zIndex), 0);
  const effectiveTransform = getEffectiveTransform(comp, activeBreakpoint);

  return (
    <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ px: 1.25, py: 0.75, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
          <TextField
            value={comp.name}
            size="small"
            fullWidth
            onChange={(e) => updateComponent(comp.id, { name: e.target.value })}
            sx={{
              ...fieldSx,
              '& .MuiInputBase-input': { fontSize: 12, fontWeight: 600, py: 0.2 },
              '& .MuiOutlinedInput-root': { borderRadius: 0.75, pr: 0.5 },
            }}
          />
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ display: 'flex', gap: 0.5, minWidth: 0, alignItems: 'center' }}>
            {/* 组件实例编号（纯数字）——与画布徽标/图层列表同源，
                用户报"3 号组件"，AI 用 component_get {id:"3"} 精确定位 */}
            {comp.code && (
              <Chip
                label={comp.code}
                size="small"
                color="primary"
                sx={{
                  height: 16,
                  fontSize: 9,
                  fontWeight: 700,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  '& .MuiChip-label': { px: 0.5 },
                }}
              />
            )}
            <Chip
              label={definition?.name || comp.type}
              size="small"
              variant="outlined"
              sx={{ height: 16, fontSize: 9, '& .MuiChip-label': { px: 0.5 } }}
            />
          </Box>
          <Box sx={{ display: 'flex', gap: 0 }}>
            <Tooltip title={comp.visible ? t('editor:propertyPanel.hide') : t('editor:propertyPanel.show')} arrow enterDelay={400}>
              <IconButton
                size="small"
                onClick={() => updateComponent(comp.id, { visible: !comp.visible })}
                sx={{ p: 0.2 }}
              >
                {comp.visible ? <VisibilityIcon sx={{ fontSize: 13 }} /> : <VisibilityOffIcon sx={{ fontSize: 13 }} />}
              </IconButton>
            </Tooltip>
            <Tooltip title={comp.locked ? t('editor:propertyPanel.unlock') : t('editor:propertyPanel.lock')} arrow enterDelay={400}>
              <IconButton
                size="small"
                onClick={() => updateComponent(comp.id, { locked: !comp.locked })}
                sx={{ p: 0.2 }}
              >
                {comp.locked ? <LockIcon sx={{ fontSize: 13 }} /> : <LockOpenIcon sx={{ fontSize: 13 }} />}
              </IconButton>
            </Tooltip>
            <Tooltip title={t('editor:propertyPanel.duplicate')} arrow enterDelay={400}>
              <IconButton size="small" onClick={() => duplicateComponent(comp.id)} sx={{ p: 0.2 }}>
                <ContentCopyIcon sx={{ fontSize: 13 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('editor:propertyPanel.delete')} arrow enterDelay={400}>
              <IconButton size="small" onClick={() => removeComponent(comp.id)} sx={{ p: 0.2, color: 'error.main' }}>
                <DeleteIcon sx={{ fontSize: 13 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      </Box>

      {isComponentBlockedBySiteMode(definition, siteMode) && (
        <Alert
          severity="warning"
          sx={{ mx: 1.25, mt: 0.75, py: 0.25, borderRadius: 1 }}
          action={
            <Button
              size="small"
              variant="outlined"
              onClick={() => setApiConfig({ siteMode: "dynamic" })}
              sx={{ fontSize: 10, py: 0.1, px: 0.75, minWidth: 0, whiteSpace: "nowrap" }}
            >
              {t('editor:propertyPanel.reclassify')}
            </Button>
          }
        >
          <Typography sx={{ fontSize: 10.5, lineHeight: 1.4 }}>
            {t('editor:propertyPanel.staticBlockMsg', {
              blockText: SITE_MODE_STATIC_BLOCK_TEXT,
              linkText: definition?.backendRequirement === "auth" ? t('editor:propertyPanel.linkAuth') : t('editor:propertyPanel.linkForm'),
            })}
          </Typography>
        </Alert>
      )}

      {/* form-container × 静态站：行为级警示（组件可用，不拦截）—— 收集/校验/GET 跳转纯前端，
          仅i18n.t("editor:index.s_1")在产物端降级为告警；按生效站点性质提示（显式声明与自动识别同口径） */}
      {comp.type === "form-container" && effectiveSiteMode === "static" && (
        <Alert
          severity="warning"
          sx={{ mx: 1.25, mt: 0.75, py: 0.25, borderRadius: 1 }}
          action={
            <Button
              size="small"
              variant="outlined"
              onClick={() => setApiConfig({ siteMode: "dynamic" })}
              sx={{ fontSize: 10, py: 0.1, px: 0.75, minWidth: 0, whiteSpace: "nowrap" }}
            >
              {t('editor:propertyPanel.reclassify')}
            </Button>
          }
        >
          <Typography sx={{ fontSize: 10.5, lineHeight: 1.4 }}>
            {t('editor:propertyPanel.staticFormWarn')}
          </Typography>
        </Alert>
      )}

      <Box
        sx={{
          flex: 1,
          overflow: 'auto',
          p: 1.25,
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          '&::-webkit-scrollbar': { width: 3 },
          '&::-webkit-scrollbar-thumb': { borderRadius: 2 },
        }}
      >
        <CollapsibleSection title={t('editor:propertyPanel.positionSize')}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.5 }}>
            <CompactNumberInput
              label="X"
              value={effectiveTransform.x}
              onChange={(v) => updateComponentTransform(comp.id, { x: v })}
            />
            <CompactNumberInput
              label="Y"
              value={effectiveTransform.y}
              onChange={(v) => updateComponentTransform(comp.id, { y: v })}
            />
            <CompactNumberInput
              label="W"
              value={effectiveTransform.width}
              onChange={(v) => updateComponentTransform(comp.id, { width: v })}
            />
            <CompactNumberInput
              label="H"
              value={effectiveTransform.height}
              onChange={(v) => updateComponentTransform(comp.id, { height: v })}
            />
          </Box>
          {definition?.capabilities.rotatable && (
            <Box sx={{ mt: 0.5 }}>
              <CompactNumberInput
                label={t('editor:propertyPanel.rotation')}
                value={effectiveTransform.rotation}
                onChange={(v) => updateComponentTransform(comp.id, { rotation: v })}
                adornment="°"
              />
            </Box>
          )}
        </CollapsibleSection>

        <CollapsibleSection title={t('editor:propertyPanel.zOrder')}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.25 }}>
            <Typography sx={{ fontSize: 10.5, color: 'text.secondary' }}>Z-Index</Typography>
            <ZIndexInput value={comp.zIndex} onCommit={(n) => reorderComponent(comp.id, n)} />
            <Box sx={{ flex: 1 }} />
            <Tooltip title={t('editor:propertyPanel.moveUp')} arrow enterDelay={400}>
              <span>
                <IconButton
                  size="small"
                  disabled={comp.zIndex >= maxZIndex}
                  onClick={() => reorderComponent(comp.id, comp.zIndex + 1)}
                  sx={{ p: 0.25 }}
                >
                  <ArrowUpwardIcon sx={{ fontSize: 12 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={t('editor:propertyPanel.moveDown')} arrow enterDelay={400}>
              <span>
                <IconButton
                  size="small"
                  disabled={comp.zIndex <= 0}
                  onClick={() => reorderComponent(comp.id, Math.max(0, comp.zIndex - 1))}
                  sx={{ p: 0.25 }}
                >
                  <ArrowDownwardIcon sx={{ fontSize: 12 }} />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </CollapsibleSection>

        {hasConfig && (
          <>
            <Divider sx={{ borderColor: 'divider', opacity: 0.5 }} />
            <ComponentConfigPanel component={comp} />
          </>
        )}

        {/* 刀 94（㉑ 第二段）：人手与 AI 写同一层 —— 件级样式（默认折叠，不扰既有布局） */}
        <Divider sx={{ opacity: 0.5, borderColor: 'divider' } as never} />
        <ComponentStyleSection component={comp} />

        {/* 关联区：事件 / API 的「先定义、后关联」入口（多选时不展示） */}
        {selectedComponents.length === 1 && (onNavigateToEvent || onNavigateToApi) && (
          <ComponentLinksSection
            componentId={comp.id}
            onNavigateToEvent={(id) => onNavigateToEvent?.(id)}
            onNavigateToApi={() => onNavigateToApi?.(comp.id)}
          />
        )}
      </Box>
    </Box>
  );
}

export function EditorPropertyPanel({
  collapsed,
  onToggle,
  onNavigateToEvent,
  onNavigateToApi,
}: EditorPropertyPanelProps & {
  onNavigateToEvent?: (bindingId: string | null) => void;
  onNavigateToApi?: (compId: string) => void;
}) {
  return (
    <PanelWrapper collapsed={collapsed} onToggle={onToggle} width={280} position="right" borderSide="left">
      <EditorPropertyPanelContent onNavigateToEvent={onNavigateToEvent} onNavigateToApi={onNavigateToApi} />
    </PanelWrapper>
  );
}