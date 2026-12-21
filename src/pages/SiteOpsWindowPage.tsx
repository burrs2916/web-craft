import i18n from "../core/i18n";
import { useCallback, useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import { HardDriveIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { listen } from '@tauri-apps/api/event';
import { SiteOpsPanel } from '../components/ops/SiteOpsPanel';
import { OPS_TABS, type OpsTab } from '../components/ops/SiteOpsPanel/constants';
import { listConnections } from '../core/services/connection.service';
import { getSite } from '../core/services/cms.service';
import type { ConnectionConfig } from '../proto/connection';
import type { Site } from '../proto/cms';

/**
 * 运维中心独立窗口页面（WebviewWindow）。
 * 从 URL query 中读取 siteId / connectionId，加载连接列表后渲染 SiteOpsPanel。
 */
export function SiteOpsWindowPage() {
  const { t } = useTranslation('ops');
  const [searchParams] = useSearchParams();
  const siteId = searchParams.get('siteId') || '';
  const siteName = searchParams.get('siteName') || '';

  // connectionId / tab 走 state：URL 只是首次加载来源；同站窗口被复用时
  // window.service 会 emit 'site-ops-open' 带来新的 tab/connectionId（见 openSiteOpsWindow 复用分支）。
  // tab 值必须过 OPS_TABS 白名单 —— 任意字符串 as 强转会让 MUI Tabs 空选中且无反馈。
  const rawTab = searchParams.get('tab');
  const [connectionId, setConnectionId] = useState(searchParams.get('connectionId') || '');
  const [tabNav, setTabNav] = useState<{ tab: OpsTab; version: number } | null>(
    rawTab && (OPS_TABS as readonly string[]).includes(rawTab) ? { tab: rawTab as OpsTab, version: 0 } : null,
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<{ tab?: string | null; connectionId?: string | null }>('site-ops-open', (e) => {
      const p = e.payload ?? {};
      if (p.connectionId) setConnectionId(p.connectionId);
      if (p.tab && (OPS_TABS as readonly string[]).includes(p.tab)) {
        // version 必须递增：菜单恒传 tab='env'，payload 可能与既有 state 同值 ——
        // 同值 state 不重渲染，面板内部已切走的 tab 就同步不回来。
        setTabNav((prev) => ({ tab: p.tab as OpsTab, version: (prev?.version ?? 0) + 1 }));
      }
    }).then((u) => { unlisten = u; });
    return () => { if (unlisten) unlisten(); };
  }, []);

  const [connections, setConnections] = useState<ConnectionConfig[]>([]);
  const [site, setSite] = useState<Site | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeConn = useMemo(
    () => connections.find((c) => c.id === connectionId),
    [connections, connectionId],
  );

  // 从站点部署配置解析远程路径
  const siteRemotePath = useMemo(() => {
    if (!site) return '';
    try {
      const deploy = JSON.parse(site.deploy_config_json || '{}');
      return deploy.remote_path || '';
    } catch {
      return '';
    }
  }, [site]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [conns, siteData] = await Promise.all([
        listConnections(),
        siteId ? getSite(siteId).catch(() => null) : Promise.resolve(null),
      ]);
      setConnections(conns);
      setSite(siteData);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [siteId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // 更新窗口标题
  useEffect(() => {
    const title = siteName ? i18n.t(`pages:SiteOpsWindowPage.t_1`, { p0: siteName }) : i18n.t("pages:SiteOpsWindowPage.s_2");
    document.title = title;
  }, [siteName]);

  if (loading) {
    return (
      <Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress size={32} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 4 }}>
        <Alert severity="error" sx={{ maxWidth: 480 }}>{error}</Alert>
      </Box>
    );
  }

  if (!connectionId) {
    return (
      <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 6 }}>
        <HardDriveIcon size={56} weight="thin" style={{ opacity: 0.3, marginBottom: 16 }} />
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
          {t('title')}
        </Typography>
        <Alert severity="info" sx={{ maxWidth: 420 }}>
          {i18n.t(`pages:SiteOpsWindowPage.t_3`)}
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* 顶部标题栏 */}
      <Box
        sx={{
          px: 2.5,
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          borderBottom: '1px solid',
          borderColor: 'divider',
          userSelect: 'none',
          // 支持拖动窗口
          WebkitAppRegion: 'drag' as any,
          appRegion: 'drag' as any,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0, WebkitAppRegion: 'no-drag' as any, appRegion: 'no-drag' as any }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {site?.name || siteName || t('title')}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            {/* 地址一览（来自「我的网站 → 绑定站点」的云端真源）：域名 / SSH / 远程路径 */}
            {site?.domain && (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: 11 }}>
                {site.domain}
              </Typography>
            )}
            {activeConn && (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: 11 }}>
                {(() => {
                  try {
                    const s = JSON.parse(activeConn.config_json);
                    return `${s.username || ''}@${s.host || ''}`;
                  } catch {
                    return activeConn.name;
                  }
                })()}
              </Typography>
            )}
            {siteRemotePath && (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: 11 }}>
                {siteRemotePath}
              </Typography>
            )}
          </Box>
        </Box>
      </Box>

      {/* 运维面板内容 */}
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <SiteOpsPanel
          connectionId={connectionId}
          connections={connections}
          siteName={site?.name || siteName}
          domain={site?.domain}
          siteId={site?.id}
          remotePath={siteRemotePath}
          initialTab={tabNav?.tab}
          tabVersion={tabNav?.version}
        />
      </Box>
    </Box>
  );
}
