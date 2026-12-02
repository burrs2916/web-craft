import { useState, useCallback, useEffect, useRef } from 'react';
import { spawnTerminal, killTerminal, getTerminalCwd } from '../../core/services/terminal.service';
import { generateId } from '../../core/utils';
import type { PtyConfig } from '../../proto';
import { useConnectIntent } from '../../features/terminal/connectIntent';
import { readPersistedTabs, savePersistedTabs, tabToPersisted, canAutoRestore } from '../../features/terminal/sessionPersistence';
import { localizeBackendError } from '../../core/backendError';
import { useSettingsStore } from '../../engine';
import { useNotify } from '../../core/notification';
import { useTranslation } from 'react-i18next';
import { useLicenseStore } from '../../features/licensing/licenseStore';
import { useUpgradeDialogStore } from '../../features/licensing/upgradeDialogStore';
import { openSftpWindow } from '../../core/services/window.service';
import type { TerminalEmulatorHandle, ConnectionPickerResult } from '../../features/terminal';
import { initialConn, reduceConn, type ConnEvent } from '../../features/terminal/connectionStatus';
import type { Tab } from './types';

/**
 * 终端页标签与会话生命周期的核心状态：
 * 标签增删改选、跨重启恢复、落盘、cwd 轮询、连接意图消费。
 * 剪贴板/查找等「作用于当前终端」的动作在 useTerminalActions 中，
 * 全局快捷键与 Tauri 事件监听在 useTerminalShortcuts 中。
 */
export function useTerminalTabs() {
  const { t } = useTranslation('terminal');
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findResultCount, setFindResultCount] = useState<{ resultIndex: number; resultCount: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ mouseX: number; mouseY: number; hasSelection: boolean } | null>(null);
  const [activeCwd, setActiveCwd] = useState<string | null>(null);
  const tabsRef = useRef<Tab[]>([]);
  const terminalRefs = useRef<Map<string, TerminalEmulatorHandle>>(new Map());
  // Config is stashed until TerminalEmulator reports its listeners are live.
  // Spawning earlier loses the first screen of output and can leave orphan PTYs.
  const configStashRef = useRef<Map<string, PtyConfig>>(new Map());
  const spawnedIdsRef = useRef<Set<string>>(new Set());
  tabsRef.current = tabs;

  const shell = useSettingsStore((s) => s.settings.shell);
  const confirmBeforeClose = useSettingsStore((s) => s.settings.confirmBeforeClose);
  const notify = useNotify().notify;

  // —— 跨重启恢复：仅在首次挂载时执行一次 ——
  const [hydrated, setHydrated] = useState(false);
  const hydrateRef = useRef(false);

  const estimateTerminalSize = useCallback(() => {
    const activeTabEl = document.querySelector('[data-terminal-container] > div[style*="visible"]');
    if (activeTabEl) {
      const rect = activeTabEl.getBoundingClientRect();
      const fontSize = useSettingsStore.getState().settings.appearance.fontSize;
      const lineHeight = useSettingsStore.getState().settings.appearance.lineHeight;
      const cellHeight = fontSize * lineHeight;
      const cellWidth = fontSize * 0.6;
      if (rect.width > 0 && rect.height > 0 && cellHeight > 0 && cellWidth > 0) {
        return {
          cols: Math.max(10, Math.floor((rect.width - 16) / cellWidth)),
          rows: Math.max(5, Math.floor((rect.height - 16) / cellHeight)),
        };
      }
    }
    return { rows: 24, cols: 80 };
  }, []);

  const applyConn = useCallback((id: string, event: ConnEvent) => {
    setTabs((prev) => prev.map((t) => {
      if (t.id !== id) return t;
      const conn = reduceConn(t.conn ?? initialConn(t.connectionType === 'ssh'), event);
      return {
        ...t,
        conn,
        disconnected: conn.status === 'disconnected',
        error: conn.error,
      };
    }));
  }, []);

  useEffect(() => {
    if (hydrateRef.current) return;
    hydrateRef.current = true;

    if (!useSettingsStore.getState().settings.restoreTabsOnStartup) {
      setHydrated(true);
      return;
    }

    const persisted = readPersistedTabs();
    const size = estimateTerminalSize();
    const restored: Tab[] = [];
    let activeAssigned = false;

    for (const p of persisted) {
      // 密码认证的 SSH 会话因密码永不落盘，无法安全自动重连，跳过
      if (!canAutoRestore(p)) continue;
      // SFTP 已改为独立弹出窗口（不占终端标签），旧存档里的 sftp 标签不再恢复；
      // 用户需要时从工具栏重新打开独立窗口即可。
      if (p.kind === 'sftp') continue;

      const id = generateId();

      const config: PtyConfig = {
        rows: size.rows,
        cols: size.cols,
        shell: useSettingsStore.getState().settings.shell,
        connection_type: p.connectionType,
        ssh: p.ssh
          ? {
              host: p.ssh.host,
              port: p.ssh.port,
              username: p.ssh.username,
              auth_method: p.ssh.authMethod as 'none' | 'password' | 'private_key',
              private_key_path: p.ssh.privateKeyPath,
            }
          : undefined,
      };
      configStashRef.current.set(id, config);

      if (p.connectionType === 'ssh' && p.connectionId) {
        useConnectIntent.getState().addActiveConnection(p.connectionId);
      }

      restored.push({
        id,
        kind: 'terminal',
        title:
          p.title ||
          (p.connectionType === 'ssh' && p.ssh
            ? `${p.ssh.username}@${p.ssh.host}`
            : 'Terminal'),
        isActive: !activeAssigned,
        conn: initialConn(p.connectionType === 'ssh'),
        connectionType: p.connectionType,
        connectionId: p.connectionId,
        ssh: p.ssh ? { ...p.ssh, password: undefined } : undefined,
      });
      activeAssigned = true;
    }

    if (restored.length > 0) {
      setTabs(restored);
      notify(t('restore_restored', { count: restored.length }));
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 标签变化后落盘（仅保留安全元数据，password 不落盘）
  useEffect(() => {
    if (!hydrated) return;
    savePersistedTabs(tabs.map(tabToPersisted));
  }, [tabs, hydrated]);

  useEffect(() => {
    const activeTab = tabsRef.current.find((t) => t.isActive);
    if (!activeTab || activeTab.kind !== 'terminal' || !spawnedIdsRef.current.has(activeTab.id)) {
      setActiveCwd(null);
      return;
    }
    // cwd is cosmetic (status bar only). Never toast on failure: a closed or
    // still-spawning session would otherwise fire an error every 5 seconds.
    const poll = () => {
      getTerminalCwd(activeTab.id).then((cwd) => {
        if (cwd) setActiveCwd(cwd);
      }).catch(() => { /* cosmetic only */ });
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [tabs]);

  const getActiveTerminal = useCallback((): TerminalEmulatorHandle | undefined => {
    const activeTab = tabsRef.current.find((t) => t.isActive);
    if (!activeTab) return undefined;
    return terminalRefs.current.get(activeTab.id);
  }, []);

  const handleNewTerminal = useCallback(() => {
    setPickerOpen(true);
  }, []);

  const handleConnect = useCallback((result: ConnectionPickerResult) => {
    const id = generateId();
    const count = tabs.length + 1;
    const size = estimateTerminalSize();

    const config: PtyConfig = {
      rows: size.rows,
      cols: size.cols,
      shell,
      cwd: result.connectionType === 'local' ? activeCwd ?? undefined : undefined,
      connection_type: result.connectionType,
      ssh: result.ssh,
    };

    const title =
      result.connectionType === 'ssh' && result.ssh
        ? `${result.ssh.username}@${result.ssh.host}`
        : `Terminal ${count}`;

    configStashRef.current.set(id, config);

    if (result.connectionId && result.connectionType === 'ssh') {
      useConnectIntent.getState().addActiveConnection(result.connectionId);
    }

    setTabs((prev) => [
      ...prev.map((t) => ({ ...t, isActive: false })),
      {
        id,
        kind: 'terminal',
        title,
        isActive: true,
        conn: initialConn(result.connectionType === 'ssh'),
        connectionType: result.connectionType,
        connectionId: result.connectionId,
        ssh: result.ssh ? {
          host: result.ssh.host,
          port: result.ssh.port,
          username: result.ssh.username,
          authMethod: result.ssh.auth_method,
          privateKeyPath: result.ssh.private_key_path,
          password: result.ssh.password,
        } : undefined,
      },
    ]);
    setPickerOpen(false);
  }, [tabs.length, shell, activeCwd, estimateTerminalSize]);

  // Fired by TerminalEmulator once all Tauri listeners are live. Only now spawn
  // the backend PTY: the first screen is captured, and a tab closed before
  // onReady never leaves an orphan session behind.
  const handleSpawnReady = useCallback(async (id: string) => {
    const cfg = configStashRef.current.get(id);
    if (!cfg) return;
    if (!tabsRef.current.some((t) => t.id === id)) {
      configStashRef.current.delete(id);
      return;
    }
    configStashRef.current.delete(id);
    try {
      await spawnTerminal(id, cfg);
      spawnedIdsRef.current.add(id);
      terminalRefs.current.get(id)?.syncBackendSize();
      applyConn(id, { kind: 'spawn_ok' });
    } catch (e) {
      console.error(e);
      spawnedIdsRef.current.delete(id);
      applyConn(id, { kind: 'spawn_error', error: localizeBackendError(e) });
    }
  }, [applyConn]);

  // 消费来自"连接管理"页的连接意图：真正拉起一个 SSH/本地终端会话（复用 handleConnect）
  const handleConnectRef = useRef(handleConnect);
  handleConnectRef.current = handleConnect;
  useEffect(() => {
    const consumeAndConnect = () => {
      const pending = useConnectIntent.getState().consume();
      if (pending) handleConnectRef.current(pending);
    };
    consumeAndConnect();
    const unsub = useConnectIntent.subscribe((state) => {
      if (state.pending) consumeAndConnect();
    });
    return unsub;
  }, []);

  const doCloseTab = useCallback(
    (id: string) => {
      const tab = tabsRef.current.find((t) => t.id === id);
      if (tab?.kind === 'terminal') {
        killTerminal(id).catch((e) => { console.error(e); notify(localizeBackendError(e)); });
        terminalRefs.current.delete(id);
        configStashRef.current.delete(id);
        spawnedIdsRef.current.delete(id);
      }
      setTabs((prev) => {
        const closing = prev.find((t) => t.id === id);
        const filtered = prev.filter((t) => t.id !== id);
        // 若该 tab 关联某个连接，且关闭后没有其他同连接 tab，则从活跃集移除
        if (closing?.connectionId && !filtered.some((t) => t.connectionId === closing.connectionId)) {
          useConnectIntent.getState().removeActiveConnection(closing.connectionId);
        }
        if (prev.find((t) => t.id === id)?.isActive && filtered.length > 0) {
          filtered[filtered.length - 1].isActive = true;
        }
        return filtered;
      });
    },
    [],
  );

  const handleCloseTab = useCallback(
    (id: string) => {
      if (confirmBeforeClose) {
        setConfirmCloseId(id);
        return;
      }
      doCloseTab(id);
    },
    [confirmBeforeClose, doCloseTab],
  );

  const handleConfirmClose = useCallback(() => {
    if (!confirmCloseId) return;
    doCloseTab(confirmCloseId);
    setConfirmCloseId(null);
  }, [confirmCloseId, doCloseTab]);

  const handleCancelClose = useCallback(() => {
    setConfirmCloseId(null);
  }, []);

  const handleSelectTab = useCallback((id: string) => {
    setTabs((prev) => prev.map((t) => ({ ...t, isActive: t.id === id })));
  }, []);

  const handleExit = useCallback(
    (sessionId: string) => {
      const tab = tabsRef.current.find((t) => t.id === sessionId);
      if (tab?.connectionType === 'ssh') {
        spawnedIdsRef.current.delete(sessionId);
        applyConn(sessionId, { kind: 'closed' });
      } else {
        doCloseTab(sessionId);
      }
    },
    [applyConn, doCloseTab],
  );

  const handleReconnect = useCallback(
    (tab: Tab) => {
      if (!tab.ssh) return;
      killTerminal(tab.id).catch((e) => notify(localizeBackendError(e)));
      terminalRefs.current.delete(tab.id);
      configStashRef.current.delete(tab.id);
      spawnedIdsRef.current.delete(tab.id);
      const newId = generateId();
      const size = estimateTerminalSize();
      const config: PtyConfig = {
        rows: size.rows,
        cols: size.cols,
        shell,
        connection_type: 'ssh',
        ssh: {
          host: tab.ssh.host,
          port: tab.ssh.port,
          username: tab.ssh.username,
          auth_method: tab.ssh.authMethod as 'none' | 'password' | 'private_key',
          private_key_path: tab.ssh.privateKeyPath,
          password: tab.ssh.password,
        },
      };
      configStashRef.current.set(newId, config);
      setTabs((prev) =>
        prev.map((t) => (t.id === tab.id
          ? { ...t, id: newId, conn: initialConn(true), disconnected: false, error: undefined }
          : t)),
      );
    },
    [shell, estimateTerminalSize],
  );

  const canUseFeature = useLicenseStore((s) => s.canUse);
  const openUpgrade = useUpgradeDialogStore((s) => s.openDialog);

  const handleOpenSftp = useCallback(() => {
    const activeTab = tabsRef.current.find((t) => t.isActive);
    if (!activeTab?.ssh) return;

    if (!canUseFeature('sftp')) {
      openUpgrade('sftp');
      return;
    }

    // SFTP 是独立弹出窗口，不再占用终端标签：凭据走 CredentialStash
    // 一次性 token，绝不进 URL；暂存失败时 openSftpWindow 会中止开窗并回调报错。
    if (activeTab.connectionId) {
      useConnectIntent.getState().addActiveConnection(activeTab.connectionId);
    }

    const ssh = activeTab.ssh;
    void openSftpWindow(
      {
        host: ssh.host,
        port: ssh.port,
        username: ssh.username,
        authMethod: ssh.authMethod,
        privateKeyPath: ssh.privateKeyPath,
        password: ssh.password,
        connectionId: activeTab.connectionId,
      },
      (msg) => notify(msg),
    ).catch((e) => {
      console.error(e);
      notify(localizeBackendError(e));
    });
  }, [canUseFeature, openUpgrade, notify]);

  const handleTitleChange = useCallback((sessionId: string, title: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === sessionId ? { ...t, title } : t)),
    );
  }, []);

  const activeTab = tabs.find((t) => t.isActive);

  return {
    tabs,
    activeTab,
    activeCwd,
    tabsRef,
    terminalRefs,
    getActiveTerminal,
    notify,
    pickerOpen,
    setPickerOpen,
    paletteOpen,
    setPaletteOpen,
    confirmCloseId,
    findOpen,
    setFindOpen,
    findResultCount,
    setFindResultCount,
    contextMenu,
    setContextMenu,
    handleNewTerminal,
    handleConnect,
    handleCloseTab,
    handleConfirmClose,
    handleCancelClose,
    handleSelectTab,
    handleExit,
    handleReconnect,
    handleOpenSftp,
    handleTitleChange,
    handleSpawnReady,
  };
}