import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Tauri runtime 在单测环境不存在：invoke 一定抛错，refresh 内部会吞掉并记日志。
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => {
    throw new Error('tauri invoke is not available in unit tests');
  }),
}));

import { useLicenseStore } from '../licenseStore';
import { requireProFeature, useUpgradeDialogStore } from '../upgradeDialogStore';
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

describe('授权三态：licenseStore.access', () => {
  beforeEach(() => {
    useLicenseStore.setState({ status: null, loading: false, error: null });
    useUpgradeDialogStore.setState({ open: false, triggerFeature: null, reason: 'manual' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('生产模式：状态未确认 → unknown（不放行，但也不能当成已过期）', () => {
    vi.stubEnv('DEV', false);
    expect(useLicenseStore.getState().access('sftp')).toBe('unknown');
    // fail-closed：未确认一律不放行。
    expect(useLicenseStore.getState().canUse('sftp')).toBe(false);
  });

  it('开发模式：状态未确认 → granted（后端不存在时仍可调试 UI）', () => {
    vi.stubEnv('DEV', true);
    expect(useLicenseStore.getState().access('sftp')).toBe('granted');
  });

  it('已购买 → granted', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: makeStatus({ tier: 'pro', isPro: true }) });
    expect(useLicenseStore.getState().access('ai_copilot')).toBe('granted');
    expect(useLicenseStore.getState().canUse('ai_copilot')).toBe(true);
  });

  it('试用期内 → granted', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: makeStatus({ tier: 'trial', isTrial: true }) });
    expect(useLicenseStore.getState().access('agent_api')).toBe('granted');
  });

  it('确认已过期且未购买 → denied', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: makeStatus({ tier: 'free', isExpired: true }) });
    expect(useLicenseStore.getState().access('agent_api')).toBe('denied');
    expect(useLicenseStore.getState().canUse('agent_api')).toBe(false);
  });
});

describe('requireProFeature 前置门禁', () => {
  beforeEach(() => {
    useLicenseStore.setState({ status: null, loading: false, error: null });
    useUpgradeDialogStore.setState({ open: false, triggerFeature: null, reason: 'manual' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('granted → 放行，且不弹任何窗', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: makeStatus({ isPro: true }) });
    expect(requireProFeature('sftp')).toBe(true);
    expect(useUpgradeDialogStore.getState().open).toBe(false);
  });

  it('denied → 拦截，并以 denied 原因打开付费弹窗', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: makeStatus({ isExpired: true }) });
    expect(requireProFeature('sftp')).toBe(false);
    expect(useUpgradeDialogStore.getState().open).toBe(true);
    expect(useUpgradeDialogStore.getState().reason).toBe('denied');
    expect(useUpgradeDialogStore.getState().triggerFeature).toBe('sftp');
  });

  it('unknown → 拦截，但以 unknown 原因打开（弹窗内部只显示"确认中"，不弹付费 CTA）', () => {
    vi.stubEnv('DEV', false);
    useLicenseStore.setState({ status: null });
    expect(requireProFeature('ai_copilot')).toBe(false);
    expect(useUpgradeDialogStore.getState().open).toBe(true);
    expect(useUpgradeDialogStore.getState().reason).toBe('unknown');
  });
});
