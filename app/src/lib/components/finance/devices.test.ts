// The paired devices from the phone's side (devices.ts): a device token told from a key, the label a redeem sends, the
// list read (malformed rows dropped) and a revoke's body (no id: this device's own token).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { deviceLabel, isDeviceToken, listDevices, monthDay, revokeDevice } from './devices.ts';

vi.mock('#lib/sync/storage.ts', async (orig) => ({ ...(await orig<object>()), getKey: () => 'a'.repeat(64) }));

const TOKEN = `d1b${'0'.repeat(24)}${'f'.repeat(64)}`;

describe('devices', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));

  it('a device token is 91 hex of its shape; a key is not one', () => {
    expect(isDeviceToken(TOKEN)).toBe(true);
    expect(isDeviceToken(TOKEN.toUpperCase())).toBe(true);
    expect(isDeviceToken('a'.repeat(64))).toBe(false);
    expect(isDeviceToken(`d1c${TOKEN.slice(3)}`)).toBe(false);
    expect(isDeviceToken(TOKEN.slice(1))).toBe(false);
    expect(isDeviceToken(null)).toBe(false);
  });

  it('the label: the device’s kind and the app', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15', 'お金')).toBe('iPhone · お金');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'お金の管理')).toBe('Mac · お金の管理');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'お金の管理')).toBe('Windows · お金の管理');
    expect(deviceLabel('curl/8', 'お金')).toBe('お金');
    expect(monthDay('2026-11-08')).toBe('11/8');
    expect(monthDay('x')).toBe('');
  });

  it('lists (rows of the wrong shape dropped) and revokes by id or as itself', async () => {
    const bodies: Record<string, unknown>[] = [];
    const replies = [
      { ok: true, devices: [{ id: 'x1', who: 'A', label: 'iPhone · お金', made: 1, seen: '2026-11-28' }, { id: 'x2', who: 'G', label: '', made: 1, seen: '' }], self: 'x1' },
      { ok: true },
      { ok: false, error: 'forbidden', detail: 'unknown' },
      { ok: false, error: 'unauthorized' },
      { ok: false, error: 'forbidden' }
    ];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response(JSON.stringify(replies.shift())))) as typeof fetch });
    expect(await listDevices()).toEqual({ devices: [{ id: 'x1', who: 'A', label: 'iPhone · お金', made: 1, seen: '2026-11-28' }], self: 'x1' });
    expect(await revokeDevice('x1')).toBe(true);
    expect(await revokeDevice('x1')).toBe(true);
    expect(await revokeDevice(undefined, TOKEN)).toBe(false);
    expect(await listDevices()).toBeNull();
    expect(bodies.map(({ rid: _r, sid: _s, ...b }) => b)).toEqual([
      { key: 'a'.repeat(64), action: 'devices' },
      { id: 'x1', key: 'a'.repeat(64), action: 'devrevoke' },
      { id: 'x1', key: 'a'.repeat(64), action: 'devrevoke' },
      { key: TOKEN, action: 'devrevoke' },
      { key: 'a'.repeat(64), action: 'devices' }
    ]);
  });
});
