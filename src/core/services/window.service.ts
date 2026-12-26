import i18n from "../../core/i18n";
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { localizeBackendError } from '../backendError';
import type { SshConnectionInfo } from '../../proto/connection';
import { previewWindowLabel } from './previewWindowLabel';

const openWindows = new Map<string, WebviewWindow>();

export interface OpenSiteOpsOptions {
  siteId: string;
  siteName?: string;
  connectionId: string;
  /** 初始打开的 Tab，默认 env（环境检测） */
  tab?: 'env' | 'deploy' | 'scripts' | 'tasks' | 'history';
}

export async function openSiteOpsWindow(opts: OpenSiteOpsOptions): Promise<WebviewWindow | null> {
  const key = `site-ops-${opts.siteId}`;

  const existing = await reuseOrRecreate(key);
  if (existing) {
    // 复用已开窗口时把新参数带过去：旧实现直接 return 只聚焦不切页，
    // 用户从菜单点「运维(env)」而窗口停在别的 tab 时感知为「点了没反应」。
    // SiteOpsWindowPage 监听本事件更新 initialTab/connectionId（tab 走版本号强制重同步，
    // 否则 payload 与既有 state 同值时不触发渲染，内部已切走的 tab 拉不回来）。
    if (opts.tab || opts.connectionId) {
      void emitTo(key, 'site-ops-open', { tab: opts.tab ?? null, connectionId: opts.connectionId ?? null }).catch(
        (e) => console.warn('[window] site-ops-open emit failed:', e),
      );
    }
    return existing;
  }

  const params = new URLSearchParams();
  params.set('siteId', opts.siteId);
  params.set('connectionId', opts.connectionId);
  if (opts.siteName) params.set('siteName', opts.siteName);
  if (opts.tab) params.set('tab', opts.tab);

  const title = opts.siteName ? i18n.t(`core:window.service.t_1`, { p0: opts.siteName }) : i18n.t("core:window.service.s_2");

  const webview = new WebviewWindow(key, {
    url: `/#/site-ops?${params.toString()}`,
    title,
    width: 1100,
    height: 750,
    minWidth: 720,
    minHeight: 500,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ Tauri v2 的 dragDropEnabled 默认 true：Rust 层在 OS 层面接管 webview 拖拽
    // （为支持「拖文件进窗口」），前端 HTML5 DnD（dragstart/dragover/drop）全部收不到
    // → 窗口内一切拖拽交互死掉（预览/发布网站里的树拖拽、列表拖排等，2026-10-17 实测：
    // 系统 Chrome 正常、App 预览窗口全死，根因即此）。本 App 全栈不使用文件拖入
    // （主窗口 tauri.conf.json 亦为 false，Rust 端零 DragDrop 监听），故统一关闭。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create site ops window:', e);
    openWindows.delete(key);
  });

  return webview;
}

export interface OpenGlobalConfigOptions {
  sceneId: string;
  sceneName?: string;
}

/**
 * 打开场景级全局配置独立窗口（网站列表卡片 + 编辑器画布共用同一入口）。
 *
 * 复用已开窗口时 emitTo 把最新 sceneId/sceneName 带过去：窗口页监听该事件
 * 切换目标场景（配置窗口一次只服务一个场景，重复打开 = 切换场景）。
 */
export async function openGlobalConfigWindow(opts: OpenGlobalConfigOptions): Promise<WebviewWindow | null> {
  const key = `global-config-${opts.sceneId}`;

  const existing = await reuseOrRecreate(key);
  if (existing) {
    void emitTo(key, 'global-config-open', { sceneId: opts.sceneId, sceneName: opts.sceneName ?? null }).catch(
      (e) => console.warn('[window] global-config-open emit failed:', e),
    );
    return existing;
  }

  const params = new URLSearchParams();
  params.set('sceneId', opts.sceneId);
  if (opts.sceneName) params.set('sceneName', opts.sceneName);

  const title = opts.sceneName ? i18n.t(`core:window.service.t_8`, { p0: opts.sceneName }) : i18n.t("core:window.service.s_9");

  const webview = new WebviewWindow(key, {
    url: `/#/global-config?${params.toString()}`,
    title,
    width: 900,
    height: 700,
    minWidth: 760,
    minHeight: 540,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ 同 openSiteOpsWindow：Tauri v2 dragDropEnabled 默认 true 会杀掉窗口内一切
    // HTML5 拖拽交互（色板拖选等），本 App 全栈不用文件拖入，统一关闭。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create global config window:', e);
    openWindows.delete(key);
  });

  return webview;
}

interface SshWindowParams {
  host: string;
  port?: number;
  username: string;
  authMethod: string;
  privateKeyPath?: string;
  password?: string;
  /** 来源连接的 id，用于把安装档位等偏好持久化到该连接。 */
  connectionId?: string;
  /**
   * 一次性凭据 token：密码/密钥已由 Rust 侧暂存，子窗口凭 token 取回。
   * 由 `stashSshCredentials` 填充，调用方不要手工设置。
   */
  token?: string;
}

/** 把前端窗口参数转成后端 `SshConnectionInfo`（snake_case），用于凭据暂存。 */
function toRustSsh(p: SshWindowParams) {
  return {
    host: p.host,
    port: p.port ?? 22,
    username: p.username,
    auth_method: p.authMethod,
    private_key_path: p.authMethod === 'private_key' ? (p.privateKeyPath ?? null) : null,
    password: p.authMethod === 'password' ? (p.password ?? null) : null,
  };
}

/**
 * 打开子窗口前，把含密码/密钥的凭据暂存到 Rust 侧（内存，一次性取回 + 5 分钟 TTL），
 * 返回一次性 token。URL 只传 token，绝不传密码 —— 这是「密码绝不进 URL」铁律的实现点。
 *
 * 无凭据（authMethod=none / 临时预填）时返回 undefined，子窗口按无凭据处理；
 * 暂存失败时抛出（调用方应中止开窗，而不是打开一个注定认证失败的窗口）。
 */
async function stashSshCredentials(sshParams: SshWindowParams): Promise<string | undefined> {
  if (!sshParams.password && !sshParams.privateKeyPath) return undefined;
  return invoke<string>('stash_sftp_credentials', { ssh: toRustSsh(sshParams) });
}

/**
 * One-time credential retrieval, safe under React 18 StrictMode.
 *
 * `take_stashed_credentials` consumes the token on the Rust side (take =
 * remove from the stash). StrictMode mounts every component twice —
 * effect → cleanup → effect — so a naive per-effect `invoke` fires the
 * take TWICE: the first call consumes the token and the second gets
 * "credentials expired". Deduplicate at the PROMISE level so the second
 * StrictMode run reuses the in-flight take. Each webview window is its own
 * JS context, so this map has exactly the lifetime of a one-time token.
 */
const inflightCredentialTakes = new Map<string, Promise<SshConnectionInfo>>();

export function takeCredentialsOnce(token: string): Promise<SshConnectionInfo> {
  const existing = inflightCredentialTakes.get(token);
  if (existing) return existing;
  const pending = invoke<SshConnectionInfo>('take_stashed_credentials', { token });
  inflightCredentialTakes.set(token, pending);
  return pending;
}

/**
 * Resolve an existing window by label, but only if it is actually usable.
 *
 * `WebviewWindow.getByLabel` can keep returning a window that failed to load or
 * was destroyed but not yet released by the runtime. If we then keep
 * `setFocus()`-ing that dead handle, clicking the toolbar button looks like it
 * "does nothing" — no new window, no error. So: if the window can't be focused
 * or isn't visible, destroy it and let the caller create a fresh one.
 */
/**
 * 给预览 URL 追加时间戳查询参数，绕过 WebView/HTTP 缓存，
 * 确保复用时加载的是最新生成的 preview.html 而非旧缓存。
 */
function refreshUrl(url: string): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${Date.now()}`;
}

async function reuseOrRecreate(key: string): Promise<WebviewWindow | null> {
  try {
    const existing = await WebviewWindow.getByLabel(key);
    if (!existing) return null;
    let alive = true;
    try {
      await existing.setFocus();
      const visible = await existing.isVisible().catch(() => false);
      alive = !!visible;
    } catch {
      alive = false;
    }
    if (alive) return existing;
    try {
      await existing.destroy();
    } catch {
      /* ignore */
    }
    return null;
  } catch {
    return null;
  }
}

function buildSshUrl(path: string, sshParams?: SshWindowParams): string {
  if (!sshParams) return `/#/${path}`;
  const params = new URLSearchParams();
  params.set('host', sshParams.host);
  if (sshParams.port) params.set('port', String(sshParams.port));
  params.set('username', sshParams.username);
  params.set('authMethod', sshParams.authMethod);
  if (sshParams.connectionId) params.set('connectionId', sshParams.connectionId);
  // 安全铁律：密码/密钥路径绝不进 URL（devtools / 历史 / 潜在日志都会留痕）。
  // 凭据已由 stashSshCredentials 暂存到 Rust 侧，这里只传一次性 token，
  // 子窗口凭 token 调 take_stashed_credentials 一次性取回。
  if (sshParams.token) params.set('token', sshParams.token);
  return `/#/${path}?${params.toString()}`;
}

export async function openSftpWindow(
  sshParams?: SshWindowParams,
  onError?: (msg: string) => void,
): Promise<WebviewWindow | null> {
  const key = 'sftp';

  const existing = await reuseOrRecreate(key);
  if (existing) return existing;

  // 凭据先暂存到 Rust 侧拿一次性 token，URL 不携带密码/密钥；暂存失败则不开窗。
  let token: string | undefined;
  if (sshParams) {
    try {
      token = await stashSshCredentials(sshParams);
    } catch (e) {
      console.error('[window] failed to stash ssh credentials:', e);
      onError?.(localizeBackendError(e));
      return null;
    }
  }

  const webview = new WebviewWindow(key, {
    url: buildSshUrl('sftp', sshParams ? { ...sshParams, token } : undefined),
    title: 'SFTP File Transfer',
    width: 900,
    height: 650,
    minWidth: 600,
    minHeight: 400,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ Tauri v2 的 dragDropEnabled 默认 true：Rust 层在 OS 层面接管 webview 拖拽
    // （为支持「拖文件进窗口」），前端 HTML5 DnD（dragstart/dragover/drop）全部收不到
    // → 窗口内一切拖拽交互死掉（预览/发布网站里的树拖拽、列表拖排等，2026-10-17 实测：
    // 系统 Chrome 正常、App 预览窗口全死，根因即此）。本 App 全栈不使用文件拖入
    // （主窗口 tauri.conf.json 亦为 false，Rust 端零 DragDrop 监听），故统一关闭。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e: any) => {
    console.error('[window] failed to create sftp window:', e);
    openWindows.delete(key);
    const raw = e?.payload?.message ?? e?.payload ?? e;
    onError?.(typeof raw === 'string' ? raw : JSON.stringify(raw));
  });

  return webview;
}

export interface OpenAiCopilotOptions {
  /// 绑定到指定 Agent（如远程桌面安装助手），不传则沿用用户已绑定的 copilot Agent。
  agentId?: string;
  /// 场景：'rd'（远程桌面安装）| 'srvEnv'（站点服务器环境安装）| 'ops'（运维助手）| 'envFix'（环境修复）。
  /// 决定窗口 label 与 AiCopilotPage 组装的会话 metadata 类型。
  scene?: 'rd' | 'srvEnv' | 'ops' | 'envFix';
  /// 设置指南携带的上下文，写入窗口 URL，供 AiCopilotPage 解析。
  sessionId?: string;
  host?: string;
  username?: string;
  /// 远程桌面安装模式：headless（无桌面版）/ basic（基础桌面版）/ full（全量安装）。
  installMode?: string;
  /// srvEnv / ops / envFix 场景：站点名与部署远程路径。
  siteName?: string;
  remotePath?: string;
  /// envFix 场景：站点域名。
  domain?: string;
  /// envFix 场景：环境检测报告 JSON 字符串。
  checkReport?: string;
}

export async function openAiCopilotWindow(opts?: OpenAiCopilotOptions): Promise<WebviewWindow | null> {
  // 带上下文的助手（远程桌面 / 服务器环境安装 / 运维）必须是独立窗口，
  // 否则会与普通 AI 对话共用 `ai-copilot` label，导致普通对话复用其窗口、
  // 继承安装上下文并误触发安装指令。
  const hasContext = !!(opts?.agentId || opts?.sessionId || opts?.host || opts?.username);
  const key = opts?.scene === 'srvEnv'
    ? 'ai-copilot-srv-env'
    : opts?.scene === 'ops'
      ? 'ai-copilot-ops'
      : opts?.scene === 'envFix'
        ? 'ai-copilot-env-fix'
        : hasContext ? 'ai-copilot-rd-setup' : 'ai-copilot';

  const existing = await WebviewWindow.getByLabel(key);
  if (existing) {
    // 窗口已存在时通过事件推送最新上下文，前端收到后刷新 metadata。
    // 避免 URL 中 session_id 过期导致 Agent 拿不到有效终端会话。
    if (opts) {
      try {
        await existing.emit('ai-copilot:context-update', opts);
      } catch (e) {
        console.warn('[window] failed to emit context-update to copilot window:', e);
      }
    }
    await existing.setFocus();
    return existing;
  }

  // 把上下文编码进 hash 路由的 query，供 AiCopilotPage 通过 useSearchParams 读取。
  const params = new URLSearchParams();
  if (opts?.scene) params.set('scene', opts.scene);
  if (opts?.agentId) params.set('agentId', opts.agentId);
  if (opts?.sessionId) params.set('sessionId', opts.sessionId);
  if (opts?.host) params.set('host', opts.host);
  if (opts?.username) params.set('username', opts.username);
  if (opts?.installMode) params.set('installMode', opts.installMode);
  if (opts?.siteName) params.set('siteName', opts.siteName);
  if (opts?.remotePath) params.set('remotePath', opts.remotePath);
  if (opts?.domain) params.set('domain', opts.domain);
  if (opts?.checkReport) params.set('checkReport', opts.checkReport);
  const query = params.toString();
  const url = query ? `/#/ai-copilot?${query}` : '/#/ai-copilot';

  const webview = new WebviewWindow(key, {
    url,
    title: 'AI Copilot',
    width: 880,
    height: 760,
    minWidth: 480,
    minHeight: 560,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ Tauri v2 的 dragDropEnabled 默认 true：Rust 层在 OS 层面接管 webview 拖拽
    // （为支持「拖文件进窗口」），前端 HTML5 DnD（dragstart/dragover/drop）全部收不到
    // → 窗口内一切拖拽交互死掉（预览/发布网站里的树拖拽、列表拖排等，2026-10-17 实测：
    // 系统 Chrome 正常、App 预览窗口全死，根因即此）。本 App 全栈不使用文件拖入
    // （主窗口 tauri.conf.json 亦为 false，Rust 端零 DragDrop 监听），故统一关闭。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create ai copilot window:', e);
    openWindows.delete(key);
  });

  return webview;
}

export interface OpenPreviewWindowOptions {
  /** 预览 URL（本地 HTTP 服务器地址） */
  url: string;
  /** 场景 id，用于窗口 label（一条链路一个场景一个窗口，避免后开者抢走前者） */
  sceneId?: string;
  /** 网站名称，用于窗口标题；无 sceneId 时回落为 label 来源 */
  sceneName?: string;
  /** 画布宽度，用于窗口默认宽度 */
  width?: number;
  /** 画布高度，用于窗口默认高度 */
  height?: number;
}

/**
 * 打开网站预览窗口 — 弹出一个完整的独立应用窗口显示渲染后的网站。
 *
 * 与其他窗口不同：预览窗口加载的是本地 HTTP 服务器 URL（http://127.0.0.1:port），
 * 而非应用内路由。窗口尺寸基于画布大小，可自由缩放。
 */
export async function openPreviewWindow(opts: OpenPreviewWindowOptions): Promise<WebviewWindow | null> {
  // label 按 sceneId 区分场景，保留 `preview-` 前缀（Rust 自动挑窗口 / capability 白名单
  // 都按这个前缀判定）。窗口标题仍用可读的 sceneName。
  const key = previewWindowLabel(opts.sceneId, opts.sceneName);

  // 加版本号查询参数，强制 WebView/HTTP 缓存失效，确保每次都加载最新生成的 preview.html
  const url = refreshUrl(opts.url);

  const existing = await reuseOrRecreate(key);
  if (existing) {
    // 【必须重建，不能复用】Tauri v2 的 WebviewWindow 没有 navigate/setUrl 方法
    // （那是 v1 API；v2 的导航在 Rust 侧 webview.navigate()）。旧代码写的
    // `(existing as ... & { navigate? }).navigate?.(url)` 因可选链恒为 no-op：
    // 复用窗口永远停在首次打开的 preview.html，即便 codegen 已重新出码、URL 已带
    // 新时间戳，用户看到的仍是旧产物 —— 这正是「编辑区改了、预览还是旧」的根因。
    // 所以这里显式销毁旧窗口，落到下方新建逻辑，用最新 url 重新加载。
    // refreshUrl 的 ?v= 时间戳同时绕开 WebView/HTTP 缓存，保证加载新产物。
    try {
      await existing.destroy();
    } catch {
      /* 销毁失败也继续新建；Tauri 对同 label 重复创建会报错，届时见下方 try 兜底 */
    }
    openWindows.delete(key);
  }

  const w = Math.min(opts.width ?? 1920, 1920);
  const h = Math.min(opts.height ?? 1080, 1080);
  const title = opts.sceneName ? i18n.t(`core:window.service.t_5`, { p0: opts.sceneName }) : i18n.t("core:window.service.s_6");

  const webview = new WebviewWindow(key, {
    url,
    title,
    width: w,
    height: h,
    minWidth: 320,
    minHeight: 240,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ Tauri v2 的 dragDropEnabled 默认 true：Rust 层在 OS 层面接管 webview 拖拽
    // （为支持「拖文件进窗口」），前端 HTML5 DnD（dragstart/dragover/drop）全部收不到
    // → 窗口内一切拖拽交互死掉（预览/发布网站里的树拖拽、列表拖排等，2026-10-17 实测：
    // 系统 Chrome 正常、App 预览窗口全死，根因即此）。本 App 全栈不使用文件拖入
    // （主窗口 tauri.conf.json 亦为 false，Rust 端零 DragDrop 监听），故统一关闭。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create preview window:', e);
    openWindows.delete(key);
  });

  return webview;
}

export interface OpenReverseStudioOptions {
  /** 目标站点（绑定与工作目录都挂在这个 site 上） */
  siteId?: string;
  /**
   * 落点场景 id —— 用户从哪个场景打开本窗口。外部 Agent 读 project.json 时
   * 需要它确认该往哪个场景里搭站；入口本来就知道答案，不该让 AI 反查或猜。
   */
  sceneId?: string;
  siteName?: string;
  domain?: string;
  /** 预填的参考项目目录（只读源）。不填则在窗口里选 */
  projectRoot?: string;
  /** 输出目录（工作目录 · 可写）：Agent API 契约与生成代码都落这里 */
  outputDir?: string;
}

/**
 * 「参考项目与工作目录」轻量独立窗口。
 *
 * 口径：平台不再内置复刻调度外壳，本窗口只负责登记两个目录并写 Agent API 契约；
 * 复刻由外部 AI 助手读契约后经 canvas_ops 自行完成。保留独立窗口是为了与编辑器
 * 并排共存（canvas_ops 走 Rust 广播跨窗投递，主窗口 CanvasOpsHost 接住）。
 *
 * 单实例：重复打开 = 聚焦 + 事件推送最新上下文（与 ai-copilot 同一模式，避免多窗打架）。
 */
export async function openReverseStudioWindow(opts?: OpenReverseStudioOptions): Promise<WebviewWindow | null> {
  const key = 'reverse-studio';

  const existing = await WebviewWindow.getByLabel(key);
  if (existing) {
    if (opts) {
      try {
        await existing.emit('reverse-studio:context', opts);
      } catch (e) {
        console.warn('[window] failed to emit context-update to reverse studio:', e);
      }
    }
    await existing.setFocus();
    return existing;
  }

  const params = new URLSearchParamsShim(opts);
  const query = params.toString();
  const url = query ? `/#/reverse-studio?${query}` : '/#/reverse-studio';

  const webview = new WebviewWindow(key, {
    url,
    title: i18n.t("core:window.service.title_7"),
    width: 760,
    height: 720,
    minWidth: 620,
    minHeight: 520,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create reverse studio window:', e);
    openWindows.delete(key);
  });

  return webview;
}

/** 把 OpenReverseStudioOptions 编成 query（只带非空字段，URL 保持干净） */
class URLSearchParamsShim {
  private parts: string[] = [];
  constructor(opts?: OpenReverseStudioOptions) {
    if (!opts) return;
    const put = (k: keyof OpenReverseStudioOptions, v?: string) => {
      const s = v?.trim();
      if (s) this.parts.push(`${k}=${encodeURIComponent(s)}`);
    };
    put('siteId', opts.siteId);
    put('sceneId', opts.sceneId);
    put('siteName', opts.siteName);
    put('domain', opts.domain);
    put('projectRoot', opts.projectRoot);
    put('outputDir', opts.outputDir);
  }
  toString(): string {
    return this.parts.join('&');
  }
}

/**
 * 打开「使用手册」独立窗口（Tauri v2 WebviewWindow）。
 *
 * 与 site-ops / global-config / reverse-studio 同族：手册页只加载自己的模块，
 * 不带主窗口的编辑器与终端等大件。全局只开一个（label 固定），
 * 重复点击 = 聚焦已有窗口。
 */
export async function openHelpWindow(): Promise<WebviewWindow | null> {
  const key = 'wc-help';

  const existing = await reuseOrRecreate(key);
  if (existing) return existing;

  const webview = new WebviewWindow(key, {
    url: '/#/help',
    title: i18n.t('core:window.service.help_title'),
    width: 1080,
    height: 860,
    minWidth: 760,
    minHeight: 560,
    center: true,
    resizable: true,
    decorations: true,
    focus: true,
    // ⚠️ 同 openSiteOpsWindow：Tauri v2 dragDropEnabled 默认 true 会杀掉窗口内一切
    // HTML5 拖拽交互（手册里的步骤图不做拖拽，但保持全栈一致）。
    dragDropEnabled: false,
  });

  openWindows.set(key, webview);

  webview.once('tauri://destroyed', () => {
    openWindows.delete(key);
  });

  webview.once('tauri://error', (e) => {
    console.error('[window] failed to create help window:', e);
    openWindows.delete(key);
  });

  return webview;
}
