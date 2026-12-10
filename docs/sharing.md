# 共有 (sharing with friends)

A **share** is a link only invited people have (a capability, never indexed): friends see what we see, read-only. A
share is a **kind, nothing picked**: one model on the relay, one management page in the app, one viewer at
`https://umeway.github.io/#<token>`; every visit reads the relay **live**. Trips' part: [travel](travel.md#sharing).

## The model
`share` rows on the record (`relay/src/share.ts`, contract `contract/share.ts`), one kind each (`SHARE_KINDS`: the
record tables its snapshot may read, its whitelisted fields, its maximum size) and a ref by kind (`shareRefOk`, shape
only: `all` for trips and trails, `SHARE_REF`; a calendar's id):
- `trips`: the whole trips page ([travel](travel.md#sharing)).
- `trails`: **every trail**: the guide's 14 and every registered hike standing, anyone's (the guest's too), each with
  every photo on it, its cover and its start time.
- `calendar`: one 予定調整カレンダー (`contract/calendar.ts`, `relay/src/calendar.ts`): `{cal: CalData}` (title, months,
  members and their packed marks; never who made it). Made with the calendar (`cal_save`, expiry `calShareDays`: the
  smallest preset past its last month + 14 days), deleted with it (`cal_del`: the token then answers gone `off`);
  `share_list` names it by the calendar's title (`name`, null when the calendar is gone after a restore).

A share has a 22-character token (16 random bytes), an expiry (1週間 · 1か月 · 3か月 · 1年), a label (the audience) and
its visits; at most 20 live a kind (`SHARE_LINKS_MAX`; 2 a calendar). Its link `shareUrl(token)` carries the token in
the fragment: never sent to Pages, never in a Referer.

**API** (`/api`, any of the three keys): `share_list {}` (every share, newest first, and `today: {n, max}`, the
friends' reads today: [Guardrails](#guardrails)); `share_make {kind, ref?, days, label?}` (`ref` an existing calendar's
id; `cap` past the live links); `share_set {id, days?, label?, off?}`; `share_visits {id}`; `share_del {id}` (an ended
link and its visits, never its calendar; `live` refused); `share_clear {ids}` (the ended links the phone's confirm counted, ≤ 500, each only if still ended; no `ids`: every ended one; `{ok, n}`).

## The visitor's reads
- **`POST /share`** `{t}` (text/plain JSON; `self: true` from a paired phone: not a visit) → `{ok: true, kind, ref,
  exp, data}`, `{ok: false, error: 'gone', why: 'off' | 'expired', exp?}` (an unknown token answers as `off`) or
  `{ok: false, error: 'busy'}` (429, 503).
- `trails`' `data` is `{trails: SharedTrail[]}` (`sharedTrailsOf` reads it): the guide's trails in their order, then
  the hikes by creation.
  - a guide trail `{key: slug, guide: slug, pics, cover, start?}`, its fields from the viewer's build
    (`SHARE_GUIDE_FIELDS`, plan and walk too: a plan's `{p:}` values stay tokens there);
  - a hike `{key: 'u1'…, hike: {name, area, km?, gainM?, downM?, time?, diff?, status, date?, track | null}, pics,
    cover, start?}` (never its id);
  - `pics` `{n, w, h}` (its place on the trail from 0, the full picture's size), every standing one, oldest first
    (bounded by the record's `HPIC_MAX` a person); `cover` an `n` or null; `start` `hike_start`'s, 'HH:MM'.
- **`POST /share/mark`** `{t, m, c}` (text/plain JSON, ≤ 2,048 characters; a `calendar` link's only): member `m`'s
  cells `c` (1..62 `[date, 'o' | 'a' | 'x' | '']`, `calCellsOf`) applied cell by cell (last writer wins a cell, nobody
  else's touched; idempotent) → `{ok: true, data: CalData}` (the whole calendar: the write doubles as a refresh), 200
  `stale` (the member or a date no longer in it: nothing applied), 200 gone `off`/`expired` (also a body not JSON or
  without a token-shaped `t`), 400 `bad` (over the size, a bad `m` or `c`: never retried), 429/503 busy. The link is
  the capability: anyone with it marks as any listed name. Never a visit; unlogged.
- **`GET /share/p/<token>/<key>/<n>?s=th|full`** (`sharePicPath`): the thumb or the full picture from `hike_img`, only
  while the share is live and only a photo in its snapshot (else 404); `private, max-age=86400`. Never a visit.
- All three answer only `SHARE_ORIGINS` (`https://umeway.github.io`; localhost always; an `<img>` without an Origin
  too), never `ALLOWED_ORIGINS`; the island's routes never the friends' origin.
- A visit counts unless it is a bot, our phone, the same visitor within 30 min, or past 6 an hour from one network a
  link. The owner's card shows 閲覧 n回 (tapped: the visits).

## The 共有 page
`components/shares/`, a lazySheet (`openShares(kind?, over?)`, its own chunk and strings `i18n/share.*.json`): the
menu's 共有 tile opens it as a page; りょこう's or トレイル's share disc as a paper sheet over that page (✕ back to it),
a new share starting on its kind. Anyone paired, the guest too; online only. At the top, small: 今日の閲覧 n / 5000.
A card per live share (kind, name, what it shows in one line, who and until when, 閲覧 n回), the ended ones under a
fold. ⋯: 共有… · コピー (the link, every kind's) · 期限を変更 · 名前を変更 · 無効にする (取り消す on the snackbar, where
its notices, コピーしました or a failure, dock too: `low`, never on the title bar); an ended one's 有効にする · 期限を変更 ·
削除 (取り消す: sent as the snackbar ends or the page hides, `delHeld`); the fold's 終了した共有を全部削除 a confirm.
新しい共有: the kind (旅行 · トレイル, nothing picked inside it), 名前（任意）, 有効期限 (1年 first), 作成. One spelling:
共有 for the thing, リンク only for the URL.

## The viewer
`https://umeway.github.io/#<token>`: `app/src/pub/`, its own build (`app/vite.pub.config.ts`, `npm run build:pub` →
`app/build-pub/`, base `/`; no SvelteKit, no service worker; `src/pub/shims.ts`, `soundOff.ts` stand in for the app's;
a module reaching `static/` beyond `travel`, `hiking` (the umeway checkout) fails the build). One read (`shareRead.ts`:
`POST /share {t}` once the page is visible, the token in memory only), drawn by kind: **trips** the app's trips pages
read-only (`src/pub/trips/`), **trails** トレイル's screens read-only (`components/hiking/Trails.svelte` on
`shareSource.ts`), **calendar** the board ([calendar](calendar.md#the-viewer)); each kind's pages a chunk loaded with
its reply (first load ~50 KB gz). Fonts `styles/fonts-viewer.css`: no 700 kanji face, so a bold title's kanji take
the system's bold (~180 KB of fonts a cold load, not ~620). A card per state: expired with its date, unusable (no token, off and unknown alike),
busy, offline (もう一度). JA/EN: a small 日本 | EN in the title bar's trailing slot, where the app has ✕ (the trips list,
トレイル's list and 地図; not a trip's or a trail's page, nor a message), the browser's language first, kept this
session. A trail's map has no location or compass discs (the trails for reference: no hike mode). A level (a trip, a
trail) is a history entry (`history.state {lvl}` on the same URL, the `#token` never rewritten): the system's back
(Safari's, a swipe) is ‹, back to the list; forward reopens it; a reload starts on the list; another link (hashchange)
starts over. A trip's pages are the app's (`travel/TripView.svelte`: its tab bar, 地図 on the day being read, 持ち物
with no NH art but the bag); its map for reference (no locate button), the map and the campsites their own chunks.
CSP `<meta>`, `no-referrer`, `noindex`. Tests: `src/pub/*.test.ts`, `npm run e2e:pub`. **The site:** umeway's
`publish.yml` ([template](ops/umeway-publish.yml), [README](ops/umeway-README.md)): nightly and by hand, no secrets,
builds the fitness commit live on island-fund.pages.dev (`robots.txt`: `Disallow: /`).

## Guardrails
All cheap in Durable Object writes (`relay/src/share.ts`, `relay/src/gate.ts`):
- **The friends' day:** every `POST /share`, `/share/mark` and `GET /share/p` of a live link (an unknown, ended or
  turned-off token never spends it; a network's photo misses past 20 an hour busy), all shares together, at most
  **5,000 a Tokyo day** (`SHARE_DAY_MAX`, also a var), kept in the record's `storage.kv`
  (`share_day`) in batches: every 10th request, 30 s after the last put, at a budget's reach and the day's turn (a
  restart undercounts by ≤ 9). Past it: 503 busy, and the Worker's isolate shuts both routes until Tokyo's next
  midnight (`ShareStop`). Reached: one warn `share.budget` and `/health/log`'s `shareFull` (health.yml alerts).
- **A share's day:** 1,000 requests, reads and marks together (`SHARE_LINK_DAY_MAX`), then busy (503) for that share
  alone; a trails share's photos count apart, 3,000 a day (`SHARE_LINK_PIC_DAY_MAX`). **The marks' day:** 2,000 mark writes, all calendars together (`CAL_MARK_DAY_MAX`; `share.budget`
  `what: mark` once), then busy; and busy while the write guard sheds (its answer held 60 s: `writesCached`).
- **The gate** (before any object): 503 past 60 % of the account's day of Worker or DO requests, 429 past a network's
  minute in the isolate (`/share` 30, the pictures 120, `/share/mark` 20); `gate.refused` logged at most a line a
  minute.
- The record's own limits: on `POST /share` 600 reads a minute in all, 30 a visitor, 20 unknown tokens an hour; on
  `/share/mark` 20 writes a minute a visitor (the hashed address, an IPv6 /64).
- **The meter:** the friends' routes report their rows to the log object lazily (past 50 written, 1,000 read or
  10 min), never per request.
- **The budget:** a calendar read ≤ 33 rows, a mark ≤ 34 read and 1 written; every budget spent ≈ 170k rows read,
  ≤ 8k written, ≤ 6.7k DO requests a day (a few % of the Free plan).
- The `trails` snapshot (≤ 4 M characters, else `gone`: fail closed) is built once for all trails shares and held
  until a trail row is kept or 10 min pass, so a read or a photo costs one `share` row (and one `hike_img` row).

## Not shared, ever
Health, money, guest-only data, `{p:}` values (a plan's party, planner and link; booking refs), hike notes, who did
what, YAMAP refs and ids (`hike`, `hike_pic`, the pictures').
