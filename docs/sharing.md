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
    relay (no cost on the free tier, works when the relay sheds). Off/expiry apply at the next publish (nightly, or a
    manual run).
  - **live** (`trips`): served by the relay per visit (`POST /share`) as today: instant off, visit counts. Stays on
    `island-fund.pages.dev/s` for now; moving its viewer under umeway later needs its own `SHARE_ORIGINS` (never
    `ALLOWED_ORIGINS`) and share-scoped photo routes.
- **Calendar:** on hold (stays at umeway.github.io/ume/, textdb). `/cal/` reserved.

## The model
The relay's `share` table and kind registry (`contract/share.ts` `SHARE_KINDS`, `relay/src/share.ts`) for every kind.
A kind adds `delivery: 'live' | 'static'`. A static share also has:
- `items`: what it shows, chosen by the owner (`trails`: trail slugs — guide or registered `u-<id>` — and per trail the
  photo ids picked one by one). Nothing is in a share unless picked.
- `secret`: 32 random bytes (base64url, 43 chars), made by the relay at `share_make`, shown only to members (the link).
  Keys derive from it (HKDF-SHA-256): `k_enc` (AES-GCM-256), `k_name` (HMAC-SHA-256 for file names).
- Link: `https://umeway.github.io/trails/#<secret>`. The fragment never reaches a server; the page never stores it.

## Publish (static kinds)
1. **Relay** `GET /pub` (Bearer `PUB_KEY`: its own Worker secret, its own check like `HEALTH_TOKEN`, never a person's
   role; read budget asked first): the live static shares (not off, not expired), each `{id, kind, secret, version,
   snapshot}`; the snapshot built by the kind's whitelist (fail closed over `max`). `trails`: the guide trails' public
   fields, a registered hike's (name, area, figures, track; never notes, `ref`, who, start times, dates), the picked
   photos' ids and sizes, the chosen cover. Contract `pub.ts` in contract/ (to come), `v: 1`, additive changes only.
2. **Workflow** in umeway (`schedule` nightly + `workflow_dispatch` without inputs; no `pull_request`): checkout fitness at
   `fitness.lock`, `npm ci`, fetch `/pub` (`::add-mask::` every secret; never print names), fetch each picked photo once
   (`/himg`), re-encode (thumb 640 px, full 1600 px), encrypt every file per share (random 96-bit IV, AAD = share id
   ‖ path ‖ version), build the viewer, `upload-pages-artifact` (encrypted files only, `retention-days: 1`) +
   `deploy-pages`. Skips the deploy when every share's version is unchanged. Nothing is committed: unpublish really
   removes (copies already opened stay on those phones).
3. The publish template and scripts live here (pub-*.ts scripts and the umeway-publish workflow template under docs/ops, to come); the umeway repo
   copies the workflow.

## Viewer (`/trails/`)
Built from this repo (a separate static build; no service worker at `/`, none at all for now). Reads `#<secret>`,
derives keys, fetches the manifest (`?v=` no-cache), decrypts. Without a secret or on a failed decrypt: 「リンクを
確認してください」 only. JA/EN. List · map (MapLibre lazily, on the map tab only) · trail page (chart, write-up, access,
photos); no hike mode, adding or uploads. Photos: thumbs in the list, a full photo decrypted only on tap, ≤ 3 decoding
at once, blob URLs freed off screen, nothing decrypted kept in Cache Storage. CSP `<meta>` (`default-src 'self'`, the
tile hosts), `referrer no-referrer`. First load ≤ 150 KB gz JS.

## Relay hardening (also for today's links)
`POST /share` and `GET /himg|/img/<id>` answer before any Durable Object call when the account's day is past 60 % of
the Worker or DO requests (`cfUsage.ts`, isolate-cached), and limit one network per isolate. Only counted visits log a
`share` line.

## Not shared, ever
Health, money, guest-only data, `{p:}` values, who did what, YAMAP identity, other AllTrails users' photos (the bundled
guide photos; Wikimedia ones only with their credit).
