// The relay tools' shared parts (admin.ts, smoke.ts, latency.ts): the keys from a KEY=value file, the admin
// signature, a room client over Node's WebSocket, and a latency summary. No side effects on import.
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { ROOM_PROTOCOL } from '../../app/src/lib/contract/ticket.ts';
import { PLACES_LABEL, SIGN_LABEL, SIG_HEADER, TIME_HEADER } from '../src/sign.ts';

type Keys = { KEY_A: string; KEY_B: string; KEY_C?: string; PLACES_KEY?: string };

/** A KEY=value file's keys (relay/.smoke-keys, ~/.config/island-fund/keys). */
export const keysOfFile = (file: string): Record<string, string> =>
  Object.fromEntries(readFileSync(file, 'utf8').trim().split('\n').map((l) => l.split('=') as [string, string]));

/** The test copy's keys (KEY_C, the guest's, and PLACES_KEY optional): relay/.smoke-keys first, the environment's only
 *  for another deployment (RELAY_URL) or with no file (this Mac's shell exports the production keys, which the test copy
 *  refuses: its first ticketed socket failed, 2026-11-19). */
/** The writing tools' target (smoke.ts, latency.ts: test rows, kept intents): the test copy or a local relay only, unless
 *  SMOKE_PROD=1 (`RELAY_URL` at the production Worker with this Mac's exported keys would ingest A's steps for a past
 *  day over the real ones and put fixtures on the live room: R9c RB-L4). Throws on any other host. */
export function writableTarget(url: string): string {
  const host = new URL(url.replace(/^ws/, 'http')).hostname;
  if (/-test\.|^localhost$|^127\.0\.0\.1$/.test(host) || process.env.SMOKE_PROD === '1') return url;
  throw new Error(`${host}: not the test copy or a local relay (these tools write test data): SMOKE_PROD=1 to mean it`);
}

export function smokeKeys(): Keys {
  const file = `${import.meta.dirname}/../.smoke-keys`;
  if (process.env.KEY_A && process.env.KEY_B && (process.env.RELAY_URL || !existsSync(file))) return { KEY_A: process.env.KEY_A, KEY_B: process.env.KEY_B, KEY_C: process.env.KEY_C };
  return keysOfFile(file) as Keys;
}

/** The admin signature's secret of the two member keys (src/sign.ts adminSecret). */
export const adminSecret = (a: string, b: string): string => createHmac('sha256', `${a.trim().toLowerCase()}:${b.trim().toLowerCase()}`).update(SIGN_LABEL).digest('hex');
/** The places pull's secret (src/sign.ts placesSecret) of PLACES_KEY. */
export const placesSecret = (k: string): string => createHmac('sha256', k.trim().toLowerCase()).update(PLACES_LABEL).digest('hex');
/** A signed `/admin` request's headers: `text` at `t` under `secret`. */
export const sigHeaders = (secret: string, t: string, text: string): Record<string, string> => ({ [TIME_HEADER]: t, [SIG_HEADER]: createHmac('sha256', secret).update(`${t}.${text}`).digest('hex') });

export type Msg = Record<string, unknown> & { kind: string };
/** A message as a client heard it: when (performance.now) and its size. */
export type Heard = { m: Msg; at: number; bytes: number };

/** A room socket (Node's WebSocket, undici: it takes headers; a browser sends its page's Origin by itself). `ticket`:
 *  the room's admission ticket (contract/ticket.ts; without one the Worker refuses the socket, 403). `unpack`: a
 *  `replay`'s events heard each in its place (else the replay is one message). */
export class Client {
  ws: WebSocket;
  inbox: Heard[] = [];
  waiters: { pred: (m: Msg) => boolean; res: (x: Heard) => void }[] = [];
  bytesIn = 0;
  msgsIn = 0;
  closed: Promise<number>;
  /** The protocol version this client speaks (live-protocol.ts LIVE_VS). */
  v = 3;
  constructor(url: string, origin: string, ticket?: string, { unpack = false } = {}) {
    this.ws = new WebSocket(url, { headers: { Origin: origin }, ...(ticket ? { protocols: [ROOM_PROTOCOL, ticket] } : {}) } as never);
    this.ws.addEventListener('message', (e) => {
      const at = performance.now(), raw = String(e.data), msg = JSON.parse(raw) as Msg;
      this.bytesIn += raw.length;
      this.msgsIn++;
      for (const m of unpack && msg.kind === 'replay' ? (msg.es as Msg[]) : [msg]) {
        const x = { m, at, bytes: raw.length };
        const w = this.waiters.findIndex((w) => w.pred(m));
        if (w >= 0) this.waiters.splice(w, 1)[0].res(x);
        else this.inbox.push(x);
      }
    });
    this.closed = new Promise((r) => this.ws.addEventListener('close', (e) => r(e.code)));
  }
  open(): Promise<void> {
    return new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', () => rej(new Error('connect failed')));
    });
  }
  /** Send; when it left and its size. */
  send(m: object): { at: number; bytes: number } {
    const raw = JSON.stringify({ v: this.v, ...m });
    this.ws.send(raw);
    return { at: performance.now(), bytes: raw.length };
  }
  /** The next message `pred` takes, as heard (within `ms`, else it rejects). */
  heard(pred: (m: Msg) => boolean, ms = 5000): Promise<Heard> {
    const i = this.inbox.findIndex((x) => pred(x.m));
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((res, rej) => {
      const w = { pred, res: (x: Heard) => (clearTimeout(t), res(x)) };
      const t = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        rej(new Error('timed out waiting'));
      }, ms);
      this.waiters.push(w);
    });
  }
  /** The next message `pred` takes. */
  next(pred: (m: Msg) => boolean, ms = 5000): Promise<Msg> {
    return this.heard(pred, ms).then((x) => x.m);
  }
  /** Whatever arrives that `pred` takes, till a quiet `ms`. */
  async drain(pred: (m: Msg) => boolean, ms: number): Promise<Heard[]> {
    const got: Heard[] = [];
    for (;;) {
      try {
        got.push(await this.heard(pred, ms));
      } catch {
        return got;
      }
    }
  }
}

/** Times (ms) as `min · median · p90 · max (n)`. */
export function stats(xs: number[]): string {
  if (!xs.length) return 'n=0';
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return `min ${s[0].toFixed(0)} · median ${q(0.5).toFixed(0)} · p90 ${q(0.9).toFixed(0)} · max ${s.at(-1)!.toFixed(0)} ms (n=${s.length})`;
}
