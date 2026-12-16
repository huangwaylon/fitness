# The 3D island's assets (NH's models for every island art key)

The island draws NH's own models: manifest `app/src/lib/components/world3d/assets.json` (typed in `world3d/assets.ts`),
art key → model in `scripts/world3d-assets.ts`. Converted GLBs ship on the site; the raw export never enters the repo.

## How they're made
Source: NH's 2.0.0 export (archive.org `acnh-2.0.0-models`) in `~/Downloads/acnh-2.0.0-models/Model`; folders by exact
name (`scripts/nh-folders.ts`).
- `NH_MODELS=… npm run world3d:models [-- --only=critters/,finds/]` (`scripts/world3d-models.ts`): one WebP per
  material (128 px small, 256 furniture, 512 tent and countdown board), merged, gltfpack, triangles capped (critters
  2,500, visitors 4,000) → `app/static/room/world3d/<kind>/<id>.glb` (cached on first use, never at install).
- **Then `npm run world3d:ktx2`** (`scripts/world3d-ktx2.ts`): the island draws KTX2 (`world3d/ktx2.ts`, ASTC on
  iPhone, transcodes in IndexedDB); WebP albedos move to fallback packs `static/room/tex/webp-*.pak` (`scripts/glb-webp.ts`,
  the only copy; for `?ktx2=0` or a failure). `world3d/ktx2.test.ts` fails until rerun; `CAPS` shrinks far-only textures.
- See-through two-sided parts are two meshes (`world3d/sides.ts`).
- **Validation:** `node scripts/world3d-sheet.ts [-- --only=bug,fish] [-- --night]` → `/tmp/world3d-assets/`;
  `world3d/assets.test.ts` holds each kind's `budgetKb` and 15 MB in all; the editor's `?check` lists undrawn kinds
  (docs/island-layout.md "The editor"). NH's 2D icons: `npm run icons:nh` (`scripts/nh-icons.ts`).

## Rules
- **Scale**: furniture at world.ts `DECOR_U` (3u a model unit); critters and visitors at the villagers' 5.4.
- **Colour**: gray albedo + gradient materials take the gradient's row (no tint). Ice (the Frozen series) maps the
  row's lightness onto `ICE_RAMP` with a faint cool emissive, no transparency (`scripts/room-models-page.js` iceOf).
- **No animation** in NH's files: idle motion is the runtime's; effects are small stylised meshes
  (`scripts/world3d-fx.ts`, `fx/*`); rain and snow shaders (`world3d/precip.ts`).
- **Winter looks** (Dec 11 – Feb 24): NH's hidden snow layer (`mWinterSnow`, converted white), drawn by `snow: true`
  on a copy of the model: `-winter` keys (trees, goal trees as the snowy oak); `museum-winter` / `shop-winter` in
  models.json; the homes' `<family>-snow.glb` (`npm run homes:models -- --snow`). Same textures (one KTX2 pack); only
  one look is fetched.
- **Split parts** (`split`): the weight bench's `bar` (`world3d/benchBar.ts`).
- **Packs** (`PACKS`): one GLB a tab under `static/room/world3d/decor/`, members as named nodes (assets.ts packKey),
  found by catalog.ts `packed`, never assets.json.
- **The garden** (`GARDEN`; docs/island-layout.md "Fences and the garden"): packs under
  `static/room/world3d/garden/` (`world3d/garden.json`), loaded only when the island has a garden.

## The museum
`npm run world3d:models -- --museum` → `static/room/museum/`, `museum/models.json`: tanks, props, floors, walls;
exhibits in packs (22 fossil, 43 artworks in `art-*`, tank variants), each fetched whole once on show (Pages ignores
Range).

## The rooms' catalogue
`npm run room:models` (`scripts/room-models.ts`; `-- --new`): every NH houseware, miscellaneous, wall, ceiling piece,
rug, gyroid and catch tank; remake patterns (`scripts/room-pattern.ts`); critters fitted into tanks (`fitCritter`).
**Wallpapers and floors**: overlays flattened (`AlbOry`, `AlbEx`), glow (`Emi`) lit in the dark (engine.ts `glows`). Lamps: `-- --emitters` writes each light's `e`. The outdoor catalogue
reuses these (docs/island-layout.md "The outdoor catalogue").

### Room packs
`scripts/room-packs.ts` (`--unpack` → `.cache/room/`): everything past the starter set and the ずかん's is packed into
`static/room/pack/<group>[-k].<hash>.pak` (≤ 64 KB; tab icons ≤ 160 KB), the only copy; places in
`tent/more.json`; fetched whole once (`tent/roomPacks.ts`). A day's stock keeps a pack's pieces together
(contract/stock.ts `UNITS_FROM`).

### Our own pieces
`scripts/room-own.ts`: an NH piece made ours with our picture (`design/room/<code>.png`, `room-own-letters.py`) or
digits (`room-own-digits.py`); GIFTS (tent/items.ts) makes it a find. Codes `f9xxxx` (wedding board, the 2026/2027
arches).

## Seats and beds
`npm run room:seats` (`scripts/seat-anchors.ts`, `scripts/room-surfaces.ts` seatOf, bedOf, OVERRIDES) →
`villager3d/seats3d.json` (the island's, its first load), `tent/seats-own.json` + `seats-more.json` (the rooms';
tent/seats.ts `seatShape`; seats3d.ts `Shape`); `anchorsOf(shape, place)`, `v.sitAt(anchor)`; `tent/seats.test.ts`
checks 4 facings. Lids and moving parts: `tent/lid.ts`, `tent/uses.ts`; bath floors `scripts/inner-floor.ts`.

## Villagers and visitors
`scripts/villagers3d-models.ts` → `app/static/room/villagers3d/<id>.glb` (458, ≤ 100 KB), posed in code, loaded on
their day; `VISITOR_ONLY` keeps visitors out of the picker.

## Players
Parts (`scripts/players3d-models.ts`; runtime [players.md](players.md)) ship as 44 packs
`app/static/room/player/<home>.<hash>.pak` (`npm run player:packs`, `scripts/player-packs.ts`, `player3d/packing.ts`,
`lib/packPlan.ts`), places in `parts.json`: `everyday` (body, いつもの), `face`, `hair`, first-closet garments per slot
(≤ 256 KB), `more-<slot>`, `webp` (≤ 1.2 MB); cut by `lib/packStore.ts`; offline an unfetched part draws as いつもの.
The only copy: `-- --unpack` → `app/.cache/player/`; `player3d/parts.test.ts` checks every place.
Hair only: `NH_MODELS=… node scripts/players3d-models.ts --all --hair` bakes the 53 hair meshes again into the packs as
they are (every other file byte-identical; the dump's PlayerHair37–47 not added). Source: release `sources-2026-11-10`,
streamed (`gh release download … -O - | zstd -dc | tar -x --include '*/Model/Player*' …`): ~2.5 h on this uplink,
nothing of the archive kept. A hairstyle's `mHairSkin` carries its skin share in the alpha (player3d.ts
`hairSkinMaterial`; an undercut's shaved layer the hair colour whole). Open: at a UV island's edge the mask's filtering reads the texels outside it
(skin share 0), a thin hair-coloured line where 34's sideburn fades to skin; the next bake should grow the mask past
each island's edge (the mesh's UVs rasterised in players3d-page.js, the alpha dilated a few texels).

## The inventory
Written by `npm run world3d:models` from assets.json.

<!-- assets:start -->
599 keys, 484 models, 6.27 MB in all.
Per kind and key (KB, loading, stand-ins): `assets.json` (`kb`, `keys`); the art with no model of its own and why (8 entries):
`NO_MODEL` in `scripts/world3d-assets.ts`.
<!-- assets:end -->
