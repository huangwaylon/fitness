// A paired phone on a record of its own (tests only): the relay's API routed to the record's real code
// (relay/src/store.ts StoreCore on node:sqlite, as relay/test does), so what a phone sends goes the real way (its queue,
// the `events` batch, the record's permission and validation checks, the acks) and a phone opening later reads what
// was kept. The room's socket is held shut: everything goes over the API (liveRoom.ts newIsland puts a room on a
// record of this kind: its `notify` the room's pushes).
//   phone(browser, rec, who, o)   a member's (or the guest's) phone on it: its own context, paired, at its page
import { pinnedClock, type Browser, type BrowserContext, type Page, type Route } from './fixtures.ts';
import { islandUp } from './island.ts';
import { StoreCore } from '../../relay/src/store.ts';
import { shareRoute } from '../../relay/src/share.ts';
import { memSql } from '../../relay/test/sqlite.ts';
import { KEYS, KEY_OF, RELAY_ORIGIN, type Who, fulfillJson } from './relay.ts';

/** One event the record answered: who sent it, its type and data, its group (an `events` group's), and the record's reply. */
interface Sent { who: Who; type: string; data: Record<string, unknown>; ok: boolean; error?: string; group?: string }

type Notify = ConstructorParameters<typeof StoreCore>[0]['notify'];
/** A snapshot's rows: [at, sender, id, type, data] (contract/api.ts EventRow). */
type Rows = { rows: { events: [string, Who, string, string, string][] } };

/** A record of its own; `notify`: its writes' pushes (newIsland's room), else none. */
export function newRecord({ notify = () => {} }: { notify?: Notify } = {}) {
  const db = memSql();
  // the pinned time, the record's and its phones' devices' (e2e/fixtures.ts)
  const clock = pinnedClock();
  const store = new StoreCore({ sql: db.sql, tx: db.tx, keys: KEYS, now: clock.now, notify });
  /** Per phone, its record fetches (`snapshot`). */
  const fetchesOf: Record<Who, number> = { A: 0, B: 0, G: 0 };
  /** Every event sent, in order, with what the record said. */
  const sent: Sent[] = [];
  let events = 0;
  /** The relay out of reach (the phones' requests fail as offline's do). */
  let down = false;
  /** Each reply as a phone gets it, changed (an older relay's or an older build's view of it), or as the record said. */
  let tamper: ((body: Record<string, unknown>, reply: Record<string, unknown>) => Record<string, unknown>) | null = null;
  /** Every `POST /share` (a 共有リンク's visitor's read): its body and headers as sent. */
  const shareReads: { body: string; headers: Record<string, string> }[] = [];
  /** `POST /share` by the relay's own gate and read (relay/src/share.ts), the visitor at a fixed IP. */
  async function share(route: Route) {
    const r = route.request(), headers = r.headers();
    shareReads.push({ body: r.postData() ?? '', headers });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    const req = new Request(r.url(), { method: 'POST', headers: { Origin: headers.origin ?? 'http://localhost', 'User-Agent': headers['user-agent'] ?? '', 'CF-Connecting-IP': '198.51.100.1' }, body: r.postData() ?? '' });
    const res = await shareRoute(req, '', (i) => store.share.read({ ...i, cc: 'JP' }));
    return route.fulfill({ status: res.status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': headers.origin ?? '*' }, body: await res.text() });
  }
  return {
    sent,
    shareReads,
    /** A visitor's phone (no key, never paired): only `POST /share` reaches this record; anything else to the relay fails. */
    async visitor(context: BrowserContext) {
      await clock.device(context);
      await context.routeWebSocket(/\/room/, (ws) => ws.close());
      await context.route(`${RELAY_ORIGIN}/**`, (route) => {
        if (down) return route.abort('internetdisconnected');
        if (new URL(route.request().url()).pathname === '/share') return share(route);
        return route.abort('blockedbyclient');
      });
    },
    /** A link's row as the record keeps it (its counts). */
    shareRow(id: string) {
      return (store.handle({ key: KEYS.KEY_A, action: 'share_visits', id }, 100) as { row?: { views: number; uniq: number; off: string | null } }).row ?? null;
    },
    /** One of the relay's /api actions as `who`'s key sends it (a test's setup or check): the record's reply. */
    act(who: Who, action: string, body: Record<string, unknown> = {}) {
      return store.handle({ key: KEY_OF[who], action, ...body }, 100) as Record<string, any>;
    },
    /** The record's clock (ms): the phones' devices' too. */
    now: clock.now,
    /** The context's device clock this record's. */
    device: clock.device,
    /** A context's phones paired as `who` on this record (`key: false`: on it, not paired yet: /money's pairing). */
    async pair(context: BrowserContext, who: Who, { key = true }: { key?: boolean } = {}) {
      await clock.device(context);
      if (key) await context.addInitScript((key) => localStorage.setItem('island.key', key), KEY_OF[who]);
      await context.routeWebSocket(/\/room/, () => {});
      await this.api(context, who);
    },
    /** The relay's API for `who`'s phones in this context, answered by this record (`off`: this phone offline). */
    async api(context: BrowserContext, who: Who, off: () => boolean = () => false) {
      await context.route(`${RELAY_ORIGIN}/**`, (route) => {
        if (down || off()) return route.abort('internetdisconnected');
        if (new URL(route.request().url()).pathname === '/share') return share(route);
        const text = route.request().postData() ?? '';
        let reply = store.handleText(text);
        if (tamper) {
          try {
            reply = JSON.stringify(tamper(JSON.parse(text), JSON.parse(reply)));
          } catch { /* not JSON */ }
        }
        try {
          const body = JSON.parse(text), r = JSON.parse(reply);
          if (body.action === 'snapshot') fetchesOf[who]++;
          if (body.action === 'events' && Array.isArray(body.events))
            body.events.forEach((e: { type: string; data: Record<string, unknown>; group?: string }, i: number) => sent.push({ who, type: e.type, data: e.data, ok: !!r.results?.[i]?.ok, error: r.results?.[i]?.error, group: e.group }));
        } catch { /* not JSON */ }
        return fulfillJson(route, reply);
      });
    },
    /** How many record fetches (`snapshot`) `who`'s phones made. */
    fetches: (who: Who) => fetchesOf[who],
    /** The relay out of reach (true) or back (false), for every phone on this record. */
    offline(on: boolean) {
      down = on;
    },
    /** Every phone's replies changed by `fn` from now on (null: as the record says them). */
    tamper(fn: typeof tamper) {
      tamper = fn;
    },
    /** The admin's correction of `who`'s かいがら (record.ts adjust): the record's reply. */
    adjust(who: Who, v: number) {
      return store.shop.adjust({ id: `adj-${++events}`, who, v, note: 'e2e' });
    },
    /** A one-time pairing code `who` mints (お金's ホームに追加: relay/src/finance.ts mint). */
    paircode(who: Who): string {
      return (store.handle({ key: KEY_OF[who], action: 'paircode' }, 100) as unknown as { code: string }).code;
    },
    /** `who`'s wallet as the record keeps it (record.ts wallet). */
    wallet(who: Who): number {
      return (store.shop.wallets()[who] as { h: number }).h;
    },
    /** An event straight to the record as `who`'s phone would send it: the record's reply. */
    event(who: Who, type: string, data: Record<string, unknown>) {
      return store.handle({ key: KEY_OF[who], action: 'event', id: `e2e${sent.length}-${++events}`, type, data }, 100);
    },
    /** Many events straight to the record as ONE `events` group of `who`'s (≤ GROUP_MAX; one request against the
     *  record's rate limit, where `event` a row is one each): the record's reply. */
    events(who: Who, list: { type: string; data: Record<string, unknown> }[]) {
      const group = `e2eg${++events}`;
      return store.handle({ key: KEY_OF[who], action: 'events', events: list.map((e, i) => ({ id: `${group}-${i}`, group, ...e })) }, 100);
    },
    /** A snapshot as `who`'s device asks for one (`body`: kinds, since, page): the types of the rows it gets. */
    snapshotTypes(who: Who, body: Record<string, unknown> = {}): string[] {
      const r = store.handle({ key: KEY_OF[who], action: 'snapshot', ...body }, 100) as { rows?: { events: unknown[][] } };
      return (r.rows?.events ?? []).map((e) => String(e[3]));
    },
    /** A Shortcut's health body to the record as `who`'s (relay/src/parse.ts): the record's reply. */
    ingest(who: 'A' | 'B', body: Record<string, unknown>) {
      return store.handle({ key: KEY_OF[who], action: 'ingest', ...body }, 100);
    },
    /** A row the record kept before a rule refused its kind (the locked profile): written as a restore keeps it. */
    kept(who: Who, type: string, data: Record<string, unknown>) {
      store.handle({ key: KEY_OF[who], action: 'health' }, 100); // (the tables)
      const slot = type === 'pref' ? `pref|${data.person ?? who}|${data.key}` : null;
      db.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', `kept${++events}`, new Date(clock.now() - 86_400_000).toISOString(), who, type, JSON.stringify(data), slot);
    },
    /** The rows of `type` `who`'s snapshot holds (a slot each; the record filters by who asks): [sender, data]. */
    rowsOf(type: string, who: Who = 'A'): [Who, Record<string, unknown>][] {
      const snap = store.handle({ key: KEY_OF[who], action: 'snapshot' }, 100) as unknown as Rows;
      return snap.rows.events.filter((r) => r[3] === type).map((r) => [r[1], JSON.parse(r[4])]);
    }
  };
}

/** A member's (or the guest's) phone on a record or an island: a context of its own (the fixtures' defaults), the
 *  logic mode whatever the tier (a second phone's hooks, never its drawing), paired as `who`, at `url` (default the
 *  island) once `ready` (default islandUp). */
export async function phone(browser: Browser, on: { pair(c: BrowserContext, who: Who): Promise<void> }, who: Who,
  o: { viewport?: { width: number; height: number }; touch?: boolean; url?: string; ready?: (page: Page) => Promise<unknown>; init?: (c: BrowserContext) => Promise<void> } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: o.viewport ?? { width: 393, height: 852 }, hasTouch: o.touch });
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await o.init?.(context);
  await on.pair(context, who);
  const page = await context.newPage();
  await page.goto(o.url ?? '');
  await (o.ready ?? islandUp)(page);
  return page;
}
