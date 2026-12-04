import i18n from "../../core/i18n";
import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { writeToTerminal, getTerminalCwd } from '../../core/services/terminal.service';
import { copyText, pasteText } from '../../core/services/clipboard.service';
import { parseCommand } from '../../core/services/command.service';
import { sftpUpload, sftpList } from '../../core/services/sftp.service';
import { openAiCopilotWindow } from '../../core/services/window.service';
import { localizeBackendError } from '../../core/backendError';
import { useNotify } from '../../core/notification';
import { useLicenseStore } from '../../features/licensing/licenseStore';
import { useUpgradeDialogStore } from '../../features/licensing/upgradeDialogStore';
import { basename, newTransferId } from '../../features/sftp/utils';
import { uniqueRemoteName } from '../../features/sftp/useSftpBrowser/helpers';
import type { SshConnectionInfo } from '../../proto/connection';
import type { ProFeature } from '../../proto/licensing';
import type { TerminalEmulatorHandle } from '../../features/terminal';
import type { Tab } from './types';

interface UseTerminalActionsParams {
  tabs: Tab[];
  tabsRef: React.MutableRefObject<Tab[]>;
  activeCwd: string | null;
  getActiveTerminal: () => TerminalEmulatorHandle | undefined;
  setFindOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setContextMenu: React.Dispatch<React.SetStateAction<{ mouseX: number; mouseY: number; hasSelection: boolean } | null>>;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

/**
 * 作用于「当前激活终端」的动作：剪贴板、查找、滚动、右键菜单、命令执行，
 * 以及需要 Pro 授权的窗口启动（AI Copilot / 远程桌面）。
 */
export function useTerminalActions({
  tabs,
  tabsRef,
  activeCwd,
  getActiveTerminal,
  setFindOpen,
  setContextMenu,
  setPaletteOpen,
}: UseTerminalActionsParams) {
  const notify = useNotify().notify;
  const { t } = useTranslation('terminal');
  const [, setFindQuery] = useState('');

  const canUseFeature = useLicenseStore((s) => s.canUse);
  const openUpgrade = useUpgradeDialogStore((s) => s.openDialog);

  // Pro 功能授权检查：未付费时弹出升级对话框
  const guardProFeature = useCallback(
    (feature: ProFeature, action: () => void) => {
      if (canUseFeature(feature)) {
        action();
      } else {
        openUpgrade(feature);
      }
    },
    [canUseFeature, openUpgrade],
  );

  const handleClearBuffer = useCallback(() => {
    getActiveTerminal()?.clearBuffer();
  }, [getActiveTerminal]);

  const handleCopy = useCallback(() => {
    const terminal = getActiveTerminal();
    if (!terminal) return;
    const selection = terminal.getSelection();
    if (selection) {
      copyText(selection).catch((e) => notify(localizeBackendError(e)));
    }
  }, [getActiveTerminal]);

  const handlePaste = useCallback(() => {
    const terminal = getActiveTerminal();
    if (!terminal) return;
    pasteText().then((text) => {
      if (text) {
        terminal.paste(text);
        // 粘贴的命令也要记录历史（terminal.paste 不触发 onData，无法走正常 lineBuffer 流程）
        // 只记录第一个非空行，避免多行命令被拆成多条历史
        const activeTab = tabsRef.current.find((t) => t.isActive);
        if (activeTab) {
          const firstLine = text.split('\n').map((l) => l.trim()).find(Boolean);
          if (firstLine) {
            getTerminalCwd(activeTab.id).then((cwd) => {
              parseCommand(firstLine, activeTab.id, cwd ?? undefined).catch((e) => notify(localizeBackendError(e)));
            }).catch((e) => notify(localizeBackendError(e)));
          }
        }
      }
    }).catch((e) => notify(localizeBackendError(e)));
  }, [getActiveTerminal]);

  const handleFind = useCallback(() => {
    setFindOpen((prev) => !prev);
  }, [setFindOpen]);

  const handleFindNext = useCallback((query: string, options?: { caseSensitive?: boolean }) => {
    if (!query) return;
    setFindQuery(query);
    getActiveTerminal()?.findNext(query, { caseSensitive: options?.caseSensitive ?? false });
  }, [getActiveTerminal]);

  const handleFindPrevious = useCallback((query: string, options?: { caseSensitive?: boolean }) => {
    if (!query) return;
    setFindQuery(query);
    getActiveTerminal()?.findPrevious(query, { caseSensitive: options?.caseSensitive ?? false });
  }, [getActiveTerminal]);

  const handleSelectAll = useCallback(() => {
    getActiveTerminal()?.selectAll();
  }, [getActiveTerminal]);

  // 「上传到当前目录」：本地会话把所选文件复制进 cwd；SSH 会话上传到远端
  // （远端 cwd 未跟踪，落在远端 home）。SSH 上传前先列目标目录做重名去重，
  // 生成 remoteNames 传给后端——后端按 CREATE|TRUNCATE 覆盖写，不去重会
  // 静默覆盖远端同名文件。SFTP 属 Pro 能力，SSH 分支在选择文件前先过授权门。
  const handleUploadToCwd = useCallback(() => {
    const activeTab = tabsRef.current.find((t) => t.isActive);
    if (!activeTab) return;
    const isSsh = activeTab.connectionType === 'ssh' && !!activeTab.ssh;
    if (!isSsh && !activeCwd) {
      notify(t('no_cwd') || i18n.t("pages:useTerminalActions.s_1"), 'warning');
      return;
    }
    const startTransfer = (paths: string[]) => {
      if (isSsh && activeTab.ssh) {
        const ssh: SshConnectionInfo = {
          host: activeTab.ssh.host,
          port: activeTab.ssh.port,
          username: activeTab.ssh.username,
          auth_method: activeTab.ssh.authMethod as 'none' | 'password' | 'private_key',
          private_key_path: activeTab.ssh.privateKeyPath,
          password: activeTab.ssh.password,
        };
        // 大文件期间终端页没有进度 UI，先给一条"上传中"提示，完成/失败再补一条。
        notify(t('upload_to_cwd_started', { count: paths.length }) || i18n.t("pages:useTerminalActions.s_2"), 'info');
        // 列远端目录拿现有文件名，逐个生成不冲突的远端名（report.pdf → report (1).pdf）。
        // 若列目录失败（权限/网络），降级为「无去重」上传，但必须明确告知用户，
        // 否则成功提示会掩盖「远端同名文件被静默覆盖」的风险。
        sftpList(ssh, '.')
          .then((listing) => {
            const taken = new Set((listing?.entries ?? []).map((e) => e.name));
            const remoteNames = paths.map((p) => uniqueRemoteName(basename(p), taken));
            return sftpUpload(ssh, paths, '.', newTransferId(), remoteNames);
          })
          .catch(() => {
            notify(t('upload_dedup_failed') || i18n.t("pages:useTerminalActions.s_3"), 'warning');
            return sftpUpload(ssh, paths, '.', newTransferId(), undefined);
          })
          .then(() => {
            notify(t('upload_to_cwd_done') || i18n.t("pages:useTerminalActions.s_4"), 'success');
            // 实时反馈：广播远端目录已变化（dir='.'，由传输窗口换算成 home），
            // 已打开的 SFTP 窗口若在看该目录会自动重列——与窗口内上传同一通道。
            void emit('sftp-remote-changed', {
              host: ssh.host,
              port: ssh.port,
              username: ssh.username,
              dir: '.',
            });
          })
          .catch((e) => notify(localizeBackendError(e), 'error'));
      } else {
        invoke('local_copy_files', { localPaths: paths, destDir: activeCwd })
          .then(() => notify(t('upload_to_cwd_done') || i18n.t("pages:useTerminalActions.s_5"), 'success'))
          .catch((e) => notify(localizeBackendError(e), 'error'));
      }
    };
    const startPick = () => {
      openFileDialog({ multiple: true, title: t('upload_to_cwd') || i18n.t("pages:useTerminalActions.s_6") })
        .then((picked) => {
          if (!picked) return;
          const paths = Array.isArray(picked) ? picked : [picked];
          if (paths.length === 0) return;
          startTransfer(paths);
        })
        .catch(() => { /* 对话框取消/失败静默 */ });
    };
    // Pro 门在选择文件之前过：先选完文件再被告知要升级，体验是倒置的。
    if (isSsh) {
      guardProFeature('sftp', startPick);
    } else {
      startPick();
    }
  }, [activeCwd, guardProFeature, notify, tabsRef, t]);

  const handleRevealCwd = useCallback(() => {
    if (!activeCwd) {
      notify(t('no_cwd') || i18n.t("pages:useTerminalActions.s_7"), 'warning');
      return;
    }
    revealItemInDir(activeCwd).catch((e) => notify(localizeBackendError(e), 'error'));
  }, [activeCwd, notify, t]);

  const handleScrollToBottom = useCallback(() => {
    getActiveTerminal()?.scrollToBottom();
  }, [getActiveTerminal]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const terminal = getActiveTerminal();
    setContextMenu({
      mouseX: e.clientX,
      mouseY: e.clientY,
      hasSelection: terminal?.hasSelection() ?? false,
    });
  }, [getActiveTerminal, setContextMenu]);

  const handleCommandExecute = useCallback(
    (command: string) => {
      const activeTab = tabs.find((t) => t.isActive);
      if (activeTab) {
        const bytes = new TextEncoder().encode(command + '\n');
        writeToTerminal(activeTab.id, Array.from(bytes)).catch((e) => { console.error(e); notify(localizeBackendError(e)); });
        getTerminalCwd(activeTab.id).then((cwd) => {
          parseCommand(command, activeTab.id, cwd ?? undefined).catch((e) => notify(localizeBackendError(e)));
        }).catch((e) => notify(localizeBackendError(e)));
      }
      setPaletteOpen(false);
    },
    [tabs, setPaletteOpen],
  );

  const handleOpenAiCopilot = useCallback(() => {
    guardProFeature('ai_copilot', () => {
      openAiCopilotWindow().catch((e) => { console.error(e); notify(localizeBackendError(e)); });
    });
  }, [guardProFeature, notify]);

  return {
    handleClearBuffer,
    handleCopy,
    handlePaste,
    handleFind,
    handleFindNext,
    handleFindPrevious,
    handleSelectAll,
    handleRevealCwd,
    handleUploadToCwd,
    handleScrollToBottom,
    handleContextMenu,
    handleCommandExecute,
    handleOpenAiCopilot,
  };
}