import i18n from "../../core/i18n";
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
  if (ms < 1000) return i18n.t(`components:chatTypes.t_1`, { p0: ms });
  if (ms < 60000) return i18n.t(`components:chatTypes.t_2`, { p0: (ms / 1000).toFixed(2) });
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return i18n.t(`components:chatTypes.t_3`, { p0: mins, p1: secs, p2: ms.toLocaleString() });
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
      const verb: Record<string, string> = { read: i18n.t("components:chatTypes.read_4"), list: i18n.t("components:chatTypes.list_5"), write: i18n.t("components:chatTypes.write_6"), edit: i18n.t("components:chatTypes.edit_7"), search: i18n.t("components:chatTypes.search_8"), grep: i18n.t("components:chatTypes.grep_9") };
      return `${verb[action] ?? action}${p ? ` ${p}` : ''}`;
    }
    case 'terminal': {
      const cmd = typeof args.command === 'string' ? args.command.trim() : '';
      return cmd ? `执行 ${cmd.length > 40 ? `${cmd.slice(0, 40)}…` : cmd}` : i18n.t("components:chatTypes.s_10");
    }
    case 'canvas_ops': {
      const action = typeof args.action === 'string' ? args.action : 'canvas';
      const verbs: Record<string, string> = {
        overview: i18n.t("components:chatTypes.overview_11"), window_list: i18n.t("components:chatTypes.window_list_12"), scene_list: i18n.t("components:chatTypes.scene_list_13"), scene_open: i18n.t("components:chatTypes.scene_open_14"), scene_create: i18n.t("components:chatTypes.scene_create_15"),
        scene_close: i18n.t("components:chatTypes.scene_close_16"), scene_delete: i18n.t("components:chatTypes.scene_delete_17"), scene_rename: i18n.t("components:chatTypes.scene_rename_18"), site_list: i18n.t("components:chatTypes.site_list_19"), site_create: i18n.t("components:chatTypes.site_create_20"), site_rename: i18n.t("components:chatTypes.site_rename_21"), site_link: i18n.t("components:chatTypes.site_link_22"), site_reverse: '', 
        view_add: i18n.t("components:chatTypes.view_add_23"), view_remove: i18n.t("components:chatTypes.view_remove_24"), view_rename: i18n.t("components:chatTypes.view_rename_25"), view_set_home: i18n.t("components:chatTypes.view_set_home_26"), view_duplicate: i18n.t("components:chatTypes.view_duplicate_27"), view_order: i18n.t("components:chatTypes.view_order_28"), view_set_path: i18n.t("components:chatTypes.view_set_path_29"), view_meta_update: i18n.t("components:chatTypes.view_meta_update_30"),
        component_get: i18n.t("components:chatTypes.component_get_31"), component_schema: i18n.t("components:chatTypes.component_schema_32"), component_add: i18n.t("components:chatTypes.component_add_33"), component_update: i18n.t("components:chatTypes.component_update_34"), component_move: i18n.t("components:chatTypes.component_move_35"), component_remove: i18n.t("components:chatTypes.component_remove_36"), component_duplicate: i18n.t("components:chatTypes.component_duplicate_37"), component_reorder: i18n.t("components:chatTypes.component_reorder_38"),
        layer_tree: i18n.t("components:chatTypes.layer_tree_39"), asset_import: i18n.t("components:chatTypes.asset_import_40"), asset_link: i18n.t("components:chatTypes.asset_link_41"),
        event_actions_doc: i18n.t("components:chatTypes.event_actions_doc_42"), event_bind: i18n.t("components:chatTypes.event_bind_43"), event_unbind: i18n.t("components:chatTypes.event_unbind_44"),
        theme_get: i18n.t("components:chatTypes.theme_get_45"), theme_set: i18n.t("components:chatTypes.theme_set_46"), canvas_set: i18n.t("components:chatTypes.canvas_set_47"), canvas_get: i18n.t("components:chatTypes.canvas_get_48"),
        plan_apply: i18n.t("components:chatTypes.plan_apply_49"), plan_preview: i18n.t("components:chatTypes.plan_preview_50"), checkpoint_save: i18n.t("components:chatTypes.checkpoint_save_51"), checkpoint_restore: i18n.t("components:chatTypes.checkpoint_restore_52"),
        breakpoint_list: i18n.t("components:chatTypes.breakpoint_list_53"), component_get_effective: i18n.t("components:chatTypes.component_get_effective_54"),
      };
      const zh = verbs[action];
      // 素材导入有两个来源（本地路径 / 远程 URL），计数要合计，否则只传 urls 时描述会空掉
      const assetCount =
        (Array.isArray(args.paths) ? args.paths.length : 0) +
        (Array.isArray(args.urls) ? args.urls.length : 0);
      const subject = pathLike(args.sceneId ?? args.target ?? args.componentId ?? null) ?? (assetCount > 0 ? i18n.t(`components:chatTypes.t_55`, { p0: assetCount }) : '');
      const head = zh === undefined ? action : zh === '' ? action : zh;
      return subject ? `${head} ${subject}` : head;
    }
    case 'plugin_manager': {
      const action = typeof args.action === 'string' ? args.action : '';
      const name = typeof args.name === 'string' ? args.name : '';
      return i18n.t("components:chatTypes.pluginFmt", { p0: action }) + (name ? ` ${name}` : '');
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
  if (labels.length === 1) return i18n.t(`components:chatTypes.t_56`, { p0: labels[0] });
  if (labels.length <= 3) return i18n.t(`components:chatTypes.t_57`, { p0: labels.length, p1: labels.join('、') });
  return i18n.t(`components:chatTypes.t_58`, { p0: labels.length, p1: labels.slice(0, 3).join('、') });
}
