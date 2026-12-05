import i18n from "../../../../core/i18n";
import Box from '@mui/material/Box';
import { CheckCircleIcon, ClockIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react';
import { ContinuityStat } from '../primitives';
import { formatRelativeTime, type ContinuityOverview as ContinuityOverviewData } from '../shared';

interface Props {
  overview: ContinuityOverviewData;
}

export function ContinuityOverview({ overview }: Props) {
  if (overview.total === 0) return null;

  return (
    <Box sx={{ display: 'flex', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
      <ContinuityStat
        icon={
          <CheckCircleIcon
            size={18}
            weight="fill"
            color={overview.successRate >= 80 ? '#66BB6A' : overview.successRate >= 50 ? '#FFA726' : '#EF5350'}
          />
        }
        label={i18n.t("components:ContinuityOverview.s_1")}
        value={`${overview.successRate}%`}
        hint={i18n.t(`components:ContinuityOverview.t_2`, { p0: overview.successCount, p1: overview.failedCount, p2: overview.total })}
      />
      <ContinuityStat
        icon={<ArrowsClockwiseIcon size={18} weight="fill" color="#42A5F5" />}
        label={i18n.t("components:ContinuityOverview.s_3")}
        value={`${overview.autoRatio}%`}
        hint={i18n.t(`components:ContinuityOverview.t_4`, { p0: overview.scheduledCount })}
      />
      <ContinuityStat
        icon={<CheckCircleIcon size={18} weight="fill" color={overview.consecutiveSuccess > 0 ? '#66BB6A' : '#EF5350'} />}
        label={i18n.t("components:ContinuityOverview.s_5")}
        value={i18n.t(`components:ContinuityOverview.t_6`, { p0: overview.consecutiveSuccess })}
        hint={overview.consecutiveSuccess > 0 ? i18n.t("components:ContinuityOverview.s_7") : i18n.t("components:ContinuityOverview.s_8")}
      />
      <ContinuityStat
        icon={<ClockIcon size={18} weight="fill" color="#26A69A" />}
        label={i18n.t("components:ContinuityOverview.s_9")}
        value={formatRelativeTime(overview.lastDeployedAt)}
        hint={
          overview.lastDeployedAt
            ? new Date(overview.lastDeployedAt).toLocaleString()
            : i18n.t("components:ContinuityOverview.s_10")
        }
      />
      <ContinuityStat
        icon={<ClockIcon size={18} weight="fill" color="#AB47BC" />}
        label={i18n.t("components:ContinuityOverview.s_11")}
        value={formatRelativeTime(overview.lastScheduledAt)}
        hint={
          overview.lastScheduledAt
            ? new Date(overview.lastScheduledAt).toLocaleString()
            : i18n.t("components:ContinuityOverview.s_12")
        }
      />
    </Box>
  );
}