/// License tier reported by the backend.
export type LicenseTier = 'trial' | 'free' | 'pro';

export interface LicenseStatus {
  tier: LicenseTier;
  isPro: boolean;
  isTrial: boolean;
  isExpired: boolean;
  trialDaysRemaining: number;
  trialStartedAt: string | null;
  trialExpiresAt: string | null;
  proUnlockedAt: string | null;
  reason: string;
}

/// Pro feature identifiers used by FeatureGate. Keep these in sync with
/// `PRO_FEATURES` / `PRO_FEATURE_LABELS` in `licenseStore.ts`.
///
/// Business model:
/// - Site editing, publishing, terminal SSH and connection management are free.
/// - The features below are Pro: unlocked during the 14-day trial, and locked
///   after the trial ends unless the user purchases the one-time Pro license.
export type ProFeature =
  | 'ai_copilot'   // AI Copilot / Agent chat + editor AI optimization
  | 'sftp'         // SFTP file transfer over an active SSH session
  | 'agent_api';   // External Agent workspace binding + local HTTP/MCP endpoint
