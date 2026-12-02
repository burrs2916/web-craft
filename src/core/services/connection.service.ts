import { invoke } from '@tauri-apps/api/core';
import type { ConnectionConfig, SshConnectionInfo } from '../../proto';
import i18n from '../i18n';
import { termLog, renderFields } from '../terminalLog';

export async function listConnections(): Promise<ConnectionConfig[]> {
  return invoke<ConnectionConfig[]>('list_connections');
}

export async function saveConnection(config: ConnectionConfig): Promise<void> {
  return invoke('save_connection', { config });
}

export async function deleteConnection(id: string): Promise<void> {
  return invoke('delete_connection', { id });
}

export async function testConnection(ssh: SshConnectionInfo, timeoutMs = 20000): Promise<string> {
  const t0 = Date.now();
  // Password is deliberately excluded from the diagnostic context: debug.log
  // is the file users attach to bug reports.
  const ctx = renderFields({
    host: ssh.host,
    port: ssh.port,
    user: ssh.username,
    auth: ssh.auth_method,
  });
  console.log('[TEST-CONN][frontend] testConnection INVOKE ->', { host: ssh.host, port: ssh.port, auth: ssh.auth_method });
  termLog('INFO', 'conn', 'test.begin', ctx);
  const invokePromise = invoke<string>('test_connection', { ssh })
    .then((r) => {
      console.log('[TEST-CONN][frontend] invoke RESOLVED in', Date.now() - t0, 'ms ->', r);
      termLog('INFO', 'conn', 'test.ok', renderFields({ elapsedMs: Date.now() - t0, result: r }));
      return r;
    })
    .catch((e) => {
      console.warn('[TEST-CONN][frontend] invoke REJECTED in', Date.now() - t0, 'ms ->', e);
      termLog('ERROR', 'conn', 'test.err', renderFields({ elapsedMs: Date.now() - t0, error: String(e) }));
      throw e;
    });
  // 客户端兜底超时：invoke 一旦 settle 必须清掉 timer，否则会在真实错误
  // 早已返回后仍然触发，留下误导性的 test.timeout 记录。
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<string>((_, reject) => {
    timeoutId = setTimeout(
      () => {
        console.warn('[TEST-CONN][frontend] CLIENT-TIMEOUT fired in', Date.now() - t0, 'ms');
        termLog('ERROR', 'conn', 'test.timeout', renderFields({ elapsedMs: Date.now() - t0, timeoutMs }));
        reject(i18n.t('connection.connection_timeout', { ns: 'terminal' }));
      },
      timeoutMs,
    );
  });
  try {
    return await Promise.race([invokePromise, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
