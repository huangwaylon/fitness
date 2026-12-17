# Performance: budgets, measuring, what's settled

The target is iPhone 15 and 16 Safari, judged on the iOS Simulator and the phones' own `perf.boot`, `perf.sheet`,
`perf.rest`, `perf.scan` ([observability](observability.md)), never on CI's software GL.

## Budgets
- **Bytes**: enforced by the build ([testing.md "Load budget"](testing.md#load-budget)).
- **Startup**: the asleep guest's villager loads after `shown` (`guestLate`); fields and ground bands come from
  IndexedDB or a worker, never the main thread (`fieldsCache.ts`; only a first install's own layout builds on the main
  thread, once; phones' `fieldsMs` p50 ~97 ms); the last launch's GPU programs link right after the first frame
  (`progCache.ts`; `progPre`/`progHit`/`prog`); a cold open after a deploy is the cached shell ([backend](../backend.md) "Service
  worker"). The island is held till its first placing is in (`launchHeld`; let go after a 400 ms stall); a file
  unanswered for 5 s is given up (fetchBytes.ts `ANSWER_MS`), drawn from its WebP and asked for again at its next use.
- **The warm-up** (warmup.ts): program primes, textures and the held meshes' geometry go up a step at a time, the
  geometry in the engine's frames only (a draw between frames, even scissored to nothing, had the compositor show a
  cleared canvas) and never waited for. A step's count adapts (`nextBudget`, 8..512 from 24): halved after a frame
  past 50 ms, half again as many after one under 40, kept between; never grown while the models come in (`loaded`
  would move). Simulator warm launches: the longest frame ~72 ms (~96 with a fixed step and the geometry at the
  reveal), `shown` unchanged.
- **Sound**: the hour's music is fetched ahead only once the island's models are in (swLate.ts `afterLaunch`, ≤ 8 s).
- **ごはん**: products.json and kalori.json load only for a search or a logged food from them (`db.wantMore`); a picture
  holds its canvas, not the sheet (food/cells.ts); `components/food/prime.ts` fetches the day's pictures' sheets at
  idle; the index loads ~600 ms after open only when something shown is unknown (`OPEN_MS`). The scanner: ~400 KB on
  first press, never precached, a read every 180 ms, the camera off on exit and after 60 s idle.
- **Precache and idle prefetch**: the core is precached; rare features (vite.config.ts feature-names) are kept on
  first use. After a launch's quiet moment only the menu's own two and this phone's 3 most opened of the last 14 days
  are made ready (ui-state/featureUse.ts, island/sheetChunks.ts), none with Save-Data on; a feature never opened is
  never fetched (first open ~130 ms, ~65 made ready). The entry count's cost shows in perf.boot `swOwn`.
- **The record's first call**: the page preconnects to the relay as the entry's modules run (sync/cacheEarly.ts
  `preconnect`; not under automation), so the snapshot (~1 s in) finds DNS and TLS done. A slow call after long away
  is the phone's network waking (report "/api phases"), not the record (p50 ~165, p95 ~370 ms).
- **A deploy's new worker** is never waited on by a launch: the shell comes from the running worker's cache at once
  (`swAns` ≈ `swOwn`); the new one's install waits till the launch is over (`launchDone`), its claim till `shown`, its
  reload till a safe moment.
- **お金 (/money)**: the toasts' and error page's figures (`ui/islandKit.svelte.ts`), the log (`sync/logLite.ts` holds
  early calls till `sync/log.ts` loads) and the island's copy (`i18n/island.ts`) stay off every bare page. A static
  skeleton (CLS 0) paints first. No content-visibility on day sections (it broke WebKit taps: scrollIntoView into
  skipped content).
- **The model**: `npm run bench`, year 3 compacted ≤ 15 ms (`BENCH_YEARS=5`: ~3.6 ms with food).
- **The island's length**: a band (8 tile rows) is 4 draws and a ~2 MB bake target, ≤ 12 baked (terrain.ts
  `BAND_BUDGET`); draws per frame don't grow with length.
- **Frames**: ≤ 30 fps ([design](../design.md#frame-rate)): a steady 30 while anything moves, none when nothing does,
  the page is hidden or a sheet covers the island. Only what's on screen counts (pace.ts `seen`: an emitter or critter
  off screen asks for no frames; a spawn or a wingbeat walks no scene). Simulator rest frame: 3–6 ms CPU p50, 11–12
  p95, ~240 calls. Nothing runs per frame in the log, sync, clouds or sheets. `perf.rest` (s, fps, calls, tris, dpr,
  `why1`-`why3`, the ambience's reasons too) names what keeps it drawing.
- **Idle wake-ups** (12 s untouched, WebKit as an iPhone 15): the critters' flee check only while my villager moves;
  each frame's step puts off the game clock (camera.svelte.ts `SIM_MS` 90); perf.rest samples in the island's frames
  (a 5 s timer with none); a snackbar's placement every 150 ms its first second, then 500 ms; a bug's spawn and a
  move with no start to judge at the ambience rate (pace.ts moveFast); the KTX2 worker kept till the page hides or
  5 min idle (one wasm fetch a page); a room left clears the resource timings (swLate.ts `roomLeft`).
- **The museum**: ~100–230 draw calls a room; every texture and program warmed up (a room change compiles nothing);
  0 fps at rest.

## Measuring
- **Launch A/B on the desktop**: `[WARM=1] npm run perf:start -- <port> [runs] [webkit|chromium]` against `node
  scripts/serve-build.ts <port>` (`THROTTLE=4` for Chromium); phone-like: `npm run ios:check -- --boots 8 --url
  'http://127.0.0.1:<port>/?demo&checks=0'`. Interleave the two builds' runs and compare medians of runs.
- **The phones**: `npm run logs -- report` in `relay/` (`perf.boot`'s `pre`, `swNet`, `swRoom`, `lateA`/`lateF`,
  `swi`, `chunkEnd`, `idb` the record cache's early read; `perf.sheet`; `app.show`). Compare like with like:
  relaunches whose build check was fresh (`shell` `skip`) run warm; a p95 of 20 launches is the slowest. The `idb`
  read's size isn't its cost (9k rows add ~5 ms over 3 to `data` on a Mac's WebKit): no cache format change pays.
- **Sheets**: `perf.sheet` in the phones' report (above). **The relay**: `npm run latency` (~20 ms from Tokyo), `npm run
  smoke`. The record's size: [backend](../backend.md#the-record) "Snapshot size".
- **Launch at scale** (on demand, never asserts): `LAUNCH_SCALE=1 SCALE=3 ZZ_OUT=/tmp/x.jsonl npx playwright test
  zz-scale-probe --project webkit --workers 1`: a first launch and good/LTE/lie-fi relaunches on a record SCALE× the
  live one (scripts/scale-rows.ts; ~9k rows 1× ~0.9 MB), a JSON line each; its proxy is HTTP/1.1, so LTE first
  launches read slow. Results (medians of 5): warm `shown` 402 → 441 ms at 3× (data 107 → 125), no slower on flaky
  LTE or lie-fi (nothing before `shown` waits on the relay); first launch 914 → 948 ms, its longest frame ~100 ms (the
  install's own layout's fields on the main thread, once); first on flaky LTE gives up 15–33 textures (`txFail`),
  shows, never hangs.
- **Traps**: headless Chromium compiles shaders in software (`--use-angle=metal --enable-gpu --ignore-gpu-blocklist`);
  test mode's shader checks add ~350 ms (measure with `&checks=0`); the island as seen is `perf.boot`'s `shown`.

## Rooms by size
120 pieces against 60 (`ios:indoor --room 120 --size 16 --varied`) about double the draw calls (235) and `drawMs`
(1.45); entry ~1 s. Moving switched pieces are capped (`ACTIVE_MAX` 4); a room with a fan on draws 30 fps like the
island at rest (10 s untouched: frames 33 ms apart, p50 1–2 / p95 2–3 ms). **Uses:** a use's loop too
(`e2e/room-use-perf.spec.ts`: 60 pieces, 3 uses, 30–31 fps, a frame p95 8 ms).

## Not pursued
Measured and declined; re-propose only with new numbers:
- A launch snapshot; View Transitions; merging the small launch chunks (`chunkEnd` is what's left before the mount);
  a processed-model IndexedDB cache.
- One GL renderer across island ⇄ room: a return's `shown` p50 209 / p95 391 ms, ~4 a day, against the context's
  lifetime across three engines and WebKit's lost-context quirks.
- `createImageBitmap` for WebP textures: `txWebp` is 0 on every launch (KTX2 carries them).
- The back pass's flip as a uniform: three keys a program by its side, so it needs a renderer patch for 7 programs
  the launch links ahead (`prog` p50 0 / p95 173 ms).
- Instancing a full room's repeats: 120 distinct pieces are 230 calls, ~2 ms of GPU, a walk's frame p95 6 ms.
- Timing a sheet's first sound tap: sounds are off by default and the one AudioContext is the page's, not a sheet's.
- Packing the launch's models or the tent's tray icons: every /room/ file is in IndexedDB
  (service-worker/blobCache.ts), a launch's ~70 models are one transaction, and Pages ignores Range, so a pack is
  fetched whole again for any one model's change.
- `content-visibility: auto` on long sheet bodies: perf.sheet's `content` p95 is travel 22, hiking 41 ms; ごはん's 240
  is its data and pictures arriving, not layout; and it broke WebKit's taps (see お金 above).
