# Testing: the tiers, CI and stable e2e specs

What gates a deploy and how to write specs that stay green. The relay's checks: [runbook §8](runbook.md#8-deploy-the-live-relay).

## Why the tiers
CI's runners have no GPU: the gate runs the game undrawn (logic mode); drawing is judged on the iOS Simulator and the
phones. **Unit** (vitest, `src/**/*.test.ts`): every rule and simulation, with a seed and a date. **Logic-mode e2e**
(Playwright, the real app, gameplay and 3D tap areas live, nothing drawn): the wiring; the gate runs a selection, the
full tier all after each deploy. **Drawn smoke** (`@render`, `@smoke`): advisory. The World steps itself every 90 ms
when no frame drew (`simTick`; at rest the 12 fps frames step it).

- **The test API.** Specs act and query by id through hooks (`__world3d`, `__world`, `__villagers3`, `__tent`,
  `__fish`; wrapped by e2e/island.ts), never pixels: `__world3d.pick(cx, cy)`, `box(kind, id)`, the rest in
  island/probe.ts. A new interaction comes with its hook; `elementFromPoint` or a fixed coordinate means one is missing.
- **Two phones** are two tabs synced by `sync/live-local.ts` (a BroadcastChannel as the room). The real relay:
  `RELAY_E2E=1`, `e2e/sync-harness.spec.ts`.
- The gate is lean (~3 min to live), fixed forward: a red gate or full tier is the next push's first job; fix flakes at
  their cause, never loosen an assertion.

## CI (`.github/workflows/pages.yml`)
*Deploy UI* runs on a push touching `app/**` (docs: `docs.yml`; relay: `relay.yml`, runbook §8). Jobs wait by `needs`.

- `plan` (`scripts/e2e-changed.ts`, `e2e-flakes.ts`, `e2e-shards.ts`); `checks` (`check`, `knip`, quarantine owners,
  docs-check, vitest); `e2e-gate` ×12 (every Chromium logic test, no `@render|@quarantine`, on `scripts/serve-build.ts`,
  split by `e2e/timings.json`; shard 1's build is the `site` artifact); `e2e-webkit` (the WebKit lane, below). ~7 min;
  15 of the account's 20 runners (a pull request's shards 4 at a time).
- `deploy` (`scripts/deploy-gate.ts`): `site` to Pages, then the live URL must serve it with its CSP within 6 min, else
  **Deploy not served**. Before it: `deploy-order.ts` (never older over newer), `deploy-keep.ts` (older hashed files, 3 days, ≤ 3,000),
  `relay-first.ts` (≤ 15 min for the relay). `contract/compat.test.ts` pins `LIVE_V`, `LIVE_VS`, `ROOM_PROTOCOL` per `COMPAT`.

After a deploy, *e2e logic full* (`e2e-logic-full.yml`): `e2e-render` (advisory),
`coverage` (`contract/`, `sync/`, `store/actions.ts`, `store/meals.ts` at 85 % or `scripts/coverage-floors.ts`),
`timings` (the gate's shard times; `npm run e2e:timings`), `e2e-pub` (the friends' viewer, `npm run e2e:pub`: WebKit, its
own build; the umeway site publishes from the deployed commit nightly). *e2e WebKit* (`e2e-webkit.yml`, 07:00 and 19:00 Tokyo dispatched by its-bot, the schedule the backstop; and on demand):
every logic test in Safari's WebKit on macOS runners (5 shards × 2 workers, 60 s a test, one Linux build), never gating;
red → the `Ops: webkit tier` issue; by hand `-f specs="e2e/x.spec.ts:12" -f repeat=10` hunts those alone (retries off, no
issue), `-f runner=linux` in Linux WebKit, the gate lane's, its quarantine run too. *e2e flake hunt* (nightly): WebKit as an iPhone 15, logic
tier ×3, no retries, failures to the `flake` issue (`scripts/flake-why.ts`).

- **The gate** is the whole Chromium logic tier (a selected gate let through what the full tier found
  after the deploy, 217 h red in 30 days). The specs the push **changed** run 3× unretried (`chromium-x3`; once each
  over `MAX_CHANGED` 8), and the cheapest of them up to ~150 s of Chromium time 2× unretried in Linux WebKit
  (`webkit-x2`, the quarantine-webkit list left out): the phones' engine.
- **Flakes**: CI `retries: 1`; passing on retry is flaky (`npm run e2e:flakes`). Flaky on 2+ commits in 48 h:
  auto-quarantined out of the gate (max 5) till its spec changes or 48 h pass without a flake. Locally no retry.
  A WebKit failure that passes in macOS WebKit (mbp3, the phones' engine) is Linux WebKit's own (no mic, slowness,
  fonts): an entry in `e2e/quarantine-webkit.txt` under a `# owner: …, why` line (`e2e-quarantine.ts` checks; only the
  gate's Linux lane leaves them out), never a retry or a longer timeout; else fix the app.
- **Tags**: `@render` drawn only; `@smoke` both; `@quarantine` out of the gate (annotation: owner, why; over 7 days, the
  nightly hunt's `Ops: quarantine` issue hands it back to its owner, `scripts/quarantine-age.ts`, and closes itself);
  `@logic` never draws; `@chromium` not on WebKit (say why). WebKit's contexts are ephemeral, where IndexedDB refuses a
  Blob: `blobCache.ts` (models, art, tiles, photos) keeps nothing there, so a spec reading it is `@chromium`
  (`e2e/swFiles.ts storeKeys` throws on WebKit); the saved map areas keep ArrayBuffers and run on both.
- **Logic mode** (`E2E_RENDER=none`, `ui-state/testMode.ts`): engines run, never draw; maps are stubs.
- `BASE_PATH=/x` for build and e2e alike; `csp.spec.ts` fails on any CSP violation; map tiles answered locally.

## CI cost
Queue time is the cost: batch pushes, measure locally. Heavy dispatch-only runs in 02:00–07:00 JST, never 03:00–03:45.

**The gate's speed (measured 12-10, settled: don't re-derive).** A shard job takes ~5–6.5 min: checkout and `npm ci`
~25 s, its own build 20–40 s, the tests 300–342 s. A build-once job doesn't help: the 12 builds run side by side, so a
shared one only moves ~60 s plus an upload and a download onto every shard's path (it would save ~6 runner-minutes).
The tests' time is spread over ~1,600 tests (median 5 s, p90 10.5 s; those over 10 s 28 % of it, literal sleeps ~3 %),
and 36 worker slots divide it: X s cut from tests is ~X/36 s of wall, so trimming the slow ones barely moves the gate.
An island boot (goto → `islandUp`) is ~0.9 s on mbp3, ~1.5 s at 4× CPU throttle, mostly the JS parse and compile of
~400 requests in each fresh context (the KTX2 textures cost nothing: 404ing them all changed nothing). The three
levers, each declined: more shards (the account's 20-runner ceiling), merging tests that boot the same island only
to read it (≤ ~40 s of wall for real test churn), fewer, bigger chunks at boot (a product trade: how updates fetch).
A ~6.5-min gate is fine. Fix a slow test at its cause when it's found (a hold past a give-up that no longer exists),
not for the gate's sake.

## Run it locally
```sh
cd app && npm run build                                # e2e tests the build
npx playwright install webkit                          # once per Playwright version
npm run e2e -- --project=webkit                        # own port per checkout (E2E_PORT=…)
npm run e2e -- e2e/x.spec.ts --project=webkit --repeat-each=10           # hunt a flake
E2E_RENDER=none npm run e2e -- --project=chromium      # the logic tier
```
`SYNC_PROBE=1 npm run e2e -- e2e/zz-sync-probe.spec.ts` prints `[probe-summary]`, never asserts. Local WebKit loses
WebGL after a test with sound: one worker per test.

## Before you push
1. `npm run verify` (`-- --quick`, `-- --build`): lockfile, `check`, `knip` (then `scripts/knip-prod.ts`: production
   mode over the money's folders, a test-only export red unless `@internal (exported for the tests)` or `@public (who)`),
   vitest, quarantine owners, docs-check (rename a heading and its citations together). `.githooks/pre-push` runs it planned by `scripts/verifyPlan.ts`
   (nothing for a verified tree; >50 MB of new blobs needs `BIG_PUSH=1`).
   A push changing `src/` or `e2e/` also runs its e2e (`scripts/verifyE2e.ts`): its changed and new specs, then the
   ones named after its files (`fishing3d.ts` → `fishing3d*.spec.ts`), cheapest first to ~3 min of test time, logic
   mode, Chromium and WebKit, no retry. Once per tree (the stamp); `SKIP_E2E=1` skips it. A push's heavy steps
   (`check`, `knip`, vitest, the build) and its e2e run on mbp3, one job (`mbp3-run --tb`: the unpushed commit over the
   cable, `--workers 4`; `MBP3_FALLBACK=away`: it waits for a slot, this Mac kept free); here only when mbp3 doesn't
   answer. Here always: the lockfile, relay's knip, quarantine owners, docs-check.
2. Specs, 3D, tent or sync touched: `npm run e2e:ci-like -- --changed` (each test 5×; one failure: fix or quarantine).
3. `npm run push`: rebase, push, again if main moved; refused while main's newest finished gate is red (it names the
   red jobs and the commits since the last green run: fix it first, or push the fix with `-- --red-ok`). Then `gh run watch -i 30 --exit-status` (the 3-s default spends
   the gh token every agent shares: ~3,000 calls an hour a watcher). No per-agent pace: push each green piece; past ~30
   commits on main in an hour (or the gh token under 500), `npm run push` says to batch (soft, never a refusal).

## Hermetic
Every e2e is sealed (e2e/fixtures.ts header; import Playwright from it). The clock pinned at `PINNED_DATE` (Wednesday
noon, clear; `?date=` wins; `ownClock`); ambient life off (`ambient: 'on'`, `?awake`); the tests' relay uses
`island.now()` / `rec.now()`. No network (`page.route`; unit: src/no-network.setup.ts), no `Math.random` (pin
`?seed=`…), a context per test, no service workers, silent audio. Island taps are frame-locked (`tapAt`); after a goto
wait with `islandUp`.

## Test mode
`?demo`: made-up rows (`store/demo/`), the hooks; only in the dev server or with `localStorage['e2e.testMode'] = '1'`.
Tests only, never a product feature.

## URL params
Read by `world/devHooks.ts`; dev or test mode only, except `?theme`, `?season`. `?date` (and `e2e.date`) moves the clock only
where test mode may switch on (`time/clock.ts`): on the live site a moved clock would stamp writes with another day.

| Param | Effect |
|---|---|
| `?demo` (`=harvest`, `&as=B\|G`, `&weeks=60`, `&health=none`) | [Test mode](#test-mode) variants |
| `?date=YYYY-MM-DDTHH:mm`, `?theme=`, `?season=`, `?seed=` | clock (Tokyo), time of day, season, seed |
| `?weather=`, `?wx=real\|game\|<fixture>` | weather; mode or `world/wxFixtures.ts` timeline |
| `?event=`, `?visitor=<id>\|none\|events`, `?arrive`, `?leave=`, `?stroll`, `?meet`, `?kk=` | events, visitors, K.K. |
| `?critter=`, `&coast=`, `&swim=`, `&dice=`, `?sea=`, `?flea`, `?shake=`, `?rock=`, `?bush=`, `?find=` | critters and finds |
| `?balloon`, `?fireworks`, `?shower`, `?stretch`, `?hybrid`, `?idle=none`, `?stars=none` | one-offs |
| `?hit`, `?fpv=1\|0`, `?render=none` | tap targets drawn; rooms' first person; logic mode |
| `?awake`, `?grace=`, `?wake=`, `?quietafter=` | presence ([Sleep](../design.md#sleep)) |
| `?relay=<wss>&key=` | test mode over a real relay |

Anywhere: `?panel=rewards`, `?dpr=`, `?aa=0|1`, `?shadows=0|1`, `?ambient=<fps>`, `?ktx2=0` (the Simulator's ASTC
quirk). Editor: [island-layout.md](../island-layout.md).

## Guardrails
`src/lib/e2e-lint.test.ts` caps per file (`e2e/budgets.json`): `waits`, `wallClock`, `longTests` (over 30 s),
`textSelectors`, `liveCounts`. Lower with `UPDATE_BUDGETS=1 npx vitest run src/lib/e2e-lint`. `liveCounts`: a count
matcher (`toHaveCount`, `toHaveLength`, `.length` / `.count()` `toBe`) whose number is a literal ≥ 2 on a hook of
shipped content (`CONTENT`: trails, the rooms' and editor's pieces, ずかん's grids and cast, English's clips), or a live
collection's size (an ALL_CAPS import from `src/`, a constant from a `src/` JSON, a local filtered from one), unless
`Math.min(`. A count the spec fixes itself on such a hook (its seeds in a filtered view, a UI cap): `// pinned: why`.

## Writing a stable spec
Run a new spec `--repeat-each=10` and its file `--workers=8`. Read and tap in one frame (`tapAt`) or pin the scene;
wait on state (`expect.poll`, `__world.idle()`, `__world3d.camStill()`, `data-*`), never time; step the clock
(`page.clock.install` before the goto, then `runFor`); find by role or test id, never `nth()`; WebKit is the browser
(whole-px scroll, `scrollBy`, no CDP); two phones: `bringToFront()` the acting tab, poll the other; tap a pill only at
rest (`e2e/hud.ts unfoldMenu`); fish via e2e/island.ts `toTheWater`, `castIn`, `reelOnBite`; route failing chunks just
before the tap (`e2e/stale.spec.ts`); phone width 390/393 px; screenshots only under `SHOTS=<dir>`.

Count what the spec seeds, never what ships: content grows on its own (english.spec held the gate red 66 runs on
11-16..18 as the library outgrew its counts). Pin a fixture (the spec's record, a `?demo` variant, a route mock) or
assert a relation: ≥ 1, the one it added is there, the list against its own chip's count, `Math.min(20, n)` for a page,
a grid that draws every one against the module's ids (`toEqual` on the sorted ids, not a count).

## Memory
`e2e/leaks.spec.ts` and `e2e/leaks-sheets.spec.ts` check after round trips and a forced GC that no WebGL context,
listener, timer or editor buffer remains (`e2e/memory.ts`; wait out the warm-up, `warmedUp`; judge 20+ trips). Hunt:
`npm run leak -- <flow> [cycles] --snap`; on the target, `--webkit` (the WebContent and GPU footprints: judge the cycles
after the first few, its collector runs when it will; tap by the probe's `press`, never a locator's action, which keeps
the element in WebKit too). End renderers with world3d/stage.ts `endRenderer`, maps with
components/map/gl.ts `removeMap`.

## Load budget
`npm run build` ends with `scripts/load-budget.ts`: first load ≤ 381 KB JS (366 a warning: the target) and 33 KB CSS
gzipped, with no three.js, MapLibre or feature sheet (the scene's taps, balloons, phrase picker and board load beside
the 3D island); precache ≤ 600 files and 4.63 MiB (the museum and editor carried once used); caps for the share page, `/gym`, `/money`
([finance](../finance.md#budgets)) and English. Gzipped by fflate (pure JS, pinned): the same bytes on every machine and
Node, ~3 % over Node's zlib (whose builds differ by ±0.5 %). Timing:
[perf.md](perf.md#measuring).

## Unused assets
`npm run unused` (read-only: safe/used/unsure); confirm with `npm run unused:probe -- <port> /tmp/seen.txt` against
`node scripts/serve-build.ts <port>`, then `npm run unused -- --seen=/tmp/seen.txt`.

## The iOS Simulator check (the real target, on the Mac)
`npm run ios:check` (island frames, けんこう, ごはん, errors and shots in `test-results/ios-sim/`) and `npm run ios:indoor`
(tent, houses, museum, shop). On demand. `--money`: お金's pages and forms by touch (a local build: never the live relay).
The software keyboard never comes up under WebDriver. For a keyboard shot: a same-origin page sets `e2e.testMode`,
`xcrun simctl openurl` opens it, ⇧⌘K turns Connect Hardware Keyboard off (the menu click does nothing), a click in the
Simulator's window taps, `xcrun simctl io <udid> screenshot` takes the keyboard too.
