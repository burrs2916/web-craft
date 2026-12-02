import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

/**
 * Close vetoes registered by features that must not die silently — an active
 * SFTP transfer, for instance. Each guard returns true while it wants the
 * close attempt blocked. Cheap to call, must stay synchronous.
 */
type CloseGuard = () => boolean;
const closeGuards = new Map<string, CloseGuard>();

/** Called in the UI layer when a close attempt was vetoed, to raise a dialog. */
type CloseBlockedListener = (guardIds: string[]) => void;
const closeBlockedListeners = new Set<CloseBlockedListener>();

let initialized = false;

/**
 * Register a veto over window close. While `shouldBlock()` returns true the
 * close handler refuses to destroy the window and notifies the UI instead —
 * the user then decides through a confirm dialog. Returns the unregister fn.
 */
export function registerWindowCloseGuard(id: string, shouldBlock: CloseGuard): () => void {
  closeGuards.set(id, shouldBlock);
  return () => {
    closeGuards.delete(id);
  };
}

/** Subscribe to "close was blocked" events. Returns the unsubscribe fn. */
export function onCloseBlocked(listener: CloseBlockedListener): () => void {
  closeBlockedListeners.add(listener);
  return () => {
    closeBlockedListeners.delete(listener);
  };
}

/**
 * Intercept the Tauri window close so a transfer cannot be killed silently.
 * We preventDefault(), ask every registered guard, and either surface a
 * confirm dialog (veto) or destroy() the window directly — destroy bypasses
 * CloseRequested, so no re-entrancy. A throwing guard / listener never traps
 * the user inside the window.
 */
export async function initSftpCloseGuard(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try {
    const win = getCurrentWebviewWindow();
    await win.onCloseRequested(async (event) => {
      event.preventDefault();
      const blocking: string[] = [];
      for (const [id, shouldBlock] of closeGuards) {
        try {
          if (shouldBlock()) blocking.push(id);
        } catch {
          // A throwing guard must never trap the user inside the window.
        }
      }
      if (blocking.length > 0) {
        for (const listener of closeBlockedListeners) {
          try {
            listener(blocking);
          } catch {
            // Same principle: a broken dialog must not break the veto.
          }
        }
        return;
      }
      try {
        await win.destroy();
      } catch (err) {
        console.error('[sftp-close-guard] destroy failed:', err);
      }
    });
    // Keep the unlisten alive for the app lifetime (Tauri holds it until the
    // webview goes away).
  } catch {
    // Not running inside Tauri (e.g. a plain browser preview) — allow a retry.
    initialized = false;
  }
}
