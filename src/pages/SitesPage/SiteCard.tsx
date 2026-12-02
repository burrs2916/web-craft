import { Box, Typography, Paper, Button, Chip, Tooltip, IconButton } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  GlobeHemisphereWestIcon,
  ArchiveIcon,
  ArrowClockwiseIcon,
  ListChecksIcon,
  ArrowSquareOutIcon,
  PencilIcon,
  TrashIcon,
  FolderOpenIcon,
  ClockIcon,
  NotePencilIcon,
  CheckCircleIcon,
  RocketIcon,
} from '@phosphor-icons/react';
import type { SiteSummary, Site } from '../../proto';
import { normalizeSiteUrl, openSiteDomain, formatTime } from './shared';

export interface SiteCardProps {
  summary: SiteSummary;
  connStatus?: 'checking' | 'ok' | 'fail';
  /// 已部署站点的 /healthz 状态；有值时优先于 connStatus 展示
  healthz?: 'checking' | 'ok' | 'fail';
  onArchive?: (site: Site) => void;
  onRestore?: (site: Site) => void;
  onDelete?: (site: SiteSummary) => void;
  onEdit?: (site: SiteSummary) => void;
  onOps?: (site: SiteSummary) => void;
  onContents?: (site: SiteSummary) => void;
}

/** meta 行（图标 + 文本），与「我的网站」卡片同款式 */
function metaRow(icon: React.ReactNode, text: React.ReactNode) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Box sx={{ display: 'flex', color: 'text.disabled', flexShrink: 0 }}>{icon}</Box>
      <Typography
        variant="caption"
        sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
      >
        {text}
      </Typography>
    </Box>
  );
}

export function SiteCard({
  summary,
  connStatus,
  healthz,
  onArchive,
  onRestore,
  onDelete,
  onEdit,
  onOps,
  onContents,
}: SiteCardProps) {
  const { t } = useTranslation('cms');
  const navigate = useNavigate();
  const archived = summary.status === 'archived';

  // 已部署站点显示服务健康；否则显示服务器连通
  const dotStatus = healthz ?? connStatus;
  const dotTooltip = healthz
    ? healthz === 'ok'
      ? t('sites.health_ok')
      : healthz === 'checking'
        ? t('sites.health_checking')
        : t('sites.health_fail')
    : connStatus === 'ok'
      ? t('sites.server_ok')
      : connStatus === 'checking'
        ? t('sites.server_checking')
        : t('sites.server_fail');

  return (
    <Paper
      variant="outlined"
      onClick={(e) => {
        // 点击按钮区域不触发卡片点击
        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('[role="button"]')) return;
        if (!archived && summary.connection_id) {
          onOps?.(summary);
        } else if (!archived) {
          navigate(`/sites/${summary.id}`);
        }
      }}
      sx={{
        p: 2,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.25,
        borderRadius: 2.5,
        opacity: archived ? 0.65 : 1,
        cursor: archived ? 'default' : 'pointer',
        transition: 'all 0.18s ease',
        overflow: 'hidden',
        position: 'relative',
        '&:hover': archived ? {} : {
          borderColor: 'primary.main',
          boxShadow: '0 12px 28px rgba(15,23,42,0.12)',
          transform: 'translateY(-2px)',
        },
      }}
    >
      {/* ── 头部：站点标识 + 名称 + 域名 ── */}
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
        <Box
          sx={{
            width: 40,
            height: 40,
            borderRadius: 2,
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
            color: '#fff',
            background: 'linear-gradient(135deg, #38BDF8 0%, #6366F1 100%)',
            boxShadow: '0 8px 18px rgba(56,189,248,0.28)',
          }}
        >
          <GlobeHemisphereWestIcon size={22} weight="fill" />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            {dotStatus ? (
              <Tooltip title={dotTooltip}>
                <Box
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    flexShrink: 0,
                    bgcolor:
                      dotStatus === 'ok'
                        ? 'success.main'
                        : dotStatus === 'checking'
                          ? 'text.disabled'
                          : 'error.main',
                    animation: dotStatus === 'checking' ? 'pulse 1.2s ease-in-out infinite' : undefined,
                    '@keyframes pulse': {
                      '0%, 100%': { opacity: 0.4 },
                      '50%': { opacity: 1 },
                    },
                  }}
                />
              </Tooltip>
            ) : null}
            <Typography sx={{ fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {summary.name}
            </Typography>
          </Box>
          {summary.domain ? (
            <Tooltip title={normalizeSiteUrl(summary.domain)} placement="top">
              <Chip
                clickable
                size="small"
                variant="outlined"
                icon={<ArrowSquareOutIcon size={12} />}
                label={summary.domain}
                onClick={(e) => {
                  e.stopPropagation();
                  void openSiteDomain(summary.domain);
                }}
                sx={{
                  mt: 0.5,
                  maxWidth: 200,
                  height: 22,
                  color: 'primary.main',
                  '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis' },
                  '&:hover': {
                    borderColor: 'primary.main',
                    bgcolor: 'action.hover',
                    textDecoration: 'underline',
                  },
                }}
              />
            </Tooltip>
          ) : null}
        </Box>
        {!archived && onArchive ? (
          <Tooltip title={t('sites.action_archive')}>
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onArchive(summary); }}
              sx={{ color: 'text.secondary', flexShrink: 0, '&:hover': { color: 'warning.main' } }}
            >
              <ArchiveIcon size={14} weight="bold" />
            </IconButton>
          </Tooltip>
        ) : null}
      </Box>

      {/* ── 元信息区 ── */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6, mt: 0.25 }}>
        {summary.local_workdir
          ? metaRow(<FolderOpenIcon size={13} />, summary.local_workdir)
          : null}
        <Box sx={{ display: 'flex', gap: 1.75, alignItems: 'center' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <NotePencilIcon size={13} color="text.disabled" />
            <Typography variant="caption" color="text.secondary">
              {t('sites.stat_draft')}
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>{summary.draft_count}</Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <CheckCircleIcon size={13} color="#10B981" />
            <Typography variant="caption" color="text.secondary">
              {t('sites.stat_published')}
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>{summary.published_count}</Typography>
          </Box>
          {summary.connection_id ? null : (
            <Typography variant="caption" color="text.secondary">
              {t('sites.stat_local_only')}
            </Typography>
          )}
        </Box>
        {metaRow(
          <ClockIcon size={13} />,
          <>{t('sites.stat_last_deployed')}: {formatTime(summary.last_deployed_at)}</>,
        )}
      </Box>

      {/* ── 操作区 ── */}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: 0.75,
          pt: 1.25,
          mt: 'auto',
          borderTop: '1px dashed',
          borderColor: 'divider',
        }}
      >
        {archived ? (
          <>
            <Button
              size="small"
              startIcon={<ArrowClockwiseIcon size={15} weight="bold" />}
              onClick={() => onRestore?.(summary)}
            >
              {t('sites.action_restore')}
            </Button>
            <Button
              size="small"
              color="error"
              startIcon={<TrashIcon size={15} weight="bold" />}
              onClick={(e) => { e.stopPropagation(); onDelete?.(summary); }}
            >
              {t('sites.action_delete')}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="small"
              startIcon={<ListChecksIcon size={15} weight="bold" />}
              onClick={(e) => { e.stopPropagation(); onOps?.(summary); }}
              disabled={!summary.connection_id}
            >
              {t('sites.action_ops')}
            </Button>
            <Button
              size="small"
              startIcon={<RocketIcon size={15} weight="bold" />}
              onClick={(e) => { e.stopPropagation(); onContents?.(summary); }}
            >
              {t('sites.action_contents')}
            </Button>
            <Button
              size="small"
              startIcon={<PencilIcon size={15} weight="bold" />}
              onClick={(e) => { e.stopPropagation(); onEdit?.(summary); }}
            >
              {t('sites.action_edit')}
            </Button>
            <Button
              size="small"
              color="error"
              startIcon={<TrashIcon size={15} weight="bold" />}
              onClick={(e) => { e.stopPropagation(); onDelete?.(summary); }}
            >
              {t('sites.action_delete')}
            </Button>
          </>
        )}
      </Box>
    </Paper>
  );
}
