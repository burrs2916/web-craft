import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Divider from '@mui/material/Divider';
import {
  PlusIcon,
  XIcon,
  RobotIcon,
  BroomIcon,
  ClipboardIcon,
  ClipboardTextIcon,
  MagnifyingGlassIcon,
  PlugsConnectedIcon,
  FolderIcon,
  FolderOpenIcon,
  SelectionIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@mui/material/styles';
import { brand } from '../../../theme/brand';

interface TerminalToolbarProps {
  onNewTab?: () => void;
  onCloseTab?: () => void;
  onOpenAiCopilot?: () => void;
  onOpenSftp?: () => void;
  onClearBuffer?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  onFind?: () => void;
  findOpen?: boolean;
  isSshSession?: boolean;
  onOpenConnections?: () => void;
  onSelectAll?: () => void;
  /** Current working directory of the active local session — enables "open folder". */
  cwd?: string;
  onRevealCwd?: () => void;
  /** 选文件放入当前目录：本地复制进 cwd，SSH 上传到远端。 */
  onUploadToCwd?: () => void;
}

export function TerminalToolbar({
  onNewTab,
  onCloseTab,
  onOpenAiCopilot,
  onOpenSftp,
  onClearBuffer,
  onCopy,
  onPaste,
  onFind,
  findOpen,
  isSshSession,
  onOpenConnections,
  onSelectAll,
  cwd,
  onRevealCwd,
  onUploadToCwd,
}: TerminalToolbarProps) {
  const { t } = useTranslation('terminal');
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';

  const activeBtnSx = {
    bgcolor: 'rgba(45,212,191,0.15)',
    borderRadius: '6px',
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        px: 1,
        py: 0.25,
        borderBottom: '1px solid',
        borderColor: 'divider',
        backgroundColor: isDark ? brand.dark.elevated : brand.light.background,
        minHeight: 36,
      }}
    >
      {/* 终端操作按钮组 */}
      <Box sx={{ display: 'flex', gap: 0.25, alignItems: 'center' }}>
        <Tooltip title={t('new_tab')}>
          <IconButton size="small" onClick={onNewTab}>
            <PlusIcon size={16} weight="bold" color={isDark ? '#38BDF8' : '#0369A1'} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('close_tab')}>
          <IconButton size="small" onClick={onCloseTab}>
            <XIcon size={16} color={isDark ? '#F87171' : '#DC2626'} />
          </IconButton>
        </Tooltip>
      </Box>

      {/* 编辑操作按钮组 */}
      {(
        <>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5, borderColor: 'divider' }} />
          <Box sx={{ display: 'flex', gap: 0.25, alignItems: 'center' }}>
            <Tooltip title={t('clear_buffer')}>
              <IconButton size="small" onClick={onClearBuffer}>
                <BroomIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('copy_selection')}>
              <IconButton size="small" onClick={onCopy}>
                <ClipboardIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('paste_clipboard')}>
              <IconButton size="small" onClick={onPaste}>
                <ClipboardTextIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('find')}>
              <IconButton
                size="small"
                onClick={onFind}
                sx={findOpen ? activeBtnSx : {}}
              >
                <MagnifyingGlassIcon
                  size={16}
                  color={findOpen ? '#60A5FA' : isDark ? '#8FA3B0' : '#5A6B64'}
                  weight={findOpen ? 'fill' : 'regular'}
                />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('select_all')}>
              <IconButton size="small" onClick={onSelectAll}>
                <SelectionIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
              </IconButton>
            </Tooltip>
            {!isSshSession && (
              <Tooltip title={t('reveal_cwd')}>
                <IconButton size="small" onClick={onRevealCwd} disabled={!cwd}>
                  <FolderOpenIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
                </IconButton>
              </Tooltip>
            )}
            {/* 上传到当前目录：本地 = 复制进 cwd；SSH = 上传到远端。
                本地会话未知 cwd 时禁用；SSH 始终可用（落远端 home）。 */}
            <Tooltip title={t('upload_to_cwd')}>
              <IconButton
                size="small"
                onClick={onUploadToCwd}
                disabled={!isSshSession && !cwd}
              >
                <UploadSimpleIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
              </IconButton>
            </Tooltip>
          </Box>
        </>
      )}

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5, borderColor: 'divider' }} />

      {/* 外部工具按钮组 */}
      <Box sx={{ display: 'flex', gap: 0.25, alignItems: 'center' }}>
        <Tooltip title={t('open_ai_copilot')}>
          <IconButton size="small" onClick={onOpenAiCopilot}>
            <RobotIcon size={16} color={isDark ? '#81C784' : '#2E7D32'} />
          </IconButton>
        </Tooltip>
        {isSshSession && (
          <Tooltip title={t('open_sftp')}>
            <IconButton size="small" onClick={onOpenSftp}>
              <FolderIcon
                size={16}
                color={isDark ? '#FBBF24' : '#D97706'}
              />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('open_connections')}>
          <IconButton size="small" onClick={onOpenConnections}>
            <PlugsConnectedIcon size={16} color={isDark ? '#8FA3B0' : '#5A6B64'} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}
