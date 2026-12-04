/**
 * 件级数据绑定的人手面板（刀 94 · ㉑ 第二段）。
 *
 * 为什么存在：刀 93 开了 `component_bind`/`component_unbind` 之后，绑定只有 AI 一只
 * 手写得进去（`targetProperty` 在 `.tsx` 命中 0）——人既看不到 AI 绑了什么，也解不掉、
 * 改不动。本区补的就是这条腿：列表 + 增删改，写侧与 AI 门**同一对纯函数**
 * （`gateBindingWrite` + `upsertBinding`），于是"同 targetProperty 只留一条"这类
 * 语义不会出现人手一个样、AI 一个样。
 *
 * 人手多出的自由度只有一处：**transform 可填**。闸门对 AI 拒收它的理由是
 * "产物端会 new Function 执行"，而闸门注释与回包都承诺了"或让人手在面板里写并自己
 * 负责" —— 这里是那句话的落点；所以字段标黄、写明风险自担，不做二次发明。
 *
 * sourceId 用"输入框 + datalist"而不是硬下拉：绑定 id 本来就是字符串事实源
 * （AI 侧写的就是 id 文本），人也要能直接粘 id；对不在清单里的旧值保留可编辑、
 * 并在行上点名"源不在清单"（AI 门直接拒写陌生 sourceId，人手可保留但要看得见风险）。
 */
import i18n from "../../../core/i18n";
import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useEditorStore } from '../../../store/editorStore';
import {
  BINDING_TYPES,
  gateBindingWrite,
  removeMatchingBindings,
  upsertBinding,
} from '../../../canvasops/componentStyleGate';
import type { DataBinding, SceneComponent } from '../../../types/editor';
import { CollapsibleSection } from '../property/CollapsibleSection';
import { fieldSx } from '../property/sharedStyles';

const SOURCE_DATALIST_ID = 'component-binding-source-list';

/** 缺省共享同一引用：zustand  selector 若每次返回新 []，在 dataSources 未初始化的宿主（含测试）里会造成重渲染风暴 */
const NO_SOURCES: import('../../../types/scene').SceneDataSource[] = [];

interface FormDraft {
  /** null = 新增（走 upsertBinding：同 targetProperty 替换 + 自动生 id）；数字 = 编辑第几行（原地替换、保留原 id，不给无 id 的老行编造假 id） */
  editingIdx: number | null;
  id?: string;
  sourceId: string;
  field: string;
  targetProperty: string;
  type: string;
  transform: string;
}

const EMPTY_FORM: FormDraft = { editingIdx: null, sourceId: '', field: '', targetProperty: '', type: 'value', transform: '' };

/** MUI 9：html 属性走 slotProps.htmlInput（data-testid 只服务测试定位） */
function htmlInputSlot(testId: string, extra?: { list?: string; onKeyDown?: (e: ReactKeyboardEvent) => void }) {
  return { htmlInput: { 'data-testid': testId, ...extra } as never };
}

const inputSx = { ...fieldSx, '& .MuiInputBase-input': { ...fieldSx['& .MuiInputBase-input'], fontSize: 10.5 } };

export function ComponentBindingSection({ component }: { component: SceneComponent }) {
  const dataSources = useEditorStore((s) => s.dataSources ?? NO_SOURCES);
  const updateComponent = useEditorStore((s) => s.updateComponent);

  const rows: DataBinding[] = component.bindings ?? [];
  const [form, setForm] = useState<FormDraft | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setForm(null);
    setError('');
  }, [component.id]);

  const sourceName = (id: string) => dataSources.find((d) => d.id === id)?.name ?? null;
  const knownIds = new Set(dataSources.map((d) => d.id));

  const save = () => {
    if (!form) return;
    // 闸门不吃 transform（它见 transform 必拒 —— 那是给 AI 门的判据），人手在闸门放行后再挂上。
    const g = gateBindingWrite({
      sourceId: form.sourceId,
      field: form.field,
      targetProperty: form.targetProperty,
      type: form.type,
    });
    if (g.errors.length > 0) {
      setError(g.errors.join('；'));
      return;
    }
    const binding = { ...g.binding!, id: form.id ?? '' };
    const tf = form.transform.trim();
    if (tf) binding.transform = tf;
    const list = rows as unknown as Record<string, unknown>[];
    if (form.editingIdx !== null && form.editingIdx >= 0 && form.editingIdx < list.length) {
      // 编辑 = 指哪改哪：原地替换该行，保留它原本的 id（没有 id 就继续没有，不编造假 id）
      const originalId = String(list[form.editingIdx].id ?? '');
      const next = list.map((r, i) => (i === form.editingIdx ? { ...binding, id: originalId } : { ...r }));
      updateComponent(component.id, { bindings: next as unknown as DataBinding[] });
    } else {
      const res = upsertBinding(component.id, list, binding);
      updateComponent(component.id, { bindings: res.next as unknown as DataBinding[] });
    }
    setForm(null);
    setError('');
  };

  const remove = (b: DataBinding) => {
    const { next } = removeMatchingBindings(
      rows as unknown as Record<string, unknown>[],
      b.id
        ? { bindingId: String(b.id) }
        : { targetProperty: String(b.targetProperty ?? ''), type: String(b.type ?? '') },
    );
    updateComponent(component.id, { bindings: next.length > 0 ? (next as unknown as DataBinding[]) : undefined });
    setError('');
  };

  const edit = (b: DataBinding, idx: number) => {
    setError('');
    setForm({
      editingIdx: idx,
      id: String(b.id ?? ''),
      sourceId: String(b.sourceId ?? ''),
      field: String(b.field ?? ''),
      targetProperty: String(b.targetProperty ?? ''),
      type: String(b.type ?? 'value'),
      transform: typeof b.transform === 'string' ? b.transform : '',
    });
  };

  return (
    <CollapsibleSection title={i18n.t(`editor:ComponentBindingSection.t_1`, { p0: rows.length })} defaultExpanded={false}>
      <Typography sx={{ fontSize: 9.5, color: 'text.disabled', mb: 0.5 }}>
        {i18n.t(`editor:ComponentBindingSection.t_10`)}
      </Typography>
      {rows.length === 0 && !form && (
        <Typography sx={{ fontSize: 10, color: 'text.disabled', py: 0.5 }}>
          {i18n.t(`editor:ComponentBindingSection.t_11`)}
        </Typography>
      )}
      {rows.map((b, i) => {
        const name = sourceName(String(b.sourceId ?? ''));
        const unknown = !knownIds.has(String(b.sourceId ?? ''));
        return (
          <Box key={String(b.id ?? `${b.targetProperty}-${i}`)} data-testid="binding-row" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
            <Chip
              label={String(b.type ?? 'value')}
              size="small"
              variant="outlined"
              sx={{ height: 16, fontSize: 9, flexShrink: 0, '& .MuiChip-label': { px: 0.5 } }}
            />
            <Tooltip title={`${b.targetProperty} ← ${name ?? b.sourceId}.${b.field ?? ''}`} arrow enterDelay={400}>
              <Typography sx={{ fontSize: 10, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {String(b.targetProperty)} ← {name ?? String(b.sourceId)}
                {b.field ? `.${b.field}` : ''}
                {unknown ? i18n.t("editor:ComponentBindingSection.s_2") : ''}
              </Typography>
            </Tooltip>
            {typeof b.transform === 'string' && b.transform !== '' && (
              <Tooltip title={i18n.t(`editor:ComponentBindingSection.t_3`, { p0: b.transform })} arrow enterDelay={300}>
                <Chip label="JS" size="small" color="warning" variant="outlined" sx={{ height: 16, fontSize: 9, '& .MuiChip-label': { px: 0.5 } }} />
              </Tooltip>
            )}
            <IconButton size="small" data-testid={`binding-edit-${String(b.id ?? i)}`} onClick={() => edit(b, i)} sx={{ p: 0.2 }}>
              <EditIcon sx={{ fontSize: 12 }} />
            </IconButton>
            <IconButton size="small" data-testid={`binding-del-${String(b.id ?? i)}`} onClick={() => remove(b)} sx={{ p: 0.2, color: 'error.main' }}>
              <DeleteOutlineIcon sx={{ fontSize: 13 }} />
            </IconButton>
          </Box>
        );
      })}

      {!form && (
        <Button size="small" data-testid="binding-add-open" onClick={() => { setForm({ ...EMPTY_FORM }); setError(''); }} sx={{ mt: 0.5, fontSize: 10.5 }}>
          {i18n.t(`editor:ComponentBindingSection.t_12`)}
        </Button>
      )}

      {form && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 0.75, p: 0.75, border: 1, borderColor: 'divider', borderRadius: 1 }}>
          <TextField
            size="small"
            label={i18n.t("editor:ComponentBindingSection.s_4")}
            slotProps={htmlInputSlot('binding-source', { list: SOURCE_DATALIST_ID })}
            value={form.sourceId}
            onChange={(e) => setForm({ ...form, sourceId: e.target.value })}
            sx={inputSx}
          />
          <datalist id={SOURCE_DATALIST_ID}>
            {dataSources.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name || d.id}（{d.dataMode}）
              </option>
            ))}
          </datalist>
          {form.sourceId !== '' && !knownIds.has(form.sourceId) && (
            <Typography sx={{ fontSize: 9.5, color: 'warning.main' }}>
              {i18n.t(`editor:ComponentBindingSection.t_13`)}
            </Typography>
          )}
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            <TextField size="small" label={i18n.t("editor:ComponentBindingSection.s_6")} slotProps={htmlInputSlot('binding-field')} value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })} sx={{ ...inputSx, flex: 1 }} />
            <TextField size="small" label={i18n.t("editor:ComponentBindingSection.s_7")} slotProps={htmlInputSlot('binding-target')} value={form.targetProperty} onChange={(e) => setForm({ ...form, targetProperty: e.target.value })} sx={{ ...inputSx, flex: 1 }} />
          </Box>
          <TextField
            select
            size="small"
            label={i18n.t("editor:ComponentBindingSection.s_8")}
            value={form.type}
            onChange={(e) => setForm({ ...form, type: String(e.target.value) })}
            sx={{ ...inputSx, '& .MuiInputBase-input': { ...fieldSx['& .MuiInputBase-input'], fontSize: 10.5 } }}
          >
            {BINDING_TYPES.map((t) => (
              <MenuItem key={t} value={t} sx={{ fontSize: 10.5 }}>
                {t}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            label={i18n.t("editor:ComponentBindingSection.s_9")}
            slotProps={htmlInputSlot('binding-transform', { onKeyDown: (e) => { if (e.key === 'Enter') save(); } })}
            value={form.transform}
            onChange={(e) => setForm({ ...form, transform: e.target.value })}
            sx={{ ...inputSx, '& .MuiInputLabel-root': { ...fieldSx['& .MuiInputLabel-root'], color: 'warning.main' } }}
          />
          <Box sx={{ display: 'flex', gap: 0.5 } as never}>
            <Button size="small" variant="contained" data-testid="binding-save" onClick={save} sx={{ fontSize: 10.5, py: 0.1 }}>
              {i18n.t(`editor:ComponentBindingSection.t_14`)}
            </Button>
            <Button size="small" data-testid="binding-cancel" onClick={() => { setForm(null); setError(''); }} sx={{ fontSize: 10.5, py: 0.1 }}>
              {i18n.t(`editor:ComponentBindingSection.t_15`)}
            </Button>
          </Box>
        </Box>
      )}
      {error && (
        <Typography data-testid="binding-error" sx={{ fontSize: 9.5, color: 'error.main', mt: 0.5, wordBreak: 'break-all' }}>
          {error}
        </Typography>
      )}
    </CollapsibleSection>
  );
}
