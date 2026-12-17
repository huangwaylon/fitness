// A visitor's shop (visitorRoles.ts `shop`: Gracie's fine furniture, Wardell's any): a few pieces of the shop's own price
// list (contract/stock.ts buyPrice: NH's ÷20), seeded by the date and the visitor, never one in today's stock or one
// had by the day's start (shop/stock.ts foundBefore: from SHARED_FROM the island's, never a free piece), so the phones see the same. Bought as the shop's are
// (shop/stock.ts buyPiece with this offer as the stock: the record checks the price and the かいがら). Loaded with its
// sheet (VisitorShop.svelte), never in the island's first load (the price list).
import { BUY } from '#lib/contract/buyPrices.ts';
import { stockOf } from '#lib/contract/stock.ts';
import { freePieces, packOf } from '../shop/stock.ts';
import { sharedOn } from '#lib/contract/owned.ts';
import { shuffle } from '#lib/random.ts';
import { ISLAND_SEED, dayRand } from '#lib/world/daySeed.ts';
import type { SpecialId } from '#lib/world/visitorRoles.ts';

/** How many pieces a visitor brings, and the dear pool's least price (かいがら). */
const OFFER_N = 6;
const DEAR = 500;

export function offerOf(id: SpecialId, pool: 'dear' | 'any', date: string, found: ReadonlySet<string>, seed = ISLAND_SEED): string[] {
  // (from SHARED_FROM the island's stock, and never a piece everyone places for free: contract/owned.ts)
  const isl = sharedOn(date), never = isl ? freePieces() : new Set<string>();
  const today = new Set(isl ? stockOf(date, found, packOf, { pad: true, never }) : stockOf(date, found, packOf));
  const all = Object.keys(BUY).sort().filter((c) => !found.has(c) && !today.has(c) && !never.has(c) && (pool === 'any' || BUY[c] >= DEAR));
  return shuffle(all, dayRand(date, `guest-shop:${id}`, seed)).slice(0, OFFER_N);
}
