# Players

How each person looks: an NH human player from an NH-style closet, or a roster villager. Prefs `look` and
`savedLooks`: [backend.md "Events"](backend.md#events); pipeline: [world3d-assets.md "Players"](world3d-assets.md#players);
menu entry: [design.md "すがた"](design.md#sugata).

## Who is drawn
A **player** (`player3d/player3d.ts` createPlayer) or a **villager** (`villager3d` createVillager, the `villager`
pref), both a `Villager3D`; `person3d/person3d.ts` builds a person's look (`store/look.ts` lookOf), swapped when the key
changes. Members wear their player by default, the guest its villager until it picks a player look; visitors
are always villagers.

## The look
`contract/look.ts` (pure, shared with the relay; its header and `PlayerLook` list the parts and checks). Two prefs,
each the sender's own: `look` (none = いつもの) and `savedLooks` (コーデ; `LOOK_LIMITS`: 20, names ≤ 12 characters).
**いつもの is code, never stored** (`DEFAULT_LOOKS`; A's and B's from `app/design/avatar/render/outfits/`; the guest's
is its villager). The phone reads an unknown part as いつもの's and never sends one. No part is gated.

## The closet
`look/closet.ts` over `player3d/parts.json`: all free (the shop sells no clothing); NH's wear rules; curated colours
(`closet.ts` COLOURS); parts that clipped are out (`app/design/avatar/closet/excluded.json`).

## Portraits
`player3d/portrait.ts` draws a head with a renderer the page already has (never a second WebGL context);
`look/portraits.svelte.ts` keeps 24 in localStorage.

**The pickers' pictures** (`look/shots.svelte.ts`, `look/LookShot.svelte`): every hairstyle, eye, mouth, nose and
blush tile is the user's look wearing that option (`portrait.ts` frames `hair`, `face`), drawn through the stage's
renderer by a player of its own (`preview3d.ts` shot, made ready as a finger comes down on 髪 or 顔: `warmShots`; read back without a GPU
stall, `portraitAsync`) for the tiles near view only, highest first, a frame between batches; kept for the visit as
blob URLs (by what shows in the frame: a new hair colour or skin draws them again),
all let go of when すがた closes. No 3D (and the logic tier): the old numbers and names.

## The dresser
設定 → 姿 opens すがた (`look/LookPage.svelte`): the stage, six tabs, no foot bar.
- **The stage** (`look/LookStage.svelte`, `LookPreview.svelte`, `preview3d.ts`): drag to turn; a status pill (いつもの, a
  コーデ, アレンジ中, 住民); 元に戻す once changed; the level's only WebGL context, alive while it is open.
- **The tabs** (`look/tabs.ts`): コーデ · 顔 · 髪 · 服 · 小物 · 住民 (`look/VillagerGrid.svelte`); opens on コーデ if any,
  else 服.
- **Villagers**: worn like a piece; the first human pick returns to the player with this visit's edits.
- **Saving**: `look` sent once on leaving (‹, ✕, Esc, hide) with 取り消す, `villager` first when one was picked (the
  guest's villager is its いつもの: `villager`, then `look: null`); コーデ edits go out as made.

## Assets
Body, joints, head anchors: `player3d/player3d.ts`; poses and the 16 eye / 9 mouth frames: `player3d/tune.ts`;
conversion `scripts/players3d-models.ts`; render harness `app/design/avatar/render/`.
