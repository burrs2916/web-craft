import type { ConnectionConfig } from '../../../proto/connection';
import type { OpsTab } from './constants';

export interface SiteOpsPanelProps {
  connectionId: string;
  connections: ConnectionConfig[];
  /** 站点名，用于 AI 运维助手上下文。 */
  siteName?: string;
  /** 站点域名，用于 SSL 证书检测等。 */
  domain?: string;
  /** 站点 ID，用于 SSL 自动续期开关读写站点配置。 */
  siteId?: string;
  /** 远程部署路径，用于 AI 运维助手上下文。 */
  remotePath?: string;
  /** 初始选中的 Tab */
  initialTab?: OpsTab;
  /**
   * Tab 导航版本号（可选）：窗口复用时宿主每次收到 'site-ops-open' 递增它，
   * 面板据此强制同步 initialTab —— 菜单恒传同值 tab（如 env）时仅靠
   * initialTab prop 变化拉不回面板内部已切走的 tab。
   */
  tabVersion?: number;
}