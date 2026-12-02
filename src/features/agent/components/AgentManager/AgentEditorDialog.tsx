import { Box, Typography, Paper, IconButton, Button, Select, MenuItem, Slider, Chip, Dialog, DialogTitle, DialogContent, DialogActions, Tooltip, Switch, Checkbox } from '@mui/material';
import {
  RobotIcon, XIcon, FloppyDiskIcon, FolderOpenIcon,
  IdentificationCardIcon, CpuIcon, TextAlignLeftIcon,
  PlusIcon, ArrowUpIcon, ArrowDownIcon, TrashIcon,
} from '@phosphor-icons/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { TFunction } from 'i18next';
import type { EndpointDto, ModelDto } from '../../../../proto/agent';
import { OutlinedField } from './OutlinedField';
import { BRAND, GRADIENT, fieldControlStyle, selectSx, surfaceOf } from './constants';
import type { AgentFormData } from './types';
import { addManyToChain, chainCandidateIds, moveInChain, removeFromChain } from './types';

interface Props {
  editing: AgentFormData | null;
  isExisting: boolean;
  models: ModelDto[];
  endpoints: EndpointDto[];
  enabledModels: ModelDto[];
  triggerTypes: { value: string; label: string }[];
  nameTouched: boolean;
  modelTouched: boolean;
  nameInputRef: Ref<HTMLInputElement>;
  onChange: (next: AgentFormData) => void;
  onCancel: () => void;
  onSave: () => void;
  onNameTouched: () => void;
  onModelTouched: () => void;
  isDark: boolean;
  t: TFunction;
}

/**
 * 分区卡片（刀 101 重做）。三层里取"中层"：卡面比弹窗底抬起一档（surface.card）、
 * 卡内输入框再下沉一档（见 OutlinedField）—— 抬起/凹陷相对出来，才有层次。
 * 旧版青 tint + 青顶条与主色蓝打架，现统一收进蓝系；顶条换成发丝级渐变细线。
 */
function SectionCard({
  icon,
  title,
  description,
  isDark,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string | undefined;
  isDark: boolean;
  children: ReactNode;
}) {
  const s = surfaceOf(isDark);
  return (
    <Box sx={{ mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.2, px: 0.25 }}>
        <Box
          sx={{
            width: 24,
            height: 24,
            borderRadius: 1.75,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: isDark ? 'rgba(96,165,250,0.18)' : 'rgba(37,99,235,0.08)',
            border: `1px solid ${isDark ? 'rgba(96,165,250,0.38)' : 'rgba(37,99,235,0.20)'}`,
            flexShrink: 0,
          }}
        >
          {icon}
        </Box>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 13.5, letterSpacing: 0.2 }}>
          {title}
        </Typography>
        {description && (
          <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 11, ml: 0.5 }} noWrap>
            {description}
          </Typography>
        )}
      </Box>
      <Paper
        elevation={isDark ? 0 : 1}
        sx={{
          borderRadius: 2.5,
          overflow: 'hidden',
          border: `1px solid ${s.cardBorder}`,
          bgcolor: s.card,
          backgroundImage: 'none',
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(15,23,42,0.06), 0 8px 24px rgba(15,23,42,0.05)',
        }}
      >
        <Box sx={{ height: 2, background: GRADIENT, opacity: 0.85 }} />
        <Box sx={{ p: { xs: 2, sm: 2.5 } }}>{children}</Box>
      </Paper>
    </Box>
  );
}

/** 滑块小工具：极值 + 当前值 Chip。 */
function SliderField({
  label,
  value,
  min,
  max,
  step,
  isDark,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  isDark: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <Box sx={{ mb: 0.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {label}
          <Box component="span" sx={{ color: 'text.disabled', ml: 0.75, fontSize: 10.5, fontFamily: 'monospace' }}>
            {min}–{max}
          </Box>
        </Typography>
        <Chip
          label={value}
          size="small"
          sx={{
            height: 20,
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'monospace',
            bgcolor: isDark ? 'rgba(96,165,250,0.14)' : 'rgba(37,99,235,0.10)',
            color: BRAND,
          }}
        />
      </Box>
      {/* 取证：两套量程并排时端点 marks 会挤成"2 1"、还把内容撑出横向溢出 ⇒ 量程写进标签行 */}
      <Slider
        value={value}
        onChange={(_, v) => onChange(v as number)}
        min={min}
        max={max}
        step={step}
        size="small"
        aria-label={label}
        sx={{
          color: BRAND,
          mt: 1,
          // 取证：rail 与 track 同为实心蓝 ⇒ 全长一个色、看不出取到哪（rail 压到 26%）；
          // mx:0.25 正是那 4px 横向溢出的来源 ⇒ 归零
          mx: 0,
          '& .MuiSlider-rail': { opacity: 0.26 },
          '& .MuiSlider-thumb': { boxShadow: `0 0 0 1px ${isDark ? 'rgba(11,18,32,0.9)' : 'rgba(255,255,255,0.9)'}` },
        }}
      />
    </Box>
  );
}

/** 智能体编辑器对话框：基本信息 / 模型与执行 / 系统提示词。 */
export function AgentEditorDialog({
  editing,
  isExisting,
  models,
  endpoints,
  enabledModels,
  triggerTypes,
  nameTouched,
  modelTouched,
  nameInputRef,
  onChange,
  onCancel,
  onSave,
  onNameTouched,
  onModelTouched,
  isDark,
  t,
}: Props) {
  // r210 · 批量勾选面板的局部 UI 态：勾选不碰表单，点「加入备用链」才落进 editing
  const [pickerOpen, setPickerOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Dialog
      open={!!editing}
      onClose={onCancel}
      maxWidth="md"
      fullWidth
      scroll="paper"
      slotProps={{
        paper: {
          sx: {
            borderRadius: 3,
            overflow: 'hidden',
            backgroundImage: 'none',
            bgcolor: isDark ? '#0B1220' : '#F4F7FB',
            // 真机取证（两轮实测）：全局主题给所有弹窗刷了青边（AppTheme MuiDialog.paper border），
            // 与本页蓝系打架。全局覆写动不得（所有弹窗共用）⇒ 本弹窗就地覆写，
            // 且必须 !important：浏览器实测普通 sx 压不过 styleOverrides（computed 值逐位未变）。
            border: `1px solid ${isDark ? 'rgba(96,165,250,0.22)' : 'rgba(37,99,235,0.16)'} !important`,
            maxHeight: { xs: '92vh', md: '88vh' },
          },
        },
      }}
    >
      <DialogTitle sx={{ p: 0, position: 'relative' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 3, pt: 2.5, pb: 2, background: isDark ? 'linear-gradient(180deg, rgba(96,165,250,0.07), rgba(96,165,250,0))' : 'linear-gradient(180deg, rgba(37,99,235,0.05), rgba(37,99,235,0))' }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 2,
              background: GRADIENT,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 6px 16px rgba(59,130,246,0.35)',
              flexShrink: 0,
            }}
          >
            <RobotIcon size={22} weight="bold" color="#fff" />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" sx={{ fontSize: 17, fontWeight: 700, lineHeight: 1.2 }}>
              {isExisting ? t('agent.edit_agent') : t('agent.new_agent')}
            </Typography>
            {isExisting && editing?.name && (
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {editing.name}
              </Typography>
            )}
          </Box>
          <IconButton size="small" onClick={onCancel} sx={{ color: 'text.secondary' }}>
            <XIcon size={18} />
          </IconButton>
        </Box>
        <Box sx={{ height: 2, background: GRADIENT, opacity: 0.9 }} />
      </DialogTitle>

      <DialogContent sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 2, sm: 1.5 }, overflowX: 'hidden' }}>
        {/* 基本信息 */}
        <SectionCard
          icon={<IdentificationCardIcon size={15} color={BRAND} weight="bold" />}
          title={t('agent.basic_info')}
          description={t('agent.basic_info_desc')}
          isDark={isDark}
        >
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <OutlinedField
              isDark={isDark}
              label={t('agent.name_label')}
              required
              htmlFor="agent-name-input"
              error={nameTouched && !editing?.name.trim()}
              helperText={nameTouched && !editing?.name.trim() ? t('agent.name_required') : undefined}
            >
              <input
                id="agent-name-input"
                ref={nameInputRef}
                value={editing?.name ?? ''}
                onChange={(e) => onChange({ ...editing!, name: e.target.value })}
                onBlur={onNameTouched}
                placeholder={t('agent.name_placeholder')}
                style={fieldControlStyle}
              />
            </OutlinedField>
            <OutlinedField
              isDark={isDark}
              label={t('agent.model_label')}
              required
              error={modelTouched && !editing?.modelId}
              helperText={modelTouched && !editing?.modelId ? t('agent.model_required') : undefined}
            >
              <Select
                value={editing?.modelId || ''}
                displayEmpty
                variant="standard"
                disableUnderline
                onChange={(e) => {
                  onChange({ ...editing!, modelId: e.target.value || null });
                  onModelTouched();
                }}
                onOpen={onModelTouched}
                sx={selectSx}
              >
                <MenuItem value="" disabled>
                  {t('agent.select_model')}
                </MenuItem>
                {endpoints.flatMap((ep) => {
                  const epModels = enabledModels.filter((m) => m.endpointId === ep.id);
                  if (epModels.length === 0) return [];
                  return [
                    <MenuItem
                      key={`ep-${ep.id}`}
                      disabled
                      sx={{
                        opacity: 1,
                        fontSize: 11,
                        fontWeight: 700,
                        color: 'text.secondary',
                        py: 0.6,
                        borderTop: '1px solid',
                        borderColor: 'divider',
                        mt: 0.5,
                        cursor: 'default',
                      }}
                    >
                      {ep.name}
                      {ep.baseUrl ? ` · ${ep.baseUrl.replace(/^https?:\/\//, '')}` : ''}
                    </MenuItem>,
                    ...epModels.map((model) => (
                      <MenuItem
                        key={model.id}
                        value={model.id}
                        title={`${ep.name}${ep.baseUrl ? ` · ${ep.baseUrl}` : ''}`}
                        sx={{ fontSize: 13 }}
                      >
                        {model.name} ({model.refKey})
                      </MenuItem>
                    )),
                  ];
                })}
              </Select>
            </OutlinedField>
            {/* 刀 98 · 备用模型 = 有序链，**无上限**：主模型撞死自动换下一枚，一枚死透换下一枚。
                老单枚配置在 manager 回显时已升格为链首；保存时链首同步回旧字段。 */}
            <Box sx={{ flex: '1 1 100%' }}>
              <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 12, mb: 1, fontWeight: 600 }}>
                {t('agent.fallback_chain_label')}
              </Typography>
              {/* r209/r210 · 李先生真机口径：＋号在链上方；点开 = **扫描已配置且可联通的模型
                  全量勾选**（不是一枚一枚加）。次序与勾选面板锁都在 fallbackChain.test.ts（源级）。
                  候选口径 = chainCandidateIds（启用+非主+未在链+健康账未标不可达）——
                  联通性用刀 98 落库的健康账判，不在设置弹窗里现场 ping 各家接入点。 */}
              <Button
                size="small"
                startIcon={<PlusIcon size={13} />}
                disabled={!editing || chainCandidateIds(models, editing.modelId, editing.fallbackModelIds ?? []).length === 0}
                onClick={() => { setPickerOpen((o) => !o); setPicked([]); }}
                sx={{
                  color: BRAND, fontWeight: 600, fontSize: 12.5, mb: 0.5, p: 0.5, ml: -1,
                  // 取证：禁用态吃 MUI 的白 30% ⇒ 12px 小字在深底上糊掉
                  '&.Mui-disabled': { color: isDark ? 'rgba(226,232,240,0.42)' : 'rgba(15,23,42,0.36)', opacity: 1 },
                }}
              >
                {t('agent.fallback_add')}
              </Button>
              {pickerOpen && editing && (() => {
                const chain = editing.fallbackModelIds ?? [];
                const candidateIdSet = new Set(chainCandidateIds(models, editing.modelId, chain));
                const candidates = models.filter((m) => candidateIdSet.has(m.id));
                if (candidates.length === 0) {
                  return (
                    <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 11, display: 'block', mb: 1 }}>
                      {t('agent.fallback_picker_none')}
                    </Typography>
                  );
                }
                const endpointName = new Map(endpoints.map((ep) => [ep.id, ep.name]));
                const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
                return (
                  <Box sx={{ border: `1px solid ${surfaceOf(isDark).fieldBorder}`, borderRadius: 2, p: 0.75, mb: 1, maxHeight: 210, overflowY: 'auto', bgcolor: surfaceOf(isDark).field }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, pb: 0.5 }}>
                      <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11 }}>
                        {t('agent.fallback_picker_hint')} · {candidates.length}
                      </Typography>
                      <Button size="small" onClick={() => setPicked(picked.length === candidates.length ? [] : candidates.map((m) => m.id))} sx={{ fontSize: 11, color: BRAND, fontWeight: 700, minWidth: 0, p: 0.5 }}>
                        {picked.length === candidates.length ? t('agent.fallback_picker_clear') : t('agent.fallback_picker_all')}
                      </Button>
                    </Box>
                    {candidates.map((m) => (
                      <Box key={`fbk-${m.id}`} onClick={() => toggle(m.id)} sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.4, borderRadius: 1.5, cursor: 'pointer', '&:hover': { background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' } }}>
                        <Checkbox size="small" checked={picked.includes(m.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(m.id)} sx={{ p: 0.5, '& svg': { fontSize: 15 } }} />
                        <Typography variant="body2" sx={{ fontSize: 12.5, flex: 1, minWidth: 0 }} noWrap>
                          {m.name || m.refKey}
                          <Box component="span" sx={{ color: 'text.disabled', ml: 0.75, fontSize: 11 }}>
                            {m.refKey}{endpointName.get(m.endpointId) ? ` · ${endpointName.get(m.endpointId)}` : ''}
                          </Box>
                        </Typography>
                      </Box>
                    ))}
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 0.5 }}>
                      <Button size="small" onClick={() => { setPickerOpen(false); setPicked([]); }} sx={{ fontSize: 12 }}>
                        {t('agent.fallback_picker_cancel')}
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        disabled={picked.length === 0}
                        onClick={() => {
                          onChange({ ...editing!, fallbackModelIds: addManyToChain(chain, candidates.filter((m) => picked.includes(m.id)).map((m) => m.id)) });
                          setPicked([]); setPickerOpen(false);
                        }}
                        sx={{ fontSize: 12, fontWeight: 700 }}
                      >
                        {t('agent.fallback_picker_confirm')}{picked.length > 0 ? ` (${picked.length})` : ''}
                      </Button>
                    </Box>
                  </Box>
                );
              })()}
              {(editing?.fallbackModelIds ?? []).length === 0 && (
                <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 11, display: 'block', mb: 1 }}>
                  {t('agent.fallback_chain_empty')}
                </Typography>
              )}
              {(editing?.fallbackModelIds ?? []).map((fid, idx) => {
                const chain = editing?.fallbackModelIds ?? [];
                const setChain = (next: string[]) => onChange({ ...editing!, fallbackModelIds: next });
                const takenByOthers = new Set(chain.filter((id, i) => i !== idx && !!id));
                const options = endpoints.flatMap((ep) => {
                  const epModels = models.filter(
                    (m) => m.endpointId === ep.id && m.id !== editing?.modelId && m.enabled && (m.healthStatus !== 'unreachable' || m.id === fid) && (m.id === fid || !takenByOthers.has(m.id)),
                  );
                  if (epModels.length === 0) return [];
                  return [
                    <MenuItem
                      key={`fbc-ep-${ep.id}-${idx}`}
                      disabled
                      sx={{
                        opacity: 1, fontSize: 11, fontWeight: 700, color: 'text.secondary',
                        py: 0.6, borderTop: '1px solid', borderColor: 'divider', mt: 0.5, cursor: 'default',
                      }}
                    >
                      {ep.name}
                      {ep.baseUrl ? ` · ${ep.baseUrl.replace(/^https?:\/\//, '')}` : ''}
                    </MenuItem>,
                    ...epModels.map((m) => (
                      <MenuItem key={`${idx}-${m.id}`} value={m.id} sx={{ fontSize: 13 }}>
                        {m.name || m.refKey}
                      </MenuItem>
                    )),
                  ];
                });
                return (
                  <Box key={`fbc-row-${idx}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75 }}>
                    <Chip label={idx + 1} size="small" sx={{ fontWeight: 800, minWidth: 26, height: 24, fontSize: 11.5, fontFamily: 'monospace', bgcolor: isDark ? 'rgba(96,165,250,0.16)' : 'rgba(37,99,235,0.10)', color: isDark ? BRAND : '#2563EB' }} />
                    <Box sx={{ flex: 1, minWidth: 0, border: `1px solid ${surfaceOf(isDark).fieldBorder}`, borderRadius: 1.5, bgcolor: surfaceOf(isDark).field, overflow: 'hidden', color: 'text.primary' }}>
                      <Select
                        value={fid}
                        displayEmpty
                        variant="standard"
                        disableUnderline
                        onChange={(e) => { const next = [...chain]; next[idx] = e.target.value; setChain(next); }}
                        sx={selectSx}
                      >
                        {options}
                      </Select>
                    </Box>
                    <Tooltip title={t('agent.fallback_move_up')}>
                      <span>
                        <IconButton size="small" disabled={idx === 0} onClick={() => setChain(moveInChain(chain, idx, -1))}>
                          <ArrowUpIcon size={13} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={t('agent.fallback_move_down')}>
                      <span>
                        <IconButton size="small" disabled={idx === chain.length - 1} onClick={() => setChain(moveInChain(chain, idx, 1))}>
                          <ArrowDownIcon size={13} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={t('agent.fallback_remove')}>
                      <IconButton size="small" onClick={() => setChain(removeFromChain(chain, idx))}>
                        <TrashIcon size={13} color="#e5484d" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                );
              })}
            </Box>
            <OutlinedField isDark={isDark} label={t('agent.description_label')}>
              <textarea
                value={editing?.description ?? ''}
                onChange={(e) => onChange({ ...editing!, description: e.target.value })}
                placeholder={t('agent.description_placeholder')}
                rows={4}
                style={{ ...fieldControlStyle, resize: 'vertical', minHeight: 92, lineHeight: 1.5 }}
              />
            </OutlinedField>
          </Box>
        </SectionCard>

        {/* 模型与执行 */}
        <SectionCard
          icon={<CpuIcon size={15} color={BRAND} weight="bold" />}
          title={t('agent.model_config')}
          description={undefined}
          isDark={isDark}
        >
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)' } }}>
              <OutlinedField isDark={isDark} label={t('agent.trigger_type_label')}>
                <Select
                  value={editing?.triggerType ?? 'manual'}
                  variant="standard"
                  disableUnderline
                  onChange={(e) => onChange({ ...editing!, triggerType: e.target.value })}
                  sx={selectSx}
                >
                  {triggerTypes.map((tt) => (
                    <MenuItem key={tt.value} value={tt.value}>
                      {tt.label}
                    </MenuItem>
                  ))}
                </Select>
              </OutlinedField>
            </Box>
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)' }, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
              <Typography variant="body2" sx={{ color: 'text.primary', fontSize: 13 }}>
                {t('agent.auto_confirm_label')}
              </Typography>
              <Switch
                checked={!!editing?.autoConfirm}
                onChange={(e) => onChange({ ...editing!, autoConfirm: e.target.checked })}
                size="small"
                sx={{
                  '& .MuiSwitch-switchBase.Mui-checked': { color: BRAND },
                  '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: BRAND },
                }}
              />
            </Box>
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)' } }}>
              <OutlinedField isDark={isDark} label={t('agent.permission_mode')}>
                <Select
                  value={editing?.permissionMode ?? 'confirm'}
                  variant="standard"
                  disableUnderline
                  onChange={(e) => onChange({ ...editing!, permissionMode: e.target.value })}
                  sx={selectSx}
                >
                  <MenuItem value="confirm">{t('agent.permission_confirm')}</MenuItem>
                  <MenuItem value="auto">{t('agent.permission_auto')}</MenuItem>
                </Select>
              </OutlinedField>
            </Box>
            <Box sx={{ flex: '1 1 100%' }}>
              <OutlinedField
                isDark={isDark}
                label={t('agent.workspace_dir')}
                helperText={t('agent.workspace_dir_helper')}
              >
                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                  <input
                    value={editing?.workspaceDir ?? ''}
                    onChange={(e) => onChange({ ...editing!, workspaceDir: e.target.value })}
                    placeholder={t('agent.workspace_dir_placeholder')}
                    style={{ ...fieldControlStyle, flex: 1 }}
                  />
                  <Tooltip title={t('agent.select_workspace_dir')}>
                    <IconButton
                      size="small"
                      sx={{ mr: 0.5 }}
                      onClick={async () => {
                        try {
                          const selected = await open({
                            directory: true,
                            title: t('agent.select_workspace_dir'),
                          });
                          if (selected && typeof selected === 'string') {
                            onChange({ ...editing!, workspaceDir: selected });
                          }
                        } catch (err) { console.error('AgentManager: operation failed', err); }
                      }}
                    >
                      <FolderOpenIcon size={18} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </OutlinedField>
            </Box>
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)' } }}>
              <SliderField
                isDark={isDark}
                label={t('agent.temperature_label')}
                value={editing?.temperature ?? 0.7}
                min={0}
                max={2}
                step={0.1}
                onChange={(v) => onChange({ ...editing!, temperature: v })}
              />
            </Box>
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)' } }}>
              <SliderField
                isDark={isDark}
                label={t('agent.max_iterations_label')}
                value={editing?.maxIterations ?? 10}
                min={1}
                max={50}
                step={1}
                onChange={(v) => onChange({ ...editing!, maxIterations: v })}
              />
            </Box>
          </Box>
        </SectionCard>

        {/* 系统提示词 */}
        <SectionCard
          icon={<TextAlignLeftIcon size={15} color={BRAND} weight="bold" />}
          title={t('agent.system_prompt_label')}
          description={undefined}
          isDark={isDark}
        >
          <OutlinedField isDark={isDark} label={t('agent.system_prompt_label')}>
            <Box sx={{ position: 'relative' }}>
              <textarea
                value={editing?.systemPrompt ?? ''}
                onChange={(e) => onChange({ ...editing!, systemPrompt: e.target.value })}
                placeholder={t('agent.system_prompt_placeholder')}
                rows={6}
                style={{ ...fieldControlStyle, fontFamily: 'monospace', fontSize: 12.5, lineHeight: 1.65, resize: 'vertical', minHeight: 132 }}
              />
              <Typography
                variant="caption"
                sx={{
                  position: 'absolute',
                  right: 10,
                  bottom: 8,
                  fontSize: 10.5,
                  fontWeight: 600,
                  fontFamily: 'monospace',
                  color: 'text.secondary',
                  bgcolor: surfaceOf(isDark).inset,
                  border: `1px solid ${surfaceOf(isDark).fieldBorder}`,
                  borderRadius: 1,
                  px: 0.75,
                  pointerEvents: 'none',
                }}
              >
                {(editing?.systemPrompt ?? '').length} chars
              </Typography>
            </Box>
          </OutlinedField>
        </SectionCard>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2, gap: 1.5, borderTop: `1px solid ${isDark ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.16)'}`, bgcolor: isDark ? 'rgba(148,163,184,0.03)' : 'rgba(248,250,252,0.85)' }}>
        <Button
          onClick={onCancel}
          sx={{
            textTransform: 'none',
            color: 'text.secondary',
            border: '1px solid',
            borderColor: 'divider',
            fontSize: 13,
            px: 2.5,
            py: 0.8,
            '&:hover': { borderColor: 'text.secondary', bgcolor: 'action.hover' },
          }}
        >
          {t('agent.cancel')}
        </Button>
        <Button
          variant="contained"
          startIcon={<FloppyDiskIcon size={16} weight="bold" />}
          onClick={onSave}
          disabled={!editing || !editing.name.trim() || !editing.modelId}
          sx={{
            background: GRADIENT,
            textTransform: 'none',
            fontSize: 13,
            px: 3,
            py: 1,
            boxShadow: '0 4px 14px rgba(59,130,246,0.35)',
            '&:hover': { boxShadow: '0 6px 18px rgba(59,130,246,0.5)', background: GRADIENT },
            // 取证：禁用态半透明渐变 + MUI 默认字色 ⇒ 真机上"按钮像消失了一半"
            '&.Mui-disabled': {
              background: isDark ? 'rgba(148,163,184,0.10)' : 'rgba(100,116,139,0.10)',
              color: isDark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.38)',
              border: `1px solid ${isDark ? 'rgba(148,163,184,0.18)' : 'rgba(100,116,139,0.20)'}`,
              boxShadow: 'none',
            },
          }}
        >
          {t('agent.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}