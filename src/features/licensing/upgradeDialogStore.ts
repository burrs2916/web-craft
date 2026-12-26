import { create } from 'zustand';
import type { ProFeature } from '../../proto/licensing';
import { useLicenseStore } from './licenseStore';

/// 弹窗打开的原因。决定弹窗的"自动关闭"策略与文案。
///
/// - `manual`：用户主动点"升级"按钮（导航栏 / 锁定页）。**即使用户仍在试用期内
///   也要留在屏上** —— 试用用户完全可以提前买断，弹窗不能自己消失。
/// - `denied`：授权已确认过期，入口被拦，弹付费 CTA。
/// - `unknown`：授权状态还没确认，弹窗先显示"正在确认授权状态"；一旦状态到达
///   且用户其实有权限（Pro / 试用期内），弹窗自动关闭，不挡路。
export type UpgradeDialogReason = 'manual' | 'denied' | 'unknown';

interface UpgradeDialogState {
  open: boolean;
  /// The feature that triggered the upgrade prompt, if any. Used to
  /// customize the dialog copy.
  triggerFeature: ProFeature | null;
  /// Why the dialog was opened. Defaults to `manual`.
  reason: UpgradeDialogReason;
  /// Open the dialog. Pass a feature to highlight why the user is being
  /// asked to upgrade.
  openDialog: (feature?: ProFeature | null, reason?: UpgradeDialogReason) => void;
  /// Close the dialog.
  closeDialog: () => void;
}

export const useUpgradeDialogStore = create<UpgradeDialogState>((set) => ({
  open: false,
  triggerFeature: null,
  reason: 'manual',
  openDialog: (feature = null, reason = 'manual') =>
    set({ open: true, triggerFeature: feature, reason }),
  closeDialog: () => set({ open: false, triggerFeature: null, reason: 'manual' }),
}));

/// Convenience hook used by FeatureGate. Alias for `openDialog`.
export const openUpgrade = (feature?: ProFeature | null, reason?: UpgradeDialogReason) =>
  useUpgradeDialogStore.getState().openDialog(feature, reason);

/// Check whether `feature` is unlocked; when locked, open the upgrade dialog in
/// place and return false. Call at the very start of entry handlers so expired
/// users are stopped before any side effects (window or PTY creation).
///
/// 三态语义（与 `licenseStore.access` 对齐）：
/// - `granted` → 直接放行。
/// - `denied`（确认已过期）→ 弹升级对话框，付费 CTA。
/// - `unknown`（授权状态还没确认）→ **不弹付费 CTA**，先静默触发一次刷新，
///   弹窗内部按"正在确认授权状态"渲染，状态到达后自动恢复为正常视图。
///   两种情况都不放行（fail-closed），区别只在"如何告诉用户"。
export function requireProFeature(feature: ProFeature): boolean {
  const access = useLicenseStore.getState().access(feature);
  if (access === 'granted') return true;
  if (access === 'unknown') {
    // 状态未确认：触发一次后台刷新（store 内部有 in-flight 去重），
    // 避免用户点了没反应、或被误当成已过期。
    void useLicenseStore.getState().refresh();
  }
  useUpgradeDialogStore
    .getState()
    .openDialog(feature, access === 'unknown' ? 'unknown' : 'denied');
  return false;
}

/// Callback form of `requireProFeature`.
export function guardProFeature(feature: ProFeature, action: () => void): void {
  if (requireProFeature(feature)) action();
}
