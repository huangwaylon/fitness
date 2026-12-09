# Architecture

One page: the parts, how data moves, where the code is, what limits it; detail in the linked docs.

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

- **The app** (`app/`): a static SvelteKit SPA on Cloudflare Pages. It paints from its cached snapshot, polls the
  record, and sends taps through a persisted write queue. Every number (ベル, wallet, charts) is computed on the phone
  from raw rows. The island and rooms are three.js. [design.md](design.md) is how it behaves.
- **The relay** (`relay/`): one Worker, three SQLite Durable Objects. `IslandStore` is the record: append-only rows,
  auth by per-person key, shape checks, `at` stamps, push to open phones, the shop's stored ledger. `IslandRoom`
  relays live intents (walks, catches, presence) and keeps the Tokyo weather. `IslandLog` is the capped, allow-listed
  log and counts the day's rows read and written. [backend.md](backend.md); operating it: [ops/runbook.md](ops/runbook.md).
- **お金** (the couple's shared expenses, members only) rides the same record as `fin_*` events; besides its island
  sheet it is its own home-screen app at `/money/` (own manifest, worker and cache; a desk view when wide); the record
  is its only copy ([finance.md](finance.md); its tools: [finance-runbooks.md](finance-runbooks.md)).
- **Health data** arrives from each iPhone's Shortcut ([ops/shortcut-health-sync.md](ops/shortcut-health-sync.md)).
- **The bots** are separate Workers on the same account: `gym-bot` ([gym/README.md](../gym/README.md)) and the ITS
  booker ([its/README.md](../its/README.md)); the app's ボット sheet reads them and the relay's `/jobs` ([bots.md](bots.md)).
- **Static data** is built offline and shipped with the app: food ([food-data.md](food-data.md)), trails
  ([hiking.md](hiking.md)), English clips ([english.md](english.md)), NH models ([world3d-assets.md](world3d-assets.md)).
- **Scheduled work** runs only on Cloudflare crons, DO alarms and GitHub Actions, never on a Mac: the list is
  [runbook §0](ops/runbook.md#0-scheduled-work).

## Deploys
Each part deploys by itself (README "Services"): the app by *Deploy UI* after the gate, at most once per 20 min; the
relay by *Relay checks* after the test copy's smoke, always before an app that needs it
([runbook §1](ops/runbook.md#1-deploy-the-ui), [§8](ops/runbook.md#8-deploy-the-live-relay)).

## Relay routes (`relay/src/index.ts`)
| Route | What |
|---|---|
| `POST /api` | The record: `snapshot`, `event(s)`, `ingest` (Shortcut), `health` … (`contract/api.ts`) |
| `/room` | The live WebSocket; admitted by a ticket the phone signs with its key (`contract/ticket.ts`) |
| `/log` | The app's log lines |
| `/stt`, `/grade` | Speech-to-text and speaking grades (Workers AI, daily caps) |
| `/img`, `/img/<id>`, `/himg`, `/himg/<id>` | Custom food photos, トレイル's photos (the `<id>` reads keyless, behind the public gate) |
| `/hiking` | Reads a YAMAP link (writes nothing) |
| `/places`, `/places/pics`, `/places/status` | Saved places (read; the list and details arrive by `/admin` from Actions) |
| `/jobs` | The scheduled jobs' status and the Cloudflare usage (ボット → Jobs) |
| `/share`, `/share/p/<token>/<key>/<n>`, `/share/mark` | Public share links read live (`trips`, `trails`, `calendar`, for the friends' viewer at umeway.github.io), a trails share's photos, a calendar share's marks (`calendar.ts`): `SHARE_ORIGINS` only, the friends' day's budget, the public gate ([sharing](sharing.md#guardrails)) |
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
- **Durable Object rows:** the Free plan's 5M rows read and 100k written a day, for the whole account. Past
  `SHED_PCT` (60 %) of reads or `WRITE_SHED_PCT` (80 %) of writes the relay refuses optional work (log queries, dumps,
  places upkeep); the phones' `/api`, ingest and the room never are (`relay/src/log.ts`,
  [observability](ops/observability.md)).
- **Workers AI:** per-day caps on `/stt`, `/grade` and `/hiking` (`STT_DAY_MAX`, `GRADE_DAY_MAX`).
- **Pages:** 20,000 files a deploy; `static/` keeps under its cap with a build allowance, bulk goes into packs
  (`lib/static-budget.ts`). **CI:** e2e time per spec in `e2e/timings.json`
  ([testing](ops/testing.md)); Actions API calls per run kept tiny (the hourly per-repo quota). **Docs:** size
  budgets in `docs-check.ts`.

## Code layout
| Path | Contents |
|---|---|
| `app/src/lib/contract/` | The record's API and rules, shared with the relay (the relay imports nothing else from the app) |
| `app/src/lib/model/` | Rows → the week, the wallet, きろく, health charts, meal days |
| `app/src/lib/config/`, `scoring/` | The rules as data, versioned by week; ベル and badges |
| `app/src/lib/sync/`, `store/`, `offline/` | The relay client (record, live socket), write queue, cache, pairing; Svelte stores; offline packs |
| `app/src/lib/world/`, `layout/`, `villagers/` | The island's pure game model (walks, critters, weather, seeds); the editable layout; villagers |
| `app/src/lib/components/` | The UI: `world3d/` and `island/` (3D island), `tent/` and `rooms/`, `museum/`, `shop/`, `health/`, `chart/` (健康's and ごはん's charts), `food/`, `look/`, `bots/`, `travel/`, `map/`, `hiking/`, `places/`, `todo/`, `wedding/`, `board/`, `editor/`, `finance/` (お金), `panel/` (設定), `ui/` (kit) |
| `app/src/lib/food/`, `kalori/`, `english/`, `sugoroku/`, `speech/`, `travel/`, `hiking/`, `places/`, `wedding/`, `finance/`, `gym/`, `its/`, `jobs/`, `push/` | Feature logic and data loading |
| `app/src/lib/sound/`, `time/`, `i18n/`, `styles/`, `ui-state/` | Music and cues; clocks and holidays; ja/en strings; CSS tokens; UI state and test switches |
| `app/src/service-worker/` | Precache, offline shell, update at a safe moment |
| `app/src/routes/` | Pages: the island, `/tent`, `/museum`, `/shop`, `/editor`, `/pair`, `/sugoroku`, `/speech`, `/gym` (LINE's link), `/money` (お金's own app), `/dev` (dev only) |
| `app/scripts/` | Asset pipelines, CI helpers, docs-check, benchmarks |
| `app/e2e/` | Playwright specs ([testing](ops/testing.md)) |
| `app/static/` | Art, models, audio, food data (`npm run unused` lists what nothing uses) |
| `relay/src/`, `relay/scripts/` | The Worker and its objects; admin (`record.ts`), log reader (`logs.ts`), smoke, latency |
| `gym/`, `its/` | The bots (not the game); their Workers import `lib/gym/contract.ts` and `lib/its/contract.ts`, so those sit with their feature, not in `lib/contract/` (the relay's) |
| `food-data/` | The food pipeline (Python): `scripts/` builds `out/` from `raw/` (gitignored) and `data_src/` |
| `english-captions/` | English clip captions tooling |

## Strings (ja/en)
One rule, four tools, each with its place (`app/src/lib/i18n/`):
- **`t(key)`**, the default: the flat catalogs `ja.json` (bundled) and `en.json` (its own chunk, loaded the first time
  English is asked for). A lazy part brings its own with `addStrings` (its English a chunk of its own); a big table per
  language (the tent's names, the balloon catalogue's) is a `perLocaleCatalog` (one chunk a language, only the one on
  screen). A subtree shown in one language whatever the app's (ボット's 定期処理, English-only; お金's own 言語)
  uses `pinLocale` / `inLocale`.
- **`pairs(table)`**, an area's own `{ key: { ja, en } }` table beside its code, for English Study, 英語すごろく and the
  speech test: their copy changes with their content, not the app's chrome. It reads the app's locale only (no
  `pinLocale`), with its own `{name}` filling; nothing else adopts it.
- **`jaEn(ja, en)`** for お金's words both its phone and desk (English) views show; a desk-only part writes its
  English directly ([finance](finance.md)).

## Injection hooks
A lower layer never imports what draws or runs above it; the app's shell (`routes/AppShell.svelte`) hands it in, one
name pattern each:
- **`bindX(…)`**: the shell binds a part a lower layer draws or reads (`bindIslandKit` / `bindIslandKitLoader`,
  `bindPersonFace`, `bindBanner`, `bindHostVillagers`, `bindLook`, `bindStage`, `ui.bindOverlay`), once.
- **`xSink(fn)`**: the log plugs its counters and errors into a leaf that imports nothing (`quietSink`, `keyedSink`,
  `logSink`).
- **`provideX(…)`**: a component's own for its subtree's life (a context, or returning its stop: `provideDiscard`,
  `provideDoor`).

## Comments
- A file header is at most 3 lines: what the file is, then the doc section for behaviour; never a retold spec or flow.
- A doc comment states the contract (inputs, units, what null means, invariants), not what the code plainly does.
- No history: no review dates, "the old app's", "ported from" or "retired" unless the line exists only for
  compatibility. Git and the commit message hold the story; docs hold the decisions.
- A parenthesised aside only for a non-obvious why (a WebKit quirk, a budget), one line.
