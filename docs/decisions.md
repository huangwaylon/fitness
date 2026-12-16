# Decisions

The decisions in force, one line each with its why; the how lives in the linked doc and the code wins over both.
Changing one is a conscious decision: edit the line, don't let it drift.

## Data and backend
- <a id="the-record-on-the-relay"></a>**The record on the relay:** SQLite in the `IslandStore` DO
  ([backend](backend.md#the-record)). Why: fast, ~1 % of the Free plan.
- **Logging** in its own capped, allow-listed `IslandLog`, never a record value ([observability](ops/observability.md)).
  Why: a restore never rolls back logs; a runaway log never blocks writes.
- **Per-person keys** `KEY_A`, `KEY_B`, `KEY_C` (guest) in a `text/plain` body. Why: no accounts or preflight.
- **Append-only, computed on read:** raw rows with the server's `at`; ベル, locks, wallet computed by the app. Why: no
  scheduler, rules in one place.
- **Local-first sync:** paint from the snapshot, queue optimistic taps ([backend](backend.md#write-queue)). Why: a tap
  never waits for the network.
- **The record takes only what the app reads:** known types and persons only. Why: no code for unproduced rows.
- **予定調整カレンダー** ([calendar](calendar.md)): side tables, a member's marks one row patched per cell; friends pick
  only our names. Why: cheap rows, no lost edits, a delete takes its links.
- **Live room on Cloudflare:** a WebSocket relays small intents, never positions or the record
  ([backend](backend.md#live-relay)). Why: an outage loses liveness, not data; Free plan, hibernation, ~20 ms.
- <a id="relay-versions-side-by-side"></a>**Relay versions side by side:** every version in `LIVE_VS`; drop one once
  `npm run logs -- report` shows no phone on it. Why: phones update at different times.
- **The relay ships first:** a new type, pref or field before the app needing it; never `wrangler delete`; a bot's
  contract change ships its Worker first. Why: the phones run the old build meanwhile.
- **Push through the relay:** a record change tells open phones to fetch; the fetches on launch, show and `online` stay, no timer poll ([backend](backend.md#push)).
  Why: a partner's steps in a second.
- **Weather only on the relay,** never in the record.
- **Budget guards:** past 75 % of the day's DO rows read or 80 % written (account-wide) optional work is refused, never a
  phone's write ([observability](ops/observability.md#costs)). Why: a runaway scan can stop every object for hours.
- <a id="the-events-schema-is-frozen"></a>**The `events` schema is frozen:** no new non-partial index on `events`, no
  table rebuild; a new read gets a side table or a partial index (schema.test after `EVENTS_FROZEN_V`). Why: an index
  writes a row per existing event and taxes every new one against the 100k a day.
- **Shortcut health sync:** one built-in Shortcut per iPhone; latest wins; health rows never compacted or pruned
  ([shortcut](ops/shortcut-health-sync.md)). Why: no third-party app; Health is the truth.
- **No manual health input:** only meals and the HIIT / Core checks are typed. Why: no chores, one source.
- <a id="no-notifications"></a>**No notifications, three exceptions:** Web Push for 保養所 holds (its/README.md "Push")
  and opt-in やること reminders ([todo](todo.md)); a local notification in a hike ([hiking](hiking.md#in-hike-map)).
  Why: only those lapse.
- **To-do: one shared list, one op per item,** latest wins, anyone edits ([todo](todo.md)). Why: simplest offline-safe model.
- **Registered hikes:** `hike` and `hike_trk` (the track once, 60 KB cap) apart; the relay reads a YAMAP link and
  writes nothing. Why: a rename never resends a track.
- <a id="the-bots-state-in-the-nightly-backup"></a>**The bots' state in the nightly backup** beside the dump; a bot's
  failure never fails the record's ([runbook §6](ops/runbook.md#6-backups)). Why: one job and key to watch.
- **The gym bot** is its own Worker (`gym/`), default 12:00–13:00 on the next 4 weekdays (the gym allows 3 bookings).
  Why: no machine; never touches the relay.
- **The ITS booker:** `its-bot` Worker + an Actions runner with headed Chrome; never two runners; scans ≥ 15 s apart;
  auto-confirm off, only 11+ days out (its/README.md). Why: Turnstile needs Chrome; the site bans by rate.
- **No Mac recurring jobs:** Cloudflare crons, DO alarms, Actions only ([runbook §0](ops/runbook.md#0-scheduled-work)).

## Players and privacy
- **No privacy between us,** except the members' bodies and finances to the guest.
- **The shared money on the record:** `fin_*` events, members only at two layers, soft delete kept for good, an
  append-only `fin_log`, a nightly check ([finance](finance.md)). Why: one store, backed up; the guest never sees it,
  even via the cache.
- **The record is the money's only copy, never rebuilt;** bank data enters by the desk's import alone
  ([finance](finance.md#the-desks-import)). Why: a rebuild would revert the members' edits.
- **Per-person keys for お金 too:** a pairing code returns the member's own key; a lost device rotates it
  ([runbook §3](ops/runbook.md#3-rotate-a-key)). Why: one key model.
- **お金's phone page keeps the shared-expense app's design** (its copy, fonts, colours, 🐼 / 🐻, no island chrome, no
  settle button; [finance](finance.md#the-phone)). Why: the two already know that app.
- **お金's desk is English;** the phone's お金 has its own 言語 per device ([finance](finance.md#the-desktop)). Why:
  its user's language.
- <a id="the-guest"></a>**The guest:** the same app as a member, but never the members' からだ figures, enforced by the
  record ([backend](backend.md#the-guest)); its wallet earns nothing without Health data. Why: a UI-only rule would
  leak via the cache.
- **Goals are each person's own;** the record refuses another's.
- **Profile:** sex and birth date locked prefs on the record, never in this repo; Asian BMI cut-offs (23 / 25); one
  resting-energy figure (`bmrOn`).
- **Player avatars:** NH human players; いつもの is code, never a row ([players](players.md)). Why: no inventory to sync.
- **すがた: one dresser, saved on leaving,** with 元に戻す and a 4 s 取り消す. Why: one commit model.
- **The menu: one fixed grid for everyone** ([design](design.md#island)); ほか is 結婚式 · ボット · お金 (members), 設定 a
  regular tile. Why: a fixed place is learned once; ボット is used often.
- **No text selection** except fields and `.selectable`. Why: a long press is a game gesture.

## Health and meals
- <a id="health-trends"></a>**Health trends:** plain numbers; smoothing only in the pace card and the 体重 trend
  ([design](design.md#kenkou)). Why: anyone can check them.
- <a id="weight-pace-a-forecast-on-request"></a>**Weight pace: a forecast on request:** Theil–Sen over 28 days of
  weigh-ins, never a day's number or calorie verdict; members only, no ベル. Why: daily noise punishes.
- <a id="no-watch-days"></a>**No-watch days:** Move, Exercise, Stand all 0 or absent = no data; a day's Move counts for
  TDEE only with ≥ 60 min Stand. Why: the Shortcut sends 0 without samples.
- **筋肉量 and 骨格筋量 estimated** from fat-free mass, replaced by own InBody sheets (`contract/bodyEst.ts`), labelled
  「除脂肪体重から推定」. Why: Health has no impedance figures.
- <a id="goal-directions"></a>**Goal directions:** one registry (`contract/goals.ts` GOALS); Exercise / Stand goals are
  chart lines only, ベル keep 60 / 120. Why: a lower weight is never rewarded.
- <a id="low-kcal-goals-warn-allow"></a>**Low kcal goals: warn, allow** (under resting energy or 1,500 / 1,200 kcal).
  Why: supervised plans exist.
- **Meal log:** entries snapshot the food per 100 g, edited by their logger only, seen by all, no ベル. Why: history
  never rewrites itself.
- <a id="recalculation-future-automatic-past-by-hand"></a>**Recalculation: future automatic, past by hand:** a いつもの
  takes newer values (±30 % kcal / ±1 g salt); a logged entry only by a tap. Why: what was eaten stays.
- **Shared recipes and custom foods,** anyone edits, the creator deletes. Why: one kitchen book.
- **Portion steps** by halves. Why: how people estimate.
- <a id="fibre-no-alcohol"></a>**Fibre, no alcohol:** `fi` only when the source says; alcohol untracked. Why: unknown is
  never zero.
- <a id="kalori-as-a-lazy-dataset"></a>**Kalori as a lazy dataset:** chain menus per serving from a weekly
  self-merging release ([food-data](food-data.md#kalori)); pictures hotlinked, never copied. Why: one way in; no 70 MB
  git churn.

## Economy
- **Bells are play money:** small whole numbers, no yen, no transfers.
- **A stamp card:** a ベル per daily goal per Tokyo day ([design](design.md#goals)). Why: a child can add them.
- **Four automatic fruits;** a goal change applies from its day. Why: the past never re-prices.
- **Harvest** Sunday 19:30, **lock** Wednesday 04:00, spends never ([design](design.md#harvest-and-lock)).
- **A wallet each, two rewards** at halved prices; anyone erases a buy; a buy may name its day.
- **Weight never earns.** Why: rewards crash diets.
- <a id="the-shops-かいがら"></a>**The shop's かいがら:** per-person, never ベル; the relay's stored ledger is the truth,
  fixed only by `shop_adjust` rows ([backend](backend.md#the-wallet), [design](design.md#the-shop)). Why: one number,
  unmoved by code changes.
- **Pieces are the island's** (the user, 12-16; from `SHARED_FROM` 12-17): anyone's buy, find or gift is everyone's to
  place, one shop stock for all three, never a repeat where a new piece is left; かいがら and pockets stay per-person
  ([design](design.md#the-shop)). Why: the shop kept offering what the household had.

## App and hosting
- **PWA on Cloudflare Pages,** static SPA, strict CSP ([runbook §1](ops/runbook.md#1-deploy-the-ui)). Why: the key in
  localStorage needs an origin of our own.
- **Test mode, not a demo:** `?demo` only in dev and tests; Workers faked by route mocks
  ([testing](ops/testing.md#test-mode)). Why: e2e tests the shipped build.
- **Updates at safe moments, every green gate deployed at once** ([backend](backend.md#service-worker)). Why: never a
  reload in use, and fixes live in minutes.
- **The font:** Zen Maru Gothic 500/700 as our own subsets (`scripts/font-subsets.ts`). Why: six files, not 160.
- **Japanese first;** English per person, lazy.
- **Copy: spaced kana in the world, kanji in the sheets,** one spelling per term ([design](design.md#copy)).
- **Light chrome only;** the 3D world keeps day and night. **Always animated:** reduced motion only turns the sheets'
  and levels' moves into a crossfade ([design](design.md#navigation)), and お金's spinner and swipe.
- **No launch snapshot;** async shaders and fewer materials instead ([perf](ops/perf.md)).
- **The island is arranged only in /editor;** the game draws ≤ 30 fps; a steady 30 while anything moves, none when nothing does (user 12-15). Why: fewer controls; smooth at rest, a still or hidden island costs nothing.

## The island world
- <a id="the-island-in-3d-threejs-only"></a>**The island in 3D: three.js only,** taps by projected areas, no 2D
  fallback. Why: one depth order; Safari always has WebGL.
- **Free scrolling:** only the finger moves the camera (the board's focus aside).
- **Lights in depth:** time of day and wetness in the 3D lights, lamps with hysteresis. Why: lights never pop.
- **The layout is data on NH's tile grid** ([island layout](island-layout.md#the-layout-is-data)).
- **Decor is a last-writer-wins map:** removal, then latest `at`, then G > B > A. Why: any order converges.
- **Buildings are doors;** empty ground walks, the rest acts in place ([design](design.md#walking)).
- **Ambient life from the clock** ([backend](backend.md#ambient-life)); **a shared world:** seeded arrivals, intents
  kept for the day, first wins. Why: every phone agrees without messages.
- **One island, each villager its phone's;** a walk crosses as the walk.
- <a id="a-villager-stays-where-it-was-left"></a>**A villager stays where it was left;** absent elsewhere while in a
  building.
- <a id="sleep-by-presence"></a>**Sleep by presence:** awake while its app is open ([design](design.md#sleep)).
- **A phrase is presence:** kept nowhere.
- <a id="a-high-five-goes-over-the-relay-only"></a>**A high-five goes over the relay only,** held a day; no row.
- **The island's look is shared:** `pref seasonLook`, `pref weatherMode`, last setter wins.
- **Weather from Tokyo** (Open-Meteo, JMA; [backend](backend.md#the-real-weather)); event nights fine.
- **Player speed:** run 300, action walk 360 (`world/speed.ts`).
- **One visitor at a time** (K.K. aside); "guest" means only the third player ([design](design.md#visitors)).

## Rooms
- **Rooms are three.js,** NH furniture ([world3d-assets](world3d-assets.md#the-rooms-catalogue)).
- **A room is scoped `decor` ops** (≤ 120); a home's look is its owner's, its room anyone's (`scopeMayWrite`).
- **A size never drops a piece; a whole-room change is one `group`** ([design](design.md#the-tent)).
- **The museum draws one room at a time** ([design](design.md#the-museum)); **edit mode holds one thing;** surfaces per
  NH's flag; **first-person lens** 50°–130° per phone ([design](design.md#first-person)).

## Content, art and sound
- **Scenery is cosmetic and local;** only finds, tallies and the island day are written; nothing on the island pays ベル.
- **Shaking a tree:** a third tap within 1.2 s ([design](design.md#shaking-a-tree)).
- **Farming:** shared fields, anyone acts on any plot ([farming](farming.md)); `FARM.growMs` is the lever, never a
  price. No fruit trees: tree fruit is fitness.
- **Mushrooms are cosmetic:** no ずかん page; sold as goods.
- **NH's calendar:** one rule per event in `world/events.ts`; birthdays in `PEOPLE`, the wedding date from 結婚式.
- <a id="official-nh-art"></a>**Official NH art** in `app/static/`, never hot-linked; `<OfficialArt>` falls back.
  Personal use.
- **Sound off by default,** per device; music never precached ([design](design.md#sound)).
- **Microphone** only on a tap; the relay keeps no audio or text.
- <a id="compass"></a>**Compass** only on a tap in a trail map; never leaves the phone, never turns the map
  ([hiking](hiking.md#in-hike-map)).

## English and food data
- **English Study never judges:** no red, ×, score; nothing locked; casual register ([english](english.md)).
- **No audio or YouTube captions ship;** clips embed, our own transcripts ship.
- **すごろく:** no winner, never "incorrect", no push invitations; speaking off until the speech test passes on both
  phones ([speech-test](speech-test.md)).
- **Food descriptions:** two sources per fact, no health claims, no Wikipedia text ([food-data](food-data.md)).

## Trips and offline
- <a id="the-trip-map"></a>**The trip map:** MapLibre on OpenFreeMap; geolocation only on the locate button
  ([travel](travel.md)). Why: open maps, no keys.
- **Offline:** what a phone showed stays, bounded; areas saved by hand, 150 MB total.
- **Sharing:** expiring, revocable links; visits counted without IP/UA/cookies; private values redacted on the relay;
  anyone manages any link ([sharing](sharing.md)).
- **Hike mode navigates only;** position never leaves the phone. **Reference trails from OSM only;** registered hikes
  and YAMAP identity never in the repo ([hiking](hiking.md)).
- **Wedding board:** anyone edits; no share link, no ベル.
- **やること** reorders by 上へ / 下へ (no fight with scroll); reminders never on by default.
