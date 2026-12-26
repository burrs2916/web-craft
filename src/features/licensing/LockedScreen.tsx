import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { LockIcon, SparkleIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { ProFeature } from '../../proto/licensing';
import { PRO_FEATURE_LABELS, PRO_FEATURE_DESCRIPTION_KEYS, useLicenseStore } from './licenseStore';
import { useUpgradeDialogStore } from './upgradeDialogStore';

interface LockedScreenProps {
  feature: ProFeature;
  /// Optional custom message shown below the feature name.
  message?: string;
}

/// Full-page placeholder shown when a Pro feature is locked. Renders a
/// lock icon, the localized feature name, and an upgrade button that opens
/// the upgrade dialog.
///
/// **必须只用于"确认已过期"**。授权状态尚未确认（unknown）时要用
/// `LicensePending`，否则试用用户会看到假的"试用已结束"页面。
export function LockedScreen({ feature, message }: LockedScreenProps) {
  const { t } = useTranslation();
  const openDialog = useUpgradeDialogStore((s) => s.openDialog);
  const refresh = useLicenseStore((s) => s.refresh);
  const loading = useLicenseStore((s) => s.loading);

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 4,
      }}
    >
      <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center', maxWidth: 420 }}>
        <Box
          sx={{
            width: 64,
            height: 64,
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, rgba(45,212,191,0.15) 0%, rgba(56,189,248,0.1) 100%)',
            border: '1px solid',
            borderColor: 'divider',
          }}
        >
          <LockIcon size={28} weight="duotone" color="#60A5FA" />
        </Box>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>
          {t(PRO_FEATURE_LABELS[feature])}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {message ?? t(PRO_FEATURE_DESCRIPTION_KEYS[feature])}
        </Typography>
        <Button
          variant="contained"
          startIcon={<SparkleIcon size={18} weight="fill" />}
          onClick={() => openDialog(feature)}
          sx={{
            mt: 1,
            px: 3,
            py: 1,
            fontWeight: 700,
            background: 'linear-gradient(135deg, #60A5FA 0%, #38BDF8 100%)',
            '&:hover': {
              background: 'linear-gradient(135deg, #1D4ED8 0%, #0EA5E9 100%)',
            },
          }}
        >
          {t('license.upgrade.ctaLocked', { defaultValue: 'Upgrade to Pro' })}
        </Button>
        {/* 重新检测：状态可能因为 Store 同步竞态或刚完成的购买而已经改变，
            给用户一条自救路径，不必去切窗口触发隐式刷新。 */}
        <Button
          variant="text"
          size="small"
          disabled={loading}
          onClick={() => {
            void refresh();
          }}
        >
          {t('license.locked.recheck', { defaultValue: 'Re-check license status' })}
        </Button>
      </Stack>
    </Box>
  );
}
