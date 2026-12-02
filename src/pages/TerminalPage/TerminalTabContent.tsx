import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { TerminalEmulator } from '../../features/terminal';
import type { TerminalEmulatorHandle } from '../../features/terminal';
import type { Tab } from './types';

interface TerminalTabContentProps {
  tab: Tab;
  onExit: (sessionId: string) => void;
  onTitleChange: (sessionId: string, title: string) => void;
  onFindResultsChange: (resultIndex: number, resultCount: number) => void;
  onReconnect: (tab: Tab) => void;
  onSpawnReady: (id: string) => void;
  setTerminalRef: (id: string, handle: TerminalEmulatorHandle | null) => void;
}

/**
 * 单个标签的内容层：只承载终端会话（SFTP / 远程桌面已改为独立弹出窗口），
 * 并在 SSH 断开时叠加「已断开 / 重连」覆盖层。所有标签同时挂载，仅切换可见性。
 */
export function TerminalTabContent({
  tab,
  onExit,
  onTitleChange,
  onFindResultsChange,
  onReconnect,
  onSpawnReady,
  setTerminalRef,
}: TerminalTabContentProps) {
  const { t } = useTranslation('terminal');
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';

  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        visibility: tab.isActive ? 'visible' : 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <TerminalEmulator
        ref={(handle) => {
          if (handle) setTerminalRef(tab.id, handle);
          else setTerminalRef(tab.id, null);
        }}
        sessionId={tab.id}
        onExit={onExit}
        onTitleChange={onTitleChange}
        onFindResultsChange={onFindResultsChange}
        onReady={() => onSpawnReady(tab.id)}
        visible={tab.isActive}
        profileId={tab.profileId}
        connectionType={tab.connectionType}
      />
          {tab.conn?.status === 'connecting' && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: isDark ? 'rgba(13,17,23,0.65)' : 'rgba(255,255,255,0.65)',
                zIndex: 9,
              }}
            >
              <Typography variant="body1" sx={{ color: 'text.secondary' }}>
                {tab.ssh
                  ? t('connecting_to', { host: `${tab.ssh.username}@${tab.ssh.host}` })
                  : t('status_connecting')}
              </Typography>
            </Box>
          )}
          {tab.disconnected && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: isDark ? 'rgba(13,17,23,0.85)' : 'rgba(255,255,255,0.85)',
                zIndex: 10,
                gap: 2,
              }}
            >
              <Typography variant="body1" sx={{ color: 'text.secondary', textAlign: 'center', px: 2 }}>
                {tab.error || t('disconnected')}
              </Typography>
              <Button
                variant="contained"
                size="small"
                onClick={() => onReconnect(tab)}
              >
                {t('reconnect')}
              </Button>
            </Box>
          )}
    </Box>
  );
}