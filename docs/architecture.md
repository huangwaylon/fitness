# Architecture

One page: the parts, how data moves, where the code is, what limits it. Detail lives in the linked docs.

## The parts
```
 iPhone (Safari PWA, app/)                     Cloudflare
 ┌──────────────────────────┐   POST /api     ┌──────────────────────────────────────────────┐
 │ SvelteKit SPA + 3D island │ ─────────────► │ Worker island-fund-relay (relay/)             │
 │ snapshot cache, queue     │   WS /room      │  IslandStore DO: the record (SQLite)         │
 │ service worker            │ ◄────────────► │  IslandRoom DO: live room, weather, presence │
 └──────────────────────────┘                 │  IslandLog DO: the log, the budget guards    │
 iOS Shortcut ── POST /api ingest ──────────► │  crons :15/:45 and 03:00 Tokyo; Workers AI   │
                                              └──────────────┬───────────────────────────────┘
 Pages project island-fund (static build)                    │ service bindings
 Worker gym-bot (gym/) ── LINE                 Worker its-bot (its/worker/) ◄─► Actions runner (its/runner/)
 GitHub Actions: deploys, e2e, food data, Kalori, places, health checks (.github/workflows/)
```

- **The app** (`app/`): a static SvelteKit SPA. It paints from its cached snapshot, fetches the record on launch, show,
  `online` and the relay's `changed`, and sends taps through a persisted write queue. Every number (ベル, wallets,
  charts) is computed on the phone from raw rows; the island and rooms are three.js ([design.md](design.md)).
- **The relay** (`relay/`): one Worker, three SQLite Durable Objects. `IslandStore` is the record: append-only rows,
  per-person key auth, shape checks, `at` stamps, push to open phones, the shop's stored ledger. `IslandRoom` relays
  live intents (walks, catches, presence) and keeps the Tokyo weather. `IslandLog` is the capped, allow-listed log and
  counts the day's rows. [backend.md](backend.md); operating it: [ops/runbook.md](ops/runbook.md).
- **お金** (shared expenses, members only): `fin_*` events on the record, their only copy; an island sheet and its own
  home-screen app at `/money/` with its own manifest, worker and cache, a desk view when wide
  ([finance.md](finance.md), [finance-runbooks.md](finance-runbooks.md)).
- **Health data** from each iPhone's Shortcut ([ops/shortcut-health-sync.md](ops/shortcut-health-sync.md)).
- **The bots**, separate Workers: `gym-bot` ([gym/README.md](../gym/README.md)) and the ITS booker
  ([its/README.md](../its/README.md)); the ボット sheet reads them and the relay's `/jobs` ([bots.md](bots.md)).
- **Static data**, built offline and shipped: food ([food-data.md](food-data.md)), trails ([hiking.md](hiking.md)),
  English clips ([english.md](english.md)), NH models ([world3d-assets.md](world3d-assets.md)).
- **Scheduled work** runs only on Cloudflare crons, DO alarms and GitHub Actions, never a Mac
  ([runbook §0](ops/runbook.md#0-scheduled-work)).

## Deploys
Each part deploys on its own (README "Services"): the app by *Deploy UI* once its gate is green; the relay by *Relay
checks* after the test copy's smoke, always before an app that needs it ([runbook §1](ops/runbook.md#1-deploy-the-ui),
[§8](ops/runbook.md#8-deploy-the-live-relay)).

## Relay routes (`relay/src/index.ts`)
| Route | What |
|---|---|
| `POST /api` | The record: `snapshot`, `event(s)`, `ingest` (Shortcut), `health` … (`contract/api.ts`) |
| `/room` | The live WebSocket, admitted by a ticket the phone signs with its key (`contract/ticket.ts`) |
| `/log` | The app's log lines |
| `/stt`, `/grade` | Speech-to-text and speaking grades (Workers AI, daily caps) |
| `/img`, `/img/<id>`, `/himg`, `/himg/<id>` | Custom food photos, トレイル photos (`<id>` reads keyless, behind the public gate) |
| `/hiking` | Reads a YAMAP link (writes nothing) |
| `/places`, `/places/pics`, `/places/status` | Saved places, read only (the list and details arrive by `/admin` from Actions) |
| `/jobs` | The scheduled jobs' status and the Cloudflare usage (ボット → Jobs) |
| `/share`, `/share/p/<token>/<key>/<n>`, `/share/mark` | Share links read live by the viewer, a trail share's photos, a calendar share's marks ([sharing](sharing.md#guardrails)) |
| `/api/push`, `/api/push/subscribe` … | Web Push for やること reminders (`contract/push.ts`) |
| `/health`, `/health/log` | Liveness and the health workflow's check |
| `/admin` | Signed admin ops (`relay/scripts/record.ts`) |

## External services
| Service | Used for | Called by |
|---|---|---|
| Workers AI | Whisper speech-to-text, speaking grades, places' categories | the relay |
| Open-Meteo (JMA) | Tokyo weather | the relay's cron |
| Web Push (Apple) | やること reminders, 保養所 holds | the relay, its-bot |
| GitHub (App token) | Backups, dispatches, releases | the relay, its-bot, workflows |
| Google Maps list | 保存した場所 and their photo links | `places-pull.yml`, `places-details.yml` |
| OpenFreeMap, GSI | Map tiles | the phone |
| YAMAP | Reading a hike link | the relay (`/hiking`) |
| kalori.jp, Open Food Facts | Chain menus (weekly scrape), products | food-data, workflows; Kalori pictures hotlinked |
| YouTube | English clips, embedded | the phone |
| LINE; the gym's and ITS's sites | The bots | gym-bot, the ITS runner |

## Budgets and guards
| Limit | Guard |
|---|---|
| Durable Object rows: 5M read, 100k written a day, account-wide | optional work refused past 75 % / 80 %, never the phones' `/api`, ingest or room ([observability](ops/observability.md#costs)) |
| Workers AI, YAMAP reads | per-day caps on `/stt`, `/grade`, `/hiking` (`STT_DAY_MAX`, `GRADE_DAY_MAX`, `HIKE_DAY_MAX`) |
| Pages: 20,000 files a deploy | `static/` under its cap, bulk in packs (`lib/static-budget.ts`) |
| CI | e2e time per spec in `e2e/timings.json` ([testing](ops/testing.md)); few Actions API calls a run (hourly per-repo quota) |
| Docs | size budgets in `docs-check.ts` |

## Code layout
Imports run contract/time → config/scoring/model → sync → store → ui-state → components, never into a route; each
`lib/` folder's allow-list is in `lib/deps.test.ts`.

| Path | Contents |
|---|---|
| `app/src/lib/contract/` | The record's API and rules, shared with the relay (the relay imports nothing else from the app) |
| `app/src/lib/model/` | Rows → the week, the wallet, きろく, health charts, meal days |
| `app/src/lib/config/`, `scoring/` | The rules as data, versioned by week; ベル and badges |
| `app/src/lib/sync/`, `store/`, `offline/` | The relay client (record, live socket), write queue, cache, pairing; Svelte stores; offline packs |
| `app/src/lib/world/`, `layout/`, `villagers/` | The island's pure game model (walks, critters, weather, seeds); the editable layout; villagers |
| `app/src/lib/components/` | The UI, a folder a feature: `world3d/` and `island/` the 3D island, `tent/` and `rooms/`, `finance/` お金, `panel/` 設定, `ui/` the kit |
| `app/src/lib/<feature>/` (`food/`, `english/`, `hiking/`, `finance/`, `gym/`, `jobs/` …) | Feature logic and data loading |
| `app/src/lib/sound/`, `time/`, `i18n/`, `styles/`, `ui-state/` | Music and cues; clocks and holidays; ja/en strings; CSS tokens; UI state and test switches |
| `app/src/service-worker/` | Precache, offline shell, update at a safe moment |
| `app/src/routes/` | The island, `/tent`, `/museum`, `/shop`, `/editor`, `/pair`, `/sugoroku`, `/speech`, `/gym` (LINE's link), `/money` (お金's app), `/dev` (dev only); `/jar` and `/world3d` redirect |
| `app/scripts/`, `app/e2e/` | Asset pipelines, CI helpers, docs-check, benchmarks; Playwright specs ([testing](ops/testing.md)) |
| `app/static/` | Art, models, audio, food data (`npm run unused` lists what nothing uses) |
| `relay/src/`, `relay/scripts/` | The Worker and its objects; admin (`record.ts`), log reader (`logs.ts`), smoke, latency |
| `gym/`, `its/` | The bots; their Workers import `lib/gym/contract.ts` and `lib/its/contract.ts`, which sit with their feature |
| `food-data/`, `english-captions/` | The food pipeline (Python: `scripts/` builds `out/` from `raw/`, gitignored, and `data_src/`); clip captions |

## Strings (ja/en)
One rule, four tools (`app/src/lib/i18n/`):
- **`t(key)`**, the default: flat catalogs, `ja.json` bundled and `en.json` a chunk loaded when English is first asked
  for. A lazy part brings its own with `addStrings` (お金's English fetchable alone); a big table per language (the
  tent's names, the balloon catalogue) is a `perLocaleCatalog`. A subtree in one language whatever the app's (ボット's
  定期処理, English only; お金's own 言語) uses `pinLocale` / `inLocale`.
- **`pairs(table)`**: an area's own `{ key: { ja, en } }` table beside its code, for English Study, 英語すごろく and the
  speech test, whose copy changes with their content; the app's locale only, its own `{name}` filling; nothing else
  adopts it.
- **`jaEn(ja, en)`** for the words お金's phone and desk (English) views share; a desk-only part writes English
  directly ([finance](finance.md)).

## Injection hooks
A lower layer never imports what draws or runs above it; the shell (`routes/AppShell.svelte`) hands it in:
- **`bindX(…)`** binds, once, a part a lower layer draws or reads (`bindIslandKit` / `bindIslandKitLoader`,
  `bindPersonFace`, `bindBanner`, `bindHostVillagers`, `bindLook`, `bindStage`, `ui.bindOverlay`).
- **`xSink(fn)`**: the log plugs its counters and errors into a leaf that imports nothing (`quietSink`, `keyedSink`,
  `logSink`).
- **`provideX(…)`**: a component's own, for its subtree's life (a context, or returning its stop: `provideDiscard`,
  `provideDoor`).

## Comments
- A file header is short (about 3 lines; a script's usage block apart): what the file is, then the doc section for its
  behaviour; never a retold spec or flow.
- A doc comment states the contract (inputs, units, what null means, invariants), not what the code plainly does.
- No history: no review dates, "the old app's", "ported from" or "retired" unless the line exists only for
  compatibility: a why that matters is stated in the line itself, docs hold the decisions (git keeps the months before
  main's squash as one snapshot each; a 7–9-hex id in an older comment is such a commit, served at
  github.com/waymu/fitness/commit/<id>, not by a clone).
- A parenthesised aside only for a non-obvious why (a WebKit quirk, a budget), one line.
