import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import { useTranslation } from 'react-i18next';

/// Shown while the license status has not been confirmed yet (first load, or
/// the backend query failed).
///
/// **不要**用它替代 `LockedScreen`：授权"未知"不等于"已过期"。在状态确认
/// 之前展示锁定页，会让仍在试用期内的用户看到假的"试用已结束"界面，
/// 甚至凭空把他们推向付费页。
export function LicensePending() {
  const { t } = useTranslation();

  return (
    <Box
      sx={{
        height: '100%',
        minHeight: 240,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.5,
        p: 3,
      }}
    >
      <CircularProgress size={26} />
      <Typography variant="body2" color="text.secondary">
        {t('license.pending.title', { defaultValue: 'Checking your license status…' })}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {t('license.pending.hint', {
          defaultValue: 'This usually takes a moment. No action is needed.',
        })}
      </Typography>
    </Box>
  );
}
