# Performance: budgets, measuring, backlog

The target is iPhone 15 and 16 Safari, judged on the iOS Simulator and the phones' own `perf.boot`, `perf.sheet`,
`perf.rest`, `perf.scan` ([observability](observability.md)), never on CI's software GL.

## Budgets
- **Bytes**: enforced by the build ([testing.md "Load budget"](testing.md#load-budget)).
- **Startup**: the asleep guest's villager loads after `shown` (`guestLate`); fields and ground bands come from
  IndexedDB (`fieldsCache.ts`); the last launch's GPU programs link right after the first frame (`progCache.ts`;
  `progPre`/`progHit`/`prog`); a cold open after a deploy is the cached shell ([backend](../backend.md) "Service
  worker"). The island is held till its first placing is in (`launchHeld`; let go after a 400 ms stall); a file
  unanswered for 5 s is given up (fetchBytes.ts).
- **Sound**: the hour's music is fetched ahead only once the island's models are in (swLate.ts `afterLaunch`, 8 s
  at most), never beside them.
- **ごはん**: products.json and kalori.json load only for a search or a logged food from them (`db.wantMore`); a picture
  holds its canvas, not the sheet (food/cells.ts). `components/food/prime.ts` fetches the day's pictures' sheets at idle;
  the index loads ~600 ms after open only when something shown is unknown (`OPEN_MS`). The scanner: ~400 KB on first
  press, never precached, a read every 180 ms, the camera off on exit and after 60 s idle.
- **Precache and idle prefetch** (12-10, DECISIONS L4): the core precached; the rarely opened kept on first use and
  carried by each install (vite.config.ts feature-names: English, wedding, scanner, お金, museum, editor, MapLibre,
  and since 12-10 すごろく's code, 保存した場所, the calendar): 566 → 544 files, 3.57 → 3.42 MB. After a launch's quiet
  moment only the menu's own two and this phone's 3 most opened of the last 14 days are made ready
  (ui-state/featureUse.ts, island/sheetChunks.ts: a feature's chunk; ごはん's kalori/products data; the shop's page
  and engine), none with Save-Data on: a feature never opened is never fetched. Desktop Chromium, 保存した場所's
  first open on a warm launch: 62 ms all precached; 68 used (made ready), 133 never used (its first fetch). Warm
  desktop WebKit `shown` 370 before, 394 after (medians of 5, within run-to-run noise), `swOwn` ~1 ms either way: the
  entry count's cost shows on the phones' perf.boot `swOwn`, to compare there.
- **The record's first call**: the relay is another origin, so the page preconnects to it as the entry's modules run
  (sync/cacheEarly.ts `preconnect`; not under automation): the opening's snapshot (~1 s in) finds its lookup and TLS
  done. The phones' `api.*` phases say where a slow call went (report "/api phases"): a slow one after long away is the
  phone's network waking (its socket and shell check slow alike), not the record (p50 ~165, p95 ~370 ms), a preflight
  (text/plain), a retry or the parse.
- **A deploy's new worker**: never waited on by a launch: the shell from the running worker's cache at once (`swAns` ≈
  `swOwn`), its install held till the launch is over (`launchDone`), its claim after `shown`, its reload at a safe
  moment. Compare a deploy's first launches (`shell` new) with and without one (report), like with like: relaunches
  within FRESH_MS (`skip`) run warm; a p95 of 20 launches is the slowest.
- **お金 (/money) on the phone**: the toasts' and error page's figures (`ui/islandKit.svelte.ts`: the shell binds them,
  a bare page loads them with its first figure), the log (`sync/logLite.ts` holds early calls till `sync/log.ts`
  loads) and the island's copy (`i18n/island.ts`) stay off every bare page. A static skeleton (CLS 0) paints first.
  No content-visibility on day sections: it broke WebKit taps (scrollIntoView into skipped content).
- **The model**: `npm run bench`, year 3 compacted ≤ 15 ms.
- **The island's length**: a band (8 tile rows) is 4 draws and a ~2 MB bake target, ≤ 12 baked (terrain.ts
  `BAND_BUDGET`); draws per frame don't grow with length.
- **Frames**: ≤ 30 fps ([design](../design.md#frame-rate)), 12 at rest (`calm`), critters calm after 15 s
  (`CRIT_CALM_MS`), a float bobs at the rest rate but for a bite (`floatWants`), a villager's mark (♪ ♥ zzz) too. Nothing runs per frame in the log,
  sync, clouds or sheets. `perf.rest`'s `why1`-`why3`, `fx1`, `nd1` name what kept the island awake.
- **Idle wake-ups** (Playwright WebKit iPhone 15, 12 s untouched after 20 s): the critters' flee check runs only while
  my villager moves; the game clock (camera.svelte.ts `SIM_MS` 90) is put off by each frame's step; perf.rest samples
  in the island's frames (5 s timer with none); a snackbar's placement every 150 ms its first second, then 500 ms. A
  bug's spawn (`ms` 0), a move with no start to judge and a walker other than mine slow on screen (under `SLOW_PX`)
  are the ambience, not the full rate (pace.ts moveFast, `walkFast`). The KTX2 worker stays till the page hides (or
  5 min idle): one wasm fetch a page. The fields' record (fieldsCache.ts) is kept packed, bit for bit. A room left
  clears the resource timings (swLate.ts `roomLeft`, after the launch's 31 s).
- **The museum**: ~100–230 draw calls a room; every texture and program warmed up, so a room change compiles nothing;
  0 fps at rest.

## Measuring
- **Launch A/B on the desktop**: `[WARM=1] npm run perf:start -- <port> [runs] [webkit|chromium]` against `node
  scripts/serve-build.ts <port>` (`THROTTLE=4` for Chromium). Phone-like: `npm run ios:check -- --boots 8 --url
  'http://127.0.0.1:<port>/?demo&checks=0'`.
- **The phones**: `npm run logs -- report` in `relay/` (`perf.boot`'s `pre`, `swNet`, `swRoom`, `lateA`/`lateF`,
  `swi`, `chunkEnd`; `perf.sheet`; `app.show`).
- **Sheets**: perf-sheets.ts at the `probes` git tag. **The relay**: `npm run latency` (~20 ms from Tokyo), `npm run
  smoke`. The record's size: [backend](../backend.md#the-record) "Snapshot size".
- **Traps**: headless Chromium compiles shaders in software (`--use-angle=metal --enable-gpu --ignore-gpu-blocklist`);
  test mode's shader checks add ~350 ms (measure with `&checks=0`); the island as seen is `perf.boot`'s `shown`.

## Rooms by size
120 pieces vs 60 (`ios:indoor --room 120 --size 16 --varied`): draw calls 124 → 235, `drawMs` 0.72 → 1.45, entry 676 →
1,033 ms. Moving switched pieces capped (`ACTIVE_MAX` 4); a room with a fan on draws 12 fps.

## Uses
A use's loop stays at 12 fps (`e2e/room-use-perf.spec.ts`: 60 pieces, 3 uses, CPU p95 2 ms).

## Backlog (open)
| # | Change | Why | Where |
|---|---|---|---|
| L1 | The phones' late wave (shown − loaded ~800 ms p50) | biggest open win | service worker, world3d/things.ts |
| C3 | One packed startup file (default layout's models) | one request, not ~70 | scripts/world3d-models.ts |
| W2 | Pack the tent's tray icons | faster cold worker | scripts/room-packs.ts |
| R3 | Keep the GL renderer across island ⇄ room | ~150 ms return frame | world3d/engine.ts |
| R5 | Instance repeats in a full room | fewer calls | tent/engine.ts |
| B2 | `createImageBitmap` for the remaining WebP textures | ~50 ms main thread | world3d/things.ts |
| B3a | Back pass flip as a uniform | −7 programs | world3d/sides.ts |
| B5 | `content-visibility: auto` on long sheet bodies | layout and paint | food, travel, hiking |
| A1 | Check a sheet's first sound tap in `perf.sheet` | maybe a faster first tap | sound/engine.ts |
| G1 | Reuse mirror's and roundedIn's scratch arrays | garbage while dragging | world3d |

Not pursued: a launch snapshot; View Transitions; merging the small launch chunks; a processed-model IndexedDB cache.
