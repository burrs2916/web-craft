// TaskEditor 拆分：步骤编辑子对话框（原 TaskEditor.tsx 内部组件，仅主文件消费）。
import i18n from "../../core/i18n";
import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import Divider from '@mui/material/Divider';
import Autocomplete from '@mui/material/Autocomplete';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Chip from '@mui/material/Chip';
import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type {
  OutputSourceValue,
  RetryConfig,
  StepConditionValue,
  StepTypeValue,
  TaskStep,
} from '../../proto/automation';
import type { SiteSummary } from '../../proto/cms';
import type { AgentDto } from '../../proto/agent';
import { listAgents } from '../../core/services/agent.service';
import { CONDITIONS, newStepId, STEP_TYPES, typeToDefaultName, type StepLike } from './taskEditorShared';
import {
  emptyInputDraft,
  emptyOutputDraft,
  inputKeyOptions,
  OUTPUT_SOURCES,
  toWireInputs,
  toWireOutputs,
  upstreamVars,
  validateStepVars,
  type InputDraft,
  type OutputDraft,
} from './stepVars';

export function StepEditor({
  open,
  step,
  sites,
  priorSteps,
  onClose,
  onSave,
}: {
  open: boolean;
  step: TaskStep | null;
  sites: SiteSummary[];
  /** 本步骤之前的有序步骤（新步骤 = 全部现有步骤）；驱动输入引用的候选与悬空校验。 */
  priorSteps: TaskStep[];
  onClose: () => void;
  onSave: (step: TaskStep) => void;
}) {
  const { t } = useTranslation('automation');
  const [draft, setDraft] = useState<StepLike>({ name: '', type: 'remote_exec' });
  const [continueOnFail, setContinueOnFail] = useState(false);
  const [timeoutSecs, setTimeoutSecs] = useState('');
  const [expectStdout, setExpectStdout] = useState('');
  const [expectStderr, setExpectStderr] = useState('');
  const [expectExitCode, setExpectExitCode] = useState('');
  const [hasRetry, setHasRetry] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState('3');
  const [backoffSecs, setBackoffSecs] = useState('2');
  const [outputDrafts, setOutputDrafts] = useState<OutputDraft[]>([]);
  const [inputDrafts, setInputDrafts] = useState<InputDraft[]>([]);
  const [copiedToken, setCopiedToken] = useState('');
  const [error, setError] = useState('');
  // AI 助手步骤：助手清单懒加载（只在用到该类型时拉取，自动化面板不为 agent 拖依赖）
  const [agents, setAgents] = useState<AgentDto[] | null>(null);
  useEffect(() => {
    if (!open || draft.type !== 'agent_task' || agents !== null) return;
    listAgents()
      .then((list) => setAgents(list))
      .catch(() => setAgents([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft.type]);

  useEffect(() => {
    if (!open) return;
    if (step) {
      setDraft({
        name: step.name,
        type: step.type,
        condition: step.condition ?? '',
        command: step.command ?? '',
        localPath: step.localPath ?? '',
        remotePath: step.remotePath ?? '',
        direction: step.direction ?? 'upload',
        seconds: step.seconds ?? 0,
        siteId: step.siteId ?? '',
        agentId: step.agentId ?? '',
      });
      setContinueOnFail(step.continueOnFail ?? false);
      setTimeoutSecs(step.timeoutSecs != null ? String(step.timeoutSecs) : '');
      setExpectStdout(step.expectStdout ?? '');
      setExpectStderr(step.expectStderr ?? '');
      setExpectExitCode(step.expectExitCode != null ? String(step.expectExitCode) : '');
      setHasRetry(Boolean(step.retry));
      setMaxAttempts(String(step.retry?.maxAttempts ?? 3));
      setBackoffSecs(String(step.retry?.backoffSecs ?? 0));
      setOutputDrafts(
        (step.outputs ?? []).map((o) => ({
          name: o.name ?? '',
          type: o.type ?? 'stdout',
          path: o.path ?? '',
          lenient: o.lenient !== false,
        })),
      );
      setInputDrafts(
        (step.inputs ?? []).map((i) => ({
          fromStep: i.fromStep ?? '',
          key: i.key ?? 'stdout',
          asName: i.asName ?? '',
        })),
      );
    }
    setError('');
    setCopiedToken('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  const set = <K extends keyof StepLike>(k: K, v: StepLike[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const patchOutput = (i: number, p: Partial<OutputDraft>) =>
    setOutputDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const patchInput = (i: number, p: Partial<InputDraft>) =>
    setInputDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const copyVar = (token: string) => {
    navigator.clipboard?.writeText(token).catch(() => {});
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(''), 1200);
  };

  const retryConfig: RetryConfig | undefined = hasRetry
    ? { maxAttempts: Math.max(1, Number(maxAttempts) || 1), backoffSecs: Number(backoffSecs) || 0 }
    : undefined;

  // 数据流：校验在 submit 里做，这里只做归一化转换（空 = 不落键，serde default 兜底）
  const wireOutputs = toWireOutputs(outputDrafts);
  const wireInputs = toWireInputs(inputDrafts);

  const payload: TaskStep = {
    ...(step ?? ({} as TaskStep)),
    id: step?.id ?? newStepId(),
    name: draft.name.trim(),
    type: draft.type,
    condition: draft.condition || null,
    continueOnFail,
    retry: retryConfig ?? null,
    timeoutSecs: draft.type === 'delay' ? null : parsePositive(timeoutSecs),
    // agent_task 复用 command 承载「给 AI 助手的指令」（变量渲染对同一字段生效，零特判）；
    // local_build 复用 command 承载可选的自定义构建命令（空 = <包管理器> run build）
    command: draft.type === 'remote_exec' || draft.type === 'local_shell' || draft.type === 'agent_task' || draft.type === 'local_build' ? draft.command ?? '' : null,
    localPath: draft.type === 'sftp_transfer' || draft.type === 'local_build' ? draft.localPath ?? '' : null,
    remotePath: draft.type === 'sftp_transfer' ? draft.remotePath ?? '' : null,
    direction: draft.type === 'sftp_transfer' ? draft.direction ?? 'upload' : null,
    seconds: draft.type === 'delay' ? Math.max(1, Number(draft.seconds) || 1) : null,
    siteId: draft.type === 'deploy' || draft.type === 'local_build' ? draft.siteId ?? '' : null,
    agentId: draft.type === 'agent_task' ? draft.agentId ?? '' : null,
    httpUrl: draft.type === 'http' ? draft.httpUrl ?? '' : null,
    httpMethod: draft.type === 'http' ? draft.httpMethod || 'GET' : null,
    httpBody: draft.type === 'http' ? (draft.httpBody ?? '') : null,
    httpHeaders: draft.type === 'http' ? (draft.httpHeaders ?? '') : null,
    expectStatusCode: draft.type === 'http' && (draft.expectStatusCode ?? 0) > 0 ? draft.expectStatusCode : null,
    expectStdout: expectStdout || null,
    expectStderr: expectStderr || null,
    expectExitCode: expectExitCode !== '' && !Number.isNaN(Number(expectExitCode)) ? Number(expectExitCode) : null,
    // 空数据流不落键（undefined 随 JSON 序列化消失 → Rust serde default 空数组），老任务字节级不变
    inputs: wireInputs.length ? wireInputs : undefined,
    outputs: wireOutputs.length ? wireOutputs : undefined,
  };

  const submit = () => {
    if (!payload.name) return setError(t('editor.requireStepName'));
    if ((payload.type === 'remote_exec' || payload.type === 'local_shell') && !payload.command) {
      return setError(t('editor.requireCommand'));
    }
    if (payload.type === 'agent_task') {
      if (!payload.agentId) return setError(t('editor.requireAgent'));
      if (!payload.command || !payload.command.trim()) return setError(t('editor.requireInstruction'));
    }
    if (payload.type === 'sftp_transfer') {
      if (!payload.localPath || !payload.remotePath) return setError(t('editor.requirePaths'));
    }
    if (payload.type === 'delay' && (!payload.seconds || payload.seconds <= 0)) {
      return setError(t('editor.requireDelay'));
    }
    if (payload.type === 'deploy' && !payload.siteId) {
      return setError(t('editor.requireSite'));
    }
    // local_build：构建根二选一（显式路径 或 站点工作目录），都不给就让它必然空转 → 前端拦下
    if (payload.type === 'local_build' && !payload.localPath?.trim() && !payload.siteId?.trim()) {
      return setError(i18n.t("components:StepEditor.s_1"));
    }
    if (payload.type === 'http' && !payload.httpUrl) {
      return setError(i18n.t("components:StepEditor.s_2"));
    }
    const varErr = validateStepVars(outputDrafts, inputDrafts, priorSteps.map((s) => s.id));
    if (varErr) return setError(t(varErr));
    onSave(payload);
  };

  const isShell = draft.type === 'remote_exec' || draft.type === 'local_shell';

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('editor.stepTitle')}</Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
            <TextField
              size="small"
              label={t('editor.stepType')}
              select
              value={draft.type}
              onChange={(e) => {
                const t0 = e.target.value as StepTypeValue;
                set('type', t0);
                if (!draft.name) set('name', typeToDefaultName(t0));
              }}
            >
              {STEP_TYPES.map((tp) => (
                <MenuItem key={tp} value={tp}>{t(`stepType.${tp}`)}</MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label={t('editor.stepName')}
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
            />
            <TextField
              size="small"
              label={t('editor.condition')}
              select
              value={draft.condition ?? ''}
              onChange={(e) => set('condition', (e.target.value || null) as StepConditionValue | null)}
            >
              {CONDITIONS.map((c) => (
                <MenuItem key={c || 'none'} value={c}>{t(c ? `condition.${c}` : 'condition.none')}</MenuItem>
              ))}
            </TextField>
          </Box>

          {isShell && (
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontSize: 11 }}>
                {t('editor.command')}
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'divider',
                  bgcolor: '#1e1e1e',
                  overflow: 'hidden',
                  '&:focus-within': { borderColor: 'primary.main', boxShadow: 1 },
                }}
              >
                {/* 行号 */}
                <Box
                  sx={{
                    width: 36,
                    flexShrink: 0,
                    py: 1,
                    pr: 0.5,
                    textAlign: 'right',
                    fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
                    fontSize: 12,
                    lineHeight: 1.6,
                    color: '#6a6a6a',
                    bgcolor: '#252526',
                    userSelect: 'none',
                    overflow: 'hidden',
                    borderRight: '1px solid #2d2d2d',
                  }}
                >
                  {Array.from({ length: Math.max((draft.command ?? '').split('\n').length, 2) }, (_, i) => (
                    <div key={i}>{i + 1}</div>
                  ))}
                </Box>
                <textarea
                  value={draft.command ?? ''}
                  onChange={(e) => set('command', e.target.value)}
                  placeholder={t('editor.commandHint')}
                  spellCheck={false}
                  rows={Math.min(Math.max((draft.command ?? '').split('\n').length, 2), 12)}
                  style={{
                    flex: 1,
                    background: 'transparent',
                    color: '#d4d4d4',
                    border: 'none',
                    outline: 'none',
                    padding: '6px 10px',
                    fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
                    fontSize: 12,
                    lineHeight: 1.6,
                    resize: 'vertical',
                    whiteSpace: 'pre',
                    overflow: 'auto',
                    minHeight: 48,
                  }}
                />
              </Box>
            </Box>
          )}

          {draft.type === 'sftp_transfer' && (
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
              <TextField
                size="small"
                label={t('editor.direction')}
                select
                value={draft.direction ?? 'upload'}
                onChange={(e) => set('direction', e.target.value)}
              >
                <MenuItem value="upload">{t('stepType.directionUpload')}</MenuItem>
                <MenuItem value="download">{t('stepType.directionDownload')}</MenuItem>
              </TextField>
              <TextField
                size="small"
                label={t('editor.localPath')}
                value={draft.localPath ?? ''}
                onChange={(e) => set('localPath', e.target.value)}
              />
              <TextField
                size="small"
                label={t('editor.remotePath')}
                value={draft.remotePath ?? ''}
                onChange={(e) => set('remotePath', e.target.value)}
              />
            </Box>
          )}

          {draft.type === 'local_build' && (
            <>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
                <TextField
                  size="small"
                  label={t('editor.localPath')}
                  value={draft.localPath ?? ''}
                  onChange={(e) => set('localPath', e.target.value)}
                  placeholder={i18n.t("components:StepEditor.s_3")}
                  helperText={i18n.t("components:StepEditor.s_4")}
                />
                <Autocomplete
                  size="small"
                  options={sites}
                  value={sites.find((s) => s.id === (draft.siteId ?? '')) ?? null}
                  getOptionLabel={(o) => o.name}
                  onChange={(_, val) => set('siteId', val ? val.id : '')}
                  renderInput={(params) => (
                    <TextField {...params} label={i18n.t("components:StepEditor.s_5")} />
                  )}
                />
              </Box>
              <TextField
                size="small"
                multiline
                minRows={2}
                label={i18n.t("components:StepEditor.s_6")}
                value={draft.command ?? ''}
                onChange={(e) => set('command', e.target.value)}
                placeholder={i18n.t("components:StepEditor.s_7")}
                helperText={i18n.t("components:StepEditor.s_8")}
                sx={{ '& .MuiInputBase-root': { fontFamily: 'Menlo, Monaco, Consolas, monospace' } }}
              />
            </>
          )}

          {draft.type === 'delay' && (
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr', gap: 2 }}>
              <TextField
                size="small"
                type="number"
                label={t('editor.delaySeconds')}
                value={draft.seconds ?? ''}
                onChange={(e) => set('seconds', Number(e.target.value))}
              />
            </Box>
          )}

          {draft.type === 'deploy' && (
            <>
              <Autocomplete
                size="small"
                options={sites}
                value={sites.find((s) => s.id === (draft.siteId ?? '')) ?? null}
                getOptionLabel={(o) => o.name}
                onChange={(_, val) => set('siteId', val ? val.id : '')}
                renderInput={(params) => (
                  <TextField {...params} label={t('editor.site')} placeholder={t('editor.siteHint')} />
                )}
                renderOption={(props, opt) => (
                  <li {...props} key={opt.id}>
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                      <Typography variant="body2">{opt.name}</Typography>
                      {opt.domain ? (
                        <Typography variant="caption" color="text.secondary">{opt.domain}</Typography>
                      ) : null}
                    </Box>
                  </li>
                )}
              />
              <Alert severity="info" sx={{ fontSize: 12 }}>
                {t('editor.deployHint')}
              </Alert>
            </>
          )}

          {draft.type === 'agent_task' && (
            <>
              <Autocomplete
                size="small"
                options={agents ?? []}
                value={(agents ?? []).find((a) => a.id === (draft.agentId ?? '')) ?? null}
                getOptionLabel={(o) => o.name}
                disabled={agents === null}
                onChange={(_, val) => set('agentId', val ? val.id : '')}
                renderInput={(params) => (
                  <TextField {...params} label={t('editor.agent')} placeholder={t('editor.agentHint')} />
                )}
                renderOption={(props, opt) => (
                  <li {...props} key={opt.id}>
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                      <Typography variant="body2">{opt.name}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {opt.modelId ?? t('editor.agentNoModel')}
                        {opt.permissionMode === 'auto' ? ` · ${t('editor.agentAutoPermission')}` : ` · ${t('editor.agentConfirmPermission')}`}
                      </Typography>
                    </Box>
                  </li>
                )}
              />
              <TextField
                size="small"
                multiline
                minRows={3}
                maxRows={10}
                label={t('editor.agentInstruction')}
                value={draft.command ?? ''}
                onChange={(e) => set('command', e.target.value)}
                placeholder={t('editor.agentInstructionHint')}
              />
              <Alert severity="info" sx={{ fontSize: 12 }}>
                {t('editor.agentTaskHint')}
              </Alert>
            </>
          )}

          {draft.type === 'http' && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 1.5 }}>
                <TextField
                  size="small"
                  select
                  label={i18n.t("components:StepEditor.s_9")}
                  value={draft.httpMethod || 'GET'}
                  onChange={(e) => set('httpMethod', e.target.value)}
                >
                  {['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD'].map((m) => (
                    <MenuItem key={m} value={m}>{m}</MenuItem>
                  ))}
                </TextField>
                <TextField
                  size="small"
                  label="URL"
                  value={draft.httpUrl ?? ''}
                  onChange={(e) => set('httpUrl', e.target.value)}
                  placeholder="https://example.com/api"
                />
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontSize: 11 }}>
                  {i18n.t(`components:StepEditor.t_11`)}
                </Typography>
                <textarea
                  value={draft.httpHeaders ?? ''}
                  onChange={(e) => set('httpHeaders', e.target.value)}
                  placeholder='{"Content-Type": "application/json", "Authorization": "Bearer xxx"}'
                  spellCheck={false}
                  rows={2}
                  style={{
                    width: '100%',
                    background: '#1e1e1e',
                    color: '#d4d4d4',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 4,
                    padding: 8,
                    fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
                    fontSize: 12,
                    lineHeight: 1.5,
                    resize: 'vertical',
                    boxSizing: 'border-box',
                  }}
                />
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontSize: 11 }}>
                  {i18n.t(`components:StepEditor.t_12`)}
                </Typography>
                <textarea
                  value={draft.httpBody ?? ''}
                  onChange={(e) => set('httpBody', e.target.value)}
                  placeholder='{"key": "value"}'
                  spellCheck={false}
                  rows={3}
                  style={{
                    width: '100%',
                    background: '#1e1e1e',
                    color: '#d4d4d4',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 4,
                    padding: 8,
                    fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
                    fontSize: 12,
                    lineHeight: 1.5,
                    resize: 'vertical',
                    boxSizing: 'border-box',
                  }}
                />
              </Box>
              <TextField
                size="small"
                type="number"
                label={i18n.t("components:StepEditor.s_10")}
                value={draft.expectStatusCode ?? 0}
                onChange={(e) => set('expectStatusCode', parseInt(e.target.value) || 0)}
              />
            </Box>
          )}

          <Divider />

          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {(isShell || draft.type === 'agent_task') && (
              <TextField
                size="small"
                type="number"
                label={draft.type === 'agent_task' ? t('editor.agentTimeoutSecs') : t('editor.timeoutSecs')}
                value={timeoutSecs}
                onChange={(e) => setTimeoutSecs(e.target.value)}
              />
            )}
            <FormControlLabel
              control={<Switch size="small" checked={continueOnFail} onChange={(e) => setContinueOnFail(e.target.checked)} />}
              label={t('editor.continueOnFail')}
            />
            <FormControlLabel
              control={<Switch size="small" checked={hasRetry} onChange={(e) => setHasRetry(e.target.checked)} />}
              label={t('editor.retry')}
            />
          </Box>

          {hasRetry && (
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              <TextField
                size="small"
                type="number"
                label={t('editor.maxAttempts')}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
              />
              <TextField
                size="small"
                type="number"
                label={t('editor.backoffSecs')}
                value={backoffSecs}
                onChange={(e) => setBackoffSecs(e.target.value)}
              />
            </Box>
          )}

          {isShell && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Typography variant="overline" color="text.secondary" sx={{ mb: -0.5 }}>
                {t('editor.assertions')}
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
                <TextField
                  size="small"
                  label={t('editor.expectStdout')}
                  value={expectStdout}
                  onChange={(e) => setExpectStdout(e.target.value)}
                />
                <TextField
                  size="small"
                  label={t('editor.expectStderr')}
                  value={expectStderr}
                  onChange={(e) => setExpectStderr(e.target.value)}
                />
                <TextField
                  size="small"
                  type="number"
                  label={t('editor.expectExitCode')}
                  value={expectExitCode}
                  onChange={(e) => setExpectExitCode(e.target.value)}
                />
              </Box>
            </Box>
          )}

          <Divider />

          {/* ── 步骤间数据流（连续性）：上游产物注入 + 本步具名产物，账本 §7.1 尾项 UI ── */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="overline" color="text.secondary" sx={{ mb: -0.5 }}>
              {t('editor.dataFlow')}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
              {t('editor.dataFlowHint')}
            </Typography>

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="caption" sx={{ fontWeight: 600 }}>{t('editor.outputs')}</Typography>
              <Button
                size="small"
                startIcon={<PlusIcon size={14} />}
                onClick={() => setOutputDrafts((d) => [...d, emptyOutputDraft()])}
              >
                {t('editor.addOutput')}
              </Button>
            </Box>
            {outputDrafts.map((o, i) => (
              <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1fr 150px 1.2fr 120px 40px', gap: 1, alignItems: 'center' }}>
                <TextField
                  size="small"
                  label={t('editor.outputName')}
                  value={o.name}
                  onChange={(e) => patchOutput(i, { name: e.target.value })}
                  placeholder="dist_url"
                />
                <TextField
                  size="small"
                  select
                  label={t('editor.outputSource')}
                  value={o.type}
                  onChange={(e) => patchOutput(i, { type: e.target.value as OutputSourceValue })}
                >
                  {OUTPUT_SOURCES.map((s) => (
                    <MenuItem key={s} value={s}>{s}</MenuItem>
                  ))}
                </TextField>
                {o.type === 'json' ? (
                  <TextField
                    size="small"
                    label={t('editor.outputPath')}
                    value={o.path}
                    onChange={(e) => patchOutput(i, { path: e.target.value })}
                    placeholder="data.url / items.0.id"
                  />
                ) : (
                  <Box />
                )}
                {o.type === 'json' ? (
                  <FormControlLabel
                    control={<Switch size="small" checked={o.lenient} onChange={(e) => patchOutput(i, { lenient: e.target.checked })} />}
                    label={<Typography variant="caption">{t('editor.outputLenient')}</Typography>}
                    sx={{ mr: 0, whiteSpace: 'nowrap' }}
                  />
                ) : (
                  <Box />
                )}
                <IconButton size="small" color="error" onClick={() => setOutputDrafts((d) => d.filter((_, j) => j !== i))}>
                  <TrashIcon size={16} />
                </IconButton>
              </Box>
            ))}

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="caption" sx={{ fontWeight: 600 }}>{t('editor.inputs')}</Typography>
              {priorSteps.length > 0 && (
                <Button
                  size="small"
                  startIcon={<PlusIcon size={14} />}
                  onClick={() => setInputDrafts((d) => [...d, emptyInputDraft()])}
                >
                  {t('editor.addInput')}
                </Button>
              )}
            </Box>
            {priorSteps.length === 0 ? (
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                {t('editor.noUpstream')}
              </Typography>
            ) : (
              inputDrafts.map((inp, i) => (
                <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 40px', gap: 1, alignItems: 'center' }}>
                  <TextField
                    size="small"
                    select
                    label={t('editor.inputFromStep')}
                    value={inp.fromStep}
                    onChange={(e) => patchInput(i, { fromStep: e.target.value, key: 'stdout' })}
                  >
                    {priorSteps.map((ps, idx) => (
                      <MenuItem key={ps.id} value={ps.id}>{idx + 1}. {ps.name}</MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    label={t('editor.inputKey')}
                    value={inp.key}
                    onChange={(e) => patchInput(i, { key: e.target.value })}
                    placeholder={inputKeyOptions(priorSteps.find((s) => s.id === inp.fromStep)).join(' / ')}
                    slotProps={{ input: { sx: { fontFamily: 'Menlo, Monaco, Consolas, monospace', fontSize: 12 } } }}
                  />
                  <TextField
                    size="small"
                    label={t('editor.inputAs')}
                    value={inp.asName}
                    onChange={(e) => patchInput(i, { asName: e.target.value })}
                    helperText={t('editor.inputAsHint')}
                  />
                  <IconButton size="small" color="error" onClick={() => setInputDrafts((d) => d.filter((_, j) => j !== i))}>
                    <TrashIcon size={16} />
                  </IconButton>
                </Box>
              ))
            )}

            {upstreamVars(priorSteps).length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {upstreamVars(priorSteps).map((v) => (
                  <Chip
                    key={v.token}
                    size="small"
                    variant="outlined"
                    color={copiedToken === v.token ? 'success' : 'default'}
                    label={`${v.stepName} · ${v.key}`}
                    title={copiedToken === v.token ? t('editor.varCopied') : `${v.token} — ${t('editor.varCopyHint')}`}
                    onClick={() => copyVar(v.token)}
                    sx={{ fontFamily: 'Menlo, Monaco, Consolas, monospace', fontSize: 11, height: 22 }}
                  />
                ))}
              </Box>
            )}
          </Box>

          <Alert severity="info" sx={{ fontSize: 12 }}>
            {t('editor.conditionHint')}
          </Alert>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose}>{t('cancel', { ns: 'common' })}</Button>
        <Button variant="contained" onClick={submit}>{t('editor.confirm')}</Button>
      </DialogActions>
    </Dialog>
  );
}

function parsePositive(v: string): number | null {
  if (v === '' || Number.isNaN(Number(v))) return null;
  const n = Number(v);
  return n > 0 ? n : null;

}
