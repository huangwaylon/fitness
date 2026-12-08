# 共有 (sharing with friends)

How we show parts of the app to people without a key: one **share model** on the relay, one **management page** in the
app, two ways to deliver. Decided 2026-12-08 (user + architecture/security/perf reviews). Today's trip links
([travel](travel.md#sharing)) are the first kind; this page supersedes their management UI.

## Decisions
- **Friends, no login:** a share is a link only invited people have (a capability). Never indexed (`noindex`, robots).
- **One site** for everything shared: the public repo **`umeway/umeway.github.io`** (GitHub Pages, root site), paths
  `/trails/` now, `/trips/` and `/cal/` later. The umeway repo holds only a publish workflow and a pinned fitness SHA
  (`fitness.lock`); the viewer's code lives here in fitness (public), built from that SHA. No copied view code.
- **One management page** (共有) in the app lists every share of every kind: make, label (the audience), expiry, off,
  copy link, visits or last publish. Opened from each feature's share button and from 設定.
- **Delivery per kind:**
  - **static** (`trails`): the share's content is encrypted into the umeway site at publish; a visit never calls the
    relay (no cost on the free tier, works when the relay sheds). A change (made, changed, off, ended, a trail's
    photo) reaches the site within ~5 min ([Publish](#publish-static-kinds) 4).
  - **live** (`trips`): served by the relay per visit (`POST /share`) as today: instant off, visit counts. Stays on
    `island-fund.pages.dev/s` for now; moving its viewer under umeway later needs its own `SHARE_ORIGINS` (never
    `ALLOWED_ORIGINS`) and share-scoped photo routes.
- **Calendar:** on hold (stays at umeway.github.io/ume/, textdb). `/cal/` reserved.

## Status (2026-12-08)
Relay and contract done: the kinds' `delivery`, the `trails` kind, its storage, `GET /pub`, the hardening, the publish's
triggers (Publish 4). To come: the 共有 page, the viewer and the publish scripts/workflow.

## The model
The relay's `share` table and kind registry (`contract/share.ts` `SHARE_KINDS`, `relay/src/share.ts`) for every kind.
Each kind has `delivery: 'live' | 'static'` (`trip`, `trips` live; `trails` static, its one ref `all`;
`SHARE_STATIC_KINDS`, `shareDelivery`). A static share also has (columns `secret`, `items` on `share`, schema step 19;
in the dump as the row's last two):
- `items` (`ShareTrailItem[]`: `{slug, pics?, cover?}`, `shareTrailItemsOf`): trail slugs (`SHARE_GUIDE_SLUGS` or a
  registered `u-<hike id>`). The 共有 page sends `{slug}` alone: the trail with **every photo standing on it,
  anyone's** (A, B or the guest: decided 2026-12-08), oldest first, at most `SHARE_TRAIL_PICS_MAX` 60 a trail and
  `SHARE_PICS_MAX` 300 in all (`ShareSource.trailPics`, one read of the `hike_pic` rows a publish). The first
  version's `pics` (the `hike_pic` ids picked one by one, optionally the card's `cover`) is still read. At most
  `SHARE_TRAILS_MAX` 30 trails. Nothing is in a share unless its trail is picked.
- `secret`: 32 random bytes (base64url, 43 chars: `newShareSecret`, `isShareSecret`), made by the relay at `share_make`,
  shown only to members (`ShareRow.secret`, the link; unchanged by `share_set`). Keys derive from it (HKDF-SHA-256):
  `k_enc` (AES-GCM-256), `k_name` (HMAC-SHA-256 for file names). Its row's `token` is never served: `POST /share`
  answers `gone` for a static kind.
- Link: `https://umeway.github.io/trails/#<secret>` (`secretFromHash`). The fragment never reaches a server; the page
  never stores it.
- API (`/api`, any of the three keys): `share_list {}` lists every share of every kind (the 共有 page), `{kind, ref}`
  one ref's; `share_make {kind: 'trails', ref: 'all', days, label?, items}`; `share_set {id, items?, label?, days?,
  off?}`. A static share has no visits (they never reach the relay): `views` 0, `first`/`last` null.

## UI (the 共有 page)
`components/shares/`: a lazySheet (`open.svelte.ts` `openShares(kind?)`, its own chunk and strings `i18n/share.*.json`),
mounted by the HUD and opened **over** the sheet it came from: りょこう's list's share disc (a new share starts on 旅行),
トレイル's list's share disc (on トレイル), 設定's 共有 row (the first kind). No menu tile (the fixed grid). Anyone paired,
the guest too; online only (offline: オフラインです + もう一度). Read again at every opening (`share_list {}`: every share of
every kind, the newest first).
- **List:** a lead, 新しい共有, the live shares (a card each: the kind (an old v1 `trip` link's with its trip: 旅行 ·
  沖縄), the name, what it shows, 作成 who · until when, then a live kind's 閲覧 n回 (tapped: its visits) or a static
  kind's 数分で反映: the row carries no publish time yet, so 公開 <date> waits for the site's version file), the
  ended ones under a fold. While a トレイル share is on, 公開する (`share_publish {}`: the publish now; 公開を始めました（数分で反映）,
  `busy` 公開できませんでした…, `unavailable` 公開できません).
  ⋯: 共有… · コピー · 内容を変更 (トレイル: its trails picked again, `share_set {items}`; the link unchanged) · 期限を変更 ·
  名前を変更 · 無効にする; an ended one 期限を変更 (and 有効にする while unexpired).
  無効にする acts at once with 取り消す on the snackbar. Made, the card shows 共有… (iOS's share sheet, else the clipboard)
  and コピー.
- **New share** (a pushed level, `NewShare`): 共有するもの (the kinds `SHARE_MAKE_KINDS`), what it shows (a static kind:
  the note: it reaches the site within minutes); for トレイル the trails in トレイル's order (`TrailPick`, its own chunk), a row each with its
  photos' count (写真 n枚), none picked by default, sent as `items` `{slug}` (the trail with all its photos; never
  the guide's shipped ones); then 名前（任意） (the audience) and 有効期限 (1週間 · 1か月 · 3か月 · 1年, 1年 first), 作成
  (a trail at least).
- /s (a live link's visitor page) never loads the snapshot builders: `readReplyOf` checks by the kinds' delivery and
  refs alone (`SHARE_KIND_RULES`), the builders stay in `SHARE_KINDS` (113.6 KB first load, back from 116.1).
- **Links:** live `island-fund.pages.dev/s#<token>`; static `https://umeway.github.io/<kind>/#<secret>` (`linkOf`).
- One spelling: 共有 (never 共有リンク) for the thing; リンク only for the URL itself.

## Publish (static kinds)
1. **Relay** `GET /pub` (Bearer `PUB_KEY`: its own Worker secret, constant-time like `HEALTH_TOKEN`, never a person's
   role; anything else 404; the read budget asked first: `503 {error: 'budget'}`): `PubReply` `{v: 1, shares:
   [{id, kind, secret, version, snapshot}]}` (`contract/pub.ts`, `pubReplyOf`; additive changes only), the live static
   shares (not off, not expired), oldest first. `version`: 16 hex of SHA-256 over the kind and snapshot (`pubVersion`:
   unchanged content, unchanged version). The snapshot is the kind's whitelist (`shareSnapshot`; one over `max` 2 M
   chars or unbuildable is left out, logged `pub` `skipped`: fail closed). `trails` (`{trails: SharedTrail[]}`,
   `sharedTrails`; read back with `sharedTrailsOf`): per picked trail still standing, `{key, guide, pics, cover}` for
   a guide trail (its slug only: the publish takes its public fields from the build, `PUB_GUIDE_FIELDS`: never `plan`
   or `walked`; the shipped AllTrails photos never) or `{key, hike, pics, cover}` for a registered hike (`hike`: name,
   area, `km`, `gainM`, `downM`, `time`, `diff`, `track`; never notes, `ref`, `src`, status, who, start times, dates;
   `key` `u1`, `u2`… in the share's order, never the hike's id, which carries its time). `pics`: the trail's photos
   standing (an old item's: its picks still standing), `{img, w, h}` (`img` the `/himg/<img>` id; never the `hike_pic` id); `cover`: the share's
   pick, else the trail's chosen cover if among them, else null. The publish's `/himg/<id>` reads with the same Bearer skip
   the network's minute (not the day's gate). `PUB_KEY`: ~/.config/island-fund/keys, the same on the live and test
   copies.
2. **Workflow** in umeway (`schedule` nightly + `workflow_dispatch` without inputs; no `pull_request`): checkout fitness at
   `fitness.lock`, `npm ci`, fetch `/pub` (`::add-mask::` every secret; never print names), fetch each picked photo once
   (`/himg`), re-encode (thumb 640 px, full 1600 px), encrypt every file per share (random 96-bit IV, AAD = share id
   ‖ path ‖ version), build the viewer, `upload-pages-artifact` (encrypted files only, `retention-days: 1`) +
   `deploy-pages`. Skips the deploy when every share's version is unchanged. Nothing is committed: unpublish really
   removes (copies already opened stay on those phones).
3. The publish template and scripts live here (pub-*.ts scripts and the umeway-publish workflow template under docs/ops, to come); the umeway repo
   copies the workflow.
4. **When it runs** (`publish.yml`'s `workflow_dispatch`, besides the nightly `schedule`; a run takes ~2 min):
   - **The relay** (`relay/src/pubDispatch.ts`, at the record's one alarm): a static share made or changed
     (`share_make`, `share_set`: off, back on, items, expiry, name), or a `hike`, `hike_trk`, `hike_pic` or `hike_cover`
     row kept while a static share is live, asks for a check **2 min** later; repeats in between fold into it (two checks
     2 min apart at least). A static share's end is a check at its time. The check reads the shares' versions (as
     `GET /pub`, the read budget first) and dispatches only when they moved since the last dispatch GitHub took; a
     failed one is never retried (the next change, or the nightly run, carries it). Its state: one key of the object's
     storage (a write a check, one a change asking; nothing else). Logged `pub.dispatch` (`ok`, `st` GitHub's status,
     `why` `change` · `now`; `notoken` once an instance without the token).
   - **公開する** (`/api` `share_publish {}`, any of the three keys): a dispatch at once whatever the versions; `{ok:
     true}`, `{ok: false, error: 'busy'}` within a minute of the last check, `unavailable` without the token.
   - **The app's deploy** (`pages.yml`'s last step, after a deploy served): a dispatch, so the viewer's code follows;
     skipped without `UMEWAY_DISPATCH_TOKEN`, never fails the deploy.
   - **The token:** one fine-grained PAT, made **signed in as umeway**: *Only select repositories* →
     `umeway.github.io`, permission **Actions: Read and write** (nothing else), expiry **1 year**. The same value in two
     places: the live relay's Worker secret `GH_PUBLISH_TOKEN` (not the test copy's: its changes never publish) and
     fitness's Actions secret `UMEWAY_DISPATCH_TOKEN`. No copy kept: lost or expired, make a new one
     ([runbook §3](ops/runbook.md#3-rotate-a-key)). Unset, the site still publishes nightly.

## Viewer (`/trails/`)
Built from this repo (a separate static build; no service worker at `/`, none at all for now). Reads `#<secret>`,
derives keys, fetches the manifest (`?v=` no-cache), decrypts. Without a secret or on a failed decrypt: 「リンクを
確認してください」 only. JA/EN. List · map (MapLibre lazily, on the map tab only) · trail page (chart, write-up, access,
photos); no hike mode, adding or uploads. Photos: thumbs in the list, a full photo decrypted only on tap, ≤ 3 decoding
at once, blob URLs freed off screen, nothing decrypted kept in Cache Storage. CSP `<meta>` (`default-src 'self'`, the
tile hosts), `referrer no-referrer`. First load ≤ 150 KB gz JS.

## Relay hardening (also for today's links)
`POST /share` and `GET /himg|/img/<id>` answer before any Durable Object call (`relay/src/gate.ts`): 503 when the
account's day is past 60 % of the Worker or DO requests (`cfUsage.ts`'s isolate copy, never awaited: read again in the
background when stale; no reading, open), 429 past a network's minute in the isolate (`ipNet`; `POST /share` 30, the
pictures 120: a member's phone opens many photos at once). `/share` answers `{ok: false, error: 'busy'}` with CORS.
Logged `gate.refused` (`day` / `net`, the route) at most a line a minute. Only counted visits log a `share` line.

## Not shared, ever
Health, money, guest-only data, `{p:}` values, who did what, YAMAP identity, other AllTrails users' photos (the bundled
guide photos; Wikimedia ones only with their credit).
