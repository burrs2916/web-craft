/**
 * 浏览器预览 mock（dev-only）
 *
 * 背景：运维中心等独立窗口依赖 Tauri invoke 拿数据，纯浏览器（vite dev 直接打开）
 * 下 invoke 会被环境守卫拒绝，页面只剩错误态 —— UI 开发/视觉验证没法进行。
 *
 * 开关：URL 带 `?mock=1`（记入 sessionStorage，后续跳转免带参）且不在 Tauri 环境
 * 时启用；生产构建与 Tauri 窗口内完全不走这里。数据是静态假数据，只为撑起布局。
 */
import i18n from "../../core/i18n";
import type { SiteSummary } from '../../proto/cms';
import type { ConnectionConfig } from '../../proto/connection';

const NOW = Date.now();
const HOUR = 3600 * 1000;

export const mockConnections: ConnectionConfig[] = [
  {
    id: 'conn-demo-1',
    name: i18n.t("services:browserPreviewMock.name_1"),
    connection_type: 'ssh',
    config_json: JSON.stringify({ host: '129.204.100.12', port: 22, username: 'root', auth_method: 'password' }),
    created_at: NOW - 30 * 24 * HOUR,
  },
  {
    id: 'conn-demo-2',
    name: i18n.t("services:browserPreviewMock.name_2"),
    connection_type: 'ssh',
    config_json: JSON.stringify({ host: '47.98.20.66', port: 22, username: 'deploy', auth_method: 'password' }),
    created_at: NOW - 10 * 24 * HOUR,
  },
];

export const mockSite: Record<string, unknown> = {
  id: 'site-demo-1',
  name: 'burrs-web',
  domain: 'burrs.cloud',
  local_workdir: i18n.t("services:browserPreviewMock.local_workdir_3"),
  connection_id: 'conn-demo-1',
  deploy_config_json: JSON.stringify({ remote_path: '/var/www/burrs' }),
  build_config_json: '{}',
  theme_id: '',
  theme_config_json: '{}',
  db_type: 'none',
  status: 'active',
  last_deployed_at: NOW - 2 * HOUR,
  created_at: NOW - 30 * 24 * HOUR,
  updated_at: NOW - HOUR,
};

const siteBase = mockSite as unknown as Record<string, unknown>;

export const mockSiteList: SiteSummary[] = [
  {
    ...siteBase,
    draft_count: 2,
    published_count: 3,
    connection_online: true,
  } as never,
  {
    ...siteBase,
    id: 'site-demo-2',
    name: 'docs-site',
    domain: 'docs.burrs.cloud',
    connection_id: 'conn-demo-2',
    draft_count: 0,
    published_count: 5,
    connection_online: true,
  } as never,
  {
    ...siteBase,
    id: 'site-demo-3',
    name: 'landing',
    domain: '',
    connection_id: null,
    last_deployed_at: null,
    draft_count: 1,
    published_count: 0,
    connection_online: null,
  } as never,
];

export const mockScripts = [
  {
    id: 'ops-web-env-check',
    name: i18n.t("services:browserPreviewMock.name_4"),
    description: i18n.t("services:browserPreviewMock.description_5"),
    category: 'web',
    danger_level: 'safe',
    enabled: true,
    parameters: [],
    script_content: 'echo ok',
    created_at: NOW - 20 * 24 * HOUR,
    updated_at: NOW - 5 * 24 * HOUR,
  },
  {
    id: 'ops-nginx-reload',
    name: i18n.t("services:browserPreviewMock.name_6"),
    description: i18n.t("services:browserPreviewMock.description_7"),
    category: 'web',
    danger_level: 'danger',
    enabled: true,
    parameters: [
      { name: 'domain', label: i18n.t("services:browserPreviewMock.label_8"), kind: 'text', required: true, defaultValue: 'burrs.cloud', options: [] },
    ],
    script_content: 'echo ok',
    created_at: NOW - 20 * 24 * HOUR,
    updated_at: NOW - 3 * 24 * HOUR,
  },
  {
    id: 'ops-disk-clean',
    name: i18n.t("services:browserPreviewMock.name_9"),
    description: i18n.t("services:browserPreviewMock.description_10"),
    category: 'ops',
    danger_level: 'warning',
    enabled: false,
    parameters: [],
    script_content: 'echo ok',
    created_at: NOW - 15 * 24 * HOUR,
    updated_at: NOW - 2 * 24 * HOUR,
  },
];

export const mockScriptRuns = Array.from({ length: 8 }, (_, i) => ({
  id: `run-s-${i}`,
  scriptId: mockScripts[i % mockScripts.length]!.id,
  scriptName: mockScripts[i % mockScripts.length]!.name,
  connectionId: 'conn-demo-1',
  connectionName: i18n.t("services:browserPreviewMock.connectionName_11"),
  paramsJson: i % 3 === 0 ? JSON.stringify({ domain: 'burrs.cloud' }) : '{}',
  commandRendered: 'bash /opt/webcraft/scripts/env-check.sh --domain burrs.cloud',
  stdout: i % 4 === 3 ? '' : i18n.t("services:browserPreviewMock.s_12"),
  stderr: i % 4 === 3 ? 'permission denied: /var/log/nginx/access.log' : '',
  merged: false,
  exitCode: i % 4 === 3 ? 1 : 0,
  status: i % 4 === 3 ? 'failure' : 'success',
  startedAt: NOW - (i + 1) * 3 * HOUR,
  durationMs: 800 + i * 250,
  truncated: false,
}));

export const mockTasks = [
  { id: 'task-demo-1', name: i18n.t("services:browserPreviewMock.name_13") },
  { id: 'task-demo-2', name: i18n.t("services:browserPreviewMock.name_14") },
  { id: 'task-demo-3', name: i18n.t("services:browserPreviewMock.name_15") },
];

export const mockTaskRuns = Array.from({ length: 10 }, (_, i) => ({
  id: `run-t-${i}`,
  task_id: mockTasks[i % mockTasks.length]!.id,
  status: i % 5 === 2 ? 'failed' : i % 5 === 4 ? 'running' : 'success',
  trigger_type: i % 2 === 0 ? 'schedule' : 'manual',
  started_at: NOW - (i + 1) * 5 * HOUR,
  finished_at: NOW - (i + 1) * 5 * HOUR + 120000,
  connection_id: 'conn-demo-1',
  error_summary: i % 5 === 2 ? 'ssh: connect refused' : '',
  checkpoint_json: '',
  total_steps: 4,
  done_steps: i % 5 === 4 ? 2 : 4,
}));

export const mockTaskRunDetail = (runId: string) => ({
  run: mockTaskRuns.find((r) => r.id === runId) ?? mockTaskRuns[0],
  steps: [
    { id: 'step-1', run_id: runId, step_index: 0, step_id: 's1', step_type: 'remote_exec', command_rendered: i18n.t("services:browserPreviewMock.command_rendered_16"), status: 'success', exit_code: 0, started_at: 0, finished_at: 3000, output: 'git pull origin main\nAlready up to date.' },
    { id: 'step-2', run_id: runId, step_index: 1, step_id: 's2', step_type: 'remote_exec', command_rendered: i18n.t("services:browserPreviewMock.command_rendered_17"), status: 'success', exit_code: 0, started_at: 3000, finished_at: 30000, output: 'npm ci\nadded 1240 packages' },
    { id: 'step-3', run_id: runId, step_index: 2, step_id: 's3', step_type: 'local_shell', command_rendered: i18n.t("services:browserPreviewMock.command_rendered_18"), status: 'success', exit_code: 0, started_at: 30000, finished_at: 65000, output: 'vite build\n✓ built in 14.6s' },
    { id: 'step-4', run_id: runId, step_index: 3, step_id: 's4', step_type: 'remote_exec', command_rendered: i18n.t("services:browserPreviewMock.command_rendered_19"), status: mockTaskRuns.find((r) => r.id === runId)?.status === 'failed' ? 'failed' : 'success', exit_code: 0, started_at: 65000, finished_at: 80000, output: 'rsync -az dist/ root@129.204.100.12:/var/www/burrs' },
  ],
});

/** 命令 → mock 返回值的处理器表；返回 undefined 表示该命令没有 mock（走真实 reject） */
export function mockInvoke<T>(cmd: string): T | undefined {
  switch (cmd) {
    case 'list_connections':
      return mockConnections as never;
    case 'site_list':
      return mockSiteList as never;
    case 'get_site':
      return mockSite as never;
    case 'ops_list_scripts':
      return mockScripts as never;
    case 'ops_script_runs':
      return mockScriptRuns as never;
    case 'automation_list_tasks':
      return mockTasks as never;
    case 'automation_list_runs':
      return mockTaskRuns as never;
    case 'automation_get_run':
      return mockTaskRunDetail('run-t-0') as never;
    case 'test_connection':
      return 'ok' as never;
    case 'check_site_healthz':
      return { code: 200 } as never;
    default:
      return undefined;
  }
}

export function mockEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if ('__TAURI_INTERNALS__' in window) return false;
    if (new URLSearchParams(window.location.search).get('mock') === '1') {
      sessionStorage.setItem('__wc_browser_mock__', '1');
      return true;
    }
    return sessionStorage.getItem('__wc_browser_mock__') === '1';
  } catch {
    return false;
  }
}
