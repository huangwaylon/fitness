# The island's layout (customisable outdoors, homes and interiors)

Schema, ops, nav and checks (`app/src/lib/layout/`, store `store/layout.svelte.ts`), the 3D ground and objects
(`world3d/terrain.ts`, `world3d/objects.ts`), the editor (the only place the island is arranged) and the homes.

## The grid
- **One tile = 30 world units** = one NH tile (world.ts `DECOR_U` = 3u a model unit); rooms use the same tile.
- **20 × 156 tiles** (`layout/grid.ts` `GRID`), x −90…510, z −90…4590, tile (c, r) at `−90 + 30c`, `r` growing away
  from the camera. Off the grid is sea; all-sea bands cost nothing. The extent comes from the layout (`model.ts
  extentOf`), never a constant.
- **Chunks of 8 × 8 tiles**, a terrain op's unit; ops allow 16 × 32 chunks, so the grid grows without a relay deploy.

## The island's size
`layout/resize.ts` `resizeEdge(layout, edge, ±n)` → `{ codes, blocked }` (the editor's 島 panel; one action, one
burst) moves an edge's land a tile out or in, keeping 2 tiles of sea round it and ≥ 6 across (the default 15 × 57
can grow to 152 rows). What's in the way moves to its nearest clear tile, `fixed` and biggest first; a stuck fixed
one blocks. The camera centres on the land (`model.ts midXOf`).

## The layout is data
`layout/model.ts` `Layout` (`codes`, `objects`, `homes`):
- **Terrain per tile**: code `kind × 4 + tier` (base 36). Kinds (`grid.ts KINDS`, never reordered): `sea`, `grass`,
  `sand`, `dirt`, `stone`, `brick`, `plank`, `river`, `pond`; tiers 0…3 (+40u each); cliffs and falls derived.
- **Objects** (`layout/catalog.ts` `KIND_LIST`: footprint, blocking, ground, height, icon, names): trees, goal trees,
  plants, rocks, lights, NH furniture, `board` and `kk-stool` (one each, used from the tile in front), bridges,
  stairs, homes, buildings, spots (`villager-a|b`). Each: `id`, `k`, tile `x, z` (lowest column and row), facing `f`
  0–3 (0 toward the camera), variant `s`.
- **Homes**: `home-A`, `home-B`, `home-G` (the guest's); placed as an object, the look a **style** (`layout/homes.ts`
  `{m, w?, r?, d?}`) only its owner sets; `(x, z)` is the door's tile.
- **The default** (`layout/default.json`): まえ (beach, lawn, goal trees), おく (campsite, pond, falls, forest). A
  phone's layout = the default + the record's ops (`layoutOf(entries)`).

## Ops (the record and the relay)
`decor` events/intents with a scope `sc`; per id: a removal wins, then the latest `at`, then G > B > A; the record keeps each
id's latest (`decor|<sc>|<id>`); an old phone ignores unknown scopes.

| `sc` | Op | Who |
|---|---|---|
| `o` | object `{id, at, k, x, z, f, s?, on?}` or `{id, at, rm: true}` (`on`: "Table tops") | A, B, G |
| `c` | terrain chunk `{id: 'c<cx>x<cz>', at, g}` (64 chars) | A, B, G |
| `r` | reset `{id: 'reset', at}`: older `o`/`c` void | A, B, G |
| `h` | home style `{id: 'hA'\|'hB'\|'hG', at, m, w?, r?, d?, f?}` | owner |
| `t`, `u`, `v` | the three homes' rooms (contract/tent.ts, `TENT_MAX` 120) | A, B, G |

- Enforced by `contract/layout.ts` `scopeMayWrite` (record) and `live-protocol.ts` `scopeMaySend` (the room, which
  relays ops live and keeps none).
- **A burst** (`week.sendMany`): one queue write, one rebuild; the room takes 20 at once, then `busy`.
- **Two edits on one tile**: only the later op's phone moves its piece aside (`layout/resolve.ts resolveMoves`). New
  ids `o<time><random>` (`model.ts newObjId`).

## Derived, never hand-made
- **Heights** (`layout/height.ts` `heightAt`, `fieldOf`): NH's rounded corners; stairs ramp, bridges arch.
- **Nav** (`layout/nav.ts`): half-tile grid, A*. Stairs only along their climb; an arch's posts block, its way
  through doesn't; today's empty seasonal spots don't (`fixedDecor.ts emptySpots`).
- **Arches over water** (`standLift`): a piece whose way through spans water stands on its posts' highest bank.
- **The visitors' stage** (`layout/spots.ts` `stageOf`): the plaza mark, else open grass near the middle; `washedUp`
  for Gulliver.
- **Validation** (`layout/validate.ts`), advisory: the record keeps what is saved. On the grid, on land, one tier (a
  way-through piece only by its posts, which may span water); solids never share ground, nothing on stairs or a deck.
  The default passes (layout.test.ts).
- **Diff** (`layout/diff.ts`): chunks, objects, homes.
- **The day's spots** (`spots.ts` `daySpots`): up to 15 weed and 8 dig spots on open grass, seeded by date;
  `beach.ts` buries 4 fossils there; none till outdoor kinds load. Open grass (`layout/clear.ts`) avoids tap areas,
  including the tiles behind a tall block.

## The 3D ground
- **Geometry** `layout/mesh.ts`, **distance fields** `layout/fields.ts`, **bands** `layout/bands.ts`: built in a
  worker, cached across launches; a change in session swaps new bands in when ready. Data is tiles; only drawn
  coast, beach, water and path edges are round.
- **The river's turns** (`layout/river.ts`): drawn as straights and arcs; gameplay goes by tiles.
- **Baked on the GPU** (`world3d/terrain.ts`): bands of 8 rows, 4 draws, culled; ≤ `BAND_BUDGET` baked
  ([perf](ops/perf.md)); the season rebakes.
- **The water**: sea, NH's swash (`layout/swash.ts`), rivers and falls (`FRESH_FRAG`); textures `npm run
  terrain-textures`. Bridges and inclines: `npm run homes:structures`, `world3d/structure.ts`.

## The editor
`/editor/` (`components/editor/EditorPage.svelte`, its own chunk, never precached): unlinked, noindex, anyone paired;
`?demo` on the made-up island.
- **Tools:** plan, select/drag, terrain brush, cliff tier, palette, 回す · 複製 · 削除; ⌘Z one action; each action
  sent at once. Delete never takes a goal tree, home, spot or one-off; the ghost is green only where it may stand;
  ⌘V pastes all or nothing. Kanji names (`layout/labels.ts`; the world keeps kana), searched by kanji, kana, romaji,
  English.
- **Two layouts:** desktop, palette | plan | 3D; ≤ 760 px (iPhone), the plan full-bleed with a dock (選択 置く 塗る
  崖 川 島), 3D off by default, 44 px controls; a tap acts, one finger drags or pans, two pinch (`planFingers.ts`).
- **3D preview** (`?view=orbit…` or `?view=phone`): the island's own builders (`world3d/built.ts`), ≤ 30 fps; an
  undrawn kind fails `world3d/previewDraw.test.ts`, and `?check` lists them.
- **Files:** JSON export/import; 最初の島に戻す (the `r` op, home looks kept).

### The river tool
`layout/riverPath.ts`, `editor/RiverTool.svelte` (川の道, phone 川, key R): the main river as knots, saved as
**tiles** (`c` ops plus `o` ops for what moved, one burst), so old builds and caches follow it.
- Knots from the tiles (Douglas-Peucker, ends and falls pinned); unmoved segments keep their tiles, moved ones are
  4-connected straight lines, 1 tile wide; cliffs never change. Old tiles become the commonest ground around;
  bridges are re-placed across a straight run.
- Red blocks ✓: end not at tier-0 sea or a pond; uphill; a fall not straight down a cliff; touching other water;
  through fixed things, stairs, fields or doors; outside 4–120 tiles. Amber: pieces moved aside, a bridge unplaced,
  the mouth or clifftop fish lost. The partner's change offers 読み直す.

## Homes
- **Catalogue** (`layout/homes.ts`, `homes.json`; `npm run homes:models`, `-- --atlas`): `campsite`, `tent-n`,
  `tent-p`, `house` (wall `w`, roof `r`, door `d`); a player house's size follows its room (`exteriorOf`).
- Drawn by `world3d/home.ts buildHome(style, base, winter)` (winter: homes.json `snow`), placed by
  `world3d/objects.ts homePlaces`. 家を変える (`homes/HomePicker.svelte`): owner only, sends `h` with its turn `f`.
- **The rooms** (`routes/tent/?home=B|G`, `store/tent.svelte.ts` `rooms`): anyone enters and arranges (design.md
  "Whose room"); every piece anyone bought, found or was given is the island's to place (`contract/owned.ts`
  `SHARED_FROM`; design.md "The shop"); presence
  `store/where.svelte.ts`.

## The island's buildings
Museum and shop: group `building`, 7 × 4, one each, `fixed` ([design](design.md#the-shop)). The door is the front
edge's middle (`model.ts doorOf`), kept clear; a tap walks in (`world/layoutWorld.ts` BUILDINGS).

## Fences and the garden
`layout/garden.ts`, `world3d/garden.ts` (lazy, `world3d/garden.json`; icons `npm run icons:garden`). `GARDEN_KINDS`:
NH fences, six crops, garden flowers, as `o` ops. A fence blocks and joins neighbours; garden crops grow by date,
unwatered; flowers always bloom. **Fields** (kind `field`): [farming.md](farming.md).

## The outdoor catalogue
NH's outdoor housewares, miscellaneous and gyroids (394, kind `nh-<code>`): `npm run catalog:outdoor` →
`layout/outdoor.json`, rerun after room-models (`layout/outdoor.test.ts`). Drawn from room models
(`world3d/outdoorModels.ts`); `layout/outdoor.ts` loads only for an `nh-` piece or the editor.

## Table tops
Small things on surfaces as in rooms (`lib/surface.ts`, `layout/tops.ts`): the thing keeps its tile and names its
surface (`on`); a moved table carries them (`carryTops`).

## Phone editing
`components/editor/IslandEdit.svelte` (`/editor/?view=phone&edit`; `&cam=<z>`, `&preview=0` for e2e): the island's
もようがえ, the tent's tray way (place, drag, ↻, ✕, ✓, 片付ける); objects and the visitors' marks, anyone; terrain
stays the desktop's. The game itself has none.

## How the 3D island reads it
**API for the 3D scene:** the pure functions above, the store (`layout.current`, `on(fn)` with a diff, `apply(ops)`),
`buildGround(layout, { renderer, look })`, `placeObjects(layout, day)`.
Live changes rebuild only what changed; camera ends from `extentOf`. Gameplay: `island/site.svelte.ts` →
`world/layoutWorld.ts worldOf(layout)` → `setWorld`. Walks: `nav.ts walkNav()` for taps, `walkGraph.ts` for idle;
decor tap areas `island/decor.svelte.ts`.
