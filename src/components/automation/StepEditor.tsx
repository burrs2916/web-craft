// TaskEditor 拆分：步骤编辑子对话框（原 TaskEditor.tsx 内部组件，仅主文件消费）。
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
import { useTranslation } from 'react-i18next';
import type { StepConditionValue, StepTypeValue, RetryConfig, TaskStep } from '../../proto/automation';
import type { SiteSummary } from '../../proto/cms';
import { CONDITIONS, newStepId, STEP_TYPES, typeToDefaultName, type StepLike } from './taskEditorShared';

export function StepEditor({
  open,
  step,
  sites,
  onClose,
  onSave,
}: {
  open: boolean;
  step: TaskStep | null;
  sites: SiteSummary[];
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
  const [error, setError] = useState('');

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
      });
      setContinueOnFail(step.continueOnFail ?? false);
      setTimeoutSecs(step.timeoutSecs != null ? String(step.timeoutSecs) : '');
      setExpectStdout(step.expectStdout ?? '');
      setExpectStderr(step.expectStderr ?? '');
      setExpectExitCode(step.expectExitCode != null ? String(step.expectExitCode) : '');
      setHasRetry(Boolean(step.retry));
      setMaxAttempts(String(step.retry?.maxAttempts ?? 3));
      setBackoffSecs(String(step.retry?.backoffSecs ?? 0));
    }
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  const set = <K extends keyof StepLike>(k: K, v: StepLike[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const retryConfig: RetryConfig | undefined = hasRetry
    ? { maxAttempts: Math.max(1, Number(maxAttempts) || 1), backoffSecs: Number(backoffSecs) || 0 }
    : undefined;

  const payload: TaskStep = {
    ...(step ?? ({} as TaskStep)),
    id: step?.id ?? newStepId(),
    name: draft.name.trim(),
    type: draft.type,
    condition: draft.condition || null,
    continueOnFail,
    retry: retryConfig ?? null,
    timeoutSecs: draft.type === 'delay' ? null : parsePositive(timeoutSecs),
    command: draft.type === 'remote_exec' || draft.type === 'local_shell' ? draft.command ?? '' : null,
    localPath: draft.type === 'sftp_transfer' ? draft.localPath ?? '' : null,
    remotePath: draft.type === 'sftp_transfer' ? draft.remotePath ?? '' : null,
    direction: draft.type === 'sftp_transfer' ? draft.direction ?? 'upload' : null,
    seconds: draft.type === 'delay' ? Math.max(1, Number(draft.seconds) || 1) : null,
    siteId: draft.type === 'deploy' ? draft.siteId ?? '' : null,
    httpUrl: draft.type === 'http' ? draft.httpUrl ?? '' : null,
    httpMethod: draft.type === 'http' ? draft.httpMethod || 'GET' : null,
    httpBody: draft.type === 'http' ? (draft.httpBody ?? '') : null,
    httpHeaders: draft.type === 'http' ? (draft.httpHeaders ?? '') : null,
    expectStatusCode: draft.type === 'http' && (draft.expectStatusCode ?? 0) > 0 ? draft.expectStatusCode : null,
    expectStdout: expectStdout || null,
    expectStderr: expectStderr || null,
    expectExitCode: expectExitCode !== '' && !Number.isNaN(Number(expectExitCode)) ? Number(expectExitCode) : null,
  };

  const submit = () => {
    if (!payload.name) return setError(t('editor.requireStepName'));
    if ((payload.type === 'remote_exec' || payload.type === 'local_shell') && !payload.command) {
      return setError(t('editor.requireCommand'));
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
    if (payload.type === 'http' && !payload.httpUrl) {
      return setError('请填写请求 URL');
    }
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

          {draft.type === 'http' && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 1.5 }}>
                <TextField
                  size="small"
                  select
                  label="请求方法"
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
                  请求头 (JSON 格式，可选)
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
                  请求体 (可选)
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
                label="期望状态码 (0=2xx/3xx 均视为成功)"
                value={draft.expectStatusCode ?? 0}
                onChange={(e) => set('expectStatusCode', parseInt(e.target.value) || 0)}
              />
            </Box>
          )}

          <Divider />

          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {isShell && (
              <TextField
                size="small"
                type="number"
                label={t('editor.timeoutSecs')}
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
