import i18n from "../../../core/i18n";
import {
  GearIcon,
  CertificateIcon,
  FolderIcon,
  HardDrivesIcon,
  TerminalIcon,
  FileTextIcon,
  ArrowClockwiseIcon,
  ShieldCheckIcon,
  ClockIcon,
  DatabaseIcon,
  ArchiveIcon,
  PulseIcon,
  CheckSquareIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
  CpuIcon,
  PlugIcon,
} from '@phosphor-icons/react';
import type { OpsDanger } from '../../../proto/ops';

export type OpsCategory = 'nginx' | 'cert' | 'deploy' | 'system' | 'scripts';

export interface NginxQuickItem {
  name: string;
  path: string;
  type: 'file' | 'dir';
  desc: string;
}

/** 脚本按服务分组配置 */
export interface ScriptGroup {
  key: string;
  name: string;
  description: string;
  icon: typeof DatabaseIcon;
  category: string; // 所属主分类，用于分类过滤
  scriptIds: string[]; // 组内脚本ID（按显示顺序）
}

export const CATEGORIES: { key: OpsCategory; label: string; icon: typeof GearIcon; color: string }[] = [
  { key: 'nginx', label: i18n.t("components:shared.label_1"), icon: GearIcon, color: '#1976d2' },
  { key: 'cert', label: i18n.t("components:shared.label_2"), icon: CertificateIcon, color: '#66BB6A' },
  { key: 'deploy', label: i18n.t("components:shared.label_3"), icon: FolderIcon, color: '#9c27b0' },
  { key: 'system', label: i18n.t("components:shared.label_4"), icon: HardDrivesIcon, color: '#ff9800' },
  { key: 'scripts', label: i18n.t("components:shared.label_5"), icon: TerminalIcon, color: '#757575' },
];

// 常用系统文件快捷入口
export const SYSTEM_QUICK_FILES: NginxQuickItem[] = [
  { name: 'hosts', path: '/etc/hosts', type: 'file', desc: i18n.t("components:shared.desc_6") },
  { name: 'crontab', path: '/etc/crontab', type: 'file', desc: i18n.t("components:shared.desc_7") },
  { name: 'resolv.conf', path: '/etc/resolv.conf', type: 'file', desc: i18n.t("components:shared.desc_8") },
  { name: 'fstab', path: '/etc/fstab', type: 'file', desc: i18n.t("components:shared.desc_9") },
];

// 脚本子分类
export const SCRIPT_CATEGORIES = [
  { key: 'all', label: i18n.t("components:shared.label_10") },
  { key: 'web', label: i18n.t("components:shared.label_11") },
  { key: 'cert', label: i18n.t("components:shared.label_12") },
  { key: 'system', label: i18n.t("components:shared.label_13") },
  { key: 'db', label: i18n.t("components:shared.label_14") },
  { key: 'backup', label: i18n.t("components:shared.label_15") },
  { key: 'deploy', label: i18n.t("components:shared.label_16") },
];

export const SCRIPT_GROUPS: ScriptGroup[] = [
  {
    key: 'nginx',
    name: i18n.t("components:shared.name_17"),
    description: i18n.t("components:shared.description_18"),
    icon: GearIcon,
    category: 'web',
    scriptIds: [
      'ops-web-nginx-reload',
      'ops-web-nginx-test',
      'ops-web-nginx-access',
      'ops-web-nginx-error',
      'ops-web-env-check',
    ],
  },
  {
    key: 'cert',
    name: i18n.t("components:shared.name_19"),
    description: i18n.t("components:shared.description_20"),
    icon: CertificateIcon,
    category: 'cert',
    scriptIds: [
      'ops-cert-renew',
      'ops-cert-expiry',
    ],
  },
  {
    key: 'postgresql',
    name: 'PostgreSQL',
    description: i18n.t("components:shared.description_21"),
    icon: DatabaseIcon,
    category: 'db',
    scriptIds: [
      'ops-db-pg-status',
      'ops-db-pg-backup',
      'ops-db-pg-restore',
      'ops-db-pg-slow',
      'ops-db-pg-vacuum',
    ],
  },
  {
    key: 'redis',
    name: 'Redis',
    description: i18n.t("components:shared.description_22"),
    icon: HardDrivesIcon,
    category: 'db',
    scriptIds: [
      'ops-redis-status',
      'ops-redis-memory',
      'ops-redis-slowlog',
      'ops-redis-restart',
      'ops-redis-flushdb',
    ],
  },
  {
    key: 'backend',
    name: i18n.t("components:shared.name_23"),
    description: i18n.t("components:shared.description_24"),
    icon: CpuIcon,
    category: 'system',
    scriptIds: [
      'ops-service-status',
      'ops-service-restart',
      'ops-service-logs',
    ],
  },
  {
    key: 'system',
    name: i18n.t("components:shared.name_25"),
    description: i18n.t("components:shared.description_26"),
    icon: PulseIcon,
    category: 'system',
    scriptIds: [
      'ops-system-disk',
      'ops-system-mem',
      'ops-system-port',
    ],
  },
  {
    key: 'backup',
    name: i18n.t("components:shared.name_27"),
    description: i18n.t("components:shared.description_28"),
    icon: ArchiveIcon,
    category: 'backup',
    scriptIds: [
      'ops-backup-tar',
    ],
  },
  {
    key: 'deploy',
    name: i18n.t("components:shared.name_29"),
    description: i18n.t("components:shared.description_30"),
    icon: CheckCircleIcon,
    category: 'deploy',
    scriptIds: [
      'ops-deploy-health',
    ],
  },
];

export const DANGER_COLOR: Record<OpsDanger, string> = {
  safe: '#66BB6A',
  careful: '#FFA726',
  dangerous: '#EF5350',
};

export const SCRIPT_ICON_MAP: Record<string, typeof FileTextIcon> = {
  'shield-check': ShieldCheckIcon,
  clock: ClockIcon,
  'hard-drive': HardDrivesIcon,
  database: DatabaseIcon,
  archive: ArchiveIcon,
  pulse: PulseIcon,
  'file-text': FileTextIcon,
  'arrow-circular-clockwise': ArrowClockwiseIcon,
  'check-square': CheckSquareIcon,
  'magnifying-glass': MagnifyingGlassIcon,
  cpu: CpuIcon,
  plug: PlugIcon,
};

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDate(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  return d.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}