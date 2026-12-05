import i18n from "../../../../core/i18n";
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import { CheckCircleIcon, RocketIcon, ClockIcon, HardDriveIcon } from '@phosphor-icons/react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { DeployOutcome } from '../../../../proto/cms';

interface Props {
  result: DeployOutcome;
  showLog: boolean;
  onToggleLog: () => void;
  onViewService: () => void;
}

export function DeploySuccessSection({ result, showLog, onToggleLog, onViewService }: Props) {
  return (
    <>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 1,
          py: 1,
        }}
      >
        <Box
          sx={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            bgcolor: 'rgba(102, 187, 106, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CheckCircleIcon size={32} weight="fill" color="#66BB6A" />
        </Box>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>{i18n.t("components:DeploySuccessSection.s_1")}</Typography>
        <Typography variant="caption" color="text.secondary">
          {i18n.t(`components:DeploySuccessSection.t_7`, { p0: (result.durationMs / 1000).toFixed(0) })}
        </Typography>
      </Box>

      {/* 访问地址 */}
      <Box
        sx={{
          p: 1.5,
          borderRadius: 1.5,
          bgcolor: 'action.hover',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="caption" color="text.secondary">{i18n.t("components:DeploySuccessSection.s_2")}</Typography>
          <Typography
            variant="body2"
            sx={{
              fontFamily: 'monospace',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {result.baseUrl}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="contained"
          startIcon={<RocketIcon size={14} />}
          onClick={() => openUrl(result.baseUrl).catch(() => {})}
        >
          {i18n.t(`components:DeploySuccessSection.t_8`)}
        </Button>
      </Box>

      {/* 统计 */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 1,
        }}
      >
        <Box sx={{ p: 1.25, borderRadius: 1.5, bgcolor: 'action.hover' }}>
          <Typography variant="caption" color="text.secondary">{i18n.t("components:DeploySuccessSection.s_3")}</Typography>
          <Typography variant="body2" sx={{ fontFamily: 'monospace', mt: 0.25 }}>
            {i18n.t(`components:DeploySuccessSection.t_9`, { p0: result.uploadedCount })}
          </Typography>
        </Box>
        <Box sx={{ p: 1.25, borderRadius: 1.5, bgcolor: 'action.hover' }}>
          <Typography variant="caption" color="text.secondary">{i18n.t("components:DeploySuccessSection.s_4")}</Typography>
          <Typography variant="body2" sx={{ fontFamily: 'monospace', mt: 0.25 }}>
            {(result.totalBytes / 1024 / 1024).toFixed(1)} MB
          </Typography>
        </Box>
      </Box>

      {/* 快捷操作 */}
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button
          size="small"
          variant="outlined"
          startIcon={<ClockIcon size={14} />}
          onClick={onToggleLog}
          sx={{ flex: 1 }}
        >
          {showLog ? i18n.t("components:DeploySuccessSection.s_5") : i18n.t("components:DeploySuccessSection.s_6")}
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<HardDriveIcon size={14} />}
          onClick={onViewService}
          sx={{ flex: 1 }}
        >
          {i18n.t(`components:DeploySuccessSection.t_10`)}
        </Button>
      </Box>

      {showLog && result.log.length > 0 && (
        <Box
          sx={{
            maxHeight: 160,
            overflow: 'auto',
            bgcolor: '#0F172A',
            borderRadius: 1,
            p: 1.5,
            color: '#E2E8F0',
            fontSize: 10.5,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            lineHeight: 1.5,
          }}
        >
          {result.log.map((line, i) => (
            <Box key={i} sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {line}
            </Box>
          ))}
        </Box>
      )}
    </>
  );
}