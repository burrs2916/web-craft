import { describe, expect, it } from 'vitest';
import { initialConn, reduceConn } from './connectionStatus';

describe('terminal connection state machine', () => {
  it('starts SSH tabs as connecting and local tabs as connected', () => {
    expect(initialConn(true)).toEqual({ status: 'connecting' });
    expect(initialConn(false)).toEqual({ status: 'connected' });
  });

  it('promotes a connecting session exactly once', () => {
    const connecting = initialConn(true);
    const connected = reduceConn(connecting, { kind: 'spawn_ok' });
    expect(connected).toEqual({ status: 'connected' });
    expect(reduceConn(connected, { kind: 'spawn_ok' })).toBe(connected);
  });

  it('records the spawn failure reason and never resurrects a closed session', () => {
    const failed = reduceConn(initialConn(true), {
      kind: 'spawn_error',
      error: 'SSH 认证失败',
    });
    expect(failed).toEqual({ status: 'disconnected', error: 'SSH 认证失败' });
    expect(reduceConn(failed, { kind: 'spawn_ok' })).toBe(failed);
  });

  it('keeps the first disconnect reason when close arrives twice', () => {
    const failed = reduceConn(initialConn(true), {
      kind: 'spawn_error',
      error: 'timeout',
    });
    expect(reduceConn(failed, { kind: 'closed' })).toBe(failed);
  });
});
