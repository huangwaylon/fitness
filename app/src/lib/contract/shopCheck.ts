// The record's price check of the shop's events (docs/backend.md#events `sell` / `buy` / `buy_starts`): the relay's
// only (relay/src/store.ts), never the phones', so the buy price list (buyPrices.ts, via stock.ts) loads with the shop
// and never with the first load (deps.test.ts pins it); the shared money's check with it (contract/finance.ts finValid).
// The rows' shapes and the ledger are contract/shop.ts's. Pure.
import { isShopEvent, sellPrice, shopRowOf } from './shop.ts';
import { buyPrice } from './stock.ts';
import { FARM } from './farm.ts';
import { TALLY_PAST_DAYS, validEventData } from './record.ts';
import { finValid } from './finance.ts';
import { finBankOf } from './finBank.ts';
import { finRulesOf } from './finRules.ts';
import { isFinType, type FinType } from './finSlot.ts';
import { addDays, localDateAt, nextDay } from './tokyo.ts';
import type { LocalDate } from '../types.ts';

/**
 * Whether the record keeps this `sell`, `buy` or `buy_starts` now (`today`: the server's Tokyo date), cover aside
 * (contract/shop.ts shopRefusal): a sell at most n × its species' price (an app from before a price rise sells at its
 * own lower list; never above the record's); a buy at exactly its piece's price, from the stock of a day from TALLY_PAST_DAYS
 * before to tomorrow (a buy queued offline over midnights, a phone's clock a little ahead; 2026-11-21: from yesterday
 * only, one queued two midnights back was lost); starts at exactly theirs. Which pieces a day's stock holds depends on
 * the island's finds and the person's buys as of that day's start (contract/stock.ts, components/shop/stock.ts), so the
 * record checks it on no day, an old one or today's: the phones only offer the stock. A piece's price is its own,
 * whatever the day, and a piece is bought once (`owned`), so an older day buys nothing today's couldn't.
 */
export function shopPriced(type: 'sell' | 'buy' | 'buy_starts', d: Record<string, unknown>, today: LocalDate): boolean {
  const row = shopRowOf(type, d);
  if (!row) return false;
  if (row.type === 'reward' || row.type === 'adjust') return false; // (never a shop event's: SHOP_EVENTS)
  if (row.type === 'starts') return row.data.v === row.data.n * FARM.startBuy;
  if (row.type === 'sell') {
    const p = sellPrice(row.data.species);
    return p !== undefined && row.data.v <= row.data.n * p;
  }
  return row.data.price === buyPrice(row.data.item) && row.data.d >= addDays(today, -TALLY_PAST_DAYS) && row.data.d <= nextDay(today);
}

/** The money's check, a type each (contract/finSlot.ts FIN_TYPES: a new type without one doesn't compile): an entry, a
 *  recurring cost, the config (contract/finance.ts), a bank line (finBank.ts), import rules (finRules.ts: the shape
 *  written now alone). Here, not in record.ts, which the phones' first load holds. */
const FIN_CHECK: { readonly [T in FinType]: (d: Record<string, unknown>) => boolean } = {
  fin_e: (d) => finValid('fin_e', d),
  fin_t: (d) => finValid('fin_t', d),
  fin_c: (d) => finValid('fin_c', d),
  fin_b: (d) => finBankOf(d) !== null,
  fin_r: (d) => finRulesOf(d) !== null
};

/** The record's whole check of an event's data (`now`: the server's clock): contract/record.ts validEventData's, a
 *  shop event's prices, and the shared money's ops (FIN_CHECK). @public (relay/src/store.ts) */
export const validEvent = (type: string, d: Record<string, unknown>, now: number): boolean =>
  isFinType(type) ? FIN_CHECK[type](d) : validEventData(type, d, now) && (!isShopEvent(type) || shopPriced(type, d, localDateAt(now)));
