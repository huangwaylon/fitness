// The paired devices from the phone's side (docs/finance.md "Paired devices"; the relay's relay/src/device.ts): a device
// that redeemed a pairing code holds a device token (91 hex: `d1`, a|b, its id, a MAC), sent as a key; the members list
// them (`devices`) and remove one (`devrevoke`: its token refused from its next request). Plain TS (unit-tested).
import type { PersonId } from '#lib/types.ts';
import { post } from '#lib/sync/transport.ts';

export interface PairedDevice {
  id: string;
  who: PersonId;
  label: string;
  /** When it paired (ms). */
  made: number;
  /** Its last request's Tokyo date (`YYYY-MM-DD`; the relay writes it once a day at most). */
  seen: string;
}

/** Whether a stored key is a paired device's token (not a member's own key). */
export const isDeviceToken = (key: string | null | undefined): boolean => !!key && /^d1[ab][0-9a-f]{88}$/i.test(key);

/** The label a redeem sends: the device's kind (from its user agent) and the app (`お金` / `お金の管理`). */
export function deviceLabel(ua: string, app: string): string {
  const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return kind ? `${kind} · ${app}` : app;
}

/** `M/D` of a Tokyo date (`YYYY-MM-DD`). */
export const monthDay = (date: string): string => {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[1])}/${Number(m[2])}` : '';
};

const isDevice = (x: unknown): x is PairedDevice => {
  const d = x as PairedDevice;
  return !!d && typeof d.id === 'string' && (d.who === 'A' || d.who === 'B') && typeof d.label === 'string' && typeof d.made === 'number' && typeof d.seen === 'string';
};

/** The paired devices (`self`: this device's id when it is one), or null when the relay can't say. */
export async function listDevices(key?: string): Promise<{ devices: PairedDevice[]; self: string | null } | null> {
  const r = await post<{ devices: unknown; self?: unknown }>('devices', {}, key ? { key } : {});
  if (!r.ok || !Array.isArray(r.devices)) return null;
  return { devices: r.devices.filter(isDevice), self: typeof r.self === 'string' ? r.self : null };
}

/** A paired device removed (no `id`: this one, by its own token). True when it is gone (or already was). */
export async function revokeDevice(id?: string, key?: string): Promise<boolean> {
  const r = await post('devrevoke', id ? { id } : {}, key ? { key } : {});
  return r.ok ? true : r.detail === 'unknown';
}
