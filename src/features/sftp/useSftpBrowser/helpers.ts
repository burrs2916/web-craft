import type { SftpRemoteItem } from '../../../core/services/sftp.service';
import { readPref, type SortDir, type SortKey } from '../utils';

export const DOWNLOAD_DIR_KEY = 'sftp.downloadDir';
export const SHOW_HIDDEN_KEY = 'sftp.showHidden';
export const SORT_KEY = 'sftp.sort';
/** Three or four octal digits — the only thing `chmod` accepts. */
export const OCTAL_MODE = /^[0-7]{3,4}$/;
export const FAVORITES_KEY = 'sftp.favorites';

/** One pinned directory. Host-scoped so different servers never mix lists. */
export interface FavoriteDir {
  host: string;
  user: string;
  path: string;
}

export function readFavorites(): FavoriteDir[] {
  try {
    const raw = readPref(FAVORITES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is FavoriteDir =>
        !!x &&
        typeof x === 'object' &&
        typeof (x as FavoriteDir).host === 'string' &&
        typeof (x as FavoriteDir).user === 'string' &&
        typeof (x as FavoriteDir).path === 'string',
    );
  } catch {
    return [];
  }
}

// 点击/双击文本文件直接打开编辑器，保存后自动回传远端；二进制或超大的文件
// 维持原来的「下载到本地」行为。预检在打开前做——双击 zip 不该弹出编辑器。

/** 与后端 `read_local_text_file` 的上限一致，超限直接走下载。 */
const EDIT_MAX_BYTES = 8 * 1024 * 1024;

/** 明确的二进制扩展名（小写、不含点）。命中即不支持在线编辑。 */
const BINARY_EXTENSIONS = new Set([
  'zip', 'gz', 'bz2', 'xz', 'zst', 'tar', 'tgz', 'tbz', 'rar', '7z',
  'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'ico', 'icns', 'tiff',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'deb', 'rpm', 'apk', 'appimage', 'dmg', 'pkg', 'msi', 'exe',
  'dll', 'so', 'dylib', 'bin', 'o', 'a', 'class', 'jar', 'war', 'pyc', 'wasm',
  'iso', 'img', 'vhd', 'sqlite', 'sqlite3', 'db',
  'mp3', 'flac', 'ogg', 'wav', 'm4a',
  'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'psd', 'ai', 'sketch',
]);

/** 无扩展名/点开头/明确文本扩展名 → 可编辑；其余按二进制处理。 */
export function isEditableName(name: string, size: number): boolean {
  if (size > EDIT_MAX_BYTES) return false;
  const idx = name.lastIndexOf('.');
  // `.bashrc`、`Dockerfile`、`LICENSE` 这类没有「扩展名」的都当文本。
  if (idx <= 0) return true;
  return !BINARY_EXTENSIONS.has(name.slice(idx + 1).toLowerCase());
}

/** Why a connect/listing attempt failed, in terms a user can act on. */
export type SftpErrorCategory = 'unreachable' | 'auth' | 'timeout' | 'hostkey' | 'unknown';
/** Where the session is on its way from "window opened" to "browsing files". */
export type SftpConnState = 'connecting' | 'ready' | 'failed';

/**
 * Bucket a backend failure into one of a few actionable categories. Order
 * matters: "SSH 连接建立失败：Connection timed out" is a host problem, not a
 * clock problem, so the unreachable patterns are tested before the timeout ones.
 */
export function classifySftpError(msg: string): SftpErrorCategory {
  if (/主机密钥|host key/i.test(msg)) return 'hostkey';
  if (/密码|认证|Permission denied|publickey/i.test(msg)) return 'auth';
  if (/连接建立失败|refused|无法解析|No route|网络|resolve/i.test(msg)) return 'unreachable';
  if (/无响应|超时|timed? ?out/i.test(msg)) return 'timeout';
  return 'unknown';
}

/**
 * Connection-class failures worth one automatic retry. Permanent rejections
 * (auth, host key) must not pay a second full connect just to hear the same
 * answer — those settle immediately and show the failure card.
 */
export function isTransientFailure(msg: string): boolean {
  const cat = classifySftpError(msg);
  return cat === 'unreachable' || cat === 'timeout' || cat === 'unknown';
}

/** Payload of the `sftp-remote-changed` broadcast (upload / edit save). */
export interface RemoteChangedPayload {
  host: string;
  port: number;
  username: string;
  /** Destination directory; `.` means the remote login directory. */
  dir: string;
}

/**
 * True when `dir` is the viewed directory itself or nested inside it. Uploading
 * into a child bumps the child row's mtime in the parent listing, so a parent
 * view counts as "affected" too; an unrelated directory must not be refreshed.
 */
export function viewCoversDir(viewed: string | null, dir: string): boolean {
  if (!viewed) return false;
  if (dir === viewed) return true;
  const prefix = viewed.endsWith('/') ? viewed : `${viewed}/`;
  return dir.startsWith(prefix);
}

/** Notification sink type (structurally matches `useNotify().notify`). */
export type NotifyFn = (message: string, severity?: 'success' | 'error' | 'warning' | 'info') => void;

/**
 * True only when the local OpenSSH client is missing.
 *
 * Matching a bare /sftp/ would swallow every ordinary failure — the backend
 * prefixes those with "SFTP 操作失败" — and replace the file list with a
 * full-screen "please install OpenSSH" page.
 */
export function isSftpMissingError(e: unknown): boolean {
  const msg = typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e);
  return /无法定位 sftp 程序|SFTP client .{0,24}not found|OpenSSH\.Client/i.test(msg);
}

/** Names that would silently target the wrong node if we passed them through. */
export function invalidName(name: string): boolean {
  return name.includes('/') || name.includes('\\') || name === '.' || name === '..';
}

/** Restore the saved column ordering, falling back to name ascending. */
export function readSort(): { key: SortKey; dir: SortDir } {
  const raw = readPref(SORT_KEY);
  const [k, d] = (raw ?? '').split(':');
  const key: SortKey = k === 'size' || k === 'mtime' ? k : 'name';
  const dir: SortDir = d === 'desc' ? 'desc' : 'asc';
  return { key, dir };
}

export interface HistoryState {
  canBack: boolean;
  canForward: boolean;
}

/**
 * Everything needed to replay a transfer without asking the user anything
 * again. A failed upload otherwise costs the whole picker dance a second time,
 * and after a dropped connection that is the single most likely next action.
 */
export type RetryPayload =
  | { kind: 'upload'; paths: string[]; dir: string; remoteNames?: string[] }
  | { kind: 'download'; items: SftpRemoteItem[]; dir: string };

/** A transfer that has a row on screen but has not been handed to the backend. */
export interface QueuedTransfer {
  id: string;
  run: () => Promise<void>;
}

/** True for the backend's "you asked me to stop" answer, in either language. */
export function isCancellation(msg: string): boolean {
  return /取消|cancel/i.test(msg);
}

/**
 * Find a remote file name that does not collide with anything already present
 * (or already claimed in this batch). Mirrors what every OS file manager does
 * on a name clash: `report.pdf` -> `report (1).pdf` -> `report (2).pdf`.
 * `taken` is mutated so successive calls in one batch stay unique.
 */
export function uniqueRemoteName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  const dot = base.lastIndexOf('.');
  const hasExt = dot > 0 && dot < base.length - 1;
  const stem = hasExt ? base.slice(0, dot) : base;
  const ext = hasExt ? base.slice(dot) : '';
  let n = 1;
  let candidate: string;
  do {
    candidate = `${stem} (${n})${ext}`;
    n += 1;
  } while (taken.has(candidate));
  taken.add(candidate);
  return candidate;
}