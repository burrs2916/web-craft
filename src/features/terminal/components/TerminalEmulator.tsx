import { useEffect, useRef, useCallback, useState, useMemo, memo, forwardRef, useImperativeHandle } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { listen, type UnlistenFn, emit } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import { writeToTerminal, resizeTerminal, getTerminalCwd } from '../../../core/services/terminal.service';
import { copyText, pasteText } from '../../../core/services/clipboard.service';
import { parseCommand } from '../../../core/services/command.service';
import { getDefaultProfile } from '../../../core/services/profile.service';
import { useSettingsStore, getThemeAppearance } from '../../../engine';
import { useNotify } from '../../../core/notification';
import { localizeBackendError } from '../../../core/backendError';
import { termLog, renderFields } from '../../../core/terminalLog';
import { useTranslation } from 'react-i18next';
import type { AppearanceConfig } from '../../../proto';
import '@xterm/xterm/css/xterm.css';
import Box from '@mui/material/Box';

export interface TerminalEmulatorHandle {
  findNext: (query: string, options?: { regex?: boolean; wholeWord?: boolean; caseSensitive?: boolean }) => void;
  findPrevious: (query: string, options?: { regex?: boolean; wholeWord?: boolean; caseSensitive?: boolean }) => void;
  clearBuffer: () => void;
  focus: () => void;
  getSelection: () => string;
  paste: (text: string) => void;
  selectAll: () => void;
  scrollToBottom: () => void;
  clearSearchDecorations: () => void;
  hasSelection: () => boolean;
  /** First backend resize after spawnTerminal resolves (session must exist). */
  syncBackendSize: () => void;
}

interface TerminalEmulatorProps {
  sessionId: string;
  onExit?: (sessionId: string) => void;
  onTitleChange?: (sessionId: string, title: string) => void;
  onFindResultsChange?: (resultIndex: number, resultCount: number) => void;
  /** Fired once all three Tauri listeners are registered, so the parent can
   *  spawn the backend PTY without losing the first screen of output. */
  onReady?: (sessionId: string) => void;
  visible?: boolean;
  profileId?: string;
  connectionType?: 'local' | 'ssh';
  /** SSH path click → open file transfer at that directory (stable useCallback ref). */
  onRemotePathActivate?: (path: string) => void;
}

function buildTheme(appearance: ReturnType<typeof getThemeAppearance>) {
  return {
    background: appearance.background,
    foreground: appearance.foreground,
    cursor: appearance.cursorColor,
    cursorAccent: appearance.background,
    selectionBackground: appearance.selectionBackground,
    selectionForeground: appearance.selectionForeground,
    black: appearance.colors[0] || '#0A0F1A',
    red: appearance.colors[1] || '#FF7B72',
    green: appearance.colors[2] || '#00E676',
    yellow: appearance.colors[3] || '#FBBF24',
    blue: appearance.colors[4] || '#38BDF8',
    magenta: appearance.colors[5] || '#CE93D8',
    cyan: appearance.colors[6] || '#4DD0E1',
    white: appearance.colors[7] || '#E8F1EC',
    brightBlack: appearance.colors[8] || '#8FA3B0',
    brightRed: appearance.colors[9] || '#FF8A80',
    brightGreen: appearance.colors[10] || '#69F0AE',
    brightYellow: appearance.colors[11] || '#FFE57F',
    brightBlue: appearance.colors[12] || '#80D8FF',
    brightMagenta: appearance.colors[13] || '#EA80FC',
    brightCyan: appearance.colors[14] || '#84FFFF',
    brightWhite: appearance.colors[15] || '#FFFFFF',
  };
}

// alt-screen switch sequences (\x1b[?47/1047/1049h|l) can be split across two
// output chunks. Hold an incomplete trailing prefix until the next chunk so
// altScreenRef cannot drift (TUI fit guard + post-TUI ghost cleanup depend on it).
const ALT_SEQ_PREFIX_RE = /^(?:\x1b|\x1b\[|\x1b\[\?|\x1b\[\?1|\x1b\[\?10|\x1b\[\?104|\x1b\[\?1047|\x1b\[\?1049)$/;

// `React.memo` on the emulator: the xterm instance, its addons and its event
// listeners live entirely in refs and effects, so a re-render with unchanged
// props is pure overhead. Without this, every parent state change (a tab
// switch, a cwd poll, a find-bar result) re-rendered every open terminal.
//
// The parent must pass stable callback identities — `onFindResultsChange`
// and the `ref` callback are the two that used to be inline arrows.
export const TerminalEmulator = memo(
  forwardRef<TerminalEmulatorHandle, TerminalEmulatorProps>(
  function TerminalEmulator({
    sessionId,
    onExit,
    onTitleChange,
    onFindResultsChange,
    onReady,
    visible = true,
    profileId,
    connectionType = 'local',
    onRemotePathActivate,
  }, ref) {
    const { t } = useTranslation('terminal');
    const containerRef = useRef<HTMLDivElement>(null);
    const terminalRef = useRef<Terminal | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const searchAddonRef = useRef<SearchAddon | null>(null);
    const unlistenersRef = useRef<UnlistenFn[]>([]);
    const lineBufferRef = useRef('');
    const lastCommandRef = useRef<string | null>(null);
    const textEncoderRef = useRef(new TextEncoder());
    const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const selectionChangeOffRef = useRef<import('@xterm/xterm').IDisposable | null>(null);
    const middleClickHandlerRef = useRef<((e: MouseEvent) => void) | null>(null);
    const dragDropUnlistenRef = useRef<UnlistenFn | null>(null);
    const resizeOffRef = useRef<import('@xterm/xterm').IDisposable | null>(null);
    // 当前挂载的 WebGL 渲染器 addon；null = canvas 回退。设置页 webglRenderer
    // 开关通过热更新 effect 对已存在的终端立即生效，无需重建标签页。
    const webglAddonRef = useRef<WebglAddon | null>(null);
    // React StrictMode re-runs effects on the same instance; refs survive the
    // simulated unmount, so every per-run guard must be re-armed at effect entry.
    const isDisposedRef = useRef(false);
    // True only after the parent has confirmed the backend PTY session exists.
    // All backend calls (resize/write) must be gated on this to avoid hitting a
    // not-yet-spawned session (which returns "session not found" and pops a toast).
    const sessionReadyRef = useRef(false);
    // Output-volume metering, used to detect a runaway output flood that can
    // stall the renderer on Windows. Reset every second when reported.
    const outputBytesRef = useRef(0);
    const outputChunksRef = useRef(0);
    const outputWindowStartRef = useRef(Date.now());
    const readyFiredRef = useRef(false);
    const altScreenRef = useRef(false);
    const altCarryRef = useRef('');
    const visibleRef = useRef(visible);
    visibleRef.current = visible;
    const connectionTypeRef = useRef(connectionType);
    connectionTypeRef.current = connectionType;
    const onRemotePathActivateRef = useRef(onRemotePathActivate);
    onRemotePathActivateRef.current = onRemotePathActivate;
    const [terminalReady, setTerminalReady] = useState(false);
    const [profileAppearance, setProfileAppearance] = useState<AppearanceConfig | null>(null);

    const themeMode = useSettingsStore((s) => s.settings.theme);
    const settingsAppearance = useSettingsStore((s) => s.settings.appearance);
    const appearanceCustomized = useSettingsStore((s) => s.settings.appearanceCustomized);
    const scrollback = useSettingsStore((s) => s.settings.scrollback);
    const copyOnSelect = useSettingsStore((s) => s.settings.copyOnSelect);
    const pasteOnMiddleClick = useSettingsStore((s) => s.settings.pasteOnMiddleClick);
    const webglRenderer = useSettingsStore((s) => s.settings.webglRenderer);
    const notify = useNotify().notify;

    // 粘贴的命令记录到历史（terminal.paste 不触发 onData）
    // 只记录第一个非空行，避免多行命令（for/do/done）被拆成多条历史
    const recordPastedCommand = (text: string, sid: string) => {
      const firstLine = text.split('\n').map((l) => l.trim()).find(Boolean);
      if (firstLine) {
        getTerminalCwd(sid).then((cwd) => {
          parseCommand(firstLine, sid, cwd ?? undefined).catch((e) => notify(localizeBackendError(e)));
        }).catch((e) => notify(localizeBackendError(e)));
      }
    };

    useEffect(() => {
      if (profileId) {
        import('../../../core/services/profile.service').then(({ listProfiles }) => {
          listProfiles().then((profiles) => {
            const profile = profiles.find((p) => p.id === profileId);
            if (profile) {
              try {
                setProfileAppearance(JSON.parse(profile.config_json));
              } catch (err) {
                console.error('TerminalEmulator: JSON.parse profile config from listProfiles', err);
              }
            }
          }).catch((e) => notify(localizeBackendError(e)));
        }).catch((e) => notify(localizeBackendError(e)));
      } else {
          getDefaultProfile().then((profile) => {
          if (profile) {
            try {
              setProfileAppearance(JSON.parse(profile.config_json));
            } catch (err) {
              console.error('TerminalEmulator: JSON.parse default profile config', err);
            }
          }
        }).catch((e) => notify(localizeBackendError(e)));
      }
    }, [profileId]);

    const appearance = useMemo(() => {
      // 用户显式自定义过配色（设置页改过任一颜色）→ 固定使用 settings.appearance；
      // 未自定义 → 跟随主题套（getThemeAppearance 的 dark/light 常量），保持原主题联动行为。
      const baseAppearance = appearanceCustomized ? settingsAppearance : getThemeAppearance(themeMode);
      if (!profileAppearance) return baseAppearance;
      return {
        ...baseAppearance,
        ...profileAppearance,
        colors: baseAppearance.colors,
        selectionBackground: baseAppearance.selectionBackground,
        selectionForeground: baseAppearance.selectionForeground,
        cursorColor: baseAppearance.cursorColor,
      };
    }, [themeMode, profileAppearance, settingsAppearance, appearanceCustomized]);

    // 同样需要稳定引用：theme 对象每次新建会让 xterm 认为"配色变了"而重绘。
    const theme = useMemo(() => buildTheme(appearance), [appearance]);

    useImperativeHandle(ref, () => ({
      findNext: (query: string, options?: { regex?: boolean; wholeWord?: boolean; caseSensitive?: boolean }) => {
        searchAddonRef.current?.findNext(query, options);
      },
      findPrevious: (query: string, options?: { regex?: boolean; wholeWord?: boolean; caseSensitive?: boolean }) => {
        searchAddonRef.current?.findPrevious(query, options);
      },
      clearBuffer: () => {
        const term = terminalRef.current;
        if (!term) return;
        try {
          term.clear();
          // Force a full repaint: WebGL/DOM can keep a desynced black scroll
          // area after clear(), which looks like a bricked terminal.
          term.refresh(0, term.rows - 1);
        } catch {
          try { term.refresh(0, term.rows - 1); } catch { /* noop */ }
        }
      },
      focus: () => {
        terminalRef.current?.focus();
      },
      getSelection: () => {
        return terminalRef.current?.getSelection() ?? '';
      },
      paste: (text: string) => {
        terminalRef.current?.paste(text);
      },
      selectAll: () => {
        terminalRef.current?.selectAll();
      },
      scrollToBottom: () => {
        terminalRef.current?.scrollToBottom();
      },
      clearSearchDecorations: () => {
        searchAddonRef.current?.clearDecorations();
      },
      hasSelection: () => {
        return terminalRef.current?.hasSelection() ?? false;
      },
      syncBackendSize: () => {
        const term = terminalRef.current;
        const fit = fitAddonRef.current;
        const container = containerRef.current;
        if (!term || !fit || !container || !term.element) return;
        // Mark ready as soon as the parent confirms the backend session is alive.
        // Subsequent fit/resize calls are now safe to hit the backend.
        sessionReadyRef.current = true;
        const internal = term as any;
        const rendererReady = !!(
          internal._renderer?.value?.dimensions ||
          internal._core?._renderService?._renderer?.value?.dimensions ||
          internal._core?.viewport
        );
        if (!rendererReady) return;
        const rect = container.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        try {
          fit.fit();
        } catch (err) {
          console.warn('TerminalEmulator: syncBackendSize fit() failed', err);
        }
        resizeTerminal(sessionId, term.rows, term.cols).catch((e) => notify(localizeBackendError(e)));
      },
    }), [sessionId, notify]);

    const handleResize = useCallback(() => {
      if (resizeTimerRef.current) {
        clearTimeout(resizeTimerRef.current);
      }
      resizeTimerRef.current = setTimeout(() => {
        if (isDisposedRef.current) return;
        const term = terminalRef.current;
        const fit = fitAddonRef.current;
        const container = containerRef.current;
        if (!fit || !term || !container) return;
        if (terminalRef.current !== term) return;
        if (!term.element) return;
        if (!visibleRef.current) return;
        // Never refit while a TUI owns the alternate screen: fit() resizes the
        // buffer and leaves duplicated ghosts after vim/less exits.
        if (altScreenRef.current) return;
        // Cross-platform safety: ensure renderer is ready before fit() to prevent
        // 'this._renderer.value.dimensions' undefined errors on Windows/Linux/macOS
        const internal = term as any;
        const rendererReady = !!(
          internal._renderer?.value?.dimensions ||
          internal._core?._renderService?._renderer?.value?.dimensions ||
          internal._core?.viewport
        );
        if (!rendererReady) return;
        const rect = container.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        try {
          fit.fit();
          term.focus();
        } catch (err) {
          console.warn('TerminalEmulator: fit() during resize failed', err);
        }
      }, 100);
    }, []);

    useEffect(() => {
      // Re-arm per-run guards before anything else (StrictMode double mount).
      isDisposedRef.current = false;
      readyFiredRef.current = false;
      altScreenRef.current = false;
      altCarryRef.current = '';

      if (!containerRef.current) return;

      const terminal = new Terminal({
        cursorBlink: appearance.cursorBlink,
        cursorStyle: appearance.cursorStyle,
        fontSize: appearance.fontSize,
        fontFamily: appearance.fontFamily,
        lineHeight: appearance.lineHeight,
        scrollback,
        allowTransparency: true,
        theme: buildTheme(appearance),
      });

      const fitAddon = new FitAddon();
      const webLinksAddon = new WebLinksAddon((_event: MouseEvent, uri: string) => {
        openUrl(uri).catch((err) => {
          console.error('TerminalEmulator: openUrl failed', err);
          window.open(uri, '_blank');
        });
      });
      const searchAddon = new SearchAddon();

      searchAddon.onDidChangeResults(({ resultIndex, resultCount }) => {
        onFindResultsChange?.(resultIndex, resultCount);
      });

      terminal.loadAddon(fitAddon);
      terminal.loadAddon(webLinksAddon);
      terminal.loadAddon(searchAddon);

      // Make file paths in terminal output clickable: local sessions reveal in
      // the file manager, SSH sessions open the file-transfer view or copy.
      const onPathActivate = (p: string) => {
        if (connectionTypeRef.current === 'ssh') {
          const openInSftp = onRemotePathActivateRef.current;
          if (openInSftp) {
            openInSftp(p);
            return;
          }
          copyText(p)
            .then(() => notify(t('toast_remote_path_copied') || '已复制远程路径', 'info'))
            .catch(() => notify(t('copy_failed') || '复制失败', 'error'));
          return;
        }
        revealItemInDir(p)
          .then(() => { /* opened */ })
          .catch(() => {
            copyText(p)
              .then(() => notify(t('toast_path_copied') || '已复制路径', 'info'))
              .catch(() => notify(t('copy_failed') || '复制失败', 'error'));
          });
      };
      // No lookbehind: older macOS Safari/WKWebView throws on it.
      const FILE_PATH_RE = /(?:\/[^\s:"']+)+|(?:\.{1,2}\/[^\s:"']+)+|[A-Za-z]:\\[^\s:"']+/g;
      try {
        terminal.registerLinkProvider({
          provideLinks: (y: number, cb: (links: any) => void) => {
            try {
              // xterm uses 1-based row numbers; buffer.getLine() is 0-based.
              const line = terminal.buffer.active.getLine(y - 1);
              if (!line) { cb(undefined); return; }
              const text = line.translateToString(true);
              const links: any[] = [];
              for (const m of text.matchAll(FILE_PATH_RE)) {
                if (m[0].includes('://')) continue;
                const path = m[0].replace(/[.,;)\]}）】」』、，。；！？]+$/, '');
                if (!path) continue;
                const start = m.index ?? 0;
                const len = path.length;
                if (start + len > terminal.cols) continue;
                const isAbs = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
                links.push({
                  range: { start: { x: start + 1, y }, end: { x: start + len, y } },
                  text: path,
                  activate: () => onPathActivate(path),
                  tooltip:
                    connectionTypeRef.current === 'ssh'
                      ? (isAbs ? (t('tooltip_open_in_sftp') || '在文件传输中打开') : (t('tooltip_copy_path') || '复制路径'))
                      : (t('tooltip_open_in_file_manager') || '在文件管理器中打开'),
                });
              }
              cb(links.length ? links : undefined);
            } catch {
              cb(undefined);
            }
          },
        });
      } catch (err) {
        console.warn('TerminalEmulator: registerLinkProvider failed', err);
      }

      // CRITICAL FIX for "this._renderer.value.dimensions" undefined error:
      // xterm.js viewport's syncScrollArea is called synchronously during onResize/onScroll
      // events, but the renderer dimensions may not be initialized yet. We monkey-patch the
      // viewport's syncScrollArea to bail out safely when renderer is not ready.
      const installViewportGuard = () => {
        const internal = terminal as any;
        const viewport = internal._core?.viewport;
        if (!viewport) return;
        if (viewport.syncScrollArea && !viewport.__guarded) {
          const original = viewport.syncScrollArea.bind(viewport);
          viewport.syncScrollArea = function (...args: any[]) {
            try {
              const renderer = internal._core?._renderService?._renderer?.value
                || internal._renderer?.value;
              if (!renderer || !renderer.dimensions) return;
              return original(...args);
            } catch {
              return;
            }
          };
          viewport.__guarded = true;
        }
      };

      // Open terminal immediately. The viewport guard handles renderer race conditions.
      // We do NOT wait for non-zero container size because:
      // 1. Container may be initially hidden (visibility: hidden) when tab is inactive
      // 2. xterm.js needs to be opened to attach DOM, then fit() will resize it later
      try {
        terminal.open(containerRef.current);
        installViewportGuard();
        // Try WebGL renderer with fallback to canvas (default)
        // WebGL may fail on Linux (no GPU/driver issues) or virtualized environments
        if (webglRenderer) {
          try {
            const webglAddon = new WebglAddon();
            webglAddon.onContextLoss(() => {
              // A lost WebGL context is the classic Windows "the app went
              // white / stopped repainting" symptom: the GPU process died or
              // the driver reset. Record it so a report can tell a renderer
              // crash apart from a backend hang.
              termLog('WARN', 'renderer', 'webgl.context-lost', renderFields({ sessionId }));
              try { webglAddon.dispose(); } catch { /* noop */ }
              if (webglAddonRef.current === webglAddon) webglAddonRef.current = null;
            });
            terminal.loadAddon(webglAddon);
            webglAddonRef.current = webglAddon;
            termLog('DEBUG', 'renderer', 'webgl.loaded', renderFields({ sessionId }));
          } catch (err) {
            termLog('WARN', 'renderer', 'webgl.unavailable', renderFields({ sessionId, error: String(err) }));
            console.warn('TerminalEmulator: WebGL renderer unavailable, falling back to canvas', err);
          }
        } else {
          termLog('DEBUG', 'renderer', 'canvas.selected', renderFields({ sessionId }));
        }
      } catch (err) {
        termLog('ERROR', 'renderer', 'terminal.open.failed', renderFields({ sessionId, error: String(err) }));
        console.error('TerminalEmulator: terminal.open() failed', err);
      }

      terminal.onBell(() => {
        const currentBellStyle = useSettingsStore.getState().settings.bellStyle;
        if (currentBellStyle === 'visual') {
          if (!containerRef.current) return;
          containerRef.current.style.outline = '2px solid rgba(45,212,191,0.6)';
          containerRef.current.style.outlineOffset = '-2px';
          setTimeout(() => {
            if (containerRef.current) {
              containerRef.current.style.outline = 'none';
            }
          }, 200);
        } else if (currentBellStyle === 'sound') {
          try {
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.value = 800;
            gain.gain.value = 0.1;
            osc.start();
            osc.stop(ctx.currentTime + 0.1);
          } catch (err) {
            console.error('TerminalEmulator: AudioContext bell sound', err);
          }
        }
      });

      terminal.attachCustomKeyEventHandler((e: KeyboardEvent) => {
        // xterm handles printable characters (incl. Space, keyCode=32) via the
        // `keypress` event. Returning `false` here would block default handling and
        // swallow those characters, so non-keydown events must be let through.
        if (e.type !== 'keydown') return true;
        // IME 组合中（中文输入法拼音/五笔组合等）：Enter 是"确认选词"而不是发送命令，
        // keyCode 229 表示浏览器正处于 IME 组合状态。这里放行给 xterm/输入法处理，
        // 避免把选词回车误发成 \r（导致命令被空回车打断），也避免组合状态吞掉后续回车。
        if (e.isComposing || e.keyCode === 229) {
          return true;
        }
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.shiftKey && (e.key === 'C' || e.key === 'c')) {
          const selection = terminal.getSelection();
          if (selection) {
            copyText(selection).catch((e) => notify(localizeBackendError(e)));
          }
          return false;
        }
        if (mod && e.shiftKey && (e.key === 'V' || e.key === 'v')) {
          pasteText().then((text) => {
            if (text) {
              terminal.paste(text);
              recordPastedCommand(text, sessionId);
            }
          }).catch((e) => notify(localizeBackendError(e)));
          return false;
        }
        return true;
      });

      // Mark terminal ready immediately so the container becomes visible.
      // The actual fit() will happen via ResizeObserver once the container has size.
      // This is critical: previously, terminalReady stayed false if container was hidden,
      // which caused an infinite hidden state where the terminal could never become visible.
      setTerminalReady(true);

      // Best-effort initial fit (will retry via ResizeObserver if container has no size yet)
      const tryInitialFit = () => {
        if (isDisposedRef.current || altScreenRef.current) return;
        const fit = fitAddonRef.current;
        const container = containerRef.current;
        const term = terminalRef.current;
        if (!fit || !container || !term || !term.element) return;
        // Skip if renderer not ready yet (will retry on resize)
        const internal = term as any;
        const rendererReady = !!(
          internal._renderer?.value?.dimensions ||
          internal._core?._renderService?._renderer?.value?.dimensions
        );
        if (!rendererReady) return;
        const rect = container.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        try {
          fit.fit();
          if (sessionReadyRef.current) {
            resizeTerminal(sessionId, term.rows, term.cols).catch((e) => { console.error('TerminalEmulator: initial fit resize', e); });
          }
        } catch (err) {
          console.warn('TerminalEmulator: initial fit() failed', err);
        }
      };
      // Try fit a few times across animation frames to catch the renderer once ready
      requestAnimationFrame(() => {
        tryInitialFit();
        requestAnimationFrame(() => {
          tryInitialFit();
          setTimeout(tryInitialFit, 100);
        });
      });

      if (copyOnSelect) {
        selectionChangeOffRef.current = terminal.onSelectionChange(() => {
          const selection = terminal.getSelection();
          if (selection) {
            copyText(selection).catch((e) => notify(localizeBackendError(e)));
          }
        });
      }

      if (pasteOnMiddleClick) {
        const handler = (e: MouseEvent) => {
          if (e.button === 1) {
            e.preventDefault();
            pasteText().then((text) => {
              if (text) {
                terminal.paste(text);
                recordPastedCommand(text, sessionId);
              }
            }).catch((e) => notify(localizeBackendError(e)));
          }
        };
        containerRef.current.addEventListener('mousedown', handler);
        middleClickHandlerRef.current = handler;
      }

      getCurrentWebviewWindow().onDragDropEvent((event) => {
        if (event.payload.type === 'drop') {
          const paths = event.payload.paths;
          if (paths && paths.length > 0) {
            // Windows shell（cmd/PowerShell）用双引号包裹含空格路径；
            // Unix 系 shell 用单引号。用错引号会导致 cmd 不认路径。
            const isWindows = /Windows|Win32|Win64/i.test(`${navigator.userAgent} ${navigator.platform || ''}`);
            const q = isWindows ? '"' : "'";
            const formatted = paths.map((p: string) =>
              p.includes(' ') ? `${q}${p}${q}` : p
            );
            terminal.paste(formatted.join(' '));
          }
        }
      }).then((unlisten) => {
        dragDropUnlistenRef.current = unlisten;
      }).catch((e) => notify(localizeBackendError(e)));

      terminal.onData((data) => {
        // PTY not spawned yet — drop input silently (writing would hit a missing
        // session and pop "session not found"). Once sessionReadyRef is set the
        // parent has confirmed the backend session is alive.
        if (!sessionReadyRef.current) return;
        const bytes = textEncoderRef.current.encode(data);
        writeToTerminal(sessionId, Array.from(bytes)).catch((e) => notify(localizeBackendError(e)));

        if (data === '\r') {
          // 从终端 buffer 读取实际行内容，比 lineBufferRef 更可靠
          // 修复 Tab 补全、bracketed paste 等场景下 lineBufferRef 不准确的问题
          const buf = terminal.buffer.active;
          const line = buf.getLine(buf.baseY + buf.cursorY);
          let cmd = '';
          if (line) {
            cmd = line.translateToString(true).trim();
          }
          if (!cmd) cmd = lineBufferRef.current.trim();
          if (cmd) {
            lastCommandRef.current = cmd;
            getTerminalCwd(sessionId).then((cwd) => {
              parseCommand(cmd, sessionId, cwd ?? undefined).catch((e) => notify(localizeBackendError(e)));
            }).catch((e) => notify(localizeBackendError(e)));
          }
          lineBufferRef.current = '';
        } else if (data === '\x7f') {
          lineBufferRef.current = lineBufferRef.current.slice(0, -1);
        } else if (data === '\x03') {
          lineBufferRef.current = '';
        } else if (data === '\x15') {
          lineBufferRef.current = '';
        } else if (data === '\x17') {
          const trimmed = lineBufferRef.current.trimEnd();
          const lastSpace = trimmed.lastIndexOf(' ');
          lineBufferRef.current = lastSpace >= 0 ? trimmed.slice(0, lastSpace) : '';
        } else if (data === '\x1b[3~') {
          // Delete key - no-op for line buffer (forward delete)
        } else if (data.startsWith('\x1b')) {
          // Escape sequences (arrow keys, etc.) - ignore
        } else {
          let printable = true;
          for (let i = 0; i < data.length; i++) {
            const code = data.charCodeAt(i);
            if (code < 32 && code !== 9) {
              printable = false;
              break;
            }
          }
          if (printable) {
            lineBufferRef.current += data;
          }
        }
      });

      resizeOffRef.current = terminal.onResize(({ cols, rows }) => {
        if (!sessionReadyRef.current) return;
        resizeTerminal(sessionId, rows, cols).catch((e) => notify(localizeBackendError(e)));
      });

      terminal.onTitleChange((title) => {
        onTitleChange?.(sessionId, title);
      });

      terminalRef.current = terminal;
      fitAddonRef.current = fitAddon;
      searchAddonRef.current = searchAddon;

      const unlisteners = unlistenersRef.current;

      // onReady fires only after all three listeners are registered. Otherwise
      // the backend can emit the first screen before we listen and that chunk
      // is lost forever ("first tab only shows a cursor"). Count resolve,
      // reject OR a 300ms hang fallback so a never-settling Tauri listen()
      // cannot deadlock the spawn handshake.
      let listenersRegistered = 0;
      const fireReadyOnce = () => {
        listenersRegistered += 1;
        if (listenersRegistered === 3 && !readyFiredRef.current && !isDisposedRef.current) {
          readyFiredRef.current = true;
          onReady?.(sessionId);
        }
      };
      const fallbackTimers: ReturnType<typeof setTimeout>[] = [];
      // Closure-local flag: under StrictMode the first run's listen() promises
      // may resolve only after its cleanup; a shared ref cannot distinguish
      // stale registrations from current ones.
      let runDisposed = false;
      const registerListener = (event: string, handler: (event: any) => void) => {
        let counted = false;
        const countOnce = () => {
          if (!counted) {
            counted = true;
            fireReadyOnce();
          }
        };
        listen(event, handler as any)
          .then((unlisten) => {
            if (runDisposed) {
              unlisten();
              return;
            }
            unlisteners.push(unlisten);
            countOnce();
          })
          .catch(() => { if (!runDisposed) countOnce(); });
        fallbackTimers.push(setTimeout(countOnce, 300));
      };

      registerListener('terminal-output', (event) => {
        if (event.payload.session_id === sessionId) {
          // Track output volume: a runaway command (e.g. `cat` on a huge file)
          // floods the renderer with chunks and is a documented cause of the
          // window "freezing" on Windows. Report the rate so a report can
          // confirm or rule this out. Throttled to one line per second so the
          // log itself cannot become the new bottleneck.
          const now = Date.now();
          outputBytesRef.current += event.payload.data.length;
          outputChunksRef.current += 1;
          if (now - outputWindowStartRef.current >= 1000) {
            const bytes = outputBytesRef.current;
            const chunks = outputChunksRef.current;
            const elapsed = now - outputWindowStartRef.current;
            if (bytes > 256 * 1024) {
              termLog(
                'WARN',
                'output',
                'output.flood',
                renderFields({
                  sessionId,
                  bytesPerSec: Math.round((bytes / elapsed) * 1000),
                  chunksPerSec: Math.round((chunks / elapsed) * 1000),
                  windowMs: elapsed,
                }),
              );
            }
            outputBytesRef.current = 0;
            outputChunksRef.current = 0;
            outputWindowStartRef.current = now;
          }
          const data = event.payload.data as string;
          // Track alt-screen (vim/less/htop) so fit() cannot resize the buffer
          // mid-TUI, and force a full repaint on exit to clear WebGL ghosts.
          let scanData = altCarryRef.current + data;
          altCarryRef.current = '';
          for (let l = Math.min(8, scanData.length); l >= 1; l--) {
            const suffix = scanData.slice(-l);
            if (ALT_SEQ_PREFIX_RE.test(suffix)) {
              altCarryRef.current = suffix;
              scanData = scanData.slice(0, scanData.length - l);
              break;
            }
          }
          let altExit = false;
          const altRe = /\x1b\[\?(?:47|1047|1049)([hl])/g;
          let am: RegExpExecArray | null;
          while ((am = altRe.exec(scanData)) !== null) {
            if (am[1] === 'h') altScreenRef.current = true;
            else { altScreenRef.current = false; altExit = true; }
          }
          terminal.write(data);
          if (altExit) {
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const t = terminalRef.current;
              if (t) { try { t.refresh(0, t.rows - 1); } catch { /* noop */ } }
            }));
            setTimeout(() => { if (!altScreenRef.current) handleResize(); }, 90);
          }
        }
      });

      registerListener('terminal-closed', (event) => {
        if (event.payload.session_id === sessionId) {
          termLog(
            'INFO',
            'lifecycle',
            'terminal.closed',
            renderFields({ sessionId, exitCode: event.payload.exit_code }),
          );
          // 不记录 exit_code：terminal-closed 是 shell 进程退出码，不是单条命令的退出码
          // 单条命令的 exit_code 需要 shell integration 才能可靠获取
          if (event.payload.exit_code != null && event.payload.exit_code !== 0 && lastCommandRef.current) {
            emit('auto-trigger-agent', {
              triggerType: 'auto_failure',
              command: lastCommandRef.current,
              exitCode: event.payload.exit_code,
              sessionId,
            }).catch((e) => notify(localizeBackendError(e)));
          }
          terminal.write(`\r\n\x1b[90m${t('output.process_exited')}\x1b[0m\r\n`);
          onExit?.(sessionId);
        }
      });

      registerListener('terminal-error', (event) => {
        if (event.payload.session_id === sessionId) {
          termLog(
            'ERROR',
            'lifecycle',
            'terminal.error',
            renderFields({ sessionId, error: event.payload.error }),
          );
          terminal.write(`\r\n\x1b[31m${t('output.error', { error: event.payload.error })}\x1b[0m\r\n`);
        }
      });

      const resizeObserver = new ResizeObserver(() => {
        handleResize();
      });
      resizeObserver.observe(containerRef.current);

      window.addEventListener('resize', handleResize);

      return () => {
        isDisposedRef.current = true;
        runDisposed = true;
        for (const timer of fallbackTimers) clearTimeout(timer);
        if (resizeTimerRef.current) {
          clearTimeout(resizeTimerRef.current);
        }
        window.removeEventListener('resize', handleResize);
        resizeObserver.disconnect();
        selectionChangeOffRef.current?.dispose();
        selectionChangeOffRef.current = null;
        if (middleClickHandlerRef.current && containerRef.current) {
          containerRef.current.removeEventListener('mousedown', middleClickHandlerRef.current);
          middleClickHandlerRef.current = null;
        }
        dragDropUnlistenRef.current?.();
        dragDropUnlistenRef.current = null;
        resizeOffRef.current?.dispose();
        resizeOffRef.current = null;
        for (const unlisten of unlistenersRef.current) {
          unlisten();
        }
        unlistenersRef.current = [];
        if (webglAddonRef.current) {
          try { webglAddonRef.current.dispose(); } catch { /* noop */ }
          webglAddonRef.current = null;
        }
        try { terminal.dispose(); } catch {}
        terminalRef.current = null;
        fitAddonRef.current = null;
        searchAddonRef.current = null;
      };
    }, [sessionId]);

    useEffect(() => {
      if (!terminalRef.current) return;
      // `theme` 是 memo 化的稳定引用，这里只在配色真正变化时才会重新赋值。
      // 重新赋值 xterm 的 options.theme / fontSize 会触发全量重绘，所以这个
      // effect 的依赖稳定性直接决定了终端的流畅度。
      terminalRef.current.options.theme = theme;
      terminalRef.current.options.cursorBlink = appearance.cursorBlink;
      terminalRef.current.options.cursorStyle = appearance.cursorStyle;
      terminalRef.current.options.fontSize = appearance.fontSize;
      terminalRef.current.options.fontFamily = appearance.fontFamily;
      terminalRef.current.options.lineHeight = appearance.lineHeight;
    }, [appearance, theme]);

    useEffect(() => {
      if (terminalRef.current) {
        terminalRef.current.options.scrollback = scrollback;
      }
    }, [scrollback]);

    // WebGL 渲染器热切换：设置页 webglRenderer 开关对已存在的终端立即生效。
    // 开=按需加载 addon（与 mount 时同一套 context-loss 降级保护）；
    // 关=卸载 addon 回退 canvas 渲染，无需重建标签页。
    useEffect(() => {
      const terminal = terminalRef.current;
      if (!terminal) return;
      if (webglRenderer) {
        if (webglAddonRef.current) return;
        try {
          const webglAddon = new WebglAddon();
          webglAddon.onContextLoss(() => {
            termLog('WARN', 'renderer', 'webgl.context-lost', renderFields({ sessionId }));
            try { webglAddon.dispose(); } catch { /* noop */ }
            if (webglAddonRef.current === webglAddon) webglAddonRef.current = null;
          });
          terminal.loadAddon(webglAddon);
          webglAddonRef.current = webglAddon;
          termLog('DEBUG', 'renderer', 'webgl.loaded', renderFields({ sessionId }));
        } catch (err) {
          termLog('WARN', 'renderer', 'webgl.unavailable', renderFields({ sessionId, error: String(err) }));
          console.warn('TerminalEmulator: WebGL renderer unavailable, falling back to canvas', err);
        }
      } else if (webglAddonRef.current) {
        try { webglAddonRef.current.dispose(); } catch { /* noop */ }
        webglAddonRef.current = null;
        termLog('DEBUG', 'renderer', 'canvas.selected', renderFields({ sessionId }));
      }
    }, [webglRenderer, sessionId]);

    useEffect(() => {
      if (!terminalRef.current) return;
      selectionChangeOffRef.current?.dispose();
      selectionChangeOffRef.current = null;
      if (copyOnSelect) {
        selectionChangeOffRef.current = terminalRef.current.onSelectionChange(() => {
          const selection = terminalRef.current?.getSelection();
          if (selection) {
            copyText(selection).catch((e) => notify(localizeBackendError(e)));
          }
        });
      }
    }, [copyOnSelect]);

    useEffect(() => {
      if (!containerRef.current) return;
      if (middleClickHandlerRef.current) {
        containerRef.current.removeEventListener('mousedown', middleClickHandlerRef.current);
        middleClickHandlerRef.current = null;
      }
      if (pasteOnMiddleClick) {
        const handler = (e: MouseEvent) => {
          if (e.button === 1) {
            e.preventDefault();
            pasteText().then((text) => {
              if (text) {
                terminalRef.current?.paste(text);
                recordPastedCommand(text, sessionId);
              }
            }).catch((e) => notify(localizeBackendError(e)));
          }
        };
        containerRef.current.addEventListener('mousedown', handler);
        middleClickHandlerRef.current = handler;
      }
    }, [pasteOnMiddleClick]);

    useEffect(() => {
      if (visible && !altScreenRef.current && terminalRef.current && fitAddonRef.current && containerRef.current) {
        const term = terminalRef.current;
        const fit = fitAddonRef.current;
        const container = containerRef.current;
        requestAnimationFrame(() => {
          if (fit && container && term && terminalRef.current === term && term.element) {
            // Cross-platform safety: skip fit() if renderer not ready
            const internal = term as any;
            const rendererReady = !!(
              internal._renderer?.value?.dimensions ||
              internal._core?._renderService?._renderer?.value?.dimensions ||
              internal._core?.viewport
            );
            if (!rendererReady) return;
            const rect = container.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              try {
                fit.fit();
                const cols = term.cols;
                const rows = term.rows;
                if (sessionReadyRef.current) {
                  resizeTerminal(sessionId, rows, cols).catch((e) => notify(localizeBackendError(e)));
                }
                // Ensure terminal regains focus when becoming visible
                term.focus();
              } catch (err) {
                console.warn('TerminalEmulator: visibility fit() failed', err);
              }
            }
          }
        });
      }
    }, [visible]);

    return (
      <Box
        ref={containerRef}
        sx={{
          height: '100%',
          width: '100%',
          backgroundColor: appearance.background,
          visibility: visible && terminalReady ? 'visible' : 'hidden',
          '& .xterm': { height: '100%', p: 1 },
        }}
      />
    );
  },
  ),
);
