# トレイル (hiking trails)

梅ちゃんのトレイル in the island: fourteen guide trails (eight in Washington, six in Japan; four from our YAMAP
activities and plans) on topo maps with an elevation chart, plus anyone's registered hikes. Opened from the menu's 登山
([design](design.md#island)). Hike mode navigates only; nothing is recorded ([decisions](decisions.md#trips-and-offline)).

## Entry
`components/hiking/open.svelte.ts`: `hikingSheet` (a `lazySheet` over the paused island), `openTrails()`,
`openTrail(slug)`. 旅行's hike days push the trail as a level inside 旅行 (`TrailLevel.svelte`: ‹ back to the day, ✕ the
sheet; the day's `hike.trail`, a `lib/hiking/slugs.ts` slug; the share page shows none); a hike's notification opens it in トレイル (`openHike`).

## Data
`lib/hiking/`: `trails.ts` (the fourteen, JA + EN; distance and gain from AllTrails, as a GPX's own elevations
over-count), `track.ts`, `load.ts`, `user.ts`, `list.ts`; GPX to track `contract/hikeTrack.ts`.
- **Access:** `access.ts`, each guide trail from Tokyo (modes, route, door minutes); `confirmed` once checked (Japan's
  six are, Washington's not yet).
- **Tracks:** `static/hiking/tracks/<slug>.json` from `npm run hiking:tracks` (`scripts/hiking-tracks.ts`, its header
  lists the modes): smoothed elevation, Douglas–Peucker at 5 m, `len` the raw length.
- **YAMAP activities** (2): vendored trimmed in `scripts/data/yamap/` (`yamapData.ts VENDORED`), never the identity
  (no id, link, members, photos, text; `yamapData.test` scans for banned keys); ids in gitignored `app/.env.local`.
  **Plans** (2): built from a hand-saved page (`--yamap-plan`), envelopes not vendored. Credit 「軌跡・記録：YAMAP」 /
  「コース・計画：YAMAP」, no link, no names.
- **Photos:** `app/scripts/data/hiking-photos/` (not deployed; the YAMAP four's from Wikimedia Commons, credited); the
  app ships thumbs and bands (`npm run hiking:thumbs`).
- **Private values:** each plan's link, party and planner as `{p:…}` keys in trip `hiking`'s `trip_note`
  ([travel](travel.md#private-values)); until set 🔒 and no YAMAP link.
- **Registered hikes** (anyone's): `hike` and `hike_trk` events (`contract/hike.ts`, `components/hiking/hikes.svelte.ts`,
  queued offline); `user.ts hikeTrail` makes a Trail (`u-<id>`; GSI in Japan, else USGS). Input: a YAMAP link read by
  the relay (`POST /hiking`, `relay/src/hikeRoute.ts`), a GPX parsed on the phone, or by hand. Never in the repo.

## Map
`components/hiking/TrailMap.svelte` + `map/engine.ts` on the maps' core. `map/style.ts`: USGS Topo (z9–16) or GSI
(z9–18) raster (both in CSP `connect-src`); 「地図を読み込み中…」 after 2 s without a tile; the track alone offline.

## Offline
Tracks are precached; photos and tiles kept once seen ([backend](backend.md#service-worker)). 「オフライン用に保存」
(`lib/offline/plan.ts planTrail`): z12–13 within 3 km, z14–16 within 1 km (1.6–8.8 MB). On a weak network the worker
serves a saved file after 3 s (`service-worker/netFallback.ts`).

## Reference trails
OSM paths and forks around the six Japan trails only (never YAMAP's layer; none for US or registered hikes), in
`static/hiking/net/<slug>.json`, ODbL, credit 「© OpenStreetMap contributors」. Refresh `npm run hiking:net [slug]`
(`scripts/hiking-net.ts`); rerun after a track rebuild (`net.test` fails on a stale file). Built by
`lib/hiking/netBuild.ts` (forks = 3+ path ends within 25 m); schema `lib/hiking/net.ts` (`trk` = the track's hash).

## Saved places
The maps' shared layer (`components/map/places/`): saved places within 2 km of the track (40 nearest); the layers disc
toggles it and 参考ルート (`island.mapPlaces`); a tap opens `PlaceFloat`. Works offline.

## In-hike map
`components/hiking/map/`: `live.svelte.ts` over pure modules (`hike.ts`, `junction.ts`, `follow.ts`, `compass.ts` …;
thresholds and their reasons in `hike.ts MATCH` and `OFF`). Position and heading never leave the phone (`act:hike.*`
counters only); no background alert.
- **Camera:** two-finger rotation, no pitch; location disc off → 追従; the compass turns only the dot's cone.
- **Compass:** asked on the tap into 追従 or 歩きはじめる, once a session.
- **Hike mode** (歩きはじめる; offered on a planned hike's day, `list.ts hikeToday`): the strip 歩いた · のこり · のぼり ·
  到着 (4 km/h, 300 m/h up, 500 m/h down). The matcher ignores fixes worse than 100 m, and a step ahead too fast for a
  walker waits for a second fix that agrees. Resume within 12 h (`components/hiking/resume.ts`, no coordinates): the
  pass nearest ahead of the kept place, never one behind. Local notification `map/notify.ts`; wake lock
  (画面をつけたままにする).
- **Off the route** (`hike.ts OFF`, `plainlyOn`/`plainlyOff`): 3 fixes plainly off (over max(50 m, 2 × accuracy), or
  the accuracy circle's near edge over 50 m) within 2 min raise the banner; a fix plainly on restarts the count (a poor
  one not while a good one is counted), one in between neither. One fix under 30 m at 20 m or better clears it, else
  20 s of fixes within 40 m, a poorer fix counting 20 / its accuracy of its time (a 100 m one: 100 s; one beyond 1.5 ×
  its accuracy takes back twice its time, one plainly off all): the phone's fixes come each second with errors
  correlated over half a minute. Till the hike first reaches the route a neutral ルートまで note instead.
- **No fix for a minute** (`SILENCE_MS`): the dot grey, 位置が更新されていません（N分） in the top slot, the arrival counted
  on; back on screen with a stale fix, no fork card, banner or arrival (`held`) till a fresh fix decides.
- **Junction card** (`junction.ts`): the next fork within 150 m, direction from the track's bearings, never the
  compass; every fork the file has; one passed (≤ 15 m) only while none is within 30 m ahead. Walking the route
  backward, the fork behind only 20 s after the turn and while the fixes' own way bears it out (`Matcher.way`: a
  hairpin's slide back along the leg beside gives none).
- e2e: `hiking.spec.ts` fakes geolocation, compass, wake lock, clock.

## Screens
- **One source** (`components/hiking/source.ts`): the app's (`appSource.ts`) or a `trails` share's (`shareSource.ts`,
  the friends' viewer), read-only: no adding, editing, sharing, hike mode, offline save, photo edits, start picker (the
  time is shown), saved places or packing note.
- **Tabs** (`Trails.svelte`): リスト · 地図, hidden under a trail; 地図 made on first showing, then kept.
- **The list** (`TrailList.svelte`): sort, region and level chips; 予定, 行きたい, 歩いた; access badges
  (`AccessBadges.svelte`), softer with 「?」 while `confirmed: false`.
- **地図** (`TrailsMap.svelte`, lazy, on OpenFreeMap): a pin a trail with a track (`overview.ts pinsOf`), coloured by
  section; opens on Japan; 日本 · アメリカ re-frames on a tap. A pin → `TrailFloat` (level, name, area, km · m, access) →
  its trail. The pins draw offline.
- **A trail:** the map full screen under a drag-up sheet (chart, plan card, write-up, credits).
- <a id="start-time"></a>**Start time** (anyone's): 「出発 7:00 ✎」 (`StartChip.svelte`) shifts every stop
  (`start.ts shiftPlan`); 日の入り後に下山 past sunset; the record's `hike_start` `{slug, hm}`, one a slug. Times on the
  trail's clock (`start.ts trailZone`): Tokyo's in Japan or where unknown, a US trail's own zone (hike mode's too).
- **Adding a hike:** ＋ → YAMAPのリンク · GPX · 手で入力 (`HikeForm.svelte`). Units follow km / mi.

## Photos
Anyone's photos on any trail, seen by all three.
- **The record** (`contract/hikePic.ts`): `hike_pic` (a removal its sender's alone, final; 300 standing a person) and
  `hike_cover` (the card's photo; null: the shipped photo, else its oldest). Bytes in the relay's `hike_img`
  ([backend](backend.md#pictures)): a picture and a ≤ 640 px thumb, made on the phone with no location.
- **On the phone** (`components/hiking/photos.svelte.ts`, `photo.ts`): redrawn into canvases (metadata cut); the op
  queued at once, the pictures held in the Cache API till `POST /himg` takes them (`sync/picQueue.ts`). Others read
  `/himg/<id>` (CSP `img-src`: that path only).
- **The sheet:** 写真 after the plan (`PhotoStrip.svelte`); `PhotoViewer.svelte` (リストの写真にする, 削除 on one's own
  with 取り消す). e2e: `hiking-photos.spec.ts`.

## Open
- On a real iPhone: the GPX picker's `accept=` in iOS Files; hike mode outdoors.
- Not built: recording, landscape docked sheet, waypoint popups.
