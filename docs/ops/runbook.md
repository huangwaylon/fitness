# Runbook

The relay (`relay/`, a Worker on the Free plan: deploy §8, the record §9, the log §11) and the app (a static PWA on
Cloudflare Pages, https://island-fund.pages.dev/). How it works: [backend.md](../backend.md). Code cites these
sections by number: renumber them together.

## 0. Scheduled work
Alerts: one issue per area, `Ops: <area>: <why>` (`.github/scripts/ops-issue.sh`), closed when healthy. its-bot
dispatches the workflows (`dispatch.ts`); schedules are the backstop. Every cron must be here; [brackets]: its name in
ボット → Jobs ([bots.md](../bots.md) "Jobs").

| Job | Cron (UTC) | Fired by (JST) | Does | Alert → label |
|---|---|---|---|---|
| relay tick [Server timer] | `15,45 * * * *` | Cloudflare | weather, wet days, place categories, catch-up | `relay_cron_stale` → `alert` |
| relay nightly [Nightly cleanup, Backup] | `0 18 * * *` | Cloudflare, 03:00 | `relay/src/nightly.ts`; the backup (§6); the dead-man's switch (`deadman.ts`) | `nightlyH`, `backupH` > 30 h → `alert`; `/health/log` unread 3 h → `Ops: alerting:` ([who watches](observability.md#the-alert); the App needs `issues: write`) |
| its-bot [Job trigger] | `*/5 * * * *` | Cloudflare | ITS watchdog; dispatches | `dispatch_stopped` → `alert`; `dispatch_failed` → `its-alert` |
| gym-bot | `7 * * * *` | Cloudflare | re-arms its alarm | `verdict_*`, `checks_stale` → `gym-alert` |
| health.yml [Server check] | `17 * * * *` | its-bot :15/:45 | §2; gym-bot's /status | `relay_down`, `site_down`, `log_down`, the log's → `alert` |
| its-health.yml [ITS bot check] | `23,53 * * * *` | its-bot :15/:45 | /health/its | `its-alert` |
| its-runner.yml | `7,37 * * * *` | schedule; 開始, the watchdog | the booker | its-health's |
| places-pull.yml [Google Maps sync] | `23,53 * * * *` | its-bot :15/:45 | §9 the list | failed twice → `places-alert`; `placesH` ≥ 3 → `alert` |
| places-details.yml [Place hours] | `41 19 * * *` | its-bot 03:30 | the details | failed, none in 48 h → `places-alert` |
| e2e-flake-hunt.yml [Flaky-test hunt] | `30 19 * * *` | its-bot 04:30 | testing.md "CI" | failures, `hunt_broken` → `flake` |
| e2e-webkit.yml [WebKit test run] | `0 22,10 * * *` | schedule, 07:00 and 19:00 | testing.md "CI" (the WebKit tier, macOS) | failed both tries, `tier_broken` → `flake` |
| kalori-scrape.yml [Chain menus] | `41 17 * * 2` | Wed 02:41; its-bot if missed | §13 | status.json |
| kalori-watch.yml | `29 */6 * * *` | schedule only | §13: late, stuck, the deploy | → `kalori-alert` |
| Deploy UI [Site deploy], e2e logic full [After-deploy checks], Relay checks [Relay deploy], ITS booker checks, Gym bot checks | — | a push | testing.md, §8; its-bot and gym-bot deploy themselves from main once green (its.yml, gym.yml `deploy`) | the red run, mailed |
| automerge.yml | — | a check's end on a Dependabot PR | merges it when every check is green (majors too: their own PRs), retrying a merge main moved under, dispatches relay.yml / pages.yml; no PR waits on a person | red: its failed jobs re-run once, then left open (an upstream peer range clears itself: the lagging package's bump changes the lockfile, Dependabot rebases, it merges green); a failed merge comments. A `.github/workflows` bump needs the App's token (secrets `GH_APP_ID`, `GH_APP_KEY`; the App with Workflows + Pull requests: write) |
| restore drill | — | by hand, monthly | §6 | — |

## 1. Deploy the UI
A push touching `app/**` runs *Deploy UI* (`pages.yml`, [testing.md](testing.md#ci-githubworkflowspagesyml)) with
repo secrets `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (*Cloudflare Pages → Edit*). By hand from `app/`: `npm run
build`, `npx wrangler pages deploy build-pages --project-name island-fund --branch main`. `404.html` is `index.html` on
purpose (the stale-chunk reload needs a real 404). The build fails on a file over 20 MiB or past Pages' 20,000 files with the 3,000 kept chunks (`scripts/pages-files.ts`; static/'s share: `lib/static-budget.ts`). Not served: re-run the job. Before a model change: `npm run bench`.

## 2. Check the backend
```sh
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/health                     # the Worker and the room
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/api --data '{"action":"health"}'   # the record
```
Both `{"ok":true,…}` (`health.yml` runs them). Red: one down, `dispatch_stopped` (its-bot's cron or App token,
its/README.md "GitHub App"), `relay_cron_stale` (`cronAt` > 2 h). Test: `gh workflow run health.yml -f
simulate=relay_down`. `/health`'s `wx` stale (`age` > ~35 min or `hours` < 30): `npm run logs -- --event cron.wx
--since 2d`, admin op `{"op":"wx","refresh":true}` (`relay/scripts/admin.ts`). Rows vs the plan: `npm run logs -- stats`.

## 3. Rotate a key
`openssl rand -hex 32` into the password manager; `npx wrangler secret put KEY_A` (or `KEY_B`) from `relay/`, `gym/`
and `its/worker/` (the old key fails at once); the person pastes it on the pairing screen and in their Shortcut's
**Key**; update the keys file (`~/.config/island-fund/keys`; `/admin` signs with `KEY_A:KEY_B`), `relay/.smoke-keys`
(`npx wrangler secret bulk .smoke-keys --env test`) and the secrets bundle (§6).

**A lost or given-away device:** rotate that member's key as above; it also ends any お金 app or desk paired with a
code (a code redeems for the member's own key, [finance](../finance.md#members-only)). Their other phones re-pair.

**`KEY_C`** (guest, relay only): `secret put` / `secret delete KEY_C` ends guest access. **`PLACES_KEY`** (§9): `npx
wrangler secret put PLACES_KEY` (and `--env test`), `gh secret set RELAY_PLACES_KEY`, a `PLACES_KEY=` line in the keys
file; delete it to turn the places path off.

## 4. A new epoch (rev)
`rev` (`e1`, `e2`, …) changes on a restore (§9) or `node scripts/record.ts rev`; every phone then refetches all rows.

## 5. When sync fails
「まだ設定されていません」: the build lacked `VITE_LIVE_URL` / `VITE_RECORD_URL`. Unreachable: §2, `npx wrangler tail`.
`unauthorized`: re-paste the key. `busy`: > 120 requests/minute (retried). `too_large`: > 1 MB, send a baseline in
chunks. Health numbers didn't move: the `uploads` audit ([shortcut §6](shortcut-health-sync.md#6-troubleshooting)):
```sh
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/api --data "{\"key\":\"$KEY\",\"action\":\"uploads\"}"
```

## 6. Backups
The record is the only copy of buys, settings and the shared money (`fin_*`, `fin_log`); health can be re-sent
([shortcut §5](shortcut-health-sync.md#5-one-time-baseline-optional)). The dump's tables: `relay/src/dumpTables.ts`
(`cal` before its marks `cal_mark`). PITR keeps 30 days.

- **The daily dump** (`relay/src/archive.ts`, 03:00): gzipped, age-encrypted to `ARCHIVE_RECIPIENT`, in release `dumps`
  of `huangwaylon/fitness-archive` (test `dumps-test`), 90 kept, logged `cron.backup`; with it the bots' state
  (its-bot `/its/status`, gym-bot `/gym/state` via `ITS_BOT`, `GYM_BOT`). Token: the GitHub App's
  ([its/README](../../its/README.md#github-app)); without it `no_token`. By hand: `node scripts/record.ts backup
  [--test]`; check `verify-dump [date]` (counts, the bots' state, fin_log against the dump's `finHead`); read: `gh
  release download dumps -R huangwaylon/fitness-archive -p <name>`, then `record.ts load` or `age -d -i
  ~/.config/island-fund/archive-age.key <name> | gunzip`.
- **トレイル's photos** (`relay/src/hikeBak.ts`, after the dump): not in it (up to 1 MB each); each picture once, in
  age-encrypted bundles of ≤ 8 MB (3 a night, a backlog the next) as `hike-photos-<at>-<id8>-<n>.json.age` in release
  `dumps-photos` (test `dumps-test-photos`), kept for good; the cursor in the record's storage (`hph_bak`). Fields `hph`,
  `hphN`, `hphKB`, `hphMore` on `cron.backup`. Restore after the dump's `load`: `gh release download dumps-photos -R
  huangwaylon/fitness-archive -p 'hike-photos-*'`, then `record.ts photos-load <files…>` (idempotent).

**Restore:** a bookmark from before the bad change (§9), or `load <file>` into an empty record, then `rev`; then
`fincheck` ([finance runbooks](../finance-runbooks.md#restore): a digest drift stays till understood and `ack`ed);
re-check the 共有 page's links (a restore revives links turned off since); then each phone opens once online and syncs
before anyone edits on one left offline (the dump keeps no replaced op's id: a long-queued resend would count as new).
**A bot:** from its decrypted file (`rm` it
after), its README's "Operations".

**The restore drill** (monthly, this Mac, ~3 min; the decrypted record never leaves it): in `mkdir -m 700
/tmp/restore-drill` put throwaway `KEY_A=`/`KEY_B=`/`KEY_C=` in `keys` and the newest record, `its-`, `gym-` files;
from `relay/` run `npx wrangler dev --local --persist-to /tmp/restore-drill/state --port 8790 --ip 127.0.0.1
--env-file /tmp/restore-drill/keys`; with `env -u KEY_A -u KEY_B -u KEY_C RELAY_ORIGIN=http://127.0.0.1:8790
KEYS_FILE=/tmp/restore-drill/keys` `load` it, then compare `counts` (`events` ~1 % fewer), `wallet`, `shopcheck`,
`decorcheck` and `fincheck` (slots and digest) with live. Bots: `wrangler dev --local --var MODE:off` in
`its/worker/` (8799) and `gym/` (8798) with `KEY_A`, `ITS_RUNNER_TOKEN`, `GYM_TOKEN`; restore, read back equal. Then
stop all, `rm -rf /tmp/restore-drill`.

**The secrets bundle:** `~/.config/island-fund/secrets-bundle.age` (600) holds every Worker and Actions secret this Mac
has, encrypted to `archive-age.pub`; remake after a rotation (`sh relay/scripts/secrets-bundle.sh`). Not in it
(reissue): `HEALTH_TOKEN` ([observability](observability.md#the-alert)), `CLOUDFLARE_API_TOKEN`, `ITS_IMAP_USER` /
`ITS_IMAP_APP_PASSWORD` (a Gmail app password), `ITS_ADDR` … `ITS_ZOKUGARA`.

## 7. Refresh the official art
From `app/` (needs `cwebp`): `npm run assets:fetch` (`SPECS` in `app/scripts/fetch-assets.ts`), `npm run
catalog:build`, `NH_MODELS=<models dir> npm run icons:nh`, `npm run art:models` (`JOBS` in `app/scripts/models.ts`, Chrome).
Never commit the model folder.

## 8. Deploy the live relay
**Automatic:** a push touching the relay (`relay.yml`'s paths ⊇ `relay-first.ts RELAY_PATHS`, `relay/test/paths.test.ts`)
runs *Relay checks*: `test` (step 1), then `deploy` (environment `relay`, newest pending wins): steps 2–3 unless live
already has the last relay commit. Secrets: `CLOUDFLARE_*` (§1, plus *Workers Scripts → Edit*), `RELAY_TEST_SMOKE_KEYS`
(`relay/.smoke-keys`; without it the smoke is skipped). **Redeploy:** *Run workflow*. **By hand** from `relay/`:
1. `npm ci`, `npm run check`, `npm run knip`, `npm test`.
2. `npm run deploy:test`, `npm run smoke` (every line `ok`).
3. `npm run deploy` (`scripts/deploy.sh` refuses uncommitted changes or a commit not on `origin/main`: migrations are
   account-wide). Then §2.

**Record check:** after the deploy, `/api` keyless `health`'s `schema_v` must equal `relay/src/schemaV.ts` (bump it with
a migration; `schema.test.ts` holds it to `MIGRATIONS.length`); else `wrangler rollback` and the run is red. A
migration that threw: `npm run logs -- --event do.error --since 1h`, fix forward.

**Is live main's?** After `git fetch`:
```sh
sha=$(curl -s https://island-fund-relay.island-fund-relay.workers.dev/health | jq -r .sha)
git merge-base --is-ancestor "$(git log -1 --format=%h origin/main -- relay app/src/lib/contract)" "$sha" && echo current || echo behind
```
*Deploy UI* runs it (`app/scripts/relay-first.ts`), waits 15 min, then fails `Relay behind`: fix *Relay checks*,
re-run. Never `wrangler delete`. **Roll back:** `npx wrangler rollback <version-id>` (migrations can't); the app: `git
revert` + push (`scripts/deploy-order.ts` refuses older runs) or Pages' *Rollback*.

## 9. The record
From `relay/`: `node scripts/record.ts <command>` with the keys file (§3; or `KEY_A=… KEY_B=…`, never on a shared
command line; `--test`; `RELAY_ORIGIN` + `KEYS_FILE` for a local relay). It signs `POST /admin`; its header lists
every command.

Its header explains each command; what to know before running one:
- `counts` (rows per table, `rev`, newest `at`, `schema_v`); `rev` a new epoch (§4).
- `bookmark [ms]`, `restore <bookmark>`: PITR, 30 days (`rev` only if the reply's `note` asks).
- `dump > file.json` (never in the repo), `load <file>` (into an empty record only), `backup`, `verify-dump` (§6).
- `shopcheck`, `decorcheck`, `ledgercheck`: running counts vs a full fold (`fix` takes the fold's); [the
  ledger](../backend.md#the-ledger).
- **Only when asked:** `adjust <A|B|G> <v> <note>` (a かいがら correction, [backend](../backend.md#shop-adjust)),
  `walletset` (backup first). `ledger-retire [dry]`: once, dump and `dry` first.
- `todo-migrate [dry]`: やること's lists folded ([todo](../todo.md#the-move-from-lists)); rerun after a `load`
  (a second run changes nothing). `tomb-prune`, `island-prune`: the 03:00 prunes now.
- `img-set` (a custom food's picture, 384 px, stripped), `inbody` (an InBody sheet), `held` / `promote` (held-back
  zeros), `fincheck [ack]` ([finance runbooks](../finance-runbooks.md#nightly-check)).

<a id="saved-places"></a>**Saved places** ([backend](../backend.md#saved-places)): `places-pull.yml` runs
`places-pull [--recent] [--force]` (signed with `RELAY_PLACES_KEY`); `places-ids` / `places-details <file>` feed
`places-details.yml` (docs/places.md "Details"); `places` runs a tick. Parsing broke (`cron.places` error): the last
good list serves; fix `itemOf`/`parseList`. `why=short` (a warning): an answer under 1 KB unreadable, Google's blip;
the next pull retries. Healthy: `/places/status` `syncedAt` < 35 min.

## 10. Pair a phone
Safari → https://island-fund.pages.dev/ → Share → **Add to Home Screen** *first*, then paste the key in the installed
app (it has its own storage). Then the Shortcut: [shortcut-health-sync.md](shortcut-health-sync.md) §2–4.
**お金's app** (a member's): 設定 → ホームに追加 in the island's お金 shows the steps and a code (5 minutes, once); open
https://island-fund.pages.dev/money/, Add to Home Screen, type the code ([finance](../finance.md#the-money-app)).

### The guest
The same with `KEY_C` (§3), no Shortcut. Send them:

> 1. iPhone の Safari で https://island-fund.pages.dev/ を ひらいて、きょうゆう → **ホーム画面に追加**。
> 2. ホーム画面の しまの貯金箱 を ひらいて、この キーを はりつけて **接続**：`<KEY_C>`
> 3. 設定 → 姿 で すきな すがたと なまえを えらんでね。

## 11. The log
[observability.md](observability.md): `npm run logs`, the checklist, the alert, `LOG_OFF`.

## 12. The bots
[gym/README.md](../../gym/README.md) "Operations"; [its/README.md](../../its/README.md) "Operations",
"Investigating" (Gmail is the ground truth); Chain menus §13.

## 13. Refresh Kalori
How it works: [food-data "Kalori"](../food-data.md#kalori). One run at a time; its-bot dispatches a missed week, and from the next day redoes a week not accepted on main (one default run a day at 18:41 UTC, `its kalori-catchup`: a red round, a held update, a fix merged since), so none waits on a person. Pause:
`gh workflow disable` both kalori workflows (cancel a queued retry too). The `KALORI_TAG` release must be published.

1. **Past the bands** merges anyway (no PR waits on anyone); status.json notes the bands. Reject a release: undo (2),
   `gh release delete <tag> --cleanup-tag`. **Held** (`tests`, `main_moved`): branch `kalori-update/<tag>`, no PR; the next
   day's catch-up redoes it on main as it is then.
2. **Undo an automatic merge:** `git revert` "Kalori: <tag> (auto)", push, `gh workflow run pages.yml --ref main`, then
   `GH_REPO=huangwaylon/fitness .github/scripts/kalori-status.sh undo --tag <tag> --fetch-py
   food-data/scripts/fetch.py --kalori app/static/food/kalori.json`.
3. **By hand:** `gh workflow run kalori-scrape.yml` (`refetch_before`; `-f wip_tag=kalori-wip-<name>` never
   publishes). **Locally:** bump `KALORI_TAG` in `food-data/scripts/fetch.py`; `python3 -I food-data/scripts/fetch.py
   kalori`; `python3 -I food-data/scripts/build.py kalori`; `cd app && npm run food:data && npm run verify`; commit.

**Alerts** (`status.json` on branch `kalori-status`; `kalori-alert`):

| Status | Do |
|---|---|
| `drift`, `nonut` | fix fixtures (`food-data/scripts/tests/fixtures/`) and parsers, bump `PARSER_VERSION` (`RECORDS_FROM` if records change); the next day's catch-up runs it |
| `limits`, `incomplete` | none: the retry round, else the next day's catch-up (recurring: lower `total_rate`) |
| `diff_gate` (> 15 % changed or 5 % gone) | none: held 48 h, the catch-up publishes it with `allow_big_diff` and it merges as past a band (the deploy check reverts on red Food data checks); sooner by hand: dispatch with `allow_big_diff` |
| `tests`, `main_moved` | held (1): the next day's catch-up redoes it (`main_moved` passes then); a red test stays red till fixed |
| `crash`, `publish`, `update`, `reverted` | the job's log, fix, dispatch or (3) |
| `deploy_failed` | `gh run rerun <id>` or undo (2) |
| `late` (none in 8 days), `stuck` (a run > 2 days, or `running` 8 h with no run) | `gh run cancel <id>` if stuck; dispatch |

## 14. The friends' site
`https://umeway.github.io/` ([sharing](../sharing.md#the-viewer), [its README](umeway-README.md)) reads the relay
live. Published by umeway's **Publish** workflow ([`umeway-publish.yml`](umeway-publish.yml)): nightly (03:17 JST) or
`gh workflow run publish.yml -R umeway/umeway.github.io`. Locally: `npm run build:pub && npx vite preview -c
vite.pub.config.ts`, open `/#<token>`.
