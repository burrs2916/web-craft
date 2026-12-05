/**
 * 浏览器预览 bootstrap（dev-only）
 *
 * 由 index.html 在 URL 带 `?mock=1` 时动态 import（先于应用代码）。
 * 安装 `window.__TAURI_INTERNALS__` polyfill，让 @tauri-apps/api 的 invoke /
 * listen 在纯浏览器（vite dev 直接打开）下返回静态假数据，用于运维中心等
 * 独立窗口的 UI 布局开发与视觉验证。
 *
 * 安全边界：只在「非 Tauri 环境 + 显式 mock=1 / 会话标记」时安装；
 * Tauri 窗口与生产构建天然不受影响。退出：sessionStorage 清标记或关标签页。
 */
import i18n from "../../core/i18n";
import {
  mockConnections,
  mockSite,
  mockSiteList,
  mockScripts,
  mockScriptRuns,
  mockTasks,
  mockTaskRuns,
  mockTaskRunDetail,
} from './browserPreviewMock';

type InvokeHandler = (cmd: string, args?: Record<string, unknown>) => unknown;

const handlers: Record<string, InvokeHandler> = {
  list_connections: () => mockConnections,
  site_list: () => mockSiteList,
  get_site: () => mockSite,
  ops_list_scripts: () => mockScripts,
  ops_script_runs: () => mockScriptRuns,
  automation_list_tasks: () => mockTasks,
  automation_list_runs: () => mockTaskRuns,
  automation_get_run: () => mockTaskRunDetail('run-t-0'),
  test_connection: () => 'ok',
  check_site_healthz: () => ({ code: 200 }),
  // 环境体检：stdout 内嵌 EnvCheckResult JSON（真实脚本同格式），撑起体检面板
  ops_run_script: () => ({
    success: true,
    exitCode: 0,
    stdout: JSON.stringify({
      summary: { score: 92, total: 14, passed: 11, warning: 2, failed: 0, info: 1, check_mode: 'python' },
      groups: [
        { id: 'system', name: i18n.t("services:browserPreviewBootstrap.name_1"), items: [
          { name: i18n.t("services:browserPreviewBootstrap.name_2"), status: 'pass', value: 'Ubuntu 22.04 LTS' },
          { name: i18n.t("services:browserPreviewBootstrap.name_3"), status: 'pass', value: i18n.t("services:browserPreviewBootstrap.value_4") },
          { name: i18n.t("services:browserPreviewBootstrap.name_5"), status: 'warning', value: '1.2G / 3.6G (33%)', detail: i18n.t("services:browserPreviewBootstrap.detail_6") },
          { name: i18n.t("services:browserPreviewBootstrap.name_7"), status: 'pass', value: '17G / 40G (42%)' },
        ] },
        { id: 'web', name: i18n.t("services:browserPreviewBootstrap.name_8"), items: [
          { name: 'Nginx', status: 'pass', value: 'active (1.24.0)' },
          { name: 'Node.js', status: 'pass', value: 'v20.11.1' },
          { name: i18n.t("services:browserPreviewBootstrap.name_9"), status: 'pass', value: i18n.t("services:browserPreviewBootstrap.value_10") },
        ] },
        { id: 'ssl', name: i18n.t("services:browserPreviewBootstrap.name_11"), items: [
          { name: 'burrs.cloud', status: 'warning', value: i18n.t("services:browserPreviewBootstrap.value_12"), detail: i18n.t("services:browserPreviewBootstrap.detail_13") },
        ] },
        { id: 'database', name: i18n.t("services:browserPreviewBootstrap.name_14"), items: [
          { name: 'MySQL', status: 'info', value: i18n.t("services:browserPreviewBootstrap.value_15"), detail: i18n.t("services:browserPreviewBootstrap.detail_16") },
        ] },
        { id: 'site', name: i18n.t("services:browserPreviewBootstrap.name_17"), items: [
          { name: 'https://burrs.cloud', status: 'pass', value: 'HTTP 200, 312ms' },
          { name: i18n.t("services:browserPreviewBootstrap.name_18"), status: 'pass', value: i18n.t("services:browserPreviewBootstrap.value_19") },
          { name: i18n.t("services:browserPreviewBootstrap.name_20"), status: 'pass', value: i18n.t("services:browserPreviewBootstrap.value_21"), detail: i18n.t("services:browserPreviewBootstrap.detail_22") },
        ] },
      ],
    }),
    stderr: '',
    merged: false,
    durationMs: 1240,
    channel: 'ssh',
    truncated: false,
  }),
};

// ─── 场景/分类 CRUD mock（localStorage 后端，dev-only）────────────
// 让「我的网站」列表、新建网站与编辑器在纯浏览器下可交互，用于 UI
// 布局开发与可视化审计。数据存 sessionStorage 生命周期外的 localStorage，
// 关闭标签页后仍保留（浏览器调试数据，与 Tauri SQLite 完全隔离）。
const MOCK_SCENES_KEY = "__wc_mock_scenes__";
const MOCK_CATEGORIES_KEY = "__wc_mock_categories__";

function readMockRows(key: string): Record<string, unknown>[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
}

function writeMockRows(key: string, rows: Record<string, unknown>[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // 存储配额异常时静默降级为内存态（仅当前会话有效）
  }
}

function ensureDefaultCategory(): void {
  const rows = readMockRows(MOCK_CATEGORIES_KEY);
  if (!rows.some((r) => r.id === "cat_default")) {
    const now = Math.floor(Date.now() / 1000);
    rows.push({ id: "cat_default", name: i18n.t("services:browserPreviewBootstrap.name_23"), sortOrder: 0, createdAt: now, updatedAt: now });
    writeMockRows(MOCK_CATEGORIES_KEY, rows);
  }
}

const sceneMockHandlers: Record<string, InvokeHandler> = {
  get_all_scenes: () => readMockRows(MOCK_SCENES_KEY),
  get_scene: (_cmd, args) =>
    readMockRows(MOCK_SCENES_KEY).find((r) => r.id === args?.id) ?? null,
  get_scenes_by_category: (_cmd, args) =>
    readMockRows(MOCK_SCENES_KEY).filter((r) => (r.categoryId ?? "cat_default") === args?.categoryId),
  create_scene: (_cmd, args) => {
    const rows = readMockRows(MOCK_SCENES_KEY);
    rows.push(args?.scene as Record<string, unknown>);
    writeMockRows(MOCK_SCENES_KEY, rows);
    return null;
  },
  update_scene: (_cmd, args) => {
    const rows = readMockRows(MOCK_SCENES_KEY);
    const next = (args?.scene as Record<string, unknown>) ?? {};
    const idx = rows.findIndex((r) => r.id === next.id);
    if (idx >= 0) rows[idx] = next;
    else rows.push(next);
    writeMockRows(MOCK_SCENES_KEY, rows);
    return null;
  },
  delete_scene: (_cmd, args) => {
    writeMockRows(
      MOCK_SCENES_KEY,
      readMockRows(MOCK_SCENES_KEY).filter((r) => r.id !== args?.id),
    );
    return null;
  },
  get_all_categories: () => {
    ensureDefaultCategory();
    return readMockRows(MOCK_CATEGORIES_KEY);
  },
  get_category: (_cmd, args) =>
    readMockRows(MOCK_CATEGORIES_KEY).find((r) => r.id === args?.id) ?? null,
  save_category: (_cmd, args) => {
    ensureDefaultCategory();
    const rows = readMockRows(MOCK_CATEGORIES_KEY);
    const next = (args?.category as Record<string, unknown>) ?? {};
    const idx = rows.findIndex((r) => r.id === next.id);
    if (idx >= 0) rows[idx] = next;
    else rows.push(next);
    writeMockRows(MOCK_CATEGORIES_KEY, rows);
    return null;
  },
  delete_category: (_cmd, args) => {
    writeMockRows(
      MOCK_CATEGORIES_KEY,
      readMockRows(MOCK_CATEGORIES_KEY).filter((r) => r.id !== args?.id),
    );
    return null;
  },
  // 工作目录/磁盘相关命令在浏览器 mock 下无意义：返回"无工作目录"的同步结果
  reconcile_workdir_scene: () => ({ action: "noWorkdir", scene: null, path: "", detail: i18n.t("services:browserPreviewBootstrap.detail_24") }),
  read_workdir_scene: () => null,
};

let eventCbId = 0;

export function installBrowserPreviewMock(): void {
  if (typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) return;
  const internals = {
    // @tauri-apps/api/core invoke 走这里
    invoke: (cmd: string, _args?: Record<string, unknown>) => {
      const handler = handlers[cmd];
      if (handler) return Promise.resolve(handler(cmd, _args));
      if (cmd.startsWith('plugin:event|')) {
        // listen/unlisten：返回监听器 id（unlisten 回调里也走这里）
        return Promise.resolve(++eventCbId);
      }
      return Promise.reject(new Error(`[browser-mock] no handler for "${cmd}"`));
    },
    transformCallback: (cb: unknown) => {
      // 事件回调原样登记，mock 下事件永不触发
      void cb;
      return ++eventCbId;
    },
    metadata: { currentWindow: { label: 'browser-preview' }, currentWebview: { label: 'browser-preview' } },
    plugins: {},
  };
  (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = internals;
  // 场景 CRUD handlers 并入 handlers（运行期一次性合入，避免顶部引用顺序问题）
  Object.assign(handlers, sceneMockHandlers);
  console.info('[browser-mock] Tauri invoke polyfill installed (dev preview data)');
}
