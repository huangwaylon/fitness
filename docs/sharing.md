# 共有 (sharing with friends)

How we show parts of the app to people without a key: a **share** is a link only invited people have (a capability;
never indexed). One share model on the relay, one management page in the app; every visit reads the relay **live**
(as simple as possible), in one viewer at `https://umeway.github.io/` ([The viewer](#the-viewer)). Trips' part:
[travel](travel.md#sharing).

## The model
`share` rows on the record (`relay/src/share.ts`; the contract `contract/share.ts`), a kind each (`SHARE_KINDS`: its
refs, the record tables its snapshot may read, its whitelisted fields, its size at most):
- `trips` (ref `all`): the whole trips page ([travel](travel.md#sharing)). A v1 `trip` link
  (one trip) is still read and managed, no longer made.
- `trails` (ref `all`): the trails the owner picked (`items`, `ShareTrailItem[]`: `{slug}`, a guide trail's or a
  registered hike's `u-<id>`; at most `SHARE_TRAILS_MAX` 30), each with **every photo standing on it, anyone's**,
  oldest first (≤ 60 a trail, ≤ 300 a share; no photo is picked one by one). Served to the friends' site.

The `share` table's `secret` column (storeSchema step 19, `addShareStatic`) is unused: left from the encrypted publish
dropped on 2026-12-08, null on every row, kept rather than rewrite the table.

A share has a 22-character token (16 random bytes), an expiry (1週間 · 1か月 · 3か月 · 1年), a label (the audience), and
its visits. Links: `https://umeway.github.io/#<token>`, either kind. The token stays in the fragment: never sent to Pages, never in a Referer.

**API** (`/api`, any of the three keys): `share_list {}` (every share of every kind, the newest first, and `today:
{n, max}`: the friends' reads today, [Guardrails](#guardrails)) or `{kind, ref}`; `share_make {kind, ref, days, label?,
items?}` (`items` a `trails` share's, required; never another kind's); `share_set {id, days?, label?, off?, items?}`;
`share_visits {id}`.

## The visitor's reads
- **`POST /share`** `{t}` (text/plain JSON; `self: true` from a paired phone: not a visit; `k`: the kinds the page
  shows, the viewer's `['trips', 'trails']`; another kind's token is `gone`: no snapshot, not a visit) →
  `{ok: true, kind, ref, exp, data}`; `trails`' `data` is `{trails: SharedTrail[]}` (`sharedTrailsOf` reads it):
  `{key, guide, pics, cover}` (a guide trail: its slug; the viewer takes its public fields from the build,
  `SHARE_GUIDE_FIELDS`: never `plan` or `walked`, never the shipped AllTrails photos) or `{key, hike, pics, cover}` (a
  registered hike: name, area, km, gainM, downM, time, diff, track; `key` `u1`, `u2`… in the share's order, never its
  id). `pics`: `{n, w, h}` (`n` its place on the trail from 0, `w`×`h` the full picture's size); `cover`: an `n` or
  null. Else `{ok: false, error: 'gone', why: 'off' | 'expired', exp?}` (an unknown token answers as `off`) or
  `{ok: false, error: 'busy'}` (429, 503).
- **`GET /share/p/<token>/<key>/<n>?s=th|full`** (`sharePicPath`): the thumb or the full picture from `hike_img`, only
  while the share is live and only a photo in its snapshot (else 404); `private, max-age=86400`. Never a visit.
- Both answer only `SHARE_ORIGINS` (`island-fund.pages.dev`, `https://umeway.github.io`; an `<img>` without an Origin
  too), never `ALLOWED_ORIGINS`; the island's routes never the friends' origins.
- A visit is counted as a trips link's ([travel](travel.md#sharing)): not a bot, not our phone, not the same visitor
  within 30 min, ≤ 6 an hour from one network a link. The owner's card shows 閲覧 n回 (tapped: the visits).

## The 共有 page
`components/shares/`: a lazySheet (`openShares(kind?)`, its own chunk and strings `i18n/share.*.json`), opened over
りょこう's or トレイル's list (their share disc) and from 設定's 共有 row; no menu tile. Anyone paired, the guest too;
online only. At the top, small: 今日の閲覧 n / 5000. The live shares a card each (kind, name, what it shows, who and
until when, 閲覧 n回), the ended ones under a fold. ⋯: 共有… · コピー · 内容を変更 (トレイル: its trails picked again,
`share_set {items}`, the link unchanged) · 期限を変更 · 名前を変更 · 無効にする (取り消す on the snackbar). 新しい共有: the
kind, for トレイル the trails (`TrailPick`, a row each with its photos' count, none picked by default), 名前（任意）,
有効期限 (1年 first). One spelling: 共有 for the thing; リンク only for the URL.

## The viewer
`https://umeway.github.io/#<token>`: `app/src/pub/`, its own build (`app/vite.pub.config.ts`, `npm run build:pub` →
`app/build-pub/`, base `/`; no SvelteKit, no service worker; `$app/env`, `$app/paths`, the log and the app's トレイル
sheet opener stood in for, `src/pub/shims.ts`, `hikingOpen.ts`; `static/travel` and `static/hiking` copied in). One
read (`shareRead.ts`: `POST /share {t, k: ['trips', 'trails']}`, once the page is visible, the token in memory only),
drawn by the kind: **trips** the app's trips pages read-only (`src/pub/trips/`: TripsShare's list, TripShare's 日程 ·
地図 · 準備 · 持ち物, PackShare, Redacted; a hike day's map link, never the トレイル sheet), **trails** トレイル's
リスト · 地図 and a trail's page. Its states one card each (`src/pub/i18n/link.ts`): expired with its date, unusable (no
token, another kind, off and unknown alike), busy, offline (もう一度). JA/EN (LangSwitch, its own row under the
title). CSP `<meta>` (the relay's `/share` and `/share/p/`, the maps' tiles), `no-referrer`, `noindex`. Tests:
`src/pub/*.test.ts`, `npm run e2e:pub` (`trips.spec`, `trails.spec`; the relay mocked; the full tier's `e2e-pub`).
**The site:** umeway's `publish.yml` ([template](ops/umeway-publish.yml), [README](ops/umeway-README.md)): nightly and
by hand; no secrets; builds from the fitness commit live on island-fund.pages.dev and deploys the viewer at the root
(`robots.txt`: `Disallow: /`); `/ume/` is umeway/ume's own Pages site.

## Guardrails
All cheap in Durable Object writes (`relay/src/share.ts`, `relay/src/gate.ts`):
- **The friends' day:** every `POST /share` and `GET /share/p` that reaches the record, every share's together, at
  most **5,000 a Tokyo day** (`SHARE_DAY_MAX`, the var `SHARE_DAY_MAX`). Kept in the record's `storage.kv`
  (`share_day`) on every read, one row written each (the object is let go when idle: a memory count came back short).
  Past it: 503 `{ok: false, error: 'busy'}`, and the Worker's isolate shuts both routes until Tokyo's next midnight (`ShareStop`: no object asked).
  Reached: one warn `share.budget` and `/health/log`'s `shareFull` (health.yml opens the alert).
- **A share's day:** 1,000 reads (`SHARE_LINK_DAY_MAX`), then busy (503) for that share alone.
- **The gate** (before any object): 503 past 60 % of the account's day of Worker or DO requests, 429 past a
  network's minute in the isolate (`/share` 30, the pictures 120). Logged `gate.refused` at most a line a minute.
- The record's own limits on `POST /share`: 600 reads a minute in all, 30 a visitor, 20 unknown tokens an hour.
- A `trails` snapshot is built from the record once and held (until a trail row is kept, its items change, or 10
  min), so a read or a photo costs one `share` row and, for a photo, one `hike_img` row.

## Not shared, ever
Health, money, guest-only data, `{p:}` values, who did what, dates and start times of hikes, YAMAP identity, ids
(`hike`, `hike_pic`, the pictures'), other AllTrails users' photos (the bundled guide photos; Wikimedia ones only with
their credit).
