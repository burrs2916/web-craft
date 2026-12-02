// ChatComponents 拆分：类型定义 + 纯工具函数（无 React 组件）
// 供各子组件与调用方共用；主文件 ChatComponents.tsx 再导出以保持 import 路径不变。

export interface ToolCallDisplay {
  id: string;
  toolName: string;
  arguments: Record<string, unknown>;
  result: string | null;
  success: boolean | null;
  status: 'streaming' | 'running' | 'done' | 'denied';
  /** 执行耗时（毫秒） */
  durationMs?: number | null;
}

export interface ParsedToolCall {
  id: string;
  name: string;
  arguments: string;
}

export function parseToolCalls(toolCallsStr: string): ParsedToolCall[] {
  if (!toolCallsStr || toolCallsStr === '[]' || toolCallsStr === '') return [];
  try {
    const parsed = JSON.parse(toolCallsStr);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((tc: any) => ({
      id: tc.id || '',
      name: tc.function?.name || tc.name || '',
      arguments: tc.function?.arguments || tc.arguments || '{}',
    }));
  } catch {
    return [];
  }
}

export function parseArguments(argsStr: string): Record<string, unknown> {
  if (!argsStr) return {};
  try {
    const parsed = JSON.parse(argsStr);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    return {};
  } catch {
    return {};
  }
}

export function extractToolCallIdFromMsgId(msgId: string, convId: string): string | null {
  const prefix = `tool-${convId}-`;
  if (msgId.startsWith(prefix)) {
    return msgId.slice(prefix.length) || null;
  }
  if (msgId.startsWith('tool-')) {
    return msgId.slice(5) || null;
  }
  return null;
}

export interface AgentStatusInfo {
  status: string;
  iteration: number;
  maxIterations: number;
  detail?: string;
  streamStats?: {
    charsTotal: number;
    tokensEstimated: number;
    charsPerSec: number;
    tokensPerSec: number;
    elapsedMs: number;
  } | null;
  contextUsage?: {
    tokensUsed: number;
    contextWindow: number;
    usageRatio: number;
  } | null;
  /** 是否为 Ollama 本地模型（用于显示本地模型标识和专属样式） */
  isOllama?: boolean;
}

export interface ChatMessagesAreaProps {
  messages: import('../../proto/agent').MessageDto[];
  streamingContent: string;
  streamingReasoning?: string;
  streamingMsgId: string | null;
  loading: boolean;
  toolCalls: ToolCallDisplay[];
  agentColor: string;
  userColor: string;
  isDark: boolean;
  conversationId?: string;
  emptyIcon?: React.ReactNode;
  emptyText?: string;
  thinkingText?: string;
  agentStatus?: AgentStatusInfo | null;
  onEditMessage?: (messageId: string, content: string) => void;
  onRegenerate?: (messageId: string) => void;
}

export function markdownStyles(agentColor: string, isDark: boolean) {
  return {
    '& p': { m: 0, mb: 0.5 },
    '& p:last-child': { mb: 0 },
    '& pre': { bgcolor: isDark ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.06)', p: 1, borderRadius: 1, overflow: 'auto', fontSize: 12 },
    '& code': { fontFamily: 'monospace', fontSize: 12, bgcolor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)', px: 0.5, borderRadius: 0.5 },
    '& pre code': { bgcolor: 'transparent', px: 0 },
    '& ul, & ol': { pl: 2, m: 0 },
    '& li': { mb: 0.25 },
    '& h1, & h2, & h3, & h4': { m: 0, mb: 0.5, fontSize: 'inherit', fontWeight: 700 },
    '& blockquote': { borderLeft: `3px solid ${agentColor}40`, pl: 1.5, m: 0, color: 'text.secondary' },
    '& a': { color: agentColor, textDecoration: 'none' },
    '& table': { borderCollapse: 'collapse', fontSize: 12, width: '100%' },
    '& th, & td': { border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`, px: 1, py: 0.5 },
    '& th': { bgcolor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)', fontWeight: 600 },
  };
}

export interface FileAttachment {
  path: string;
  name: string;
}

export interface ChatInputAreaProps {
  input: string;
  setInput: (v: string) => void;
  handleSend: () => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
  loading: boolean;
  conversationId: string | null;
  agentName?: string;
  agentColor: string;
  userColor: string;
  isDark: boolean;
  placeholder?: string;
  onStop?: () => void;
  attachments?: FileAttachment[];
  onAttachmentsChange?: (files: FileAttachment[]) => void;
  hasFileTool?: boolean;
  /** 外部禁用原因（如会话已断开），提供时整个输入区被禁用并显示提示 */
  disabled?: boolean;
  disabledReason?: string;
}

/**
 * 根据上下文使用率获取对应颜色
 */
export function getContextUsageColor(ratio: number): string {
  if (ratio > 0.9) return '#FF5252';   // 红色 - 危险
  if (ratio > 0.75) return '#FF9800';  // 橙色 - 警告
  if (ratio > 0.5) return '#FFEB3B';   // 黄色 - 注意
  return 'text.disabled';              // 默认灰色
}

/**
 * 格式化流式速率为友好显示
 */
export function formatStreamRate(tokensPerSec: number, charsPerSec: number): string {
  if (tokensPerSec > 0) {
    if (tokensPerSec >= 100) {
      return `${tokensPerSec.toFixed(0)} tok/s`;
    }
    return `${tokensPerSec.toFixed(1)} tok/s`;
  }
  if (charsPerSec > 0) {
    return `${charsPerSec.toFixed(0)} char/s`;
  }
  return '';
}

/**
 * 格式化耗时为简短格式（如 1.2s, 300ms, 2m 30s）
 */
export function formatDurationShort(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return `${mins}m ${secs}s`;
}

/**
 * 格式化耗时为详细格式（用于 tooltip）
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} 毫秒`;
  if (ms < 60000) return `${(ms / 1000).toFixed(2)} 秒`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return `${mins} 分 ${secs} 秒 (${ms.toLocaleString()} ms)`;
}

/**
 * 刀 79（2026-11-02 真机反馈）：工具卡片标题从裸工具名（"file"）变成"动词 + 对象"一句人话。
 * 纯函数、零依赖 —— 原始 Arguments/Output 仍在展开的详情里，但一眼扫过去必须是读得懂的进度，
 * 不是 JSON 墙（反推一个站上百次工具调用，用户看的是这条流像不像"有人在干活"）。
 */
export function describeToolCall(
  toolName: string,
  args: Record<string, unknown> | null | undefined,
): string {
  if (!args) return toolName;
  const pathLike = (v: unknown): string | null => {
    if (typeof v !== 'string' || !v.trim()) return null;
    const segs = v.split('/').filter(Boolean);
    if (segs.length === 0) return v;
    return segs.length >= 2 ? `${segs[segs.length - 2]}/${segs[segs.length - 1]}` : segs[segs.length - 1];
  };
  switch (toolName) {
    case 'file': {
      const action = typeof args.action === 'string' ? args.action : 'file';
      const p = pathLike(args.path ?? args.file_path);
      const verb: Record<string, string> = { read: '读', list: '列目录', write: '写', edit: '改', search: '搜', grep: '搜' };
      return `${verb[action] ?? action}${p ? ` ${p}` : ''}`;
    }
    case 'terminal': {
      const cmd = typeof args.command === 'string' ? args.command.trim() : '';
      return cmd ? `执行 ${cmd.length > 40 ? `${cmd.slice(0, 40)}…` : cmd}` : '执行命令';
    }
    case 'canvas_ops': {
      const action = typeof args.action === 'string' ? args.action : 'canvas';
      const verbs: Record<string, string> = {
        overview: '摸底画布', window_list: '列编辑器窗口', scene_list: '列场景', scene_open: '打开场景', scene_create: '建场景',
        scene_close: '关场景', scene_delete: '删场景', scene_rename: '改场景名', site_list: '列站点', site_create: '建站点', site_rename: '改站点名', site_link: '绑站点', site_reverse: '', 
        view_add: '加视图', view_remove: '删视图', view_rename: '改视图名', view_set_home: '设首页', view_duplicate: '复制视图', view_order: '排视图序', view_set_path: '设路由', view_meta_update: '写页面元信息',
        component_get: '读组件', component_schema: '查组件规格', component_add: '放组件', component_update: '改组件', component_move: '挪组件', component_remove: '删组件', component_duplicate: '复制组件', component_reorder: '排组件序',
        layer_tree: '读图层', asset_import: '拷素材进媒体库', asset_link: '关联素材',
        event_actions_doc: '查交互手册', event_bind: '绑交互', event_unbind: '解交互',
        theme_get: '读主题', theme_set: '上主题色', canvas_set: '设画布', canvas_get: '读画布',
        plan_apply: '批量装配', plan_preview: '预演装配', checkpoint_save: '存快照', checkpoint_restore: '回快照',
        breakpoint_list: '列断点', component_get_effective: '读生效样式',
      };
      const zh = verbs[action];
      // 素材导入有两个来源（本地路径 / 远程 URL），计数要合计，否则只传 urls 时描述会空掉
      const assetCount =
        (Array.isArray(args.paths) ? args.paths.length : 0) +
        (Array.isArray(args.urls) ? args.urls.length : 0);
      const subject = pathLike(args.sceneId ?? args.target ?? args.componentId ?? null) ?? (assetCount > 0 ? `${assetCount} 个文件` : '');
      const head = zh === undefined ? action : zh === '' ? action : zh;
      return subject ? `${head} ${subject}` : head;
    }
    case 'plugin_manager': {
      const action = typeof args.action === 'string' ? args.action : '';
      const name = typeof args.name === 'string' ? args.name : '';
      return `插件 ${action}${name ? ` ${name}` : ''}`;
    }
    default:
      return toolName;
  }
}

/**
 * 刀 80（2026-11-02 李先生：「这些输出我们没有必要看，换成我们看得懂的」）——
 * 工具反馈按语义分两堆：
 *   · 读类（扫描/查看/摸底）：单行聚合「🔍 查看了 N 项」，点开才见原卡 —— 它们是 AI 的眼睛，不是它的作品；
 *   · 写类（放组件/装配/绑交互/拷素材…）：逐条保留卡片 —— 那是"正在砌的砖"，用户要的就是这个动作感。
 * 信息零丢弃：聚合行可展开回原卡片列表（含原始参数/结果详情）。
 */
const READ_FILE_ACTIONS = new Set(['read', 'list', 'search', 'grep', 'glob']);
const READ_CANVAS_ACTIONS = new Set([
  'overview', 'window_list', 'scene_list', 'site_list',
  'component_get', 'component_schema', 'component_get_effective',
  'layer_tree', 'canvas_get', 'theme_get', 'breakpoint_list',
  'event_actions_doc', 'plan_preview', 'checkpoint_list',
]);

/** 是否"读类"调用（未知工具/未知动作一律按写类保留 —— 宁可多显示，不可藏掉动作）。 */
export function isReadOnlyToolCall(
  toolName: string,
  args: Record<string, unknown> | null | undefined,
): boolean {
  if (!args) return false;
  if (toolName === 'file') return typeof args.action === 'string' && READ_FILE_ACTIONS.has(args.action);
  if (toolName === 'canvas_ops') return typeof args.action === 'string' && READ_CANVAS_ACTIONS.has(args.action);
  if (toolName === 'memory') return args.action !== 'save' && args.action !== 'add';
  return false;
}

/** 聚合行文案：labels = 各调用的 describeToolCall 短标签（调用方生成，纯函数只做拼装）。 */
export function summarizeReadCalls(labels: string[]): string {
  if (labels.length === 0) return '';
  if (labels.length === 1) return `查看了：${labels[0]}`;
  if (labels.length <= 3) return `查看了 ${labels.length} 项：${labels.join('、')}`;
  return `查看了 ${labels.length} 项：${labels.slice(0, 3).join('、')} 等`;
}
