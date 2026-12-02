/**
 * Preview window label — pure, no Tauri dependency, so the uniqueness rule can
 * be locked by unit tests without booting a webview.
 *
 * The label used to be derived only from `sceneName`. Two different scenes with
 * the same name (or any two names that sanitise to the same string, which is
 * common for Chinese names) therefore shared one window: opening the second
 * preview called `navigate()` on the first window and stole it. Keying by
 * sceneId makes one window per scene while `preview-` stays the prefix —
 * Rust's `capture_preview_window` auto-picks by that prefix (`canvas_ops_tool.rs:331`),
 * the capability whitelist registers `preview-*`, and `preview_open` simply
 * echoes back `win.label`, so no Rust change is needed.
 *
 * Callers that have no sceneId keep the old name-derived label.
 */
export function previewWindowLabel(
  sceneId?: string | null,
  sceneName?: string | null,
): string {
  const safe = (value: string) => value.trim().replace(/[^a-zA-Z0-9_-]/g, "-");
  const id = sceneId ? safe(sceneId) : "";
  const name = sceneName ? safe(sceneName) : "";
  return `preview-${id || name || "window"}`;
}
