import i18n from "../../../../core/i18n";
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import { XCircleIcon, InfoIcon } from '@phosphor-icons/react';

interface Props {
  error: string;
}

export function DeployFailedSection({ error }: Props) {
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
            bgcolor: 'rgba(239, 83, 80, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <XCircleIcon size={32} weight="fill" color="#EF5350" />
        </Box>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>{i18n.t("components:DeployFailedSection.s_1")}</Typography>
      </Box>

      <Box
        sx={{
          maxHeight: 200,
          overflow: 'auto',
          p: 1.5,
          borderRadius: 1.5,
          bgcolor: 'rgba(239, 83, 80, 0.08)',
          border: 1,
          borderColor: 'error.main',
        }}
      >
        <Typography
          variant="body2"
          sx={{
            whiteSpace: 'pre-wrap',
            fontSize: 12,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            color: 'error.main',
            lineHeight: 1.5,
          }}
        >
          {error}
        </Typography>
      </Box>

      {error.includes(i18n.t("components:DeployFailedSection.s_2")) && (
        <Alert severity="info" sx={{ py: 0.5 }} icon={<InfoIcon size={14} />}>
          <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 12 }}>
            {i18n.t(`components:DeployFailedSection.t_5`)}
          </Typography>
        </Alert>
      )}

      {error.includes(i18n.t("components:DeployFailedSection.s_3")) && error.includes(i18n.t("components:DeployFailedSection.s_4")) && (
        <Alert severity="info" sx={{ py: 0.5 }} icon={<InfoIcon size={14} />}>
          <Typography variant="body2" sx={{ fontSize: 12 }}>
            {i18n.t(`components:DeployFailedSection.t_6`)}
          </Typography>
        </Alert>
      )}
    </>
  );
}