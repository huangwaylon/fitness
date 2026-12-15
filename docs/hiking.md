# トレイル (hiking trails)

Ume-chan's Trails in the island: fourteen guide trails (eight in Washington, six in Japan; four of them from our YAMAP
activities and plans) on topo maps with an elevation chart, plus anyone's registered hikes. Opened from the menu's 登山
([design](design.md#island)). Hike mode navigates only; nothing is recorded ([decisions](decisions.md#trips-and-offline)).

## Entry
`components/hiking/open.svelte.ts`: `hikingSheet` (a `lazySheet` over the paused island), `openTrails()`, `openTrail(slug)`.
旅行's hike days push the trail as a level inside 旅行 (`TrailLevel.svelte` on the app's source: ‹ back to the day,
✕ the sheet; `hikeSlugOf(gpx)`, `lib/hiking/slugs.ts`); a hike's notification opens it in トレイル (`openHike`).

## Data
`lib/hiking/`: `trails.ts` (the fourteen, JA + EN; distance and gain from AllTrails: a GPX's own elevations over-count),
`track.ts`, `load.ts`, `user.ts`, `list.ts`; GPX to track `contract/hikeTrack.ts`.
- **Access:** `access.ts` (each guide trail from Tokyo: modes, route, door minutes; `confirmed` once checked: Japan's
  six are, Washington's not yet).
- **Tracks:** `static/hiking/tracks/<slug>.json` from `npm run hiking:tracks` (`scripts/hiking-tracks.ts`, its header
  lists the modes): smoothed elevation, Douglas–Peucker at 5 m, `len` the raw length.
- **YAMAP activities** (2): vendored trimmed in `scripts/data/yamap/` (`yamapData.ts VENDORED`), never the identity
  (no id, link, members, photos, text); `yamapData.test` scans for banned keys; ids in gitignored `app/.env.local`.
  **Plans** (2): built from a hand-saved page (`--yamap-plan`), envelopes not vendored. Credit 「軌跡・記録：YAMAP」 /
  「コース・計画：YAMAP」, no link, no names.
- **Photos:** `app/scripts/data/hiking-photos/` (not deployed; the YAMAP four from Wikimedia Commons, credited); the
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
The tracks are precached; photos and tiles kept once seen ([backend](backend.md#service-worker)). 「オフライン用に保存」
(`lib/offline/plan.ts planTrail`): z12–13 within 3 km, z14–16 within 1 km (1.6–8.8 MB). On a weak network the worker
serves a saved file after 3 s (`service-worker/netFallback.ts`). Distances: `places/geo.ts` nearTrack (the saved places'
2 km), `contract/geo.ts` distM (hike lengths).

## Reference trails
OSM paths and forks around the six Japan trails only (never YAMAP's layer; none for US or registered hikes), in
`static/hiking/net/<slug>.json`, ODbL, credit 「© OpenStreetMap contributors」. Refresh `npm run hiking:net [slug]`
(`scripts/hiking-net.ts`); rerun after a track rebuild (`net.test` fails on a stale file). Built by
`lib/hiking/netBuild.ts` (forks = 3+ path ends within 25 m); schema `lib/hiking/net.ts` (`trk` = the track's hash).

## Saved places
The maps' shared layer (`components/map/places/`): saved places within 2 km of the track (40 nearest); the layers disc
toggles it and 参考ルート (`island.mapPlaces`); a tap opens `PlaceFloat`. Works offline.

## In-hike map
`components/hiking/map/`: `live.svelte.ts` over pure `follow.ts`, `compass.ts`, `hike.ts`, `junction.ts`, `route.ts`,
`wake.ts`. Position and heading never leave the phone (`act:hike.*` counters only); no background alert.
- **Camera:** two-finger rotation, no pitch; location disc off → 追従; the compass turns only the dot's cone.
- **Compass:** asked on the tap into 追従 or 歩きはじめる, once a session.
- **Hike mode** (歩きはじめる; offered on a planned hike's day, `list.ts hikeToday`): the strip 歩いた · のこり · のぼり ·
  到着 (4 km/h, 300 m/h up, 500 m/h down); matching `hike.ts MATCH` (fixes > 100 m ignored; a step ahead beyond
  12 km/h × the time since the last fix + the fixes' own move (at least 30 m), a drift to the next switchback's leg,
  waits for a second fix that agrees); resume within 12 h (`resume.ts`, no coordinates; whether the route was reached
  kept): searched from the kept place within the standard time left, and within 3× it (slow walkers) the pass nearest
  ahead of it, never one behind; past that, from the first pass. Local notification `hiking/map/notify.ts`; wake lock
  (画面をつけたままにする).
- **Off the route** (`hike.ts OFF`, the predicates `plainlyOn`/`plainlyOff`/`placedOn`/`reachedOn` beside it): 3 fixes plainly off within 2 min, spanning 20 s: beyond max(50 m, 2 × accuracy) at 100 m
  or better, or the accuracy circle's near edge over 50 m off at any accuracy. A fix on restarts the count: at
  accuracy 50 m or better anything not plainly off, at 50–100 m within 1.8 × accuracy; one in between (110 m off at
  60 m) neither. Clears under 30 m, or by the same count of fixes within 40 m (100 m or better). Till the hike first
  reaches the route (a fix plainly on it: distance + accuracy ≤ 100 m, or within max(50 m, 2 × accuracy) at 50 m or
  better; a start 50 m–1 km off, or over 1 km at once) the neutral ルートまで note instead of the alert.
- **No fix for a minute** (`hike.ts SILENCE_MS`, also the matcher's gap; on screen, checked every 15 s; a return from a lock gets its
  minute): the dot grey, 位置が更新されていません（N分） in the top slot over the fork card, the arrival counted on. Back
  on screen with the last fix over a minute old: no fork card, off banner or arrival (`held`) till a fresh fix placed on
  the route, or off it at 100 m or better or with its whole accuracy circle over 50 m off (the banner then gives the
  circle's near edge, never a coarse fix's own distance); other poor fixes let nothing go, and after the minute the
  top slot says the minutes since the last fix that told the place.
- **Junction card** (`junction.ts`): the next fork within 150 m, direction from the track's bearings, never the compass;
  every fork the file has (a footpath off the route, or a summit spur's three route ways); one passed (≤ 15 m) only
  while none is within 30 m ahead.
- e2e: `hiking.spec.ts` fakes geolocation, compass, wake lock, clock.

## Screens
- **One source** (`components/hiking/source.ts`): trails, tracks, photos, cover and start come from the app
  (`appSource.ts`) or a `trails` share (`shareSource.ts`, the friends' viewer). The share is read-only: no ＋/編集/削除,
  共有, 歩きはじめる, オフライン用に保存, photo edits, start picker (the time is shown), saved places or packing note.
- **Tabs** (`Trails.svelte`, ui/TabBar): リスト · 地図 at the list's level, hidden under a trail; 地図 made on its first
  showing, then kept hidden.
- **The list** (`TrailList.svelte`): sort, region and level chips; 予定, 行きたい, 歩いた; each guide trail's access
  from Tokyo (`AccessBadges.svelte`): mode icons, softer with 「?」 while `confirmed: false`.
- **地図** (`TrailsMap.svelte`, lazy, on the trip map's OpenFreeMap basemap): a pin a trail (`overview.ts pinsOf`: the
  fourteen, registered hikes with a track), coloured by section; opens on Japan; 日本 · アメリカ re-frames on a tap only
  (pressed: where the centre is). A pin → `TrailFloat` (level, name, area, km · m, access) → its trail; ✕, empty map,
  Esc close it. The pins draw offline.
- **A trail:** the map full screen under a drag-up sheet (chart, plan card, write-up, credits).
- <a id="start-time"></a>**Start time** (anyone's): 「出発 7:00 ✎」 (`StartChip.svelte`) shifts every stop
  (`start.ts shiftPlan`); 日の入り後に下山 past sunset; the record's `hike_start` `{slug, hm}`, one a slug. Times on the
  trail's clock (`start.ts trailZone`): Tokyo's in Japan or where unknown, a US trail's own zone (hike mode's too).
- **Adding a hike:** ＋ → YAMAPのリンク · GPX · 手で入力 (`HikeForm.svelte`). Units follow km / mi.

## Photos
Anyone's photos on any trail, seen by all three, the guest too.
- **The record** (`contract/hikePic.ts`): `hike_pic` (a removal its sender's alone, final; 300 standing a person) and
  `hike_cover` (the card's photo; null: the shipped photo, else its oldest). Bytes in the relay's `hike_img`
  ([backend](backend.md#pictures)): a picture and a ≤ 640 px thumb, made on the phone with no location.
- **On the phone** (`components/hiking/photos.svelte.ts`, `photo.ts`): redrawn into canvases (every APP1/APP13 cut);
  the op queued at once, the pictures held in the Cache API's `island-hike-photo-pending-v1` till `POST /himg` takes
  them (`sync/picQueue.ts`). Others read `/himg/<id>` (CSP `img-src`: that path only).
- **The sheet:** 写真 after the plan (`PhotoStrip.svelte`, several at once); a tap opens `PhotoViewer.svelte`
  (リストの写真にする, 削除 on one's own with 取り消す). e2e: `hiking-photos.spec.ts`.

## Open
- On a real iPhone: the GPX picker's `accept=` in iOS Files; hike mode outdoors.
- Not built: recording, landscape docked sheet, waypoint popups.
