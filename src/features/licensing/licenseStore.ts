import { create } from 'zustand';
import type { LicenseStatus, ProFeature } from '../../proto/licensing';
import { checkProStatus, purchaseProLifetime, restoreProLicense, resetLicense } from '../../core/services/licensing.service';
import { localizeBackendError } from '../../core/backendError';

/// All Pro features gated by the license system. Keep in sync with
/// `ProFeature` in `proto/licensing.ts`.
///
/// Business model: all features are unlocked during the 14-day trial and locked
/// afterwards unless the user purchases the one-time Pro license.
export const PRO_FEATURES: ProFeature[] = [
  'ai_copilot',
  'sftp',
  'agent_api',
];

/// i18n keys under `license.features` in common.json, resolved via `t()`.
export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  ai_copilot: 'license.features.ai_copilot',
  sftp: 'license.features.sftp',
  agent_api: 'license.features.agent_api',
};

/// i18n keys for the per-feature description shown on the locked screen.
///
/// **用静态表而不是模板串**（`license.features.${feature}Description`）：
/// 动态拼出来的 key 无法被 i18n 工具静态发现，改词表时会被漏掉，
/// 最后变成界面上一串原始 key。
export const PRO_FEATURE_DESCRIPTION_KEYS: Record<ProFeature, string> = {
  ai_copilot: 'license.features.ai_copilotDescription',
  sftp: 'license.features.sftpDescription',
  agent_api: 'license.features.agent_apiDescription',
};

/// 授权判定结果。
///
/// **为什么不是布尔**：`false` 有两种完全不同的含义——"确认已过期，必须付费"
/// 和"还不知道"。把两者混为一谈会造成两类严重事故：
/// - 试用用户启动瞬间（授权状态还没从后端拉回来）被弹「升级到 Pro」付费窗；
/// - 同理被渲染成「试用已结束」的锁定页。
/// 二者都必须**不放行**（fail-closed），但**表达**必须区分：前者弹付费 CTA，
/// 后者只显示"正在确认授权状态"并自动恢复。
export type ProAccess = 'granted' | 'denied' | 'unknown';

interface LicenseState {
  status: LicenseStatus | null;
  loading: boolean;
  error: string | null;
  /// Fetch the latest status from the backend.
  refresh: () => Promise<void>;
  /// Trigger the purchase flow. On Windows this calls the Store IAP API;
  /// on other platforms it falls back to a manual unlock for testing.
  purchase: () => Promise<void>;
  /// Restore previous purchases.
  restore: () => Promise<void>;
  /// Reset the license state (development/testing only).
  reset: () => Promise<void>;
  /// Clear the last error. Used when closing the upgrade dialog to avoid
  /// showing stale errors on the next open.
  clearError: () => void;
  /// Convenience selector: is the user allowed to use a Pro feature?
  canUse: (feature: ProFeature) => boolean;
  /// Three-state authorization verdict. `unknown` means the license has not
  /// been confirmed yet (first load, or the backend query failed) — it must
  /// never be treated as "expired".
  access: (feature: ProFeature) => ProAccess;
}

/// Module-level in-flight marker for refresh(). 防止快速切换窗口时
/// 多个并发 refresh 请求产生竞态（后到的旧响应覆盖新响应）。
/// 放在模块作用域而非 store state，避免触发不必要的重渲染。
let refreshInFlight: Promise<void> | null = null;

/// purchase 进行中标记。防止 Store 弹窗关闭后窗口聚焦触发 refresh，
/// 用旧状态覆盖刚写入的 Pro 状态。
let purchaseInProgress = false;

export const useLicenseStore = create<LicenseState>((set, get) => ({
  status: null,
  loading: false,
  error: null,

  refresh: async () => {
    // 购买进行中时跳过 refresh，避免用旧状态覆盖刚写入的 Pro 状态。
    if (purchaseInProgress) return;
    // 如果已有 refresh 在进行中，复用同一个 Promise，避免并发竞态。
    if (refreshInFlight) {
      return refreshInFlight;
    }
    const run = async () => {
      set({ loading: true });
      try {
        const status = await checkProStatus();
        set({ status, loading: false });
      } catch (err) {
        // refresh 是后台静默操作（启动、窗口聚焦时触发），不应把错误
        // 写入 error 字段——UpgradeDialog 读取同一个 error 来显示购买/
        // 恢复操作的失败信息，后台 refresh 失败会让用户误以为购买失败。
        // 保留原有 status，仅记录 loading=false。
        const message = err instanceof Error ? err.message : localizeBackendError(err);
        console.warn('[license] refresh failed:', message);
        set({ loading: false });
      }
    };
    refreshInFlight = run().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  },

  purchase: async () => {
    purchaseInProgress = true;
    set({ loading: true, error: null });
    try {
      const status = await purchaseProLifetime();
      set({ status, loading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : localizeBackendError(err);
      set({ loading: false, error: message });
      throw err;
    } finally {
      purchaseInProgress = false;
    }
  },

  restore: async () => {
    set({ loading: true, error: null });
    try {
      const status = await restoreProLicense();
      set({ status, loading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : localizeBackendError(err);
      set({ loading: false, error: message });
      throw err;
    }
  },

  reset: async () => {
    set({ loading: true, error: null });
    try {
      const status = await resetLicense();
      set({ status, loading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : localizeBackendError(err);
      set({ loading: false, error: message });
      throw err;
    }
  },

  clearError: () => {
    set({ error: null });
  },

  access: (feature: ProFeature) => {
    // 当前所有 Pro 功能共享同一档位（试用期内全开，到期后需一次性买断），
    // 因此这里不按 feature 分流；保留参数是为了将来按功能细分时无需改签名。
    void feature;
    const status = get().status;
    if (!status) {
      // 授权状态还没确认（首启拉取中，或后端查询失败）。
      // 生产环境一律 fail-closed：不放行，但**不**当成已过期——
      // 由调用方按 'unknown' 展示"正在确认授权状态"。
      // 开发环境后端可能根本不存在（纯前端调试），保持乐观放行。
      return import.meta.env.DEV ? 'granted' : 'unknown';
    }
    // Pro 用户 / 试用期用户：全部开放。
    if (status.isPro || status.isTrial) return 'granted';
    // 确认已过期且未购买：拒绝。
    return 'denied';
  },

  canUse: (feature: ProFeature) => {
    return get().access(feature) === 'granted';
  },
}));
