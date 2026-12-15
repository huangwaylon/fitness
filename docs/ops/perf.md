# Performance: budgets, measuring, backlog

The target is iPhone 15 and 16 Safari, judged on the iOS Simulator and the phones' own `perf.boot`, `perf.sheet`,
`perf.rest`, `perf.scan` ([observability](observability.md)), never on CI's software GL.

## Budgets
- **Bytes**: enforced by the build ([testing.md "Load budget"](testing.md#load-budget)).
- **Startup**: the asleep guest's villager loads after `shown` (`guestLate`); fields and ground bands from IndexedDB
  (`fieldsCache.ts`); the last launch's GPU programs link right after the first frame (`progCache.ts`;
  `progPre`/`progHit`/`prog`); a cold open after a deploy is the cached shell ([backend](../backend.md) "Service
  worker"). The island is held till its first placing is in (`launchHeld`; let go after a 400 ms stall); a file
  unanswered for 5 s is given up (fetchBytes.ts).
- **Sound**: the hour's music is fetched ahead only once the island's models are in (swLate.ts `afterLaunch`, ≤ 8 s).
- **ごはん**: products.json and kalori.json load only for a search or a logged food from them (`db.wantMore`); a picture
  holds its canvas, not the sheet (food/cells.ts); `components/food/prime.ts` fetches the day's pictures' sheets at
  idle; the index loads ~600 ms after open only when something shown is unknown (`OPEN_MS`). The scanner: ~400 KB on
  first press, never precached, a read every 180 ms, the camera off on exit and after 60 s idle.
- **Precache and idle prefetch**: the core is precached. Rarely opened features are kept on first use and carried by
  each install (vite.config.ts feature-names: English, wedding, scanner, お金, museum, editor, MapLibre, すごろく's code,
  保存した場所, the calendar). After a launch's quiet moment only the menu's own two and this phone's 3 most opened of
  the last 14 days are made ready (ui-state/featureUse.ts, island/sheetChunks.ts), none with Save-Data on. A feature
  never opened is never fetched; its first open costs ~130 ms against ~65 made ready. The entry count's cost shows in
  perf.boot `swOwn`.
- **The record's first call**: the relay is another origin, so the page preconnects as the entry's modules run
  (sync/cacheEarly.ts `preconnect`; not under automation); the snapshot (~1 s in) finds DNS and TLS done. The `api.*`
  phases (report "/api phases") show where a slow call went. After long away it is the phone's network waking, not the
  record (p50 ~165, p95 ~370 ms), a preflight (text/plain), a retry or the parse.
- **A deploy's new worker** is never waited on by a launch. The shell comes from the running worker's cache at once
  (`swAns` ≈ `swOwn`); the new one's install waits till the launch is over (`launchDone`), its claim till `shown`, its
  reload till a safe moment. Compare like with like: relaunches within FRESH_MS (`skip`) run warm; a p95 of 20
  launches is the slowest.
- **お金 (/money) on the phone**: the toasts' and error page's figures (`ui/islandKit.svelte.ts`), the log
  (`sync/logLite.ts` holds early calls till `sync/log.ts` loads) and the island's copy (`i18n/island.ts`) stay off every
  bare page. A static skeleton (CLS 0) paints first. No
  content-visibility on day sections (it broke WebKit taps: scrollIntoView into skipped content).
- **The model**: `npm run bench`, year 3 compacted ≤ 15 ms (`BENCH_YEARS=5`: 3.6 ms with food, 12-11).
- **The island's length**: a band (8 tile rows) is 4 draws and a ~2 MB bake target, ≤ 12 baked (terrain.ts
  `BAND_BUDGET`); draws per frame don't grow with length.
- **Frames**: ≤ 30 fps ([design](../design.md#frame-rate)), a steady 30 at rest too while anything moves, none when
  nothing does (12-15: the 12 fps tier, `CRIT_CALM_MS` and the slow walkers' and small moments' ambience gone; the
  Simulator's rest frame 3–6 ms CPU p50, 11–12 p95, ~240 calls). Nothing runs per frame in the log, sync, clouds or
  sheets. `perf.rest` (s, fps, calls, tris, dpr, `why1`-`why3`: the ambience's reasons too) names what keeps it drawing.
- **Idle wake-ups** (measured in Playwright WebKit as an iPhone 15, 12 s untouched after 20 s):
  - the critters' flee check runs only while my villager moves; each frame's step puts off the game clock
    (camera.svelte.ts `SIM_MS` 90); perf.rest samples in the island's frames (a 5 s timer with none);
  - a snackbar's placement runs every 150 ms its first second, then 500 ms;
  - a bug's spawn and a move with no start to judge step at the ambience rate (pace.ts moveFast);
  - the KTX2 worker stays till the page hides (or 5 min idle): one wasm fetch a page;
  - a room left clears the resource timings (swLate.ts `roomLeft`, after the launch's 31 s).
- **The museum**: ~100–230 draw calls a room; every texture and program warmed up (a room change compiles nothing);
  0 fps at rest.

## Measuring
- **Launch A/B on the desktop**: `[WARM=1] npm run perf:start -- <port> [runs] [webkit|chromium]` against `node
  scripts/serve-build.ts <port>` (`THROTTLE=4` for Chromium); phone-like: `npm run ios:check -- --boots 8 --url
  'http://127.0.0.1:<port>/?demo&checks=0'`.
- **The phones**: `npm run logs -- report` in `relay/` (`perf.boot`'s `pre`, `swNet`, `swRoom`, `lateA`/`lateF`,
  `swi`, `chunkEnd`; `perf.sheet`; `app.show`).
- **Sheets**: perf-sheets.ts at the `probes` git tag. **The relay**: `npm run latency` (~20 ms from Tokyo), `npm run
  smoke`. The record's size: [backend](../backend.md#the-record) "Snapshot size".
- Launch at scale (on demand, never asserts): `LAUNCH_SCALE=1 SCALE=3 ZZ_OUT=/tmp/x.jsonl npx playwright test zz-scale-probe --project webkit --workers 1`: a first launch and good/LTE/lie-fi relaunches on a record SCALE× the live one (scripts/scale-rows.ts), a JSON line each; its proxy is HTTP/1.1, so LTE first launches read slow.
- **Traps**: headless Chromium compiles shaders in software (`--use-angle=metal --enable-gpu --ignore-gpu-blocklist`);
  test mode's shader checks add ~350 ms (measure with `&checks=0`); the island as seen is `perf.boot`'s `shown`.

## Scale and networks (12-12)
A paired phone's launches (WebKit as an iPhone 15; the e2e's record behind its proxy, its first snapshot page given a
record in the live one's mix (~9k rows: mostly decor and health metrics, then finds, meals and money entries, the
island's own layout of 11-03; 1× ~0.9 MB, 3× ~2.6 MB), median of 5:
- **Warm** (the cache, the worker): `shown` 402 → 441 ms at 3×, the data in 107 → 125, the ground's fields from the
  cache: sublinear. On flaky LTE (300 ms a round trip, one request in ten held 5 s more) and on lie-fi (the relay
  connected, never answering) no slower (414, 419 ms at 3×), and no relay request ends before `shown`: nothing before
  it waits on the relay.
- **First** (nothing cached): `shown` 914 → 948 ms; its longest frame ~100 ms at either size: the island's own layout
  comes with the snapshot, after the fields' prime began on the default one, so its fields are built on the main thread
  (`fields: main`, ~160 ms), once per install: kept.
- **First on flaky LTE**: each file held past ANSWER_MS is given up (fetchBytes; 15–33 textures a launch, `txFail`),
  drawn from its WebP and asked for again at its next use; the island shows, nothing hangs, `held` never fires.

## Rooms by size
120 pieces against 60 (`ios:indoor --room 120 --size 16 --varied`) about double the draw calls (235) and `drawMs`
(1.45); entry ~1 s. Moving switched pieces capped (`ACTIVE_MAX` 4); a room with a fan on draws 12 fps. **Uses:** a use's loop
stays at 12 fps (`e2e/room-use-perf.spec.ts`: 60 pieces, 3 uses, CPU p95 2 ms).

## The island's first person (12-15)
`world3d/islandEyes.ts` (its own chunk, 1.0 KB gzipped, loaded on the first switch; `?fpv=1`). **P0** (iOS Simulator,
a 5 s walk at 120 u/s, the engine's gap and cpu; 3 spots × the log's radius 1300 / 6000 / flat × fog 900 / 1300): all
36 at 30 fps (gap p95 34 ms, none > 50, cpu ≤ 2/6 ms), 181–189 MB. Flat, fog 1300: plaza 109 calls / 170k tris, shop
69 / 149k, shore 41 / 79k; third person scrolling 234–240 / ~288k: the eyes draw less (narrow lens, fog). The radius
changes nothing measurable: flat, chosen for its look (the log bends only along the island), eased in 1/R; the far sea
is the island's own (4200 u wide, 1800 u past either end). **P1**, median of 5: first-load JS 361.8 KB either way;
`perf:start` WebKit cold `shown` 631 vs 633 ms (main), warm 385 vs 401; at rest 12.0 frames/s in third person (main
and this) and at the eyes; a switch in or out a ~0.51 s glide, its longest frame 23–30 ms (WebKit) / 18–20 (Simulator),
none > 50; the first switch's chunk 1–7 ms. **P4, the stick** (`island/stick.ts`, its own chunk, 2.4 KB gzipped,
loaded only at the eyes): input to motion within a frame of 30 (the push's next rAF or the one after moves my villager:
Chromium 1 rAF, 2–31 ms, one 49 under load; WebKit 17–34); the iOS Simulator, real touches, 5 runs of a 5 s run: the
engine's gap p50 33 / p95 34–35 ms, rAF p95 17, none > 50, cpu ≤ 4 ms, no long task. The live room: ~98 walk messages a
minute while walking with the partner here (one each 600 ms, at most 150 with turns; the relay's bucket 20 a second),
only the stop when away; the TEST relay, a minute at that rate: 0 store rows written (walks are kept in memory), log
rows as idle.

## Backlog (open)
None open.

Done: P1, before the island's mount (888252ca3: the fields from the cache or a worker, never the main thread). Phones,
p50 (ms), 12-08..11 (n 122) → builds with it (n 22, 12-12..14): `fields: main` 116/116 → 0/22 (cache 21, worker 1),
fieldsMs 375 → 97, mount 705 → 579, shown 1,169 → 1,066; chunkEnd 592 → 560 is what's left before the mount, the
entry's own chunks (merging them is not pursued, below), so no next lever (p95s: too few launches yet). L1, the late wave (phones 12-08..11: shown − loaded p50 83 / p95 195 ms, the last model 6 ms after `loaded`). G1: mirror() keeps its sets frame to frame (e305d2436), roundedIn allocates nothing.

Not pursued: a launch snapshot; View Transitions; merging the small launch chunks; a processed-model IndexedDB cache.
Not pursued, by the phones' perf.boot/perf.back (12-08..11, 122 launches, 13 returns): R3, one GL renderer across island
⇄ room (a return's `shown` p50 209 / p95 391 ms, ~4 a day; the context's lifetime across three engines and WebKit's
lost-context quirks for ~150 ms of it); B2, `createImageBitmap` for WebP textures (`txWebp` 0 on every launch: the
KTX2 path carries them); B3a, the back pass's flip as a uniform (three keys a program by its side, so it takes a
renderer patch, for 7 programs the launch links ahead: progCache's `prog` p50 0 / p95 173 ms). R5, instancing a full room's
repeats (the Simulator, 120 pieces each its own, 12-12: 230 calls, ~2 ms of GPU, a walk's frame p95 6 ms: far inside 33);
A1, timing a sheet's first sound tap (sounds are off by default and the one AudioContext is made at the first tap after
one is turned on, a page's, not a sheet's: it would take a new log field). C3 and W2, packing the launch's models and
the tent's tray icons for a cold worker: every /room/ file is in IndexedDB since 11-23 (service-worker/blobCache.ts), no
Cache API entry to count (the phones' `ents` p50 1,111), and a launch's ~70 models are one transaction; a pack would be
fetched whole again for any one model's change (Pages ignores Range). B5, `content-visibility: auto` on long sheet
bodies: perf.sheet's `content` p95 (12-09..11) is travel 22, hiking 41 ms, and ごはん's 240 is its data and pictures
arriving, not layout (its opening at 4× CPU in Chromium: no long frame but one 62 ms of script, no style or layout);
and it broke WebKit's taps before (see お金 above).
