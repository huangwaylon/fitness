// Smoke test of a deployed relay from this machine: two test clients (the test copy's KEY_A / KEY_B from .smoke-keys
// or the environment), the origin and key checks, presence, a relayed intent, and round-trip times.
//   npm run smoke                       (the test copy)
//   RELAY_URL=wss://… npm run smoke     (another deployment with those keys)
import { makeTicket, TICKET_TTL_MS } from '../../app/src/lib/contract/ticket.ts';
import { adminSecret, Client as Socket, placesSecret, sigHeaders, smokeKeys, stats, writableTarget, type Msg } from './lib.ts';

const URL_ = writableTarget(process.env.RELAY_URL ?? 'wss://island-fund-relay-test.island-fund-relay.workers.dev/room');
// the app's page (Cloudflare Pages); the old one, GitHub Pages, is refused since 2026-11-05
const ORIGIN = 'https://island-fund.pages.dev';
/** GitHub Pages' origins, refused: the app's before Cloudflare (the account's old name, renamed 2026-12-17, now free for
 *  anyone to take) and the new name's, whose Pages serve other repos. */
const PAGES_ORIGINS = ['https://huangwaylon.github.io', 'https://waymu.github.io'];
const N = Number(process.env.N ?? 30);
/** This run's start (a minute's margin): the rows it writes are the ones after it. */
const RUN_SINCE = new Date(Date.now() - 60_000).toISOString();

function check(ok: boolean, what: string) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) process.exitCode = 1;
}
/** Not ours, said and not failed (a third party's outage: GitHub's annotation in CI). */
function warn(what: string) {
  console.log(`warn ${what}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::warning::smoke: ${what}`);
}

const { KEY_A, KEY_B, KEY_C, PLACES_KEY } = smokeKeys();
/** A socket of this run's relay, a page's origin (else the app's), a replay's events each in its place. */
class Client extends Socket {
  constructor(ticket?: string, origin = ORIGIN) {
    super(URL_, origin, ticket, { unpack: true });
  }
}
const http = URL_.replace(/^ws/, 'http');
/** A socket with `who`'s admission ticket (made now, under their key). */
const as = async (who: 'A' | 'B' | 'G'): Promise<Client> => new Client(await makeTicket(who === 'A' ? KEY_A : who === 'B' ? KEY_B : KEY_C!, who, Date.now() + TICKET_TTL_MS));
/** The server-to-server signature's headers (src/sign.ts) for `text` at `t`. */
const secret = adminSecret(KEY_A, KEY_B);
const signedBy = (t: string, text: string) => sigHeaders(secret, t, text);
/** A signed POST to the test relay's /admin. */
const admin = async (body: object): Promise<Record<string, unknown>> => {
  const text = JSON.stringify(body);
  return fetch(new URL('/admin', http), { method: 'POST', headers: signedBy(String(Date.now()), text), body: text }).then((r) => r.json() as Promise<Record<string, unknown>>);
};

const health = await fetch(new URL('/health', http)).then((r) => r.json() as Promise<{ ok: boolean; t: number; versions?: number[]; sha?: string | null }>);
check(health.ok === true, `/health answers ok (versions ${health.versions?.join(', ') ?? '1'})`);
check(typeof health.sha === 'string' && /^[0-9a-f]{7,}(-dirty)?$/.test(health.sha), `/health says the deployed commit (${health.sha})`);
// (the cron's heartbeat: null on the test copy, which has no cron)
// the record's migrations are the code's (storeBase.ts migrate: their ids, not just their count: 11-29's reverted one)
const rec = await fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: '{"action":"health"}' }).then((r) => r.json() as Promise<{ schema_ok?: boolean }>);
check(rec.schema_ok === true, `the record's migrations are the code's (schema_ok ${String(rec.schema_ok)})`);
check('cronAt' in health, `/health says the cron's last tick (cronAt ${String((health as { cronAt?: unknown }).cronAt)})`);

// ボット → 定期処理: GET /jobs answers a member, refuses no key (the test copy: no cron, so its rows are GitHub's)
const jobs = await fetch(new URL('/jobs', http), { headers: { Authorization: `Bearer ${KEY_A}`, Origin: 'https://island-fund.pages.dev' } });
const jb = (await jobs.json().catch(() => null)) as { ok?: boolean; jobs?: unknown[]; ext?: { err?: string | null } } | null;
check(jobs.status === 200 && jb?.ok === true && Array.isArray(jb.jobs), `/jobs answers a member (${jobs.status}, ${jb?.jobs?.length ?? 0} jobs, ext ${jb?.ext?.err ?? 'ok'})`);
check((await fetch(new URL('/jobs', http), { headers: { Origin: 'https://island-fund.pages.dev' } })).status === 401, '/jobs refuses no key');

const bad = await fetch(http, { headers: { Origin: 'https://evil.test' } });
check(bad.status === 403, `a foreign origin is refused (${bad.status})`);
const evil = await new Client(undefined, 'https://evil.test').open().then(() => 'opened', () => 'refused');
check(evil === 'refused', `a foreign origin's socket is refused (${evil})`);
for (const origin of PAGES_ORIGINS) {
  const gh = new Client(undefined, origin);
  const oldOpen = await gh.open().then(() => 'opened', () => 'refused');
  gh.ws.close();
  check(oldOpen === 'refused', `GitHub Pages' ${origin} is refused (${oldOpen})`);
}

const bare = await new Client().open().then(() => 'opened', () => 'refused');
check(bare === 'refused', `a socket without an admission ticket is refused (${bare})`);
const forged = await new Client(await makeTicket('c3'.repeat(32), 'A', Date.now() + TICKET_TTL_MS)).open().then(() => 'opened', () => 'refused');
check(forged === 'refused', `a ticket under an unknown key is refused (${forged})`);
const stranger = await as('A');
await stranger.open();
stranger.send({ kind: 'hello', key: 'c3'.repeat(32) });
check((await stranger.closed) === 4001, "an unknown key on A's ticket is closed with 4001");

const t0 = performance.now();
const a = await as('A');
await a.open();
const tOpen = performance.now() - t0;
a.send({ kind: 'hello', key: KEY_A });
const wa = await a.next((m) => m.kind === 'welcome');
check(wa.me === 'A', `A welcomed (connect ${tOpen.toFixed(0)} ms, hello → welcome ${(performance.now() - t0 - tOpen).toFixed(0)} ms)`);
{
  // the heartbeat: the runtime's fixed answer (the room left asleep), and the welcome says the room has it
  const hb: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    a.ws.send('{"v":3,"kind":"hb"}');
    const r = await a.next((m) => m.kind === 'hb');
    hb.push(performance.now() - t);
    if (i === 0) check(wa.hb === true && r.t === 0, 'the heartbeat is answered with its fixed reply, and the welcome says so');
  }
  console.log(`     heartbeat RTT: ${stats(hb)}`);
}

const b = await as('B');
await b.open();
b.send({ kind: 'hello', key: KEY_B });
const wb = await b.next((m) => m.kind === 'welcome');
check(wb.me === 'B' && wb.peer === true, 'B welcomed, sees A present');
check((await a.next((m) => m.kind === 'presence')).on === true, 'A hears B arrive');

// clock offset and RTT from pings
// paced under the relay's 20 msg/s per connection (a faster loop is rate-limited: messages dropped)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rtts: number[] = [];
let best = { rtt: Infinity, off: 0 };
for (let i = 0; i < N; i++) {
  const c = Date.now();
  const p0 = performance.now();
  a.send({ kind: 'ping', c });
  const pong = await a.next((m) => m.kind === 'pong' && m.c === c);
  const rtt = performance.now() - p0;
  rtts.push(rtt);
  await pause(80);
  if (rtt < best.rtt) best = { rtt, off: (pong.t as number) - (c + rtt / 2) };
}
console.log(`     ping RTT: ${stats(rtts)}; clock offset ${best.off.toFixed(0)} ms (± ${(best.rtt / 2).toFixed(0)})`);

// A → relay → B → relay → A: twice what a partner's tap takes to show up
b.ws.addEventListener('message', (e) => {
  const m = JSON.parse(String(e.data)) as Msg;
  if (m.kind === 'act' && m.who === 'A') b.send({ kind: 'act', act: 'tap', id: m.id as string });
});
await pause(1000);
const loops: number[] = [];
for (let i = 0; i < N; i++) {
  const id = `s${i}`;
  const p0 = performance.now();
  a.send({ kind: 'act', act: 'tap', id });
  await a.next((m) => m.kind === 'act' && m.who === 'B' && m.id === id);
  loops.push(performance.now() - p0);
  await pause(80);
}
console.log(`     A→B→A relay loop: ${stats(loops)}`);
check(true, `one-way to the partner ≈ ${(stats(loops.map((x) => x / 2)))}`);

a.send({ kind: 'world', op: 'watered', id: 'smoke' });
const w = await b.next((m) => m.kind === 'world');
check(w.who === 'A' && w.id === 'smoke', 'a world op reaches B stamped from A');
const since = (w.t as number) - 1;

b.ws.close(1000);
check((await a.next((m) => m.kind === 'presence')).on === false, 'A hears B leave');

const b2 = await as('B');
await b2.open();
b2.send({ kind: 'hello', key: KEY_B, since });
await b2.next((m) => m.kind === 'welcome');
const missed = await b2.next((m) => m.kind === 'world');
check(missed.id === 'smoke', 'a reconnecting B gets the world op it missed');

const a2 = await as('A');
await a2.open();
a2.send({ kind: 'hello', key: KEY_A });
await a2.next((m) => m.kind === 'welcome');
check((await a.closed) === 4002, 'a second A replaces the first (4002)');

// The push (docs/backend.md#push): a write to the record (an ingest of A's) reaches both phones as `changed` (the
// record tells the room by RPC after its commit).
const pushes: number[] = [];
for (let i = 0; i < Math.min(N, 10); i++) {
  const p0 = performance.now();
  const r = await fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ key: KEY_A, action: 'ingest', dates: 'Nov 1, 2026', steps: String(Date.now() % 100_000) }) }).then((x) => x.json() as Promise<{ ok?: boolean; metrics?: number }>);
  if (i === 0) check(r.ok === true && r.metrics === 1, `an ingest is taken (${JSON.stringify(r)})`);
  await Promise.all([a2, b2].map((c) => c.next((m) => m.kind === 'changed' && m.who === 'A')));
  pushes.push(performance.now() - p0);
  await pause(200);
}
console.log(`     ingest → changed on both phones: ${stats(pushes)}`);

// The nudge after an acked write: B says `saved`, A hears it.
const nudges: number[] = [];
for (let i = 0; i < Math.min(N, 10); i++) {
  const p0 = performance.now();
  b2.send({ kind: 'saved' });
  await a2.next((m) => m.kind === 'saved' && m.who === 'B');
  nudges.push(performance.now() - p0);
  await pause(80);
}
console.log(`     saved nudge B → A: ${stats(nudges)}`);

a2.ws.close(1000);
b2.ws.close(1000);

// Protocol versions (docs/backend.md#live-relay): v3 only (v1 and v2 went on 2026-11-05); another is closed 4004.
for (const v of [1, 2, 4]) {
  const old = await as('A');
  await old.open();
  old.v = v;
  old.send({ kind: 'hello', key: KEY_A });
  check((await old.closed) === 4004, `a v${v} hello is closed with 4004`);
}

// The shared world (docs/backend.md#shared-world): a claim's first comes through, a second of the same id goes nowhere;
// the day's world reaches a phone that opens later; one nest per tree per hour. Ids unique per run (the test room keeps
// its day).
const run = Date.now().toString(36);
const sa = await as('A');
await sa.open();
sa.send({ kind: 'hello', key: KEY_A });
await sa.next((m) => m.kind === 'welcome');
const sb = await as('B');
await sb.open();
sb.send({ kind: 'hello', key: KEY_B });
await sb.next((m) => m.kind === 'welcome');
await pause(300); // B's last socket may still be closing: no presence to wait for
const claims: number[] = [];
for (let i = 0; i < Math.min(N, 10); i++) {
  const id = `smk${run}${i}`;
  const p0 = performance.now();
  sa.send({ kind: 'catch', what: 'sea-bass', id, at: [120, -40], how: 'rod' });
  const got = await sb.next((m) => m.kind === 'catch' && m.id === id);
  claims.push(performance.now() - p0);
  // B taps the same fish a moment later: the relay already gave it to A
  sb.send({ kind: 'catch', what: 'sea-bass', id, at: [120, -40], how: 'rod' });
  if (i === 0) check(got.who === 'A' && got.how === 'rod', 'a catch reaches the partner with where and how');
  await pause(120);
}
console.log(`     catch A → B: ${stats(claims)}`);
check(!sa.inbox.some((x) => x.m.kind === 'catch'), "B's claims of what A caught first never reach A (first wins)");
const tree = `smk-${run}`;
sa.send({ kind: 'shake', tree, drop: 'nest' });
await sb.next((m) => m.kind === 'shake' && m.tree === tree);
sb.send({ kind: 'shake', tree, drop: 'nest' });
sb.send({ kind: 'shake', tree, drop: 'branch' });
const sh = await sa.next((m) => m.kind === 'shake' && m.tree === tree);
check(sh.drop === 'branch', 'a second nest from the same tree within the hour is refused, a branch comes through');
sa.send({ kind: 'pick', id: `p${run}`, what: 'shell:conch', at: [150, 40] });
sa.send({ kind: 'walk', to: [195, 900] });
await sb.next((m) => m.kind === 'walk' && m.who === 'A');
const sinceDay = Date.now() - 60_000;
sb.ws.close(1000);
await sa.next((m) => m.kind === 'presence' && m.on === false);
const sb2 = await as('B');
await sb2.open();
const tl = performance.now();
sb2.send({ kind: 'hello', key: KEY_B, since: sinceDay });
await sb2.next((m) => m.kind === 'welcome');
const late = await sb2.next((m) => m.kind === 'pick' && m.id === `p${run}`);
const lastWalk = await sb2.next((m) => m.kind === 'walk' && m.who === 'A');
check(late.who === 'A' && (lastWalk.to as number[])[1] === 900, `a phone opening later hears the day's world (${(performance.now() - tl).toFixed(0)} ms)`);
sa.ws.close(1000);
sb2.ws.close(1000);

// The guest (docs/backend.md#the-guest), when the test copy has a KEY_C: both members hear it come, its walk reaches
// them, what it may not send goes nowhere, and the record leaves the からだ out.
if (KEY_C) {
  const ga = await as('A'), gb = await as('B'), g = await as('G');
  await Promise.all([ga.open(), gb.open(), g.open()]);
  ga.send({ kind: 'hello', key: KEY_A });
  await ga.next((m) => m.kind === 'welcome');
  gb.send({ kind: 'hello', key: KEY_B });
  await gb.next((m) => m.kind === 'welcome');
  g.send({ kind: 'hello', key: KEY_C });
  const wg = await g.next((m) => m.kind === 'welcome');
  check(wg.me === 'G' && wg.peer === true && JSON.stringify(wg.here) === '["A","B"]', 'the guest is welcomed as G with A and B here');
  check((await ga.next((m) => m.kind === 'presence' && m.who === 'G')).on === true, 'a member hears the guest arrive');
  g.send({ kind: 'walk', to: [100, 900] });
  check((await ga.next((m) => m.kind === 'walk' && m.who === 'G')).who === 'G' && (await gb.next((m) => m.kind === 'walk' && m.who === 'G')).who === 'G', "the guest's walk reaches both members");
  g.send({ kind: 'world', op: 'watered', id: 'fl:1:2', c: Date.now() });
  check((await g.next((m) => m.kind === 'ack')).ok === true, "a world op from the guest is taken (it plays the island as a member: 527ee9c6)");
  const api = (key: string, action: string, extra: object = {}) =>
    fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ key, action, ...extra }) }).then((r) => r.json() as Promise<Record<string, unknown>>);
  // (over this run's rows, `since` its start, as the paged check below: the whole record, unpaged, read ~11k rows a
  // smoke, the account's top reader on a busy deploy day. A weigh-in of A's this run, so a からだ row is there to hide)
  const w = await api(KEY_A, 'ingest', { dates: 'Nov 1, 2026', weight: (60 + (Date.now() % 100) / 10).toFixed(1) });
  check(w.ok === true && w.metrics === 1, `a member's weigh-in is taken (${JSON.stringify(w)})`);
  const mine = JSON.stringify(await api(KEY_A, 'snapshot', { since: RUN_SINCE }));
  const snap = await api(KEY_C, 'snapshot', { since: RUN_SINCE });
  const text = JSON.stringify(snap);
  check(/"weight"/.test(mine) && snap.ok === true && snap.me === 'G' && !/"(weight|body_fat_pct|bmi|lean_kg)"|goalWeight|goalBodyFat/.test(text), "the guest's snapshot has no からだ row (a member's has this run's) and no からだ goal");
  check((await api(KEY_C, 'ingest', { dates: 'Nov 1, 2026', steps: '1' })).error === 'forbidden', "the guest's ingest is forbidden");
  for (const c of [ga, gb, g]) c.ws.close(1000);
}

// The shared money (docs/finance.md): a member's entry (one slot, deleted: it never counts) and its own snapshot; a
// pairing code redeemed; the guest refused every part of it and served none of it. A few rows a run.
{
  const api = (key: string | null, action: string, extra: object = {}) =>
    fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ ...(key ? { key } : {}), action, ...extra }) }).then((r) => r.json() as Promise<Record<string, any>>);
  const e = { id: 'smoke1', k: 'x', d: '2026-11-28', amt: 1, payer: 'A', ps: 5000, desc: 'smoke', cat: '', del: Date.now() };
  check((await api(KEY_A, 'event', { id: `smoke-fin-${Date.now().toString(36)}`, type: 'fin_e', data: e })).ok === true, "a member's money entry is taken");
  const since = new Date(Date.now() - 120_000).toISOString(), fin = await api(KEY_B, 'snapshot', { kinds: 'fin', since });
  check(fin.ok === true && fin.rows.metrics.length === 0 && fin.rows.events.every((r: unknown[]) => String(r[3]).startsWith('fin_')) && fin.rows.events.some((r: unknown[]) => r[3] === 'fin_e'), "the money's snapshot holds its rows alone");
  const pc = await api(KEY_A, 'paircode');
  check(pc.ok === true && (await api(null, 'pairredeem', { code: pc.code })).key === KEY_A, "a pairing code redeems for its member's key, once");
  if (KEY_C) {
    for (const [action, extra] of [['event', { id: 'smoke-gfin', type: 'fin_e', data: e }], ['snapshot', { kinds: 'fin' }], ['paircode', {}], ['finlog', {}]] as const) {
      check((await api(KEY_C, action, extra)).error === 'forbidden', `the guest's ${action === 'snapshot' ? 'money snapshot' : action} is forbidden`);
    }
    check(!/"fin_/.test(JSON.stringify(await api(KEY_C, 'snapshot', { since }))), "the guest's snapshot has no money row");
  }
}

// The record's paged snapshot (docs/backend.md "Snapshot size"): the pages together are the whole snapshot. Over this
// run's rows (`since` its start: the at indexes read them alone), not the whole record twice (~3k rows each read: the
// test copy's day of reads is READS_SHED_PCT's 10 %); paging the whole record is pages.test's.
{
  const api = (key: string, action: string, extra: object = {}) =>
    fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ key, action, ...extra }) }).then((r) => r.json() as Promise<Record<string, any>>);
  const since = RUN_SINCE;
  const whole = await api(KEY_A, 'snapshot', { since });
  const n = whole.rows.metrics.length + whole.rows.events.length;
  const page = Math.max(1, Math.ceil(n / 3));
  let after: string | undefined, rows = 0, pages = 0;
  do {
    const r = await api(KEY_A, 'snapshot', { since, page, ...(after ? { after } : {}) });
    rows += r.rows.metrics.length + r.rows.events.length;
    after = r.next;
    pages++;
  } while (after && pages < 10);
  check(n > 0 && rows === n && pages <= 4, `a paged snapshot is the whole one (this run's ${n} rows in ${pages} pages)`);
}

// The real weather (docs/backend.md "The real weather"): a fixture timeline put in by a signed /admin reaches a phone
// after its welcome and when it changes, a fetch now from Open-Meteo (JMA's models) gives 30+
// hours, and /health says how old it is.
{
  const put = await admin({ op: 'wx', s: 'rrohsc', fx: [2] });
  check(put.ok === true && (put.wx as { src?: string })?.src === 'fx', 'an /admin wx fixture is put in');
  const w3 = await as('A');
  await w3.open();
  w3.send({ kind: 'hello', key: KEY_A });
  await w3.next((m) => m.kind === 'welcome');
  const first = await w3.next((m) => m.kind === 'wx');
  check(first.s === 'rrohsc' && JSON.stringify(first.fx) === '[2]' && first.src === 'fx', 'a phone gets the fixture sky after its welcome');
  const t0 = performance.now();
  const live = (await admin({ op: 'wx', refresh: true })) as { ok?: boolean; fail?: string; health?: { src: string; hours: number; age: number } };
  const said = `a fetch from Open-Meteo now: ${live.health?.hours ?? 0} hours (${(performance.now() - t0).toFixed(0)} ms${live.fail ? `, ${live.fail}` : ''})`;
  // (Open-Meteo out of reach, timing out or refusing (weather.ts's tokens: timeout, status_5xx/429, fetch_*): theirs, a
  // warning, its sky not awaited; the relay's cron tries again each half hour and the phones keep their timeline 36 h.
  // An answer the relay can't read (bad_body, no_hour) is ours: a failure. The deploy waited on Open-Meteo's mood:
  // relay.yml 49759422419, a 10 s timeout, the relay and so every Pages deploy held behind it)
  if (!live.ok && /^(timeout|status_(5\d\d|429)|fetch_)/.test(live.fail ?? '')) warn(`${said}: Open-Meteo unreachable, the live sky not checked`);
  else {
    check(live.ok === true && live.health?.src === 'om' && live.health.hours >= 30, said);
    const real = await w3.next((m) => m.kind === 'wx' && m.src === 'om');
    check(/^[corhs]{30,48}$/.test(String(real.s)), `the phone hears the real sky when it changes (${String(real.s).slice(0, 12)}…)`);
  }
  const h = await fetch(new URL('/health', http)).then((r) => r.json() as Promise<{ wx?: { src: string; age: number } }>);
  // (its age, whichever timeline: the Worker asks the room at most once a minute, so its answer may be from before the
  // fetch, the fixture's: relay.yml 49767489913 failed on `src` with an age of 41 min, as a fixture left by the run 41 min
  // before would read (the same fixture put again changes nothing, its time kept). The real sky's arrival is the
  // phone's check above)
  check(typeof h.wx?.age === 'number' && (h.wx.src === 'om' || h.wx.src === 'fx'), `/health has the weather's age (${h.wx?.src} ${h.wx?.age} min)`);
  w3.ws.close(1000);
}

// 共有 (docs/sharing.md): A makes a trips share, the friends' viewer's keyless POST /share (its origin, umeway's) reads
// it (its trips' data, one visit), the app's own origin is refused there, the guest lists the shares as a member,
// turned off it reads as an unknown token does, junk never gets past the gate, and the ended link is deleted.
{
  const api = (key: string, action: string, extra: object = {}) =>
    fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ key, action, ...extra }) }).then((r) => r.json() as Promise<Record<string, any>>);
  const share = (body: string, origin = 'https://umeway.github.io') => fetch(new URL('/share', http), { method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) smoke' }, body })
    .then(async (r) => ({ status: r.status, cache: r.headers.get('Cache-Control'), json: (r.status === 403 ? {} : await r.json()) as Record<string, unknown> }));
  const made = await api(KEY_A, 'share_make', { kind: 'trips', days: 7, label: 'smoke' });
  check(made.ok === true && /^[A-Za-z0-9_-]{22}$/.test(made.row?.token), `a member makes a link (${made.ok ? made.row.exp : JSON.stringify(made)})`);
  if (KEY_C) check((await api(KEY_C, 'share_list')).ok === true, 'the guest lists the links as a member');
  check((await api(KEY_A, 'share_make', { kind: 'trip', days: 7 })).error === 'bad_request', 'a one-trip link is no longer made');
  check((await share(JSON.stringify({ t: made.row.token }), ORIGIN)).status === 403, 'the app’s own origin can’t read a share');
  const r = await share(JSON.stringify({ t: made.row.token }));
  check(r.json.ok === true && r.json.kind === 'trips' && typeof (r.json.data as { trips?: unknown } | undefined)?.trips === 'object' && r.cache === 'no-store', `a visitor reads it without a key (${r.status})`);
  const listed = await api(KEY_B, 'share_list');
  const row = (listed.rows as { id: string; views: number }[]).find((x) => x.id === made.row.id);
  check(row?.views === 1, `the visit is counted (${row?.views})`);
  await api(KEY_A, 'share_set', { id: made.row.id, off: true });
  const off = await share(JSON.stringify({ t: made.row.token })), unknown = await share(JSON.stringify({ t: 'A'.repeat(22) }));
  check(JSON.stringify(off.json) === JSON.stringify(unknown.json) && off.json.why === 'off', `turned off, it reads as an unknown token (${JSON.stringify(off.json)})`);
  check((await share('{"t":"junk"}')).json.error === 'gone', 'junk is gone at the gate');
  const del = await api(KEY_A, 'share_del', { id: made.row.id });
  check(del.ok === true && !((await api(KEY_A, 'share_list')).rows as { id: string }[]).some((x) => x.id === made.row.id), `an ended link is deleted (${JSON.stringify(del)})`);
}

// やること's due dates and reminders (docs/todo.md): an item with a due and a reminder is kept, one with a reminder and
// no due refused; the push state answers any key (the guest's too) with the VAPID key and who has a phone; a bad
// endpoint is refused before anything is stored (the smoke never subscribes: the test copy sends no real push).
{
  const api = (key: string, data: object) =>
    fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ key, action: 'event', id: `smoke-${Math.random().toString(36).slice(2, 10)}`, type: 'todo', data }) }).then((r) => r.json() as Promise<Record<string, any>>);
  const t = Date.now(), id = `dsmoke${t.toString(36)}`;
  const tomorrow = new Date(t + 9 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
  // (one shared list since 2026-11-25: an item has no list)
  const kept = await api(KEY_A, { id, at: t, text: 'smoke', ord: 0, done: 0, due: `${tomorrow}T09:30`, rem: 'eve', to: ['A'] });
  check(kept.ok === true && !kept.duplicate, `a todo with a due and a reminder is kept (${JSON.stringify(kept)})`);
  check((await api(KEY_A, { id: `${id}j`, at: t, text: 'x', ord: 0, done: 0, rem: 'at', to: ['A'] })).ok === false, 'a reminder without a due is refused');
  await api(KEY_A, { id, at: t + 1, rm: true });
  const push = (path: string, key: string, body: object) => fetch(new URL(path, http), { method: 'POST', headers: { Origin: ORIGIN, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, json: (await r.json()) as Record<string, any> }));
  const st = await push('/api/push', KEY_C ?? KEY_A, {});
  check(st.status === 200 && st.json.ok === true && 'vapidPublic' in st.json.push && typeof st.json.push.subs?.A === 'boolean', `the push state answers (${st.json.push?.vapidPublic ? 'push on' : 'push off'}, subs ${JSON.stringify(st.json.push?.subs)})`);
  check((await push('/api/push', 'c3'.repeat(32), {})).status === 401, 'the push state refuses a stranger');
  const bad = await push('/api/push/subscribe', KEY_A, { endpoint: 'https://evil.example/x', keys: { p256dh: 'x', auth: 'y' }, lang: 'ja' });
  check(bad.status === 400 || bad.status === 503, `a foreign push endpoint is refused (${bad.status} ${bad.json.error})`);
}

// 行きたい場所 (docs/backend.md "Saved places"): /places/status answers a key, refuses a stranger; POST /places/sync
// is gone; /places is columnar, the guest's the same. Counts only, never a place.
{
  const get = (path: string, key: string, method = 'GET') => fetch(new URL(path, http), { method, headers: { Origin: ORIGIN, Authorization: `Bearer ${key}` } });
  const st = await get('/places/status', KEY_C ?? KEY_A);
  const sj = (await st.json()) as Record<string, unknown>;
  check(st.status === 200 && sj.ok === true && typeof sj.count === 'number', `/places/status answers (${sj.count} places, synced ${sj.syncedAt ? new Date(sj.syncedAt as number).toISOString() : 'never'}${sj.lastError ? `, last error ${JSON.stringify(sj.lastError)}` : ''})`);
  check((await get('/places/status', 'c3'.repeat(32))).status === 401, '/places/status refuses a stranger');
  check((await get('/places/sync', KEY_A, 'POST')).status === 404, 'POST /places/sync is gone (404)');
  // (a delta since the list's version, as the app reads it: the whole list read every row, ~6.7k a smoke on the test
  // copy, the object new after each deploy; the list's contents are places.test's)
  const delta = `/places?since=${String(sj.ver)}`;
  const m = (await (await get(delta, KEY_A)).json()) as { v?: number; n?: number; cols?: Record<string, unknown> };
  check(m.v === 1 && Array.isArray(m.cols?.note), `/places answers a delta, columnar, a member's with notes (${m.n ?? 0} changed)`);
  if (KEY_C) {
    const g = (await (await get(delta, KEY_C)).json()) as { n?: number; cols?: Record<string, unknown> };
    check(g.n === m.n && Array.isArray(g.cols?.note), "the guest's has the notes too");
  }
}

// The places pull's secret (src/sign.ts PLACES_OPS; .smoke-keys PLACES_KEY, optional): its ops run, any other is
// refused, a replay too.
if (PLACES_KEY) {
  const ps = placesSecret(PLACES_KEY);
  const t = String(Date.now()), text = JSON.stringify({ op: 'places_status' });
  const headers = sigHeaders(ps, t, text);
  const post = (body: string, h = headers) => fetch(new URL('/admin', http), { method: 'POST', headers: h, body });
  // (over the test copy's read share, wrangler.toml READS_SHED_PCT, a read op is refused `budget` once its signature
  // passed: the key still checked)
  const st = await post(text), sj = (await st.json()) as Record<string, unknown>;
  if (st.status === 429 && sj.error === 'budget') console.log(`  (the test copy is over its read share today: ${String(sj.pct)} % of the day's reads; places_status refused \`budget\`, its signature taken)`);
  else check(st.status === 200, "PLACES_KEY's places_status answers");
  check((await post(text)).status === 409, "PLACES_KEY's replay is refused");
  const ct = String(Date.now() + 1), counts = JSON.stringify({ op: 'counts' });
  check((await post(counts, sigHeaders(ps, ct, counts))).status === 403, 'PLACES_KEY may not read the counts');
}

// The log (docs/ops/observability.md): a phone's batch with a forced error, and an /api request with its request id,
// both read back through the signed admin op as `npm run logs` reads them; a stranger's batch is refused by the Worker.
{
  const id = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  const sid = id(), rid = id(), since = Date.now() - 60_000;
  const logUrl = new URL('/log', http);
  const post = (o: object) => fetch(logUrl, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(o) }).then((r) => r.json() as Promise<Record<string, unknown>>);
  const batch = { v: 1, key: KEY_A, b: id(), s: sid, build: 'smoke', os: 'node', es: [{ t: Date.now(), l: 3, e: 'js.error', q: 1, d: { kind: 'error', msg: `smoke: forced error 68.4 ${KEY_A}`, stack: 'smoke@https://x/smoke.js:1:2' } }] };
  const sent = await post(batch);
  // (or, the test copy's day capped (LOG_CAPS_PCT), takes it and keeps nothing: the log's stats say a bucket capped)
  const capped = sent.kept === 0 ? ((await admin({ op: 'logstats' })) as { capped?: string[] }).capped ?? [] : [];
  check(sent.ok === true && (sent.kept === 1 || capped.length > 0), `/log takes a phone's batch (${JSON.stringify(sent)}${capped.length ? `; capped today: ${capped.join(', ')}` : ''})`);
  check((await post(batch)).dup === true, '/log takes a batch id once');
  check((await post({ ...batch, key: 'c3'.repeat(32), b: id() })).error === 'unauthorized', '/log refuses a stranger');
  await fetch(new URL('/api', http), { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: KEY_A, action: 'whoami', rid, sid }) });
  await pause(1500); // (the relay's req event goes in the background)
  const stats = await admin({ op: 'logstats' });
  // (over the test copy's read share, wrangler.toml READS_SHED_PCT, the log's queries are refused `budget` till 00:00
  // UTC: a busy day's deploys reach it, 2026-12-08; the log's lines not read back)
  if (stats.error === 'budget') console.log(`  (the test copy is over its read share today: ${String(stats.pct)} % of the day's reads; the log's lines not read back)`);
  // (the test copy's day caps are 15 % of production's, wrangler.toml LOG_CAPS_PCT: a busy deploy day fills them)
  else if (Array.isArray(stats.capped) && stats.capped.length) console.log(`  (the test copy's log is capped today: ${(stats.capped as string[]).join(', ')}; the log's lines not read back)`);
  else {
    const got = (await admin({ op: 'logs', since, sid })) as { ok?: boolean; rows?: { ev: string; role: string; rid: string | null; d: Record<string, unknown> }[] };
    const err = got.rows?.find((r) => r.ev === 'js.error'), req = got.rows?.find((r) => r.ev === 'req' && r.rid === rid);
    check(err?.role === 'A' && err.d.msg === 'smoke: forced error # <id>' && err.d.stack === 'smoke@smoke.js:1:2', `the forced error is in the log, scrubbed (${JSON.stringify(err?.d)})`);
    // (over the write guard the log keeps only errors: log.ts WRITE_SHED_PCT)
    if (stats.wshed === true) console.log(`  (the log keeps only errors today: ${String(stats.rowsPct)} % of the day's rows written; the request's line not checked)`);
    else check(req?.d.action === 'whoami' && req.d.st === 'ok' && typeof req.d.ms === 'number', `the /api request is in the log by its id (${req?.d.ms} ms)`);
    check(stats.ok === true && typeof stats.e1h === 'number', `the log's stats (${stats.e1h} errors this hour, ${stats.budgetPct} % of the day's cap)`);
  }
}
