// What a pocket holds (docs/design.md "The shop", docs/backend.md#events `sell`): a tally key's kinds that sell. The
// critters (fish, bug, sea), the ずかん's beach finds (shell, the pearl among them; fossil; fragment), all counted in the
// day tallies since they first turned up, and the goods: what the island gives that the ずかん has no page for (wood, a
// branch, fruit, a mushroom, a weed, an egg, junk off the line), counted in the same tallies (`goods:<id>`) and never a
// `find`. Never a present's furniture or recipe (they're the ずかん's カタログ, and what one can place is もようがえ's), nor a
// message bottle (NH's: it's read, not kept). Shared by the record, the phones and scripts/shop-prices.ts; pure.

/** The tally kinds a pocket holds (a sell's `species` is `kind:id` of one of them, with a price). */
export const POCKET_KINDS = ['fish', 'bug', 'sea', 'shell', 'fossil', 'fragment', 'goods'] as const;
export type PocketKind = (typeof POCKET_KINDS)[number];

/** The goods: our id → NH's English name (the price list's row, scripts/shop-prices.ts). */
export const GOODS: Readonly<Record<string, string>> = {
  // a tree's wood (shaken out: island/treeShake.ts woodFall) and its branch
  wood: 'wood', softwood: 'softwood', hardwood: 'hardwood', 'tree-branch': 'tree branch',
  // a pulled weed (island/care.svelte.ts)
  weeds: 'clump of weeds',
  // the goal trees' fruit as picked up before 2026-11-16 (in the pockets as GOAL_GOODS now: pocketKey) and a palm's
  // coconuts
  apple: 'apple', pear: 'pear', peach: 'peach', cherry: 'cherry', coconut: 'coconut',
  // mushroom season's (world/mushrooms.ts), the rare one dug up
  'round-mushroom': 'round mushroom', 'skinny-mushroom': 'skinny mushroom', 'flat-mushroom': 'flat mushroom',
  'elegant-mushroom': 'elegant mushroom', 'rare-mushroom': 'rare mushroom',
  // Bunny Day's eggs (world/eggs.ts): dug up, off a balloon, on the line
  'earth-egg': 'earth egg', 'sky-egg': 'sky egg', 'water-egg': 'water egg',
  // junk off the line (world/critters.ts JUNK)
  boot: 'boot', 'old-tire': 'old tire', 'empty-can': 'empty can',
  // the field's (contract/farm.ts): a harvest's vegetables and the starts (the shop's かう, a dug-up plant)
  tomato: 'tomato', wheat: 'wheat', sugarcane: 'sugarcane', potato: 'potato', carrot: 'carrot', pumpkin: 'orange pumpkin',
  'tomato-start': 'tomato start', 'wheat-start': 'wheat start', 'sugarcane-start': 'sugarcane start', 'potato-start': 'seed potato',
  'carrot-start': 'carrot start', 'pumpkin-start': 'pumpkin start',
  // a snowboy's (contract/snow.ts): a perfect one's (or a person's first) to its builder, and one a day for talking to
  // a perfect one the three days after
  'large-snowflake': 'large snowflake'
};

/** The goal trees' fruit (island/FruitTree.svelte) since 2026-11-16, the user's economy review: goods of their own,
 *  priced here and not by NH's list (scripts/shop-prices.ts never sees them): a met goal's fruit (`goal-<fruit>`) 60
 *  かいがら, and the gold fruit of a day with all four met 150. The plain fruit picked up before is folded in as its
 *  goal's (pocketKey). Only the tree's owner picks them up (live-protocol.ts pickMaySend): one of each a day, the day's
 *  claim. */
export const GOAL_GOODS: Readonly<Record<string, number>> = {
  'goal-pear': 60, 'goal-peach': 60, 'goal-cherry': 60, 'goal-apple': 60, 'gold-fruit': 150
};

/** Whether `id` is one of the goods (NH's, GOODS, or the goal trees', GOAL_GOODS). */
export const isGoods = (id: string): boolean => Object.hasOwn(GOODS, id) || Object.hasOwn(GOAL_GOODS, id);

/** The plain goal fruit picked up before 2026-11-16 (`goods:apple`…) → the goal's own (GOAL_GOODS), the user's of
 *  2026-11-16: one row in うる, at 60. */
const OLD_FRUIT: Readonly<Record<string, string>> = {
  'goods:apple': 'goods:goal-apple', 'goods:pear': 'goods:goal-pear', 'goods:peach': 'goods:goal-peach', 'goods:cherry': 'goods:goal-cherry'
};

/** A tally key or a sell's species as the pocket counts it: an old goal fruit as its goal's (OLD_FRUIT), anything else
 *  as it is. The rows stay as kept (their tallies and sells, their かいがら); the record's fold and the phones' read
 *  them through this (contract/shop.ts caughtOf, sellOf, sellPrice), so an old build's sale of `goods:apple` takes
 *  from the same pocket. */
export const pocketKey = (k: string): string => (Object.hasOwn(OLD_FRUIT, k) ? OLD_FRUIT[k] : k);
