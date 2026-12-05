import i18n from "../../../core/i18n";
import type { DeploymentStep, DeployStep } from '../../../proto/cms';

/** 部署「工作连续性」概览统计（基于 backend 全量统计，覆盖所有历史） */
export interface ContinuityOverview {
  total: number;
  successCount: number;
  failedCount: number;
  scheduledCount: number;
  consecutiveSuccess: number;
  successRate: number;
  autoRatio: number;
  lastScheduledAt: number | null;
  lastDeployedAt: number | null;
}

export interface DeployConfigPreview {
  remotePath: string;
  domain: string;
  enableNginx: boolean;
}

export interface EnvReadiness {
  score: number;
  passed: number;
  warning: number;
  failed: number;
  nginxOk: boolean;
  isReady: boolean;
}

export type DeployPhase = 'idle' | 'running' | 'success' | 'failed';

export type TriggerFilter = 'all' | 'manual' | 'scheduled' | 'rollback';

export interface TriggerCounts {
  all: number;
  manual: number;
  scheduled: number;
  rollback: number;
}

// 静态部署步骤（路线B：上传 dist/ 静态文件 → Nginx 提供服务 → HTTP 可达验证）；部署流程唯一模式。
export const BINARY_DEPLOY_STEPS: { key: DeployStep; label: string }[] = [
  { key: 'validate', label: i18n.t("components:shared.label_1") },
  { key: 'precheck', label: i18n.t("components:shared.label_2") },
  { key: 'config', label: i18n.t("components:shared.label_3") },
  { key: 'upload', label: i18n.t("components:shared.label_4") },
  { key: 'switch', label: i18n.t("components:shared.label_5") },
  { key: 'nginx', label: i18n.t("components:shared.label_6") },
  { key: 'verify', label: i18n.t("components:shared.label_7") },
  { key: 'cleanup', label: i18n.t("components:shared.label_8") },
  { key: 'done', label: i18n.t("components:shared.label_9") },
];

export const STATUS_COLOR: Record<string, string> = {
  success: '#66BB6A',
  failed: '#EF5350',
  running: '#42A5F5',
  pending: '#FFA726',
};

export const STATUS_LABEL: Record<string, string> = {
  success: i18n.t("components:shared.success_10"),
  failed: i18n.t("components:shared.failed_11"),
  running: i18n.t("components:shared.running_12"),
  pending: i18n.t("components:shared.pending_13"),
};

export const MODE_LABEL: Record<string, string> = {
  simple: i18n.t("components:shared.simple_14"),
  full: i18n.t("components:shared.full_15"),
};

export const TRIGGER_LABEL: Record<string, string> = {
  manual: i18n.t("components:shared.manual_16"),
  scheduled: i18n.t("components:shared.scheduled_17"),
  rollback: i18n.t("components:shared.rollback_18"),
};

/** 部署完成系统通知（Tauri 原生通知，动态 import 避免 web 环境报错） */
export async function fireDeployNotification(title: string, body: string, _type: 'success' | 'error'): Promise<void> {
  try {
    const mod = await import('@tauri-apps/plugin-notification');
    let granted = false;
    try {
      granted = await mod.isPermissionGranted();
    } catch {
      granted = false;
    }
    if (!granted) {
      try {
        const perm = await mod.requestPermission();
        granted = perm === 'granted';
      } catch {
        granted = false;
      }
    }
    if (granted) {
      mod.sendNotification({ title, body });
    }
  } catch {
    /* not in Tauri context, ignore */
  }
}

export function formatRelativeTime(ts: number | null): string {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 60_000) return i18n.t("components:shared.s_19");
  if (diff < 3_600_000) return i18n.t(`components:shared.t_20`, { p0: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return i18n.t(`components:shared.t_21`, { p0: Math.floor(diff / 3_600_000) });
  return i18n.t(`components:shared.t_22`, { p0: Math.floor(diff / 86_400_000) });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms: number | null): string {
  if (!ms) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleString();
}

export function parseSteps(stepsJson: string): DeploymentStep[] {
  try {
    return JSON.parse(stepsJson) as DeploymentStep[];
  } catch {
    return [];
  }
}

export function parseLogs(logJson: string): string[] {
  try {
    return JSON.parse(logJson) as string[];
  } catch {
    return [];
  }
}