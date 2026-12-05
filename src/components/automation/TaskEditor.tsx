import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Menu from '@mui/material/Menu';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Autocomplete from '@mui/material/Autocomplete';
import Divider from '@mui/material/Divider';
import Paper from '@mui/material/Paper';
import { useTranslation } from 'react-i18next';
import {
  PlusIcon,
  TrashIcon,
  PencilSimpleIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  TerminalWindowIcon,
  ArrowsLeftRightIcon,
  RobotIcon,
  HourglassIcon,
  CpuIcon,
  PlayIcon,
  RocketLaunchIcon,
  CopyIcon,
  CaretDownIcon,
  GlobeIcon,
} from '@phosphor-icons/react';
import type {
  AutomationTask,
  StepTypeValue,
  TaskStep,
} from '../../proto/automation';
import type { ConnectionConfig } from '../../proto/connection';
import type { SiteSummary } from '../../proto/cms';
import type { OpsScript } from '../../proto/ops';
import { newStep, newStepId } from './taskEditorShared';
import { StepEditor } from './StepEditor';
import { listReverseJobs, type ReverseJobQueueEntry } from '../../reverse/pipeline/artifactIo';
import { jobQueueLabel } from '../../reverse/pipeline/wizardModel';
const STEP_TYPE_ICON: Record<string, React.ElementType> = {
  remote_exec: TerminalWindowIcon,
  local_shell: TerminalWindowIcon,
  sftp_transfer: ArrowsLeftRightIcon,
  delay: HourglassIcon,
  local_build: CpuIcon,
  deploy: RocketLaunchIcon,
  http: GlobeIcon,
  agent_task: RobotIcon,
};

interface TaskEditorProps {
  open: boolean;
  task: AutomationTask | null;
  connections: ConnectionConfig[];
  sites: SiteSummary[];
  scripts: OpsScript[];
  onClose: () => void;
  onSaved: (task: AutomationTask) => void;
}


function fmtStepSummary(step: TaskStep): string {
  switch (step.type) {
    case 'remote_exec':
    case 'local_shell':
      return step.command ?? '';
    case 'sftp_transfer':
      return `${step.direction ?? 'upload'} ${step.localPath ?? '?'} → ${step.remotePath ?? '?'}`;
    case 'delay':
      return `sleep ${step.seconds ?? 0}s`;
    case 'deploy':
      return i18n.t(`components:TaskEditor.t_1`, { p0: step.siteId ?? '' });
    default:
      return '';
  }
}

export function TaskEditor({ open, task, connections, sites, scripts, onClose, onSaved }: TaskEditorProps) {
  const { t } = useTranslation('automation');
  const isNew = !task || task.id == null || task.id === '';

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [connectionIds, setConnectionIds] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [notify, setNotify] = useState(false);
  const [runOnStartup, setRunOnStartup] = useState(false);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [editingStep, setEditingStep] = useState<TaskStep | null>(null);
  const [scriptPickerOpen, setScriptPickerOpen] = useState(false);
  const [scriptSearch, setScriptSearch] = useState('');
  const [error, setError] = useState('');
  // 周期调度（保证工作连续性）
  const [scheduleKind, setScheduleKind] = useState<string>('off');
  const [scheduleIntervalSecs, setScheduleIntervalSecs] = useState<number>(3600);
  const [scheduleAtMinute, setScheduleAtMinute] = useState<number>(0);
  // 反推作业关联（账本第二十轮）：非空时每次 run 的结论回写该作业 LEDGER，任务链与跨会话账本同链
  const [reverseJobId, setReverseJobId] = useState<string>('');
  // M10-3b：作业候选（app 数据根 + 各站点工作目录的发现面，与 AI job_list 同源）；
  // 拉取失败静默为空表——手输永远可用，下拉只是省掉"记住 jobId"这件人肉事。
  const [jobOptions, setJobOptions] = useState<ReverseJobQueueEntry[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    listReverseJobs()
      .then((r) => { if (alive) setJobOptions(r.resumeQueue ?? []); })
      .catch(() => { if (alive) setJobOptions([]); });
    return () => { alive = false; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (task) {
      setName(task.name);
      setDescription(task.description);
      setConnectionIds(task.connection_ids ?? []);
      setEnabled(task.enabled ?? true);
      setNotify(task.notify ?? false);
      setRunOnStartup(task.run_on_startup ?? false);
      setSteps(task.steps ?? []);
      setScheduleKind(task.schedule_kind ?? 'off');
      setScheduleIntervalSecs(task.schedule_interval_secs ?? 3600);
      setScheduleAtMinute(task.schedule_at_minute ?? 0);
      setReverseJobId(task.reverse_job_id ?? '');
    } else {
      setName('');
      setDescription('');
      setConnectionIds([]);
      setEnabled(true);
      setNotify(false);
      setRunOnStartup(false);
      setSteps([]);
      setScheduleKind('off');
      setScheduleIntervalSecs(3600);
      setScheduleAtMinute(0);
      setReverseJobId('');
    }
    setEditingStep(null);
    setError('');
  }, [open, task]);

  const stepOrder = useMemo(
    () => steps.map((_, i) => i),
    [steps],
  );

  const selectedConnections = useMemo(
    () => connections.filter((c) => connectionIds.includes(c.id)),
    [connections, connectionIds],
  );

  const submit = () => {
    if (!name.trim()) return setError(t('requireName'));
    if (connectionIds.length === 0) return setError(t('requireConnection'));
    if (steps.length === 0) return setError(t('requireStep'));
    const now = Date.now();
    const payload: AutomationTask = {
      id: task?.id ?? '',
      name: name.trim(),
      description: description.trim(),
      connection_ids: connectionIds,
      steps,
      notify,
      run_on_startup: runOnStartup,
      enabled,
      last_run_at: task?.last_run_at ?? null,
      created_at: task?.created_at ?? now,
      updated_at: now,
      schedule_kind: scheduleKind,
      schedule_interval_secs: scheduleIntervalSecs,
      schedule_at_minute: scheduleAtMinute,
      reverse_job_id: reverseJobId.trim(),
    };
    onSaved(payload);
  };

  const move = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= steps.length) return;
    setSteps((s) => {
      const next = [...s];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  // 从模板快速添加步骤
  const [addMenuAnchor, setAddMenuAnchor] = useState<null | HTMLElement>(null);
  const openAddMenu = (e: React.MouseEvent<HTMLElement>) => setAddMenuAnchor(e.currentTarget);
  const closeAddMenu = () => setAddMenuAnchor(null);

  const addStepFromTemplate = (type: StepTypeValue, template?: Partial<TaskStep>) => {
    const step = newStep(type);
    if (template) {
      Object.assign(step, template, { id: step.id });
    }
    setEditingStep(step);
    closeAddMenu();
  };

  const duplicateStep = (index: number) => {
    setSteps((s) => {
      const original = s[index];
      const copy: TaskStep = { ...original, id: newStepId(), name: i18n.t(`components:TaskEditor.t_2`, { p0: original.name }) };
      const next = [...s];
      next.splice(index + 1, 0, copy);
      return next;
    });
  };

  // 从脚本库选择脚本，生成 remote_exec 步骤
  const addStepFromScript = (script: OpsScript) => {
    const step = newStep('remote_exec');
    step.name = script.name;
    step.command = script.script || '';
    step.timeoutSecs = script.timeoutSecs || 300;
    setEditingStep(step);
    setScriptPickerOpen(false);
    setScriptSearch('');
  };

  const persistStep = (step: TaskStep) => {
    setSteps((s) => {
      const idx = s.findIndex((x) => x.id === step.id);
      if (idx < 0) return [...s, step];
      const next = [...s];
      next[idx] = step;
      return next;
    });
    setEditingStep(null);
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>
          {isNew ? t('editor.newTitle') : t('editor.editTitle')}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <TextField
              size="small"
              label={t('editor.name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <TextField
              size="small"
              label={t('editor.description')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Box>

          <Autocomplete
            multiple
            size="small"
            options={connections}
            value={selectedConnections}
            getOptionLabel={(o) => o.name}
            onChange={(_, val) => setConnectionIds(val.map((c) => c.id))}
            renderInput={(params) => (
              <TextField {...params} label={t('editor.connections')} placeholder={t('editor.connectionsHint')} />
            )}
            renderValue={(val) => (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {val.map((opt) => (
                  <Chip
                    key={opt.id}
                    size="small"
                    label={opt.name}
                    onDelete={() => setConnectionIds((ids) => ids.filter((id) => id !== opt.id))}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                ))}
              </Box>
            )}
          />

          <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
            <FormControlLabel
              control={<Switch size="small" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />}
              label={t('editor.enabled')}
            />
            <FormControlLabel
              control={<Switch size="small" checked={runOnStartup} onChange={(e) => setRunOnStartup(e.target.checked)} />}
              label={t('editor.runOnStartup')}
            />
            <FormControlLabel
              control={<Switch size="small" checked={notify} onChange={(e) => setNotify(e.target.checked)} />}
              label={t('editor.notify')}
            />
          </Box>

          <Divider />

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {t('editor.schedule')}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              <TextField
                size="small"
                select
                label={t('editor.scheduleKind')}
                value={scheduleKind}
                onChange={(e) => setScheduleKind(e.target.value)}
              >
                <MenuItem value="off">{t('editor.scheduleOff')}</MenuItem>
                <MenuItem value="interval">{t('editor.scheduleInterval')}</MenuItem>
                <MenuItem value="daily">{t('editor.scheduleDaily')}</MenuItem>
                <MenuItem value="hourly">{t('editor.scheduleHourly')}</MenuItem>
              </TextField>
              {scheduleKind === 'interval' && (
                <TextField
                  size="small"
                  type="number"
                  label={t('editor.scheduleIntervalSecs')}
                  value={scheduleIntervalSecs}
                  onChange={(e) => setScheduleIntervalSecs(Math.max(1, Number(e.target.value) || 1))}
                  helperText={t('editor.scheduleIntervalHint')}
                />
              )}
              {scheduleKind === 'daily' && (
                <TextField
                  size="small"
                  type="number"
                  label={t('editor.scheduleDailyMinute')}
                  value={scheduleAtMinute}
                  onChange={(e) => setScheduleAtMinute(Math.max(0, Math.min(1439, Number(e.target.value) || 0)))}
                  helperText={t('editor.scheduleDailyHint')}
                />
              )}
              {scheduleKind === 'hourly' && (
                <TextField
                  size="small"
                  type="number"
                  label={t('editor.scheduleHourlyMinute')}
                  value={scheduleAtMinute}
                  onChange={(e) => setScheduleAtMinute(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                  helperText={t('editor.scheduleHourlyHint')}
                />
              )}
            </Box>
            {scheduleKind !== 'off' && (
              <Alert severity="info" sx={{ fontSize: 12 }}>{t('editor.scheduleHint')}</Alert>
            )}
            <Autocomplete
              size="small"
              freeSolo
              options={jobOptions}
              value={reverseJobId}
              inputValue={reverseJobId}
              onInputChange={(_e, v) => setReverseJobId(v ?? '')}
              onChange={(_e, v) => setReverseJobId(typeof v === 'string' ? v : v ? v.jobId : '')}
              getOptionLabel={(o) => (typeof o === 'string' ? o : jobQueueLabel(o))}
              isOptionEqualToValue={(o, v) =>
                (typeof o === 'string' ? o : o.jobId) === (typeof v === 'string' ? v : v.jobId)
              }
              renderOption={(props, o) => {
                const { key, ...rest } = props;
                return (
                  <MenuItem {...rest} key={key}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0 }}>
                      <Typography variant="body2" sx={{ fontFamily: 'Menlo, Monaco, Consolas, monospace' }}>
                        {typeof o === 'string' ? o : o.jobId}
                      </Typography>
                      {typeof o !== 'string' && (
                        <Typography variant="caption" color="text.secondary">
                          {jobQueueLabel(o)}{o.consistency && o.consistency !== 'ok' ? ` · ${o.consistency}` : ''}
                        </Typography>
                      )}
                    </Box>
                  </MenuItem>
                );
              }}
              noOptionsText={t('editor.reverseJobNoOptions')}
              sx={{ mt: 0.5 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('editor.reverseJob')}
                  placeholder={t('editor.reverseJobPlaceholder')}
                  helperText={t('editor.reverseJobHint')}
                  slotProps={{ input: { sx: { fontFamily: 'Menlo, Monaco, Consolas, monospace', fontSize: 12 } } }}
                />
              )}
            />
          </Box>

          <Divider />

          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {t('editor.steps')} ({steps.length})
            </Typography>
            <Button size="small" variant="contained" startIcon={<PlusIcon size={15} />} endIcon={<CaretDownIcon size={12} />} onClick={openAddMenu}>
              {t('editor.addStep')}
            </Button>
            <Menu anchorEl={addMenuAnchor} open={Boolean(addMenuAnchor)} onClose={closeAddMenu}>
              <MenuItem onClick={() => addStepFromTemplate('remote_exec')}>
                <TerminalWindowIcon size={16} style={{ marginRight: 8 }} /> 远程命令
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('local_shell')}>
                <TerminalWindowIcon size={16} style={{ marginRight: 8 }} /> 本地命令
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('sftp_transfer', { direction: 'upload', name: i18n.t("components:TaskEditor.name_3") })}>
                <ArrowsLeftRightIcon size={16} style={{ marginRight: 8 }} /> SFTP 上传
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('sftp_transfer', { direction: 'download', name: i18n.t("components:TaskEditor.name_4") })}>
                <ArrowsLeftRightIcon size={16} style={{ marginRight: 8 }} /> SFTP 下载
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('delay', { seconds: 5, name: i18n.t("components:TaskEditor.name_5") })}>
                <HourglassIcon size={16} style={{ marginRight: 8 }} /> 延时等待
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('local_build', { timeoutSecs: 600, name: i18n.t("components:TaskEditor.name_6") })}>
                <CpuIcon size={16} style={{ marginRight: 8 }} /> 本地构建
              </MenuItem>
              {sites.length > 0 && (
                <MenuItem onClick={() => addStepFromTemplate('deploy', { siteId: sites[0]?.id, name: i18n.t("components:TaskEditor.name_7") })}>
                  <RocketLaunchIcon size={16} style={{ marginRight: 8 }} /> 部署站点
                </MenuItem>
              )}
              <MenuItem onClick={() => addStepFromTemplate('http', { httpMethod: 'GET', name: i18n.t("components:TaskEditor.name_8") })}>
                <GlobeIcon size={16} style={{ marginRight: 8 }} /> HTTP 请求
              </MenuItem>
              <MenuItem onClick={() => addStepFromTemplate('agent_task', { timeoutSecs: 1800, name: i18n.t("components:TaskEditor.name_9") })}>
                <RobotIcon size={16} style={{ marginRight: 8 }} /> AI 助手执行
              </MenuItem>
              <Divider sx={{ my: 0.5 }} />
              <MenuItem onClick={() => { closeAddMenu(); setScriptPickerOpen(true); }}>
                <PlayIcon size={16} style={{ marginRight: 8 }} /> 从脚本库选择...
              </MenuItem>
            </Menu>
          </Box>

          {steps.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>
              {t('editor.noSteps')}
            </Paper>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              {steps.map((s, i) => {
                const Icon = STEP_TYPE_ICON[s.type] ?? TerminalWindowIcon;
                return (
                  <Paper key={s.id} variant="outlined" sx={{ p: 1.25, pl: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Box
                      sx={{ order: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.25, mr: -1 }}
                    >
                      <IconButton size="small" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUpIcon size={14} />
                      </IconButton>
                      <IconButton size="small" disabled={i === stepOrder.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDownIcon size={14} />
                      </IconButton>
                    </Box>
                    <Box sx={{ order: 2 }} color="text.secondary">
                      <Icon size={20} />
                    </Box>
                    <Box sx={{ order: 3, flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                          {s.name}
                        </Typography>
                        <Chip label={t(`stepType.${s.type}`)} size="small" variant="outlined" sx={{ height: 18, fontSize: 10 }} />
                        {s.condition && (
                          <Chip label={t(`condition.${s.condition}`)} size="small" sx={{ height: 18, fontSize: 10 }} />
                        )}
                        {Boolean(s.outputs?.length || s.inputs?.length) && (
                          <Chip
                            label={t('editor.dataFlowChip', { out: s.outputs?.length ?? 0, in: s.inputs?.length ?? 0 })}
                            size="small"
                            variant="outlined"
                            color="primary"
                            sx={{ height: 18, fontSize: 10 }}
                          />
                        )}
                      </Box>
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {fmtStepSummary(s)}
                      </Typography>
                    </Box>
                    <Box sx={{ order: 4, display: 'flex', gap: 0.5 }}>
                      <IconButton size="small" title={i18n.t("components:TaskEditor.s_10")} onClick={() => duplicateStep(i)}>
                        <CopyIcon size={16} />
                      </IconButton>
                      <IconButton size="small" title={t('editor.editStep')} onClick={() => setEditingStep({ ...s })}>
                        <PencilSimpleIcon size={17} />
                      </IconButton>
                      <IconButton
                        size="small"
                        color="error"
                        title={t('editor.deleteStep')}
                        onClick={() => setSteps((st) => st.filter((x) => x.id !== s.id))}
                      >
                        <TrashIcon size={17} />
                      </IconButton>
                    </Box>
                  </Paper>
                );
              })}
            </Box>
          )}

          {isNew && connections.length === 0 && (
            <Alert severity="info">{t('editor.noConnectionsHint')}</Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose}>{t('cancel', { ns: 'common' })}</Button>
        <Button variant="contained" startIcon={<PlayIcon size={15} />} onClick={submit}>
          {t('editor.save')}
        </Button>
      </DialogActions>

      <StepEditor
        open={Boolean(editingStep)}
        step={editingStep}
        sites={sites}
        priorSteps={(() => {
          if (!editingStep) return [];
          const idx = steps.findIndex((x) => x.id === editingStep.id);
          // 新步骤（不在列表，保存后追加到尾部）→ 全部现有步骤都是上游
          return idx < 0 ? steps : steps.slice(0, idx);
        })()}
        onClose={() => setEditingStep(null)}
        onSave={persistStep}
      />

      {/* 脚本库选择对话框 */}
      <Dialog
        open={scriptPickerOpen}
        onClose={() => { setScriptPickerOpen(false); setScriptSearch(''); }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ pb: 1 }}>{i18n.t("components:TaskEditor.s_11")}</DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <Box sx={{ p: 1.5, pb: 1, position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>
            <TextField
              size="small"
              fullWidth
              placeholder={i18n.t("components:TaskEditor.s_12")}
              value={scriptSearch}
              onChange={(e) => setScriptSearch(e.target.value)}
            />
          </Box>
          <Box sx={{ maxHeight: 360, overflowY: 'auto', p: 0.5 }}>
            {scripts
              .filter((s) => !scriptSearch || s.name.includes(scriptSearch) || (s.description || '').includes(scriptSearch))
              .map((s) => (
                <Box
                  key={s.id}
                  onClick={() => addStepFromScript(s)}
                  sx={{
                    p: 1.25,
                    pl: 1.5,
                    borderRadius: 1,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  <PlayIcon size={15} color="text.secondary" />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }} noWrap>
                      {s.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: 11 }}>
                      {s.description || s.category}
                    </Typography>
                  </Box>
                  <Chip
                    label={s.category}
                    size="small"
                    variant="outlined"
                    sx={{ height: 16, fontSize: 9, color: 'text.secondary' }}
                  />
                </Box>
              ))}
            {scripts.filter((s) => !scriptSearch || s.name.includes(scriptSearch) || (s.description || '').includes(scriptSearch)).length === 0 && (
              <Box sx={{ p: 3, textAlign: 'center', color: 'text.secondary', fontSize: 12 }}>
                {i18n.t(`components:TaskEditor.t_13`)}
              </Box>
            )}
          </Box>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

