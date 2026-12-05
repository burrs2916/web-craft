// RunHistory 拆分：内部展示组件 + 常量 + 帮助函数（不含主函数 RunHistory）。
// 主文件 RunHistory.tsx 仅保留 export function RunHistory，并再导出以保持 import 路径不变。
import i18n from "../../core/i18n";
import { useCallback, useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Paper from '@mui/material/Paper';
import CircularProgress from '@mui/material/CircularProgress';
import Chip from '@mui/material/Chip';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Alert from '@mui/material/Alert';
import Collapse from '@mui/material/Collapse';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import {
  CaretDownIcon,
  TerminalWindowIcon,
  DownloadSimpleIcon,
  PlayIcon,
  TrashIcon,
  ArrowFatRightIcon,
  CopyIcon,
  CaretCircleRightIcon,
  HardDriveIcon,
  ClockIcon,
  CheckCircleIcon,
  XCircleIcon,
  WarningCircleIcon,
  ArrowsClockwiseIcon,
  DotsThreeVerticalIcon,
} from '@phosphor-icons/react';
import { useNotify } from '../../core/notification';
import type { TaskRun, TaskRunDetail, TaskRunStep } from '../../proto/automation';

export const PAGE_SIZE = 50;

export const STATUS_COLOR: Record<string, string> = {
  running: '#42A5F5',
  success: '#66BB6A',
  failed: '#EF5350',
  cancelled: '#FFA726',
  skipped: '#90A4AE',
  interrupted: '#AB47BC',
  reused: '#26A69A',
};

export const STATUS_FILTERS = ['running', 'success', 'failed', 'cancelled', 'interrupted'] as const;
export const TRIGGER_FILTERS = ['manual', 'schedule', 'startup', 'resume'] as const;

export function RunCard({
  run,
  taskName,
  connName,
  selected,
  onClick,
}: {
  run: TaskRun;
  taskName?: string;
  connName?: string;
  selected: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('automation');
  const color = STATUS_COLOR[run.status] ?? '#9E9E9E';
  const failed = run.status === 'failed';
  const running = run.status === 'running';

  return (
    <Paper
      variant="outlined"
      onClick={onClick}
      sx={{
        px: 1.5,
        py: 1.25,
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        borderColor: selected ? 'primary.main' : undefined,
        bgcolor: selected ? 'action.selected' : undefined,
        '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
        transition: 'background-color 0.15s',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0, animation: running ? 'pulse 1.5s ease-in-out infinite' : undefined }} />
        <Typography variant="body2" sx={{ fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
          {taskName || run.task_id}
        </Typography>
        <Chip
          label={t(`runStatus.${run.status}`)}
          size="small"
          sx={{ height: 20, fontSize: 10, fontWeight: 700, color, bgcolor: `${color}1e` }}
        />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {connName && (
          <Chip
            icon={<HardDriveIcon size={11} style={{ marginLeft: 2 }} />}
            label={connName}
            size="small"
            variant="outlined"
            sx={{ height: 18, fontSize: 10, '& .MuiChip-icon': { ml: 0.5, mr: -0.25 } }}
          />
        )}
        <Typography variant="caption" color="text.secondary">
          {relativeTime(run.started_at)}
        </Typography>
        {run.duration_ms != null && run.status !== 'running' && (
          <Chip
            icon={<ClockIcon size={10} />}
            label={fmtDuration(run.duration_ms)}
            size="small"
            variant="outlined"
            sx={{ height: 18, fontSize: 10 }}
          />
        )}
      </Box>

      {running && (
        <Box>
          <LinearProgress variant="indeterminate" sx={{ height: 3, borderRadius: 1.5 }} />
        </Box>
      )}

      {failed && run.error_summary && (
        <Typography
          variant="caption"
          noWrap
          sx={{
            color: '#EF5350',
            fontSize: 11,
            p: '4px 8px',
            bgcolor: '#FEF2F2',
            borderRadius: 1,
          }}
        >
          {run.error_summary}
        </Typography>
      )}
    </Paper>
  );
}

// ============================================================
// RunDetailView
// ============================================================

export function RunDetailView({
  detail,
  taskName,
  connName,
  allExpanded,
  onToggleAllExpanded,
  onRerun,
  onResume,
  onDelete,
  onCancel,
  onExportMd,
  onExportJson,
  onGoToTask,
}: {
  detail: TaskRunDetail;
  taskName?: string;
  connName?: string;
  allExpanded: boolean;
  onToggleAllExpanded: () => void;
  onRerun: () => void;
  onResume?: () => void;
  onDelete: () => void;
  onCancel: () => void;
  onExportMd: () => void;
  onExportJson: () => void;
  onGoToTask?: () => void;
}) {
  const { t } = useTranslation('automation');
  const run = detail.run;
  const color = STATUS_COLOR[run.status] ?? '#9E9E9E';
  const running = run.status === 'running';
  const failedSteps = detail.steps.filter((s) => s.status === 'failed');

  // 按服务器分组步骤（从 command_rendered 前缀 [服务器名] 解析）
  const { groups, isMultiServer } = useMemo(() => {
    const map = new Map<string, TaskRunStep[]>();
    let hasMulti = false;
    detail.steps.forEach((s) => {
      const match = s.command_rendered.match(/^\[(.+?)\]\s*(.*)$/);
      const server = match ? match[1] : '';
      if (server) hasMulti = true;
      if (!map.has(server)) map.set(server, []);
      map.get(server)!.push(s);
    });
    return {
      groups: Array.from(map.entries()),
      isMultiServer: hasMulti,
    };
  }, [detail.steps]);

  const scrollToFirstFailed = useCallback(() => {
    const el = document.querySelector('[data-failed-step="true"]');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const [moreAnchor, setMoreAnchor] = useState<null | HTMLElement>(null);
  const moreOpen = Boolean(moreAnchor);
  const handleMoreClose = () => setMoreAnchor(null);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 1.5 }}>
      {/* 头部卡片 */}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
          {/* 左侧：标题 + 状态 */}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
              <Chip
                label={t(`runStatus.${run.status}`)}
                size="small"
                sx={{ height: 24, fontSize: 11.5, fontWeight: 700, color, bgcolor: `${color}1e` }}
              />
              <Typography variant="h6" sx={{ fontWeight: 800, fontSize: 18 }} noWrap>
                {taskName || run.task_id}
              </Typography>
            </Box>

            {/* 元信息 */}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', rowGap: 0.5, columnGap: 2, color: 'text.secondary' }}>
              {connName && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <HardDriveIcon size={13} />
                  <Typography variant="caption">{connName}</Typography>
                </Box>
              )}
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <ClockIcon size={13} />
                <Typography variant="caption">
                  {fmtTime(run.started_at)}
                  {run.finished_at != null && ` → ${fmtTime(run.finished_at)}`}
                </Typography>
              </Box>
              <Typography variant="caption">
                {t('history.duration')}: {fmtDuration(run.duration_ms ?? (run.finished_at ?? run.started_at) - run.started_at)}
              </Typography>
              <Typography variant="caption">
                {t('history.trigger')}: {t(`history.triggerType.${run.trigger_type}`, { defaultValue: run.trigger_type })}
              </Typography>
            </Box>
          </Box>

          {/* 右侧：操作按钮 */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
            {running ? (
              <Button size="small" color="warning" variant="contained" onClick={onCancel} disableElevation>
                {t('history.cancel')}
              </Button>
            ) : (
              <>
                {onResume && (
                  <Tooltip title={t('history.resumeHint')}>
                    <Button
                      size="small"
                      variant="contained"
                      color="success"
                      startIcon={<PlayIcon size={14} />}
                      onClick={onResume}
                      disableElevation
                    >
                      {t('history.resume')}
                    </Button>
                  </Tooltip>
                )}
                <Button
                  size="small"
                  variant={onResume ? 'outlined' : 'contained'}
                  startIcon={<ArrowsClockwiseIcon size={14} />}
                  onClick={onRerun}
                  disableElevation
                >
                  {t('history.rerun')}
                </Button>
              </>
            )}
            <Tooltip title={t('history.moreActions')}>
              <IconButton
                size="small"
                onClick={(e) => setMoreAnchor(e.currentTarget)}
                sx={{ border: '1px solid', borderColor: 'divider', width: 32, height: 32 }}
              >
                <DotsThreeVerticalIcon size={16} />
              </IconButton>
            </Tooltip>
            <Menu
              anchorEl={moreAnchor}
              open={moreOpen}
              onClose={handleMoreClose}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              {onGoToTask && (
                <MenuItem
                  onClick={() => { handleMoreClose(); onGoToTask(); }}
                  sx={{ fontSize: 13, gap: 1 }}
                  dense
                >
                  <ArrowFatRightIcon size={14} />
                  {t('history.goToTask')}
                </MenuItem>
              )}
              <MenuItem
                onClick={() => { handleMoreClose(); onExportMd(); }}
                sx={{ fontSize: 13, gap: 1 }}
                dense
              >
                <DownloadSimpleIcon size={14} />
                {t('history.exportMd')}
              </MenuItem>
              <MenuItem
                onClick={() => { handleMoreClose(); onExportJson(); }}
                sx={{ fontSize: 13, gap: 1 }}
                dense
              >
                <TerminalWindowIcon size={14} />
                {t('history.exportJson')}
              </MenuItem>
              <MenuItem
                onClick={() => { handleMoreClose(); onDelete(); }}
                sx={{ fontSize: 13, gap: 1, color: 'error.main' }}
                dense
              >
                <TrashIcon size={14} />
                {t('history.delete')}
              </MenuItem>
            </Menu>
          </Box>
        </Box>

        {run.error_summary && (
          <Alert severity="error" icon={<WarningCircleIcon size={18} />} sx={{ fontSize: 13, mt: 1.5 }}>
            {run.error_summary}
          </Alert>
        )}
      </Paper>

      {/* 步骤统计栏 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Chip
          icon={<CheckCircleIcon size={12} />}
          label={`${detail.steps.filter((s) => s.status === 'success').length} ${t('stepStatus.success')}`}
          size="small"
          sx={{ height: 22, fontSize: 11, bgcolor: '#66BB6A15', color: '#2E7D32', '& .MuiChip-icon': { color: '#2E7D32' } }}
        />
        {failedSteps.length > 0 && (
          <Chip
            icon={<XCircleIcon size={12} />}
            label={`${failedSteps.length} ${t('stepStatus.failed')}`}
            size="small"
            sx={{ height: 22, fontSize: 11, bgcolor: '#EF535015', color: '#C62828', '& .MuiChip-icon': { color: '#C62828' }, cursor: 'pointer' }}
            onClick={scrollToFirstFailed}
          />
        )}
        <Chip
          icon={<ArrowsClockwiseIcon size={12} />}
          label={`${detail.steps.filter((s) => s.status === 'running').length} ${t('stepStatus.running')}`}
          size="small"
          sx={{ height: 22, fontSize: 11, bgcolor: '#42A5F515', color: '#1565C0', '& .MuiChip-icon': { color: '#1565C0' } }}
        />
        <Box sx={{ flex: 1 }} />
        <Button size="small" variant="text" onClick={onToggleAllExpanded} sx={{ fontSize: 11 }}>
          {allExpanded ? t('history.collapseAll') : t('history.expandAll')}
        </Button>
      </Box>

      {/* 步骤列表 */}
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pr: 0.5 }}>
        {isMultiServer ? (
          <Stack spacing={1.5}>
            {groups.map(([server, steps]) => (
              <ServerGroup
                key={server || '_'}
                serverName={server || t('history.localSteps')}
                steps={steps}
                allExpanded={allExpanded}
              />
            ))}
          </Stack>
        ) : (
          <Stack spacing={0.75}>
            {detail.steps.map((s) => (
              <StepItem key={s.id} step={s} forceOpen={allExpanded} />
            ))}
          </Stack>
        )}
      </Box>
    </Box>
  );
}

// ============================================================
// ServerGroup
// ============================================================

export function ServerGroup({
  serverName,
  steps,
  allExpanded,
}: {
  serverName: string;
  steps: TaskRunStep[];
  allExpanded: boolean;
}) {
  const [open, setOpen] = useState(true);
  const failedCount = steps.filter((s) => s.status === 'failed').length;
  const successCount = steps.filter((s) => s.status === 'success').length;
  const running = steps.some((s) => s.status === 'running');

  useEffect(() => {
    if (allExpanded && !open) setOpen(true);
  }, [allExpanded, open]);

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
      <Box
        onClick={() => setOpen((v) => !v)}
        sx={{
          px: 1.5,
          py: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          cursor: 'pointer',
          // 主题感知：硬编码 grey.50 在暗色主题下是浅底白字（服务器名几乎不可读）
          bgcolor: (theme) => (theme.palette.mode === 'dark' ? 'rgba(148,163,184,0.10)' : 'grey.50'),
          '&:hover': {
            bgcolor: (theme) => (theme.palette.mode === 'dark' ? 'rgba(148,163,184,0.18)' : 'grey.100'),
          },
        }}
      >
        <CaretCircleRightIcon
          size={14}
          style={{
            transform: open ? 'rotate(90deg)' : 'none',
            transition: 'transform 0.2s',
            color: '#64748B',
          }}
        />
        <HardDriveIcon size={15} style={{ color: '#64748B' }} />
        <Typography variant="body2" sx={{ fontWeight: 700, flex: 1 }}>
          {serverName}
        </Typography>
        <Chip
          label={i18n.t(`components:runHistoryShared.t_1`, { p0: steps.length })}
          size="small"
          variant="outlined"
          sx={{ height: 18, fontSize: 10 }}
        />
        {successCount > 0 && (
          <Chip
            label={`${successCount} ✓`}
            size="small"
            sx={{ height: 18, fontSize: 10, bgcolor: '#66BB6A15', color: '#2E7D32' }}
          />
        )}
        {failedCount > 0 && (
          <Chip
            label={`${failedCount} ✕`}
            size="small"
            sx={{ height: 18, fontSize: 10, bgcolor: '#EF535015', color: '#C62828' }}
          />
        )}
        {running && (
          <CircularProgress size={14} thickness={4} />
        )}
      </Box>
      <Collapse in={open}>
        <Box sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          {steps.map((s) => (
            <StepItem key={s.id} step={s} forceOpen={allExpanded} />
          ))}
        </Box>
      </Collapse>
    </Paper>
  );
}

// ============================================================
// StepItem
// ============================================================

export function StepItem({ step, forceOpen }: { step: TaskRunStep; forceOpen?: boolean }) {
  const { t } = useTranslation('automation');
  const { notify } = useNotify();
  const [open, setOpen] = useState(
    forceOpen ?? (step.status === 'failed' && Boolean(step.stderr || step.stdout)),
  );

  // 外部全展开/全折叠
  useEffect(() => {
    if (forceOpen != null) setOpen(forceOpen);
  }, [forceOpen]);

  const color = STATUS_COLOR[step.status] ?? '#9E9E9E';
  const hasBody = Boolean(step.stdout || step.stderr);
  const failed = step.status === 'failed';
  const running = step.status === 'running';

  const copyOutput = async () => {
    const text = [step.stdout, step.stderr].filter(Boolean).join('\n');
    try {
      await writeText(text);
      notify(t('history.copied'), 'success');
    } catch {
      // 忽略
    }
  };

  return (
    <Paper
      variant="outlined"
      sx={{
        overflow: 'hidden',
        borderLeft: failed ? `3px solid #EF5350` : undefined,
        animation: running ? 'pulse 1.5s ease-in-out infinite' : undefined,
      }}
      data-failed-step={failed || undefined}
    >
      <Box
        onClick={() => hasBody && setOpen((v) => !v)}
        sx={{
          px: 1.5,
          py: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          cursor: hasBody ? 'pointer' : 'default',
          '&:hover': hasBody ? { bgcolor: 'action.hover' } : undefined,
        }}
      >
        <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
        <TerminalWindowIcon size={14} style={{ color: '#94A3B8' }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }} noWrap>
              {step.step_index + 1}. {t(`stepType.${step.step_type}`, { defaultValue: step.step_type })}
              {step.attempt > 1 && (
                <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                  · {t('history.attempt', { count: step.attempt })}
                </Typography>
              )}
            </Typography>
            <Chip
              label={t(`stepStatus.${step.status}`, { defaultValue: step.status })}
              size="small"
              sx={{ height: 18, fontSize: 10, fontWeight: 700, color, bgcolor: `${color}15` }}
            />
            {step.duration_ms > 0 && step.status !== 'running' && (
              <Chip
                label={fmtDuration(step.duration_ms)}
                size="small"
                variant="outlined"
                sx={{ height: 18, fontSize: 10 }}
              />
            )}
            {step.assertion_passed != null && (
              <Chip
                label={step.assertion_passed ? t('history.assertionPassed') : t('history.assertionFailed')}
                size="small"
                sx={{
                  height: 18,
                  fontSize: 10,
                  fontWeight: 700,
                  color: step.assertion_passed ? '#66BB6A' : '#EF5350',
                }}
              />
            )}
          </Box>
          {step.command_rendered && (
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: 11, mt: 0.25 }}>
              {stripServerPrefix(step.command_rendered)}
            </Typography>
          )}
        </Box>
        {hasBody && (
          <Tooltip title={open ? t('history.collapse') : t('history.expand')}>
            <CaretDownIcon
              size={14}
              style={{
                color: '#94A3B8',
                transform: open ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.2s',
              }}
            />
          </Tooltip>
        )}
      </Box>
      <Collapse in={open}>
        <Box sx={{ px: 1.5, pb: 1.25, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button size="small" variant="text" startIcon={<CopyIcon size={12} />} onClick={copyOutput} sx={{ fontSize: 10, py: 0 }}>
              {t('history.copyOutput')}
            </Button>
          </Box>
          {step.stdout && <OutBlock label={t('history.stdout')} text={step.stdout} />}
          {step.stderr && <OutBlock label={t('history.stderr')} text={step.stderr} isError />}
          {step.exit_code != null && (
            <Typography variant="caption" color="text.secondary">
              {t('history.exitCode')}: {step.exit_code}
            </Typography>
          )}
        </Box>
      </Collapse>
    </Paper>
  );
}

// ============================================================
// OutBlock
// ============================================================

const TRUNCATE_THRESHOLD = 6000;

export function OutBlock({ label, text, isError }: { label: string; text: string; isError?: boolean }) {
  const { t } = useTranslation('automation');
  const [expanded, setExpanded] = useState(false);
  const mono = `ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace`;
  const isLong = text.length > TRUNCATE_THRESHOLD;
  const displayText = isLong && !expanded ? text.slice(0, TRUNCATE_THRESHOLD) + '…' : text;

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.25 }}>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
        {isLong && (
          <Button size="small" variant="text" onClick={() => setExpanded((v) => !v)} sx={{ fontSize: 10, py: 0, minWidth: 0 }}>
            {expanded ? t('history.collapseOutput') : t('history.viewAllOutput')}
          </Button>
        )}
      </Box>
      <Box
        component="pre"
        sx={{
          maxHeight: expanded ? 600 : 320,
          overflow: 'auto',
          p: 1.25,
          borderRadius: 1,
          bgcolor: isError ? '#FEF2F2' : '#0F172A',
          color: isError ? '#991B1B' : '#E2E8F0',
          fontSize: 12,
          lineHeight: 1.5,
          fontFamily: mono,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          m: 0,
          transition: 'max-height 0.2s',
        }}
      >
        {displayText}
      </Box>
    </Box>
  );
}

// ============================================================
// 工具函数
// ============================================================

export function fmtDuration(ms: number) {
  if (ms >= 3600_000) return `${Math.floor(ms / 3600_000)}h ${Math.floor((ms % 3600_000) / 60_000)}m`;
  if (ms >= 60_000) return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

export function fmtTime(ms: number) {
  const d = new Date(ms);
  return d.toLocaleString();
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return i18n.t(`components:runHistoryShared.t_2`, { p0: sec });
  const min = Math.floor(sec / 60);
  if (min < 60) return i18n.t(`components:runHistoryShared.t_3`, { p0: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return i18n.t(`components:runHistoryShared.t_4`, { p0: hr });
  const day = Math.floor(hr / 24);
  if (day < 30) return i18n.t(`components:runHistoryShared.t_5`, { p0: day });
  const mo = Math.floor(day / 30);
  if (mo < 12) return i18n.t(`components:runHistoryShared.t_6`, { p0: mo });
  return i18n.t(`components:runHistoryShared.t_7`, { p0: Math.floor(mo / 12) });
}

export function stripServerPrefix(cmd: string): string {
  const m = cmd.match(/^\[.+?\]\s*(.*)$/);
  return m ? m[1] : cmd;
}
