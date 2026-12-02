import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

/**
 * Windows terminal parity contract. These are source-level locks because the
 * defects are runtime races on Windows ConPTY / React StrictMode that unit
 * tests on macOS cannot reproduce.
 */
describe('terminal parity with the fixed reference implementation', () => {
  it('does not inject chcp into a ConPTY shell', () => {
    const src = read('src-tauri/src/domain/terminal/pty.rs');
    // The explanatory comment is allowed; the command injection is not.
    expect(src).not.toContain('"/K", "chcp"');
    expect(src).not.toContain('"-NoExit", "-Command", "chcp');
  });

  it('submits Agent terminal commands with CR on Windows', () => {
    const src = read('src-tauri/src/plugins/ai_agent/terminal_session_tool.rs');
    expect(src).toContain('cfg!(target_os = "windows")');
    expect(src).toContain('format!("{}\\r", command)');
  });

  it('re-arms StrictMode guards and gates onReady on all three listeners', () => {
    const src = read('src/features/terminal/components/TerminalEmulator.tsx');
    expect(src).toContain('isDisposedRef.current = false;');
    expect(src).toContain('listenersRegistered === 3');
    expect(src).toContain('ALT_SEQ_PREFIX_RE');
    expect(src).toContain('registerLinkProvider');
    expect(src).toContain('term.refresh(0, term.rows - 1)');
  });

  it('defers PTY spawn until the emulator listeners are live', () => {
    const src = read('src/pages/TerminalPage/useTerminalTabs.ts');
    expect(src).toContain('configStashRef');
    expect(src).toContain('handleSpawnReady');
    expect(src).not.toMatch(/^\s*spawnTerminal\(id, config\)/m);
  });

  it('keeps terminal commands off the UI thread with a bounded spawn', () => {
    const src = read('src-tauri/src/interface/commands/terminal.rs');
    expect(src).toContain('tokio::time::timeout');
    expect(src).toContain('tokio::task::spawn_blocking');
    expect(src).toContain('Duration::from_secs(15)');
  });

  it('registers the native SSH and expect-based password modules', () => {
    const app = read('src-tauri/src/app/mod.rs');
    const domain = read('src-tauri/src/domain/terminal/mod.rs');
    expect(app).toContain('pub mod terminal_native;');
    expect(app).toContain('pub mod ssh_common;');
    expect(domain).toContain('pub mod pty_expect;');
  });
});
