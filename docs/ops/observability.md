# Observability: the log, its reader, the alert

What the phones and the relay log, how to read it, and what the relay costs against the Free plan. Code:
`contract/log.ts` (schema, the phones' registry), `logRelay.ts` (the relay's events), `sync/log.ts` (phone),
`relay/src/log.ts` · `logRoute.ts` · `reqMeta.ts` · `logObject.ts` (relay), `relay/scripts/logs.ts` (reader).

## Pieces
| Piece | Holds | Kept | Read with |
|---|---|---|---|
| **The log** (`IslandLog`, binding `LOG`) | phone events (`src c`) and the relay's (`src r`) | 30 days | `npm run logs` (signed `/admin` op `logs`) |
| **Workers Logs** (no invocation logs) | the relay's `console` lines | 3 days | dashboard; `npx wrangler tail` |
| **`/health/log`** (`HEALTH_TOKEN`) | counts only | — | `health.yml` ([The alert](#the-alert)) |

Not used: Logpush, Analytics Engine, the record's SQLite, invocation logs ([decisions](../decisions.md)).

## The event
`POST /log` (text/plain JSON, `keepalive` when leaving): `{v: 1, key, b, s, build, os, es: [{t, l, e, q, r?, d}]}`.
Stored: `id`, `ct` (phone clock), `lvl` (0 debug · 1 info · 2 warn · 3 error), `ev` (a registry name, else dropped),
`src`, `role` (from the key; the key is never kept), `sid` (session), `rid` (request, joins `api.*` to the relay's
`req`), `q`, `build`, `os`, `d` (only the registry's fields, enforced by the relay).

**What we log:** every event, level and field is in `LOG_EVENTS` (`contract/log.ts` the phones', `logRelay.ts` the
relay's, off the phones' first load). Names `area.verb` / `area.noun`, never renamed. Error = lost data or a bug; warn = degraded or refused; info = lifecycle and samples; debug
= polls. An ok path is sampled (`api.ok`: 10 %, every one ≥ 1 s `API_SLOW_MS`, the report weighs them back) or a daily
summary; routine failures `swallow:<name>`, user actions `act:<name>` counters. `api.*` carry the request's resource
timing phases (`pre` before the network, `dns`, `con` TCP + TLS, `ttfb`, `dl`; the rest of `ms` the parse: the relay's
`Timing-Allow-Origin` opens them; sync/apiLog.ts).

**Never logged:** keys, health values, food names, board text, names, e-mails, URL queries or fragments, IPs, user
agents, the record's `detail` / `warnings`. `js.error` messages scrubbed (120 chars), stacks four frames. Tests:
`contract/log.test.ts`, `relay/test/log.test.ts` ("privacy"), `sync/log.test.ts`, `e2e/log.spec.ts`. Only the signed
`/admin` ops (`logs`, `logstats`, `logpurge`) read the log.

## The phone
`sync/log.ts`: a bounded ring persisted to `island.log`; caps per session and UTC day (`DAY_MAX` 900), drops counted
(`log.drop`). Batches kept until acked: errors flush in 5 s, warnings 30 s, info at hide (`keepalive`), a restored
backlog 5 s into the load (a hide's reply is often lost). A batch a session; the unacked kept within 60 KB, newest
first, the oldest counted (`log.drop` `pending`). Errors carry `sheet`. Off in the demo and under automation (unless
`?log=on`). `/api` requests carry `rid` and `sid`.

## The relay
- `POST /log`: origin, size and key checked before the object; a capped role answered by the Worker till midnight UTC.
  `LOG_OFF=1`: acked, nothing kept.
- `/api` requests log as `req` (`reqMeta.ts`; not a keyless `health`); `admin` ops that change or export; refusals
  `room.refused` / `admin.refused` / `gate.refused` (the keyless `/share`, `/share/p` (`sharep`), `/img/<id>`, `/himg/<id>` shed before any
  object: `day` past 60 % of the account's Worker or DO requests, `net` past a network's minute; `relay/src/gate.ts`), ≤
  a line a minute. `share`: a link made or changed, a counted visit only (bots, repeats, gone and busy reads say nothing).
  `share.budget` (warn, once a Tokyo day): the friends' day's budget reached (`n`, `max`: [sharing](../sharing.md#guardrails));
  every share answers busy until the day turns.
- Recovered failures: warn `do.error`; a cron's or job's: error (a job's once a day), scrubbed `msg`; a lost alarm
  `do.alarm`. `cron.backup` carries the App's mint failure and the bots' counts. `dv` joins `ws.hello`, `room.*`,
  `ws.close`. `cron.places`: a pull's change or refusal. `cf.usage`: Jobs' usage read failing or well again.
- **The bare pages** (`/money`, `/gym`, the friends' viewer: no log of their own, by design): read from the relay's side, no new rows: a money read's `req` says `k` (`fin`: the /money app's and the desk's, `bank`: the desk's lines), gym-bot's day counts `gymViews` (the app's ジム sheet) and `gymPageViews` (/gym from LINE) ride `cron.backup`, the viewer's counted visits are `share`; the report's "Bare pages" table.
- **The money** (counts only): `fin.import` (a run's dry / added / dup / bad, ms), `fin.pair` (a code minted
  or redeemed; the minute's first `busy`), `req` `forbidden` `why: 'fin'` (a guest at the gate).
- **Nightly jobs** (`nightly.ts`): ledger check, the money check (`fin.check`: each slot against its last fin_log row
  and the log's SHA-256 digest, its head's 8 hex; an error on a drift; `finDrift` the drifted slots), link sweep,
  prunes; one `cron.nightly`; `/health/log` `nightlyH`.
- **Caps** (UTC day, `LOG_CAPS`, 8,000 total): over one, dropped, `log.cap` once. Retention: `relay/src/log.ts` header.

## Reading
From `relay/`; keys from `KEYS_FILE` or `~/.config/island-fund/keys` (`.smoke-keys` with `--test`). Times `90m`, `2h`,
`7d`, ISO or ms; printed in Tokyo time. Over ~50k rows read needs `--force`.
```sh
npm run logs -- --since 2h --level warn                    # newest last; --limit 200 (≤ 1000)
npm run logs -- --since 1d --event js.error --person A     # an event or a prefix (--event api.)
npm run logs -- --rid <rid>                                # one request; --sid <sid>: one session
npm run logs -- report --since 1d [--os ios]               # the summary (--help: all options)
npm run logs -- stats                                      # the alert's numbers
npm run logs -- purge --before … [--person A]              # delete before 30 days
```
**Investigating:** `stats` (incl. `rowsPct`, `rowsReadPct`), then `report --since 1d` (what fails, for whom, since
which build), then `--level warn`, `--sid`, `--rid`; live `npx wrangler tail`. Off switch: `LOG_OFF = "1"` in
`[vars]`, deploy. Keep `--since` to a day: a report reads every row of its window.

## The alert
`health.yml` ([runbook §0](runbook.md#0-scheduled-work), §2) reads `/health/log` and opens `alert` when, in the last
6 h: errors > 20, `unavailable` > 5, a cap reached, the day's events > 50 % of the cap, rows written or read > 50 % of
the Free plan's, the oldest event > 32 days, no backup or nightly in 30 h (`backupH`, `nightlyH`), the list unpulled
3 h (`placesH`), the money check drifted (`finDrift`), the friends' day's budget reached (`shareFull`), or the relay, record or site down. A green run closes it. Token: `openssl rand -hex 32` → `npx
wrangler secret put HEALTH_TOKEN` (and `--env test`), `gh secret set HEALTH_TOKEN`.
**Who watches it:** the relay notes each `/health/log` read (`health|read`, ≤ every 30 min); its 03:00 cron opens
`Ops: alerting: no health run in 3 h` when it's older (`relay/src/deadman.ts`, the App's token; one issue, commented on
each night, closed by a fresh read). Its failures: `do.error` `where: deadman` (`no_token`, `mint_failed`, `gh_403`: the
App lacks Issues).

## Costs
### The rows-read budget (the account's 5M a day)
Past 5M every Durable Object throws until midnight UTC (the phones go offline). Heavy readers: long log scans, the
record, smokes against the test copy (same quota: keep it to a few rows).
- **The guard** (log.ts `reads`): on the **account's** rows read, as Cloudflare last said (the write guard's GraphQL
  reply, every 10 min) plus this copy's own since; production at `SHED_PCT` 75, the test copy at `READS_SHED_PCT` 60
  (it yields first). Without the account figure (no `CF_ANALYTICS_TOKEN`: the test copy today) a copy's own reads against
  `READS_OWN_SHED_PCT` (test 20). Past it optional admin ops get **429 `budget`** (all but storeObject.ts's `essential`
  ones), the places tick waits, `/health/log` skips its scan (`shed`); `logs` also stops past `LOG_READS_MAX` (2M of
  the log's own). Phones' `/api`, ingest and the room are never refused. (Till 12-10 each copy counted only its own: 60 %
  + 55 % overcommitted the wall; the cursors also missed most of a long scan's reads.)
- **A `logs` page** seeks to its cursor (log.ts `query`: one lower bound, `max(since, after + 1)`). Till 12-10 each page
  re-read the window from `since`: a 30-day dump of 31k rows cost ~528k reads.
- Per object: GraphQL `durableObjectsPeriodicGroups` (never print the token). At a glance: ボット → Jobs → **Daily
  limits (Cloudflare)** (the relay with `CF_ANALYTICS_TOKEN`, 10 min cached; amber 60 %, red 85 %: [bots.md](../bots.md)).

### The rows-written budget (the account's 100k a day)
A slot op writes ~11-12 rows: the new row and its 4 index entries (`id`, `slot`, `events_at`, `events_type_person`;
`events_late` too when late), its `ids` row, and the replaced row with its 4 entries deleted (the clock is in memory,
no meta row: storeBase.ts `nextAt`). **A new index writes a row per existing row** (budget a migration:
[decisions](../decisions.md)); an editor session ~6k an hour; places-details ~3.5k a run.
- **The guard** (log.ts `writes`, `WRITE_SHED_PCT` 80; test copy `WRITES_SHED_PCT` 20): past it (the account's count
  from Cloudflare every 10 min, else the log's own) the log keeps only errors and optional writing admin ops get **429
  `budget`**; `/health/log` says `wshed`. Phones' writes go on.
- **Bulk writes** (an `events` group past `EVENTS_MAX` 50: the desk's import, a tool's): refused **`budget`** past the
  guard too (the log not answering: refused); a phone's batch of 50 never asks. A keyed `{"action":"health"}` says
  `rows {n, cap, shedPct}`: the desk's import confirm and `fin-rules.ts` warn when ops × 12 (`ROWS_PER_OP`) would pass it.

### Request budget
Free plan, daily: 100k Worker requests; 100k DO requests (a WebSocket connect is one, incoming messages 20:1), 13,000
GB-s (hibernated free), 5M rows read, 100k written, 5 GB. A generous day for three: ~720 Worker requests (0.7 %),
~1,770 DO (1.8 %), ~630 GB-s (4.8 %), ~22k rows read (0.4 %), ~7.5k written (7.5 %); the big shares: sockets (120
requests, ~150 GB-s), the room's ~2,000 intents (~2,000 written), ~50 Shortcut ingests (~15k read, ~1.5k written),
the log (~790 DO requests, ~2.5k written), an hour of online すごろく (~250 GB-s).

### Account-wide
Shared by relay, relay-test, gym-bot and its-bot ([gym](../../gym/README.md#quotas),
[its](../../its/README.md#quotas) quotas); 5 cron triggers, 4 used. Busiest measured day: ~7k Worker, ~21k DO requests,
~38k of 100k rows written.
