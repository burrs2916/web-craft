/**
 * 件级样式人手面板（刀 94 · ㉑ 第二段）。
 *
 * 为什么存在：刀 93 给 AI 开了件级样式的门（`component_style_set`），但人手侧
 * `style` / `responsiveOverrides[].style` 在 `.tsx` 里写者仍为 0 —— 人改不了、也清不掉
 * AI 写的样式，「搬完能运营」就少半条腿。本区让人手与 AI 写**同一层、同一半边**：
 * desktop 写基线 `style`，平板/手机跟随画布断点切到覆盖层（写入走
 * `utils/componentStyleWrite.buildStylePatch`，与 realCtx 里 AI 那条路共用一把尺）。
 *
 * 人手和 AI 门的差别只有一条：**删除永远可用**（⑰ 那本账的反面教材 ——
 * 删不掉的字段就是死账）。新增/改值仍过 `gateStyleWrite`：布局键/chrome 键在
 * 画布↔产物两端都会分叉，人从面板写进去也一样是坑，拒收时把理由原样点名；
 * 覆盖段"与基线同值"的冗余检查同 AI 门（白存一份 + 产物端多一条 !important）。
 */
import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useEditorStore } from '../../../store/editorStore';
import { gateStyleWrite, type StyleBreakpoint } from '../../../canvasops/componentStyleGate';
import { buildStylePatch } from '../../utils/componentStyleWrite';
import { formatCSSValue } from '../../../shared/cssValue';
import type { SceneComponent } from '../../../types/editor';
import { CollapsibleSection } from '../property/CollapsibleSection';
import { fieldSx } from '../property/sharedStyles';
import { useTranslation } from 'react-i18next';

const BP_KEY: Record<StyleBreakpoint, string> = { desktop: 'bpDesktop', tablet: 'bpTablet', mobile: 'bpMobile' };

/** MUI 9：html 属性走 slotProps.htmlInput；data-testid 只为测试定位，不参与渲染语义 */
function htmlInputSlot(testId: string, extra?: { list?: string; onKeyDown?: (e: ReactKeyboardEvent) => void }) {
  return { htmlInput: { 'data-testid': testId, ...extra } as never };
}

export function ComponentStyleSection({ component }: { component: SceneComponent }) {
  const { t } = useTranslation();
  const activeBreakpoint = useEditorStore((s) => s.activeBreakpoint);
  const updateComponent = useEditorStore((s) => s.updateComponent);

  const bp: StyleBreakpoint =
    activeBreakpoint === 'tablet' || activeBreakpoint === 'mobile' ? activeBreakpoint : 'desktop';

  const record: Record<string, unknown> =
    ((bp === 'desktop' ? component.style : component.responsiveOverrides?.[bp]?.style) ?? {}) as Record<string, unknown>;
  const keys = Object.keys(record);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDrafts({});
    setNewKey('');
    setNewVal('');
    setError('');
  }, [component.id, bp]);

  const dropDraft = (key: string) =>
    setDrafts((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });

  const writeRecord = (next: Record<string, unknown> | null) => {
    updateComponent(component.id, buildStylePatch(component, bp, next));
  };

  /** 覆盖段拒写"与桌面基线同值"的键（同 AI 门的 redundant-override 判据）；返回 true = 已拦下 */
  const blockedByBaseline = (key: string, value: string): boolean => {
    if (bp === 'desktop') return false;
    const baseVal = component.style?.[key];
    if (baseVal !== undefined && formatCSSValue(key, baseVal) === value) {
      setError(t('editor:styleSection.errSameBaseline'));
      return true;
    }
    return false;
  };

  const commitValue = (key: string) => {
    const draft = drafts[key];
    if (draft === undefined) return;
    const g = gateStyleWrite({ [key]: draft });
    if (g.errors.length > 0 || g.droppedKeys.length > 0) {
      setError([...g.errors, ...g.droppedKeys.map((d) => `${d.key}: ${d.reason}`)].join('；'));
      dropDraft(key);
      return;
    }
    const [acceptedKey, acceptedVal] = Object.entries(g.accepted)[0] as [string, string];
    if (blockedByBaseline(acceptedKey, acceptedVal)) {
      dropDraft(acceptedKey);
      return;
    }
    writeRecord({ ...record, [acceptedKey]: acceptedVal });
    dropDraft(acceptedKey);
    setError('');
  };

  const removeKey = (key: string) => {
    const next = { ...record };
    delete next[key];
    writeRecord(Object.keys(next).length > 0 ? next : null);
    dropDraft(key);
    setError('');
  };

  const addKey = () => {
    const rawKey = newKey.trim();
    if (!rawKey) {
      setError(t('editor:styleSection.errNoKey'));
      return;
    }
    const g = gateStyleWrite({ [rawKey]: newVal });
    if (g.errors.length > 0 || g.droppedKeys.length > 0) {
      setError([...g.errors, ...g.droppedKeys.map((d) => `${d.key}: ${d.reason}`)].join('；'));
      return;
    }
    const [acceptedKey, acceptedVal] = Object.entries(g.accepted)[0] as [string, string];
    if (blockedByBaseline(acceptedKey, acceptedVal)) return;
    writeRecord({ ...record, [acceptedKey]: acceptedVal });
    setNewKey('');
    setNewVal('');
    setError('');
  };

  const baselineCount = Object.keys(component.style ?? {}).length;

  return (
    <CollapsibleSection title={t('editor:styleSection.title', { count: keys.length })} defaultExpanded={false}>
      <Typography sx={{ fontSize: 9.5, color: 'text.disabled', mb: 0.5 }}>
        {t('editor:styleSection.editing', { bp: t(`editor:styleSection.${BP_KEY[bp]}`) })}
        {bp !== 'desktop' && baselineCount > 0 ? t('editor:styleSection.baselineNote', { count: baselineCount }) : ''}
      </Typography>
      {keys.length === 0 && (
        <Typography sx={{ fontSize: 10, color: 'text.disabled', py: 0.5 }}>
          {t('editor:styleSection.empty')}
        </Typography>
      )}
      {keys.map((key) => (
        <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
          <Tooltip title={key} arrow enterDelay={500}>
            <Typography sx={{ fontSize: 10, width: 88, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text.secondary' }}>
              {key}
            </Typography>
          </Tooltip>
          <TextField
            size="small"
            fullWidth
            slotProps={htmlInputSlot(`style-value-${key}`, {
              onKeyDown: (e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              },
            })}
            value={drafts[key] ?? String(record[key] ?? '')}
            onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
            onBlur={() => commitValue(key)}
            sx={{ ...fieldSx, '& .MuiInputBase-input': { ...fieldSx['& .MuiInputBase-input'], fontSize: 10.5 } }}
          />
          <IconButton size="small" data-testid={`style-del-${key}`} onClick={() => removeKey(key)} sx={{ p: 0.2, color: 'error.main' }}>
            <DeleteOutlineIcon sx={{ fontSize: 13 }} />
          </IconButton>
        </Box>
      ))}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.5 }}>
        <TextField
          size="small"
          placeholder={t('editor:styleSection.keyPlaceholder')}
          slotProps={htmlInputSlot('style-new-key')}
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          sx={{ ...fieldSx, width: 88, flexShrink: 0, '& .MuiInputBase-input': { ...fieldSx['& .MuiInputBase-input'], fontSize: 10.5 } }}
        />
        <TextField
          size="small"
          placeholder={t('editor:styleSection.valPlaceholder')}
          slotProps={htmlInputSlot('style-new-val', { onKeyDown: (e) => { if (e.key === 'Enter') addKey(); } })}
          value={newVal}
          onChange={(e) => setNewVal(e.target.value)}
          sx={{ ...fieldSx, flex: 1, '& .MuiInputBase-input': { ...fieldSx['& .MuiInputBase-input'], fontSize: 10.5 } }}
        />
        <IconButton size="small" data-testid="style-add" onClick={addKey} sx={{ p: 0.25 }}>
          <AddIcon sx={{ fontSize: 14 }} />
        </IconButton>
      </Box>
      {error && (
        <Typography data-testid="style-error" sx={{ fontSize: 9.5, color: 'error.main', mt: 0.5, wordBreak: 'break-all' }}>
          {error}
        </Typography>
      )}
    </CollapsibleSection>
  );
}
