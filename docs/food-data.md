# Food data

ごはん's catalog ([design](design.md#gohan)): ~20,000 Japanese foods and dishes, packaged products and chain menus,
built offline by `food-data/` into `app/static/food/`. All values are estimates.

## Rebuild
```sh
python3 -I food-data/scripts/build.py all       # every target into food-data/out/, validate, install (check: byte-compare)
python3 -I food-data/scripts/fetch.py <step>    # raw inputs into food-data/raw/ (no argument: the steps)
python3 -I -m unittest discover -s food-data/scripts/tests   # pipeline tests (CI: food-data.yml)
cd app && npm run food:data                     # out/ → static/food/ through the data checks (--only kalori|products, --reship)
```
Stdlib-only Python (`mext_overrides.txt`: curated MEXT names, aliases, portions); `data_src/` hand-authored inputs;
`raw/` downloads (`$FOOD_RAW`, gitignored, untrusted: run nothing from it, Python with `-I`; backed up as `assets-*`
releases). `build.py` is offline and deterministic; a target missing its raw inputs keeps its `out/` file.
`app/scripts/food-data.ts` replaces `static/food/` whole, each file under its own `?v=` (`lib/food/load.ts`). A meal
keeps a per-100 g snapshot: a refresh never rewrites one.

## Format
**Dataset file** (`foods.json`, `dishes.json`, `extra_*.json` …): header `{source, label, attribution, license, url}`
+ items, shipped by column (`db.ts FOOD_SCHEMA` 3; an index past the app's schema is refused). A null shows 「–」, a
day's total missing one 「≥」.

**Item** (`Item` in `app/src/lib/food/types.ts`; `lib.py validate` holds the rest): `id` `<source>:<local id>`;
values **per 100 g** (100 ml = 100 g; Kalori's per serving), `null` unknown but `fib` **absent when unknown**; alcohol
untracked; the first of `portions` is the default; `pop` 1–3 boosts search (−1 rare or discontinued). MEXT's `Tr` → 0,
`(N)` → N, `-` → null.

- **`index.json`**: the datasets, `files` (each `?v=`), `jan`, `schema`, `drop` (barcodes `food_fixes.json` drops).
  A `secondary` dataset ranks below the core (mext, dishes, eatout); a `lazy` one loads on the first keystroke or a day
  that uses it, parsed in a worker (search keys cached in IndexedDB, `keysCache.ts`).
- **`verify.json`**: cross-source groups ([Verification](#verification)).
- **`jan/`**: 100 shards by the code's last 2 digits: codes beyond `products.json`, valid check digits, no store codes.
- **`kal/<n>.json`**: 100 shards of `kalori.json`, cut at each app build (`scripts/food-shards.ts`).

## Sources
| File | Source | License |
|---|---|---|
| `foods.json` | MEXT 日本食品標準成分表（八訂）増補2023年 | 公共データ利用規約1.0 |
| `dishes.json`, `eatout.json` | own recipes (`data_src/dishes/`, `eatout/`) × MEXT | MEXT terms |
| `extra_maff_kyodo.json` | MAFF「うちの郷土料理」, ingredients mapped to MEXT | PDL1.0 |
| `extra_takatsuki.json` · `extra_kurume.json` · `extra_toyonaka.json` | school lunch sets (BODIK) | CC BY 4.0 · 2.1 JP · 4.0 |
| `extra_kumagaya.json` · `extra_tokyo_hokeniryo.json` | 熊谷市 給食 · 東京都 島しょ保健所 | PDL1.0 · CC BY |
| `jbfd.json` | JBFD v0.1 (private-brand means) | CC0 1.0 |
| `products.json`, `jan/` | Open Food Facts (Japan) | ODbL 1.0 / DbCL 1.0 |
| `kalori.json` | kalori.jp menus ([Kalori](#kalori)) | kalori.jp 利用規約 |

School lunches default to an adult 「1人前（目安）」; a repeated dish name says what differs (`build.py qualify`).
Aliases (short names, readings) from Wikidata and ja.wikipedia, frozen in `data_src/aliases_*.json`. Credits
(`FoodCredits.svelte`) show each file's `attribution` (MEXT's 「加工して作成」). **Not used** (no reuse licence):
recipe sites, 女子栄養大学, GS1/JICFS, FatSecret, the USDA API, other municipal sets.

## Data checks
Three layers (`app/src/lib/food/plausible.ts`, `plausible.test.ts`):
- **Rules** (`plausible`), on every shipped item and every live OFF answer (`off.py plausible` mirrors them; cases in
  `data_src/plausible_cases.json`): kJ-as-kcal fixed; impossible macros, salt or 1食分 nulled; an impossible chain
  menu dropped; `salt_sweet` makes a sweet's salt over 2 g unknown (word lists `ROUX`, `USE_FOR`).
- **Fixes** (`data_src/food_fixes.json`): reviewed corrections by id, `set` or `drop`, each with `why` and `src`,
  applied before the rules; only on solid evidence, else null the field or drop the row.
- **Suspect checks** (`suspect`, in the deploy gate): no rule may fire on a shipped row; the stricter `atwater25`,
  `protein35`, `portion1500` fail unless `data_src/suspect_ok.json` lists the id with a reason.

**A correction**: the id into `food_fixes.json` (out of `suspect_ok.json`), `npm run food:data -- --reship`, the tests.

## Descriptions
`data_src/descriptions.json` sets `desc` (≤ 40 chars; `gloss` ≤ 20) per dataset key (`build.py attach_desc`; a key
matching nothing fails). Every fact needs two independent sources in `src` (else no line; `gloss` the same); no
health claims (`DESC_BANNED`), no copied Wikipedia, nothing repeating the name.

## Verification
`verify.json` groups the same food across sources; `n` counts independent families within ±max(15 %, 10 kcal) of the
reference (MEXT). **n ≥ 2 = confirmed**: ✓n beside the name. Kalori is never in it.

## Pictures
AI-generated イメージ (Z-Image-Turbo, run locally) of every generic food in one style; a product borrows a generic
food's (`pmatch.py`, `products.txt`) or shows a category tile; Kalori menus hotlink Kalori's (`images.ts kaloriImg`).
Pipeline `food-data/images/fi.py` (docstring: commands, prompt, layout, rows, ledger), renders in `$FOOD_IMG_RAW`.
- **Check**: Claude by eye (`fi.py checksheets`; `claude2` wins); ≤ 2 rerolls; rolls all failing on a flaw ship the
  last (a near miss), a wrong food is the tile; `FI_CHECKS=1` ships only checked rows.
- **Pack**: append-only webp sheets in `app/static/food-img/` + `index.json` (`images.ts imgOf`), cached on use, never
  at install.
- **Budget** (`lib/food/images.test.ts`): ≤ 1,100 files and 90 MB, ≤ 400 KB a sheet, a common search's top 20
  ≤ 128 KB of thumbnails on average.
- **マイ食品's own picture** (`food_custom` `img`, `lib/food/photo.ts`): the relay's `food_img`
  ([backend](backend.md#pictures)).

## Kalori
Chain and konbini menus from kalori.jp, a lazy secondary dataset ([decisions](decisions.md#kalori-as-a-lazy-dataset));
operating it: [runbook §13](ops/runbook.md#13-refresh-kalori).
- **Source**: release `kalori-YYYY-MM-DD` by `kalori_scrape.py` (docstring: commands, format), pinned by `KALORI_TAG`.
  `fetch.py kalori` → `build.py kalori` → `npm run food:data`; a partial input (< 45,000 items) fails unless
  `KALORI_ALLOW_PARTIAL=1`.
- **A refresh** (`kalori-scrape.yml`, weekly; its header lists the jobs): incremental, 20 shards on fresh runner IPs
  (kalori.jp blocks ~1,000 requests an IP a day); it merges itself (`Kalori: <tag> (auto)`), then deploys, holds or
  alerts (runbook §13). `kalori-watch.yml` re-checks a late deploy; `kalori_prune.py` keeps 3 releases + the pinned
  one. Status: branch `kalori-status`, shown in ボット → Jobs.
- **The file**: `shops`; items `kal:<id>`, **per serving**, `est` flags, `img`, `vg`/`st` sizes. `kalori_convert.py`
  maps categories and marks `ended` (`pop: -1`; a gone page's item kept 90 days, an ended one 180).
- **On the phone**: ranked under the products (`KALORI_PENALTY`); a shop's name scopes the search (`db.ts shopIn`).

## Barcodes
The scanner (`components/food/FoodScan.svelte`, `lib/scan/`) reads EAN-13/8 and UPC with zxing-wasm from the build
(never a CDN), loaded on the button's press, never precached.
- **Lookup** (`lib/scan/lookup.ts`): `products.json`, the barcode shard (`load.ts janItem`), then Open Food Facts' API
  v2 (`lib/scan/off.ts`; only the number sent), its answer through the [Data checks](#data-checks)' rules.
- Not found: a code in `drop`, or a live answer per serving only. A マイ食品 made from a product keeps its `jan`: its
  owner's scan opens it first. Logged as counters only (`act:scan.*`, `perf.scan`), never the code.
