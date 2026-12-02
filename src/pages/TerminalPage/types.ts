/** 终端页标签模型：SFTP / 远程桌面已改为独立弹出窗口，标签只承载终端会话。 */
export interface Tab {
  id: string;
  kind: 'terminal';
  title: string;
  isActive: boolean;
  connectionType: 'local' | 'ssh';
  ssh?: { host: string; port: number; username: string; authMethod: string; privateKeyPath?: string; password?: string };
  disconnected?: boolean;
  /** Truthful connection state; `disconnected` is kept as a compatibility alias. */
  conn?: { status: 'connecting' | 'connected' | 'disconnected'; error?: string };
  error?: string;
  profileId?: string;
  /** 来自既有 SSH 连接的 id，用于在连接管理页标记"使用中" */
  connectionId?: string;
}