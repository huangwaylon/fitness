// The island room's Durable Object (docs/backend.md#live-relay): one instance (`idFromName` in objects.ts room) that
// holds the phones' WebSockets (the Hibernation API: an idle connection costs nothing; a phone connects only while the
// app is on screen) and relays each person's intents to the others (room.ts RoomCore), with the day's shared world,
// すごろく's games and the real weather in its storage.
import { DurableObject } from 'cloudflare:workers';
import { HB_PING, HB_PONG, type Notice, type RecordMark, type Who } from '../../app/src/lib/contract/live-protocol.ts';
import { wxWetDays } from '../../app/src/lib/contract/wet.ts';
import { subprotocolOf, TICKET_HEADER } from './auth.ts';
import { HELLO_MS, RoomCore, SILENT_MS, type Meta, type RoomSaved, type SgRow } from './room.ts';
import { record, sinkOf } from './objects.ts';
import { errData, errName } from './log.ts';
import { TOKYO, WX_EMPTY, due, fetchTick, fixture, omUrl, wxHealth, type WxState } from './weather.ts';
import type { Env } from './index.ts';

/** What `/health` and the room's weather ops say of the real weather (weather.ts wxHealth). */
export type WxHealth = ReturnType<typeof wxHealth>;

const RING = 'ring';
/** 英語すごろく's games (room.ts SgGame: a fold row `sg:<game>`, and a row a move since, `sg:<game>:<i>`, `sg:<game>:e`):
 *  read when a message needs them (SG_NEEDS: a hello replays them, a move or a view joins one), never on a wake that
 *  doesn't (the ghosts' alarm, a world intent, the record's RPC: 2026-11-18, network review N4). */
const SG = 'sg:';
const SG_NEEDS = new Set(['hello', 'sg', 'sgv']);
/** The day's claims and nests (room.ts DayIndex): apart from the ring, which trims. */
const DAY = 'day';
/** The record's last change (welcome `rec`), the last the guest heard of (room.ts guestNotice: no member's ingest), and
 *  the room's rows written (`rw`: all since the object began; `sent`: those the log has heard of): one key, written on
 *  nearly every record write (Marks). */
const MARKS = 'marks';
type Marks = { rec: RecordMark | null; recG: RecordMark | null; rw: number; sent: number };
/** What the room acked but doesn't keep (room.ts Acked): a resend after a wake is acked again. */
const ACKED = 'acked';
/** The high-fives held for a partner who was away (room.ts Held). */
const HELD = 'held';
/** When each person's phone last left (room.ts gone: the welcome's). */
const GONE = 'gone';
/** The music stages (room.ts Music). */
const MUSIC = 'music';
/** Each person's last presence replayed at hello (room.ts Pres: a room's `tent`, a line's `fish`). */
const PRES = 'pres';
/** The real weather (weather.ts WxState): the timeline and the failures since the last good fetch. */
const WX = 'wx';
/** A restore of the record under way (storeObject.ts restore): when to tell the restored record to start a new epoch,
 *  and how many tries so far. */
const RESTORE = 'restore';
/** The record restarts on its bookmark ~200 ms after its reply: the room calls it this long after. */
const RESTORE_AFTER_MS = 5_000;
const RESTORE_RETRY_MS = 30_000;
const RESTORE_TRIES = 10;
export class IslandRoom extends DurableObject<Env> {
  private core!: RoomCore<WebSocket>;
  private wx: WxState = WX_EMPTY;
  /** The fetch under way (one at a time: the cron's and a hello's share it). */
  private wxBusy: Promise<WxTick> | null = null;
  /** The rows this room wrote (each put one row of the object's SQLite), kept on MARKS with each of its writes. */
  private marks: Marks = { rec: null, recG: null, rw: 0, sent: 0 };
  private put(k: string, v: unknown): Promise<void> {
    this.marks.rw++;
    return this.ctx.storage.put(k, v);
  }
  /** The rows written since the log last heard (room.close's `rw`), now heard. */
  private unsaid(): number {
    const n = this.marks.rw - this.marks.sent;
    this.marks.sent = this.marks.rw;
    return n;
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // the heartbeat (live-protocol.ts HB_PING): answered by the runtime, the room left asleep (no duration billed)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HB_PING, HB_PONG));
    void ctx.blockConcurrencyWhile(async () => {
      // (the keys at once: one call, each key still a row read)
      const got = await ctx.storage.get([RING, MARKS, HELD, GONE, DAY, ACKED, MUSIC, PRES, WX]);
      const at = <T>(k: string): T | undefined => got.get(k) as T | undefined;
      this.marks = at<Marks>(MARKS) ?? { rec: null, recG: null, rw: 0, sent: 0 };
      this.wx = at<WxState>(WX) ?? WX_EMPTY;
      const saved: Partial<RoomSaved> = {
        ring: at(RING), rec: this.marks.rec, recG: this.marks.recG, held: at(HELD), gone: at(GONE), wx: this.wx.wx, day: at(DAY), acked: at(ACKED),
        music: at(MUSIC), pres: at(PRES)
      };
      this.core = new RoomCore<WebSocket>({
        sockets: () => ctx.getWebSockets(),
        meta: (s) => (s.deserializeAttachment() as Meta | null) ?? null,
        setMeta: (s, m) => s.serializeAttachment(m),
        keys: { KEY_A: env.KEY_A, KEY_B: env.KEY_B, KEY_C: env.KEY_C },
        now: () => Date.now(),
        save: (r) => void this.put(RING, r),
        saveDay: (d) => void this.put(DAY, d),
        saveRec: (rec, recG) => {
          this.marks = { ...this.marks, rec, recG, rw: this.marks.rw + 1 };
          void this.ctx.storage.put(MARKS, this.marks);
        },
        saveAcked: (a) => void this.put(ACKED, a),
        hold: (h) => void this.put(HELD, h),
        saveGone: (g) => void this.put(GONE, g),
        saveMusic: (m) => void this.put(MUSIC, m),
        savePres: (p) => void this.put(PRES, p),
        // room.shut, room.drop, ws.hello (best effort, off the socket's path)
        log: (e) => this.log([e]),
        saveSg: (k, e) => void this.put(k, e),
        dropSg: (keys) => {
          for (let i = 0; i < keys.length; i += 128) void this.ctx.storage.delete(keys.slice(i, i + 128));
        },
        // the heartbeat's last answer (the runtime's: HB_PING never wakes the room), for the ghosts' watch
        heardAt: (s) => ctx.getWebSocketAutoResponseTimestamp(s)?.getTime() ?? null,
        // the test copy has no cron: a hello fetches the weather when it's due (production's safety net too)
        // (its log, ws.hello, is the room's: the page's build and the others', 2026-11-22)
        onHello: () => {
          // the ghosts' watch (room.ts sweepSilent) while anyone is in
          void this.alarmBy(Date.now() + SILENT_MS).catch((e) => this.warn('alarm', e));
          void this.weatherTick().catch((e) => this.warn('wx', e));
        }
      }, saved);
    });
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    // never refused: the oldest socket still waiting for its hello is let go instead (room.ts makeRoom)
    const evicted = this.core.makeRoom();
    if (evicted) this.log([{ e: 'room.full', l: 2, d: { socks: this.ctx.getWebSockets().length } }]);
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // whose admission ticket it came with (the Worker checked it: admission, below), never let go to make room
    const tk = req.headers.get(TICKET_HEADER);
    this.core.open(server, tk === 'A' || tk === 'B' || tk === 'G' ? tk : undefined);
    await this.alarmBy(Date.now() + HELLO_MS);
    // a phone that offered subprotocols hears one back (a browser drops a socket whose answer names none it offered)
    const proto = subprotocolOf(req.headers.get('Sec-WebSocket-Protocol'));
    return new Response(null, { status: 101, webSocket: client, ...(proto ? { headers: { 'Sec-WebSocket-Protocol': proto } } : {}) });
  }

  /** The alarm at `at` at the latest (one alarm: the hello sweep's and a restore's share it; one already past is the
   *  one firing, so none). */
  private async alarmBy(at: number): Promise<void> {
    const cur = await this.ctx.storage.getAlarm();
    if (cur === null || at < cur || cur <= Date.now()) await this.ctx.storage.setAlarm(at);
  }

  /** RPC from the record: it is restoring a bookmark. A few seconds on, the alarm tells the restored record to start
   *  a new epoch (`restored`), so every phone refetches; kept in the room's storage (the record's is the bookmark's). */
  async restoring(): Promise<void> {
    const due = Date.now() + RESTORE_AFTER_MS;
    await this.put(RESTORE, { due, tries: 0 });
    await this.alarmBy(due);
  }

  /** The すごろく games being read in (once a wake; the room's other events held till then: every message waits in its
   *  order), and once they are. */
  private sgIn: Promise<void> | null = null;
  private sgDone = false;

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.sgDone) {
      if (!this.sgIn && typeof message === 'string' && SG_NEEDS.has(kindOf(message))) {
        this.sgIn = this.ctx.blockConcurrencyWhile(async () => {
          this.core.loadSg([...(await this.ctx.storage.list<SgRow>({ prefix: SG })).values()]);
          this.sgDone = true;
        });
      }
      if (this.sgIn) await this.sgIn;
    }
    // a throw here (a bug, a storage hiccup) would be the runtime's: an error logged nowhere we read, the socket
    // possibly reset. Caught: the log's do.error (its class only), the socket kept
    try {
      this.core.message(ws, typeof message === 'string' ? message : null);
    } catch (e) {
      console.error('ws.message', errName(e));
      this.log([{ e: 'do.error', l: 3, d: errData('ws.message', e) }]);
    }
  }

  webSocketClose(ws: WebSocket, code: number): void {
    const m = ws.deserializeAttachment() as Meta | null;
    this.core.close(ws);
    const rw = this.unsaid();
    this.log([{ e: 'room.close', l: 1, role: m?.who ?? null, d: { code, secs: m?.opened ? Math.round((Date.now() - m.opened) / 1000) : -1, socks: this.ctx.getWebSockets().length - 1, ...(rw ? { rw } : {}), ...(m?.dv ? { dv: m.dv } : {}) } }]);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  webSocketError(ws: WebSocket): void {
    this.core.close(ws);
  }

  /** The room's events to the log (objects.ts sinkOf: best effort). */
  private readonly log = sinkOf(this.env, (p) => this.ctx.waitUntil(p));
  /** A failure the room gets over by itself (the next hello, the next try): the console and a warn `do.error`. */
  private warn(where: string, e: unknown, l: 2 | 3 = 2): void {
    console.warn(where, errName(e));
    this.log([{ e: 'do.error', l, d: errData(where, e) }]);
  }

  /** RPC from the record: pass the change to the connected phones. */
  notify(n: Notice, guest?: boolean, to?: Who): number {
    return this.core.notify(n, guest, to);
  }

  /**
   * The real weather (weather.ts, docs/backend.md "The real weather"): fetch Open-Meteo's forecast when it's due (or
   * `force`), keep the timeline, and send `wx` to the phones when it changed. From the cron (at :15 and :45) and a
   * hello. A failure keeps the timeline it had and backs off. `cron`: the cron's tick, kept as `cronAt` in the same
   * row (its heartbeat: a hello's fetch hides a dead cron); with no fetch due, put at most once an hour.
   */
  async weatherTick(force = false, cron = false): Promise<WxTick> {
    if (this.wxBusy) return this.wxBusy;
    const now = Date.now();
    if (!force && !due(this.wx, now)) {
      if (cron && now - (this.wx.cronAt ?? 0) >= CRON_BEAT_MS) {
        this.wx = { ...this.wx, cronAt: now };
        await this.put(WX, this.wx);
      }
      return { ok: true, fetched: false, heard: 0, health: wxHealth(this.wx, now), wet: wxWetDays(this.wx.wx, now) };
    }
    const lat = Number(this.env.WX_LAT) || TOKYO.lat, lon = Number(this.env.WX_LON) || TOKYO.lon;
    this.wxBusy = (async () => {
      try {
        const r = await fetchTick(this.wx, now, (u, i) => fetch(u, i), omUrl(lat, lon));
        const cronAt = cron ? now : this.wx.cronAt;
        this.wx = { ...r.st, ...(cronAt ? { cronAt } : {}) };
        await this.put(WX, this.wx);
        if (r.fail) console.warn('wx-fail', r.fail);
        const heard = this.core.setWx(r.st.wx, r.send);
        return { ok: !r.fail, fetched: true, ...(r.fail ? { fail: r.fail } : {}), sent: r.send, heard, health: wxHealth(r.st, Date.now()), wet: wxWetDays(r.st.wx, Date.now()) };
      } finally {
        this.wxBusy = null;
      }
    })();
    return this.wxBusy;
  }

  /** The `/admin` op `wx` (storeObject.ts): `{refresh: true}` fetches now; `{s, fx?}` puts a fixture timeline in from
   *  the current hour (the smoke test); `{}` says how it is. */
  async wxAdmin(o: { s?: unknown; fx?: unknown; refresh?: unknown }): Promise<Record<string, unknown>> {
    if (o.refresh === true) return { ...(await this.weatherTick(true)) };
    const now = Date.now();
    if (o.s !== undefined) {
      const fx = Array.isArray(o.fx) ? (o.fx as number[]) : undefined;
      const fxd = typeof o.s === 'string' ? fixture(this.wx, o.s, fx, now) : null;
      if (!fxd) return { ok: false, error: 'bad_request' };
      const st = { ...fxd, ...(this.wx.cronAt ? { cronAt: this.wx.cronAt } : {}) };
      this.wx = st;
      await this.put(WX, st);
      return { ok: true, wx: st.wx, heard: this.core.setWx(st.wx, true) };
    }
    return { ok: true, wx: this.wx.wx, health: wxHealth(this.wx, now) };
  }

  /** What `/health` says of the weather, and the cron's last tick (`cronAt`, ms; null none yet). */
  wxHealth(): WxHealth & { cronAt: number | null } {
    return { ...wxHealth(this.wx, Date.now()), cronAt: this.wx.cronAt ?? null };
  }

  async alarm(): Promise<void> {
    // the hello sweep's and the ghosts' watch (while anyone is in), the sooner
    const a = this.core.sweep(), b = this.core.sweepSilent();
    let next = a === null ? b : b === null ? a : Math.min(a, b);
    const r = await this.ctx.storage.get<{ due: number; tries: number }>(RESTORE);
    if (r) {
      let due: number | null = r.due;
      if (r.due <= Date.now()) {
        try {
          const { rev } = await record(this.env).restored();
          console.log('restored', rev);
          due = null;
        } catch (e) {
          due = r.tries + 1 < RESTORE_TRIES ? Date.now() + RESTORE_RETRY_MS : null;
          // (the last try an error: the phones never told of the new epoch, the runbook's `rev` by hand)
          this.warn('restored', e, due === null ? 3 : 2);
        }
        // (a restore begun during the call (restoring, another bookmark) is its own: kept, and its due is the alarm's)
        const held = await this.ctx.storage.get<{ due: number; tries: number }>(RESTORE);
        if (held?.due !== r.due || held.tries !== r.tries) due = held ? held.due : null;
        else if (due === null) await this.ctx.storage.delete(RESTORE);
        else await this.put(RESTORE, { due, tries: r.tries + 1 });
      }
      if (due !== null) next = next === null ? due : Math.min(next, due);
    }
    // (never later than one set meanwhile: a hello's, a restore's)
    if (next !== null) await this.alarmBy(next);
  }
}

/** A weather tick's outcome (the cron's log, the `/admin` op). */
type WxTick = { ok: boolean; fetched: boolean; fail?: string; sent?: boolean; heard: number; health: WxHealth; wet: string[] };

/** The cron's heartbeat (`cronAt`) put this often at most when its tick fetched nothing. */
const CRON_BEAT_MS = 3_600_000;

/** A message's `kind` (cheaply: the room parses it again), '' when it has none. */
function kindOf(raw: string): string {
  try {
    const k = (JSON.parse(raw) as { kind?: unknown } | null)?.kind;
    return typeof k === 'string' ? k : '';
  } catch {
    return '';
  }
}
