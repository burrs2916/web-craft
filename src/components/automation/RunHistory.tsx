import { useCallback, useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Paper from '@mui/material/Paper';
import CircularProgress from '@mui/material/CircularProgress';
import Chip from '@mui/material/Chip';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { save } from '@tauri-apps/plugin-dialog';
import { NotebookIcon, ArrowFatRightIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import InputAdornment from '@mui/material/InputAdornment';
import {
  automationListRuns,
  automationGetRun,
  automationCancelRun,
  automationExportRun,
  automationDeleteRun,
  automationRerun,
} from '../../core/services/automation.service';
import { useNotify } from '../../core/notification';
import type { TaskRun, TaskRunDetail } from '../../proto/automation';
import { PAGE_SIZE, RunCard, RunDetailView, STATUS_FILTERS, TRIGGER_FILTERS } from './runHistoryShared';


interface RunHistoryProps {
  taskId?: string;
  tasks?: Array<{ id: string; name: string }>;
  connections?: Array<{ id: string; name: string }>;
  onGoToTask?: (taskId: string) => void;
}

export function RunHistory({ taskId, tasks = [], connections = [], onGoToTask }: RunHistoryProps) {
  const { t } = useTranslation('automation');
  const { notify } = useNotify();
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [triggerFilter, setTriggerFilter] = useState('');
  const [connFilter, setConnFilter] = useState('');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | '7d'>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskRunDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [allExpanded, setAllExpanded] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await automationListRuns({
        taskId,
        status: statusFilter || undefined,
        trigger: triggerFilter || undefined,
        limit: PAGE_SIZE,
        offset: 0,
      });
      setRuns(list);
      setHasMore(list.length === PAGE_SIZE);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [taskId, statusFilter, triggerFilter]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const list = await automationListRuns({
        taskId,
        status: statusFilter || undefined,
        trigger: triggerFilter || undefined,
        limit: PAGE_SIZE,
        offset: runs.length,
      });
      setRuns((prev) => [...prev, ...list]);
      setHasMore(list.length === PAGE_SIZE);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoadingMore(false);
    }
  }, [taskId, statusFilter, triggerFilter, runs.length]);

  const refreshDetail = useCallback(async (runId: string) => {
    try {
      const d = await automationGetRun(runId);
      if (d) setDetail(d);
    } catch {
      // 保持旧数据
    }
  }, []);

  // 实时事件
  useEffect(() => {
    const unsubs: UnlistenFn[] = [];
    const handler = () => {
      setSelectedId((current) => {
        if (current) void refreshDetail(current);
        return current;
      });
      void refresh();
    };
    Promise.all([
      listen('task-step-finished', handler),
      listen('task-run-finished', handler),
    ])
      .then((cleanups) => unsubs.push(...cleanups))
      .catch(() => {});
    return () => unsubs.forEach((u) => u());
  }, [refresh, refreshDetail]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openDetail = async (runId: string) => {
    setSelectedId(runId);
    if (detail?.run.id === runId) return;
    setDetail(null);
    setDetailLoading(true);
    setAllExpanded(false);
    try {
      setDetail(await automationGetRun(runId));
    } catch (e) {
      setError(String(e));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (runId: string) => {
    try {
      await automationDeleteRun(runId);
      notify(t('history.deleted'), 'success');
      if (selectedId === runId) {
        setSelectedId(null);
        setDetail(null);
      }
      void refresh();
    } catch (e) {
      notify(`${t('history.deleteFail')}: ${String(e)}`, 'error');
    }
  };

  const handleRerun = async (runId: string) => {
    try {
      const newId = await automationRerun(runId);
      notify(t('history.rerunStarted'), 'success');
      // 选中新的运行
      setSelectedId(newId);
      setDetail(null);
      setDetailLoading(true);
      // 刷新列表并打开新 run 详情
      await refresh();
      const d = await automationGetRun(newId);
      if (d) setDetail(d);
      setDetailLoading(false);
    } catch (e) {
      notify(`${t('history.rerunFail')}: ${String(e)}`, 'error');
    }
  };

  const handleExport = async (format: 'markdown' | 'json') => {
    if (!detail) return;
    const ext = format === 'json' ? 'json' : 'md';
    const path = await save({
      defaultPath: `run-report-${detail.run.id.slice(0, 8)}.${ext}`,
      filters: [{ name: format.toUpperCase(), extensions: [ext] }],
    });
    if (!path) return;
    try {
      await automationExportRun(detail.run.id, format, path);
      notify(t('history.exported'), 'success');
    } catch (e) {
      notify(`${t('history.exportFail')}: ${String(e)}`, 'error');
    }
  };

  // 客户端关键词 + 服务器 + 时间范围过滤
  const filteredRuns = useMemo(() => {
    const q = search.toLowerCase().trim();
    const now = Date.now();
    const todayStart = new Date().setHours(0, 0, 0, 0);
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

    return runs.filter((r) => {
      // 关键词过滤
      if (q) {
        const taskName = tasks.find((t) => t.id === r.task_id)?.name ?? '';
        const matchKeyword =
          taskName.toLowerCase().includes(q) ||
          r.error_summary.toLowerCase().includes(q) ||
          r.trigger_type.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q);
        if (!matchKeyword) return false;
      }
      // 服务器过滤
      if (connFilter && r.connection_id !== connFilter) return false;
      // 时间范围过滤
      if (timeFilter === 'today' && r.started_at < todayStart) return false;
      if (timeFilter === '7d' && r.started_at < sevenDaysAgo) return false;
      return true;
    });
  }, [runs, search, tasks, connFilter, timeFilter]);

  const taskNameMap = useMemo(() => {
    const m = new Map<string, string>();
    tasks.forEach((t) => m.set(t.id, t.name));
    return m;
  }, [tasks]);

  const connNameMap = useMemo(() => {
    const m = new Map<string, string>();
    connections.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [connections]);

  return (
    <Box sx={{ display: 'flex', height: '100%', minHeight: 0, gap: 2 }}>
      {/* ===== 左栏：列表 ===== */}
      <Box sx={{ width: 420, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {error && <Alert severity="error" sx={{ fontSize: 12, mb: 1 }}>{error}</Alert>}

        {/* 筛选面板 */}
        <Paper variant="outlined" sx={{ p: 1.25, mb: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {/* 搜索框 */}
          <TextField
            size="small"
            placeholder={t('history.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <MagnifyingGlassIcon size={15} style={{ color: '#94A3B8' }} />
                  </InputAdornment>
                ),
              },
            }}
            sx={{ '& .MuiInputBase-input': { fontSize: 13 } }}
          />

          {/* 状态筛选 */}
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            <Chip
              label={t('history.filterAll')}
              size="small"
              clickable
              color={statusFilter === '' ? 'primary' : 'default'}
              variant={statusFilter === '' ? 'filled' : 'outlined'}
              onClick={() => setStatusFilter('')}
              sx={{ height: 24, fontSize: 11 }}
            />
            {STATUS_FILTERS.map((s) => (
              <Chip
                key={s}
                label={t(`runStatus.${s}`)}
                size="small"
                clickable
                color={statusFilter === s ? 'primary' : 'default'}
                variant={statusFilter === s ? 'filled' : 'outlined'}
                onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
                sx={{ height: 24, fontSize: 11 }}
              />
            ))}
          </Box>

          {/* 下拉筛选：触发方式 + 服务器 */}
          <Box sx={{ display: 'flex', gap: 1 }}>
            <TextField
              select
              size="small"
              value={triggerFilter}
              onChange={(e) => setTriggerFilter(e.target.value)}
              label={t('history.trigger')}
              sx={{
                flex: 1,
                minWidth: 0,
                '& .MuiInputBase-input': { py: 0.5, fontSize: 12 },
                '& .MuiInputLabel-root': { fontSize: 12 },
              }}
            >
              <MenuItem value="">{t('history.filterAll')}</MenuItem>
              {TRIGGER_FILTERS.map((tg) => (
                <MenuItem key={tg} value={tg} sx={{ fontSize: 12 }}>
                  {t(`history.triggerType.${tg}`, { defaultValue: tg })}
                </MenuItem>
              ))}
            </TextField>
            {connections.length > 0 && (
              <TextField
                select
                size="small"
                value={connFilter}
                onChange={(e) => setConnFilter(e.target.value)}
                label={t('history.server')}
                sx={{
                  flex: 1,
                  minWidth: 0,
                  '& .MuiInputBase-input': { py: 0.5, fontSize: 12 },
                  '& .MuiInputLabel-root': { fontSize: 12 },
                }}
              >
                <MenuItem value="">{t('history.filterAll')}</MenuItem>
                {connections.map((c) => (
                  <MenuItem key={c.id} value={c.id} sx={{ fontSize: 12 }}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Box>

          {/* 时间范围 */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11, flexShrink: 0 }}>
              {t('history.timeRangeLabel')}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              {(['all', 'today', '7d'] as const).map((tf) => (
                <Chip
                  key={tf}
                  label={t(`history.timeRange.${tf}`)}
                  size="small"
                  clickable
                  color={timeFilter === tf ? 'primary' : 'default'}
                  variant={timeFilter === tf ? 'filled' : 'outlined'}
                  onClick={() => setTimeFilter(tf)}
                  sx={{ height: 22, fontSize: 10.5 }}
                />
              ))}
            </Box>
          </Box>
        </Paper>

        {/* 列表 */}
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0.75, pr: 0.5 }}>
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
              <CircularProgress size={26} />
            </Box>
          ) : filteredRuns.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary' }}>
              <NotebookIcon size={38} weight="light" />
              <Typography variant="body2" sx={{ mt: 1 }}>{t('history.empty')}</Typography>
            </Box>
          ) : (
            <>
              {filteredRuns.map((r) => (
                <RunCard
                  key={r.id}
                  run={r}
                  taskName={taskNameMap.get(r.task_id)}
                  connName={r.connection_id ? connNameMap.get(r.connection_id) : undefined}
                  selected={selectedId === r.id}
                  onClick={() => openDetail(r.id)}
                />
              ))}
              {hasMore && (
                <Button size="small" onClick={loadMore} disabled={loadingMore} sx={{ alignSelf: 'center', mt: 0.5 }}>
                  {loadingMore ? <CircularProgress size={14} /> : t('history.loadMore')}
                </Button>
              )}
            </>
          )}
        </Box>
      </Box>

      <Divider orientation="vertical" flexItem />

      {/* ===== 右栏：详情 ===== */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {!selectedId ? (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'text.secondary' }}>
            <ArrowFatRightIcon size={40} weight="light" />
            <Typography variant="body2" sx={{ mt: 2 }}>{t('history.selectPrompt')}</Typography>
          </Box>
        ) : detailLoading && !detail ? (
          <Box sx={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <CircularProgress size={28} />
          </Box>
        ) : detail ? (
          <RunDetailView
            detail={detail}
            taskName={taskNameMap.get(detail.run.task_id)}
            connName={detail.run.connection_id ? connNameMap.get(detail.run.connection_id) : undefined}
            allExpanded={allExpanded}
            onToggleAllExpanded={() => setAllExpanded((v) => !v)}
            onRerun={() => void handleRerun(detail.run.id)}
            onDelete={() => void handleDelete(detail.run.id)}
            onCancel={async () => {
              await automationCancelRun(detail.run.id);
              void refreshDetail(detail.run.id);
              void refresh();
            }}
            onExportMd={() => void handleExport('markdown')}
            onExportJson={() => void handleExport('json')}
            onGoToTask={onGoToTask ? () => onGoToTask(detail.run.task_id) : undefined}
          />
        ) : null}
      </Box>
    </Box>
  );
}

