// @vitest-environment jsdom
/**
 * 升级弹窗的授权状态契约（2026-12-24 复盘）
 *
 * 锁三件事：
 *  1. 授权状态**未确认**时，弹窗不得展示付费 CTA（价格 / 购买按钮）——
 *     否则试用用户启动瞬间会被凭空推向付费页。
 *  2. 授权状态**确认已过期**时，弹窗必须展示付费 CTA。
 *  3. 弹窗因"状态未确认"自动打开时，状态到达且用户其实有权限（Pro / 试用期）
 *     → 弹窗自行关闭；而用户**主动**点"升级"时，弹窗必须留在屏上
 *     （试用用户可以提前买断，不能被自动关掉）。
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => {
    throw new Error('tauri invoke is not available in unit tests');
  }),
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { UpgradeDialog } from '../UpgradeDialog';
import { useLicenseStore } from '../licenseStore';
import { useUpgradeDialogStore } from '../upgradeDialogStore';
import i18n from '../../../core/i18n';
import type { LicenseStatus } from '../../../proto/licensing';

const makeStatus = (over: Partial<LicenseStatus> = {}): LicenseStatus => ({
  tier: 'free',
  isPro: false,
  isTrial: false,
  isExpired: false,
  trialDaysRemaining: 0,
  trialStartedAt: null,
  trialExpiresAt: null,
  proUnlockedAt: null,
  reason: '',
  ...over,
});

let root: ReturnType<typeof createRoot> | null = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // MUI 依赖 matchMedia，jsdom 不自带。
  if (!window.matchMedia) {
    (window as any).matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  useLicenseStore.setState({ status: null, loading: false, error: null });
  useUpgradeDialogStore.setState({ open: false, triggerFeature: null, reason: 'manual' });
});

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  document.body.innerHTML = '';
});

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(React.createElement(UpgradeDialog));
  });
  return host;
}

const bodyText = () => document.body.textContent ?? '';

describe('UpgradeDialog · 授权状态未确认', () => {
  it('不展示付费 CTA，只提示"正在确认授权状态"', () => {
    useUpgradeDialogStore.setState({ open: true, triggerFeature: 'sftp', reason: 'unknown' });
    mount();
    const text = bodyText();
    // 用 i18n.t 自身取值比较，避免依赖当前语言环境。
    expect(text).toContain(i18n.t('license.upgrade.statusUnknown'));
    // 付费 CTA（价格与购买按钮）必须缺席。
    expect(text).not.toContain(i18n.t('license.upgrade.cta'));
  });

  it('状态到达且用户其实有权限（试用期内）→ 弹窗自行关闭', () => {
    useUpgradeDialogStore.setState({ open: true, triggerFeature: 'sftp', reason: 'unknown' });
    mount();
    expect(useUpgradeDialogStore.getState().open).toBe(true);

    act(() => {
      useLicenseStore.setState({ status: makeStatus({ tier: 'trial', isTrial: true }) });
    });
    expect(useUpgradeDialogStore.getState().open).toBe(false);
  });
});

describe('UpgradeDialog · 授权状态确认已过期', () => {
  it('展示付费 CTA', () => {
    useLicenseStore.setState({ status: makeStatus({ tier: 'free', isExpired: true }) });
    useUpgradeDialogStore.setState({ open: true, triggerFeature: 'sftp', reason: 'denied' });
    mount();
    const text = bodyText();
    expect(text).toContain(i18n.t('license.upgrade.cta'));
    expect(text).not.toContain(i18n.t('license.upgrade.statusUnknown'));
  });

  it('用户主动点"升级"时，即使仍在试用期内，弹窗也必须留在屏上', () => {
    useLicenseStore.setState({ status: makeStatus({ tier: 'trial', isTrial: true, trialDaysRemaining: 5 }) });
    useUpgradeDialogStore.setState({ open: true, triggerFeature: null, reason: 'manual' });
    mount();
    expect(useUpgradeDialogStore.getState().open).toBe(true);
    // 试用用户可以提前买断：弹窗不能因为"还在试用期内"就消失。
    expect(bodyText()).not.toContain(i18n.t('license.upgrade.statusUnknown'));
  });
});
