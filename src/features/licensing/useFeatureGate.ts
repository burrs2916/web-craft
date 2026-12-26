import { useCallback } from 'react';
import type { ProFeature } from '../../proto/licensing';
import { useLicenseStore } from './licenseStore';
import { useUpgradeDialogStore } from './upgradeDialogStore';

/// Hook for gating page-level Pro features. Returns the current license
/// status and helpers to check access and trigger the upgrade dialog.
///
/// 三态（`access`）：
/// - `granted`：可用；
/// - `denied`：确认已过期 → 展示锁定页；
/// - `unknown`：授权状态尚未确认 → 展示"正在确认授权状态"，**不要**展示
///   锁定页，否则试用用户会看到假的"试用已结束"。
///
/// Usage:
/// ```tsx
/// const { access, requireUpgrade } = useFeatureGate('sftp');
/// if (access === 'unknown') return <LicensePending />;
/// if (access === 'denied') return <LockedScreen feature="sftp" />;
/// ```
export function useFeatureGate(feature: ProFeature) {
  const status = useLicenseStore((s) => s.status);
  const accessFn = useLicenseStore((s) => s.access);
  const openDialog = useUpgradeDialogStore((s) => s.openDialog);

  const access = accessFn(feature);
  const canUse = access === 'granted';

  const requireUpgrade = useCallback(() => {
    openDialog(feature);
  }, [feature, openDialog]);

  return {
    feature,
    canUse,
    access,
    status,
    isPro: status?.isPro ?? false,
    isTrial: status?.isTrial ?? false,
    isExpired: status?.isExpired ?? false,
    trialDaysRemaining: status?.trialDaysRemaining ?? 0,
    requireUpgrade,
  };
}
