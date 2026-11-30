// The ledger's event types (contract/shop.ts re-exports them): a module of its own, so the write queue (sync/queue.ts)
// tells a ledger event without the shop's tables (a bare page that queues writes, /money, never loads them).

/** The shop's event types: a sale, a piece bought, a crop's starts bought. @public (relay/src/store.ts) */
export const SHOP_EVENTS = ['sell', 'buy', 'buy_starts'] as const;
export type ShopEvent = (typeof SHOP_EVENTS)[number];
export const isShopEvent = (type: string): type is ShopEvent => (SHOP_EVENTS as readonly string[]).includes(type);
/** The ledger's event types: the shop's (the sender's own), 英語すごろく's reward (its recipients') and the admin's
 *  correction (its person's). */
export type LedgerEvent = ShopEvent | 'sg_reward' | 'shop_adjust';
/** Whether a phone's event is of the ledger (a `shop_adjust` never is a phone's). */
export const isLedgerEvent = (type: string): boolean => type === 'sg_reward' || isShopEvent(type);
