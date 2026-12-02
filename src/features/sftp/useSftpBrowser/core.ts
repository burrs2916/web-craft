import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { join, tempDir } from '@tauri-apps/api/path';
import type { SshConnectionInfo } from '../../../proto/connection';
import {
  ensureLocalDir,
  onSftpStatus,
  readLocalTextFile,
  removeLocalDir,
  sftpDisconnect,
  sftpDownload,
  sftpList,
  sftpUpload,
  writeLocalTextFile,
  type SftpEntry,
} from '../../../core/services/sftp.service';
import { useNotify } from '../../../core/notification';
import { localizeBackendError } from '../../../core/backendError';
import type { ConfirmState } from '../SftpDialogs';
import type { RemoteFileEditorState } from '../RemoteFileEditor';
import {
  formatSize,
  isHiddenName,
  joinRemote,
  newTransferId,
  parentPath,
  readPref,
  sortEntries,
  writePref,
  type SortDir,
  type SortKey,
} from '../utils';
import {
  FAVORITES_KEY,
  SHOW_HIDDEN_KEY,
  SORT_KEY,
  isEditableName,
  isSftpMissingError,
  readFavorites,
  readSort,
  viewCoversDir,
  type HistoryState,
  type RemoteChangedPayload,
  type SftpConnState,
} from './helpers';
import { useSftpTransfers } from './useSftpTransfers';
import { useSftpMutations } from './useSftpMutations';

/**
 * Everything stateful about browsing one remote host: listing, navigation
 * history, selection, transfers and the destructive-action queue. Keeping it
 * out of the view makes the render tree readable and the logic testable.
 *
 * 本文件保留列表/导航/派生数据/选择/对话框等共享状态，传输子系统与变更子系统
 * 分别抽到 useSftpTransfers / useSftpMutations；对外返回结构与拆分前一致。
 */
export function useSftpBrowser(ssh: SshConnectionInfo) {
  const { t } = useTranslation('fileTransfer');
  const notify = useNotify().notify;

  const [path, setPath] = useState('.');
  /** Absolute home directory, learned the first time `.` is resolved. */
  const [homePath, setHomePath] = useState<string | null>(null);
  const [entries, setEntries] = useState<SftpEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sftpMissing, setSftpMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>(() => readSort().key);
  const [sortDir, setSortDir] = useState<SortDir>(() => readSort().dir);
  const [showHidden, setShowHidden] = useState(() => readPref(SHOW_HIDDEN_KEY) === '1');
  const [search, setSearch] = useState('');

  const [renaming, setRenaming] = useState<SftpEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [connState, setConnState] = useState<SftpConnState>('connecting');
  const [connectingSince, setConnectingSince] = useState<number | null>(null);
  const everReadyRef = useRef(false);
  const [chmodTargets, setChmodTargets] = useState<SftpEntry[] | null>(null);
  const [chmodValue, setChmodValue] = useState('644');
  const [batchRename, setBatchRename] = useState<SftpEntry[] | null>(null);
  // Inline error for whichever dialog is open; owned here so every opener
  // (rename/newFolder/newFile live in this hook, chmod/batchRename in the
  // mutations subsystem) can clear it on open, mirroring the reference impl.
  const [dialogError, setDialogError] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryState>({ canBack: false, canForward: false });
  const [favorites, setFavorites] = useState(readFavorites);

  // 在线编辑：非 null 时视图层弹出编辑器对话框。
  const [editor, setEditor] = useState<RemoteFileEditorState | null>(null);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorReloading, setEditorReloading] = useState(false);
  // 已有未保存草稿时再双击新文件：先挂起，等用户在确认框里拍板。
  const [pendingEdit, setPendingEdit] = useState<SftpEntry | null>(null);
  /** Mirror of `editor` — lets the edit callbacks avoid stale-closure traps. */
  const editorRef = useRef<RemoteFileEditorState | null>(null);
  editorRef.current = editor;
  /** Dirty flag reported by the editor; true = a draft would be lost. */
  const editorDirtyRef = useRef(false);
  const setEditorDirty = useCallback((d: boolean) => {
    editorDirtyRef.current = d;
  }, []);
  /** For the window-close guard: true while a draft would be lost. */
  const editorDirtyGetter = useCallback(
    () => editorRef.current !== null && editorDirtyRef.current,
    [],
  );
  /** Best-effort scratch cleanup; failure just means the OS temp dir cleans up later. */
  const cleanupScratch = useCallback((localDir: string | undefined) => {
    if (!localDir) return;
    removeLocalDir(localDir).catch(() => {});
  }, []);

  const sshRef = useRef(ssh);
  sshRef.current = ssh;
  /** Login directory learned from `.`; lets broadcasts using `.` be compared. */
  const homePathRef = useRef<string | null>(null);
  homePathRef.current = homePath;
  const pathRef = useRef(path);
  pathRef.current = path;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  /** Anchor row for Shift range selection — must survive the click extending it. */
  const anchorRef = useRef<number>(-1);
  const histRef = useRef<{ stack: string[]; idx: number }>({ stack: [], idx: -1 });

  const syncHistory = useCallback(() => {
    const h = histRef.current;
    setHistory({ canBack: h.idx > 0, canForward: h.idx >= 0 && h.idx < h.stack.length - 1 });
  }, []);

  const pushHistory = useCallback(
    (resolved: string) => {
      const h = histRef.current;
      if (h.stack[h.idx] === resolved) return;
      h.stack = h.stack.slice(0, h.idx + 1);
      h.stack.push(resolved);
      h.idx = h.stack.length - 1;
      syncHistory();
    },
    [syncHistory],
  );

  /** Fetch a directory. `record` is false when replaying the history stack. */
  const load = useCallback(
    async (target: string, record = true) => {
      // The very first listing IS the connection attempt; later listings are
      // ordinary navigation over a working session.
      const firstAttempt = !everReadyRef.current;
      if (firstAttempt) {
        setConnState('connecting');
        setConnectingSince(Date.now());
      }
      setLoading(true);
      setError(null);
      setSftpMissing(false);
      try {
        const res = await sftpList(sshRef.current, target);
        setEntries(res.entries);
        setPath(res.path);
        pathRef.current = res.path;
        // `.` is the only target the server expands into the login directory,
        // so this is the one chance to learn where "home" actually is.
        if (target === '.' && res.path.startsWith('/')) setHomePath(res.path);
        if (record) pushHistory(res.path);
        everReadyRef.current = true;
        setConnState('ready');
        setConnectingSince(null);
        return true;
      } catch (e) {
        if (isSftpMissingError(e)) setSftpMissing(true);
        else setError(localizeBackendError(e));
        // Only a first-attempt failure demotes the session — a denied
        // directory is not the same as a dropped link.
        if (firstAttempt) {
          setConnState('failed');
          setConnectingSince(null);
        }
        return false;
      } finally {
        setLoading(false);
      }
    },
    [pushHistory],
  );

  const resetViewState = useCallback(() => {
    setSelected(new Set());
    setFocused(null);
    setSearch('');
    anchorRef.current = -1;
  }, []);

  const navigate = useCallback(
    (target: string) => {
      resetViewState();
      void load(target, true);
    },
    [load, resetViewState],
  );

  const refresh = useCallback(() => {
    void load(pathRef.current, false);
  }, [load]);

  const goBack = useCallback(() => {
    const h = histRef.current;
    if (h.idx <= 0) return;
    h.idx -= 1;
    syncHistory();
    resetViewState();
    void load(h.stack[h.idx], false);
  }, [load, resetViewState, syncHistory]);

  const goForward = useCallback(() => {
    const h = histRef.current;
    if (h.idx >= h.stack.length - 1) return;
    h.idx += 1;
    syncHistory();
    resetViewState();
    void load(h.stack[h.idx], false);
  }, [load, resetViewState, syncHistory]);

  // ---- derived view data ---------------------------------------------------

  const hiddenCount = useMemo(
    () => entries.filter((e) => isHiddenName(e.name)).length,
    [entries],
  );

  const displayed = useMemo(() => {
    let list = entries;
    if (!showHidden) list = list.filter((e) => !isHiddenName(e.name));
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((e) => e.name.toLowerCase().includes(q));
    return sortEntries(list, sortKey, sortDir);
  }, [entries, showHidden, search, sortKey, sortDir]);

  const selectedEntries = useMemo(
    () => entries.filter((e) => selected.has(e.name)),
    [entries, selected],
  );

  const selectedSizeLabel = useMemo(() => {
    const bytes = selectedEntries.reduce((sum, e) => sum + (e.is_dir ? 0 : e.size), 0);
    return bytes > 0 ? formatSize(bytes) : '';
  }, [selectedEntries]);

  // ---- selection -----------------------------------------------------------

  const handleRowClick = useCallback(
    (entry: SftpEntry, index: number, e: MouseEvent) => {
      setFocused(entry.name);
      if (e.shiftKey && anchorRef.current >= 0) {
        const a = Math.min(anchorRef.current, index);
        const b = Math.max(anchorRef.current, index);
        setSelected(new Set(displayed.slice(a, b + 1).map((x) => x.name)));
        return;
      }
      anchorRef.current = index;
      if (e.metaKey || e.ctrlKey) {
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(entry.name)) next.delete(entry.name);
          else next.add(entry.name);
          return next;
        });
      } else {
        setSelected(new Set([entry.name]));
      }
    },
    [displayed],
  );

  const selectAll = useCallback(() => {
    setSelected(new Set(displayed.map((x) => x.name)));
  }, [displayed]);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setFocused(null);
    anchorRef.current = -1;
  }, []);

  const moveFocus = useCallback(
    (delta: number | 'first' | 'last') => {
      if (displayed.length === 0) return;
      const idx = displayed.findIndex((x) => x.name === focused);
      let next: number;
      if (delta === 'first') next = 0;
      else if (delta === 'last') next = displayed.length - 1;
      else if (idx < 0) next = delta > 0 ? 0 : displayed.length - 1;
      else next = Math.min(displayed.length - 1, Math.max(0, idx + delta));
      const entry = displayed[next];
      setFocused(entry.name);
      setSelected(new Set([entry.name]));
      anchorRef.current = next;
    },
    [displayed, focused],
  );

  const toggleHidden = useCallback(() => {
    setShowHidden((v) => {
      writePref(SHOW_HIDDEN_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  const handleSort = useCallback(
    (k: SortKey) => {
      const dir: SortDir = k === sortKey ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
      setSortKey(k);
      setSortDir(dir);
      writePref(SORT_KEY, `${k}:${dir}`);
      anchorRef.current = -1;
    },
    [sortKey, sortDir],
  );

  const startRename = useCallback((entry: SftpEntry) => {
    setDialogError(null);
    setRenaming(entry);
    setRenameValue(entry.name);
  }, []);

  const requestDelete = useCallback((names: string[]) => {
    if (names.length === 0) return;
    setConfirm({ kind: 'delete', names });
  }, []);

  // ---- subsystems ----------------------------------------------------------

  const transfers = useSftpTransfers({
    t,
    notify,
    sshRef,
    pathRef,
    entriesRef,
    confirm,
    setConfirm,
  });

  // ---- in-place remote file editing ---------------------------------------

  /**
   * Do the actual download + open for one entry. Split from `editFile` so the
   * pending-edit confirmation can call it after dropping the old editor,
   * without racing the guard that lives in `editFile`.
   */
  const openEditorFor = useCallback(
    async (entry: SftpEntry) => {
      const remotePath = joinRemote(pathRef.current, entry.name);
      try {
        // 每次编辑一个独立 scratch 目录：不同目录同名文件不互相覆盖，
        // 下载失败也不会读到上次残留的旧内容。
        const localDir = await join(await tempDir(), 'biosphere-sftp-edit', newTransferId());
        await ensureLocalDir(localDir);
        await sftpDownload(sshRef.current, [{ path: remotePath, isDir: false }], localDir);
        const localPath = await join(localDir, entry.name);
        const content = await readLocalTextFile(localPath);
        setEditor({ name: entry.name, remotePath, localDir, localPath, content });
      } catch (e) {
        notify(localizeBackendError(e), 'error');
      }
    },
    [notify],
  );

  /**
   * Open a remote text file in the in-place editor. Precheck first: binary
   * extension or oversized files fall straight through to the ordinary
   * download flow. If another file is already open *with unsaved edits*, park
   * the request — the view shows a confirm dialog, because silently replacing
   * the editor would destroy the user's draft.
   */
  const editFile = useCallback(
    async (entry: SftpEntry) => {
      if (!isEditableName(entry.name, entry.size)) {
        void transfers.downloadEntries([entry]);
        return;
      }
      if (editorRef.current && editorDirtyRef.current) {
        setPendingEdit(entry);
        return;
      }
      // 未修改直接换文件：旧 scratch 已无价值，立刻清掉再开新的。
      cleanupScratch(editorRef.current?.localDir);
      await openEditorFor(entry);
    },
    [transfers.downloadEntries, openEditorFor, cleanupScratch],
  );

  /** Confirmed: throw away the current draft and open the parked file. */
  const confirmPendingEdit = useCallback(() => {
    // 保存进行中时 scratch 正被上传读取，此刻换文件会把它删掉。
    if (editorSaving) return;
    const en = pendingEdit;
    setPendingEdit(null);
    editorDirtyRef.current = false;
    const old = editorRef.current;
    setEditor(null);
    cleanupScratch(old?.localDir);
    if (en) void openEditorFor(en);
  }, [pendingEdit, openEditorFor, cleanupScratch, editorSaving]);

  /** Re-download the file currently open in the editor and replace the draft. */
  const reloadEditorFile = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed || editorReloading) return;
    setEditorReloading(true);
    try {
      await sftpDownload(sshRef.current, [{ path: ed.remotePath, isDir: false }], ed.localDir);
      const content = await readLocalTextFile(ed.localPath);
      setEditor({ ...ed, content });
    } catch (e) {
      notify(localizeBackendError(e), 'error');
    } finally {
      setEditorReloading(false);
    }
  }, [editorReloading, notify]);

  /**
   * Save the edited draft back to the remote host: scratch file → sftp upload
   * under the *original* name (no `(1)` uniquifying) → broadcast
   * `sftp-remote-changed`. On failure the editor stays open with the draft
   * intact, so nothing typed is lost.
   */
  const saveEditedFile = useCallback(
    async (content: string) => {
      const ed = editor;
      // reloading 时下载正写同一 scratch 文件：此时保存会把两股写入互相践踏，
      // 产出损坏内容并原样传上去。按钮已禁用，这里兜底 keymap。
      if (!ed || editorSaving || editorReloading) return;
      setEditorSaving(true);
      try {
        await writeLocalTextFile(ed.localPath, content);
        const remoteDir = parentPath(ed.remotePath) ?? '.';
        await sftpUpload(
          sshRef.current,
          [ed.localPath],
          remoteDir,
          newTransferId(),
          [ed.name],
          false,
        );
        void emit<RemoteChangedPayload>('sftp-remote-changed', {
          host: sshRef.current.host,
          port: sshRef.current.port,
          username: sshRef.current.username,
          dir: remoteDir,
        });
        setEditor(null);
        editorDirtyRef.current = false;
        // 上传已完成，scratch 目录（原稿 + 草稿副本）不再需要，立即清掉。
        cleanupScratch(ed.localDir);
      } catch (e) {
        notify(localizeBackendError(e), 'error');
      } finally {
        setEditorSaving(false);
      }
    },
    [editor, editorSaving, editorReloading, notify, cleanupScratch],
  );

  /** Close the editor (discard or after save) and drop its scratch dir. */
  const closeEditor = useCallback(() => {
    // 保存中 scratch 正被上传读取，删目录会让上传读到一半的文件。
    if (editorSaving) return;
    const ed = editorRef.current;
    setEditor(null);
    editorDirtyRef.current = false;
    cleanupScratch(ed?.localDir);
  }, [cleanupScratch, editorSaving]);

  const mutations = useSftpMutations({
    t,
    notify,
    sshRef,
    pathRef,
    entriesRef,
    load,
    navigate,
    resetViewState,
    pushHistory,
    downloadEntries: transfers.downloadEntries,
    editFile,
    setBusy,
    setSelected,
    setFocused,
    setLoading,
    setEntries,
    setPath,
    renaming,
    renameValue,
    setRenaming,
    setRenameValue,
    newFolderName,
    setNewFolderOpen,
    setNewFolderName,
    newFileOpen,
    newFileName,
    setNewFileOpen,
    setNewFileName,
    chmodTargets,
    chmodValue,
    setChmodValue,
    setChmodTargets,
    batchRename,
    setBatchRename,
    setDialogError,
  });

  // 远端目录变化联动：任何上传成功（本窗口、其他 SFTP 窗口、终端工具栏）
  // 都广播 `sftp-remote-changed`。本窗口若连着同一台主机且正看着目标目录
  // （或其父目录），自动重列当前视图——文件即刻出现，无需手动刷新。
  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | null = null;
    void listen<RemoteChangedPayload>('sftp-remote-changed', (event) => {
      const p = event.payload;
      const ssh = sshRef.current;
      if (p.host !== ssh.host || p.port !== ssh.port || p.username !== ssh.username) return;
      // `.` 是远端登录目录：换算成本窗口学到的 home 再比对。
      const target = p.dir === '.' ? homePathRef.current : p.dir;
      if (!target || !viewCoversDir(pathRef.current, target)) return;
      void load(pathRef.current, false);
    })
      .then((fn) => {
        // StrictMode 双挂载：第一轮 cleanup 已跑过时立即注销，防泄漏。
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    };
  }, [load]);

  // Connection-lifecycle beats from the native pool. "connecting"/"ready"
  // drive the status light from the backend's actual view; "dropped" is
  // deliberately ignored here — the pool reconnects on the next operation,
  // whose own connecting/ready beats (or the invoke error path) update the
  // state, so a mid-transfer drop never flashes the whole pane.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onSftpStatus((s) => {
      if (s.phase === 'connecting') {
        setConnState('connecting');
        setConnectingSince(Date.now());
      } else if (s.phase === 'ready') {
        everReadyRef.current = true;
        setConnState('ready');
        setConnectingSince(null);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    void load('.', true);
    return () => {
      // Drop anything still waiting: the window is going away, so firing those
      // transfers would move files with nowhere to report the outcome.
      transfers.discardPendingTransfers();
      // 编辑 scratch 目录同样随窗口销毁清理；失败留给 OS temp 目录兜底。
      cleanupScratch(editorRef.current?.localDir);
      sftpDisconnect(sshRef.current).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- favorites -----------------------------------------------------------

  /** Only this connection's pins — different servers never share a list. */
  const connFavorites = useMemo(
    () => favorites.filter((f) => f.host === ssh.host && f.user === ssh.username),
    [favorites, ssh.host, ssh.username],
  );

  const isFavorite = useMemo(
    () => connFavorites.some((f) => f.path === path),
    [connFavorites, path],
  );

  /** Pin or unpin the directory currently on screen. */
  const toggleFavorite = useCallback(() => {
    setFavorites((prev) => {
      const me = {
        host: sshRef.current.host,
        user: sshRef.current.username,
        path: pathRef.current,
      };
      const same = (f: (typeof prev)[number]) =>
        f.host === me.host && f.user === me.user && f.path === me.path;
      const next = prev.some(same) ? prev.filter((f) => !same(f)) : [...prev, me];
      writePref(FAVORITES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const removeFavorite = useCallback((target: string) => {
    setFavorites((prev) => {
      const me = sshRef.current;
      const next = prev.filter(
        (f) => !(f.host === me.host && f.user === me.username && f.path === target),
      );
      writePref(FAVORITES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const parent = useMemo(() => parentPath(path), [path]);

  return {
    // data
    path,
    homePath,
    parent,
    entries,
    displayed,
    hiddenCount,
    selected,
    selectedEntries,
    selectedSizeLabel,
    focused,
    sortKey,
    sortDir,
    showHidden,
    search,
    loading,
    busy,
    error,
    connState,
    connectingSince,
    sftpMissing,
    transfers: transfers.transfers,
    history,
    // favorites
    favorites: connFavorites.map((f) => f.path),
    isFavorite,
    toggleFavorite,
    removeFavorite,
    // in-place remote file editing
    editor,
    editorSaving,
    editorReloading,
    pendingEdit,
    editFile,
    saveEditedFile,
    closeEditor,
    setEditorDirty,
    editorDirtyGetter,
    confirmPendingEdit,
    setPendingEdit,
    reloadEditorFile,
    // dialogs
    renaming,
    renameValue,
    newFolderOpen,
    newFolderName,
    newFileOpen,
    newFileName,
    confirm,
    chmodTargets,
    chmodValue,
    batchRename,
    // setters used by the view
    setSearch,
    setRenameValue,
    setNewFolderName,
    setNewFolderOpen,
    setNewFileName,
    setNewFileOpen,
    setRenaming,
    setConfirm,
    setChmodTargets,
    setChmodValue,
    setBatchRename,
    // actions
    navigate,
    refresh,
    goBack,
    goForward,
    openEntry: mutations.openEntry,
    startUpload: transfers.startUpload,
    pickAndUpload: transfers.pickAndUpload,
    runUpload: transfers.runUpload,
    confirmKeepBoth: transfers.confirmKeepBoth,
    downloadEntries: transfers.downloadEntries,
    downloadRemoteDir: transfers.downloadRemoteDir,
    retryTransfer: transfers.retryTransfer,
    deleteEntries: mutations.deleteEntries,
    requestDelete,
    startRename,
    submitRename: mutations.submitRename,
    submitNewFolder: mutations.submitNewFolder,
    submitNewFile: mutations.submitNewFile,
    startChmod: mutations.startChmod,
    submitChmod: mutations.submitChmod,
    startBatchRename: mutations.startBatchRename,
    submitBatchRename: mutations.submitBatchRename,
    dialogError,
    setDialogError,
    handleRowClick,
    handleSort,
    selectAll,
    clearSelection,
    moveFocus,
    toggleHidden,
    cancelTransfer: transfers.cancelTransfer,
    dismissTransfer: transfers.dismissTransfer,
    clearFinishedTransfers: transfers.clearFinishedTransfers,
  };
}