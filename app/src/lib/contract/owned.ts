// Whose a piece is (the user, 12-16: "lets get rid of player specific ownership of items … all players should have
// access to those items"): from SHARED_FROM a room piece anyone bought, found or was given is the island's: everyone's
// to place, gone from everyone's stock, a second buy of it refused (relay/src/storeShop.ts). The days before keep each
// person's stock as it was. Wallets, the pocket and 英語すごろく's games stay each person's. Pure, tiny: the tent's and the
// island's chunks read it without the buy prices.
import type { LocalDate } from '../types.ts';

/** The first Tokyo day the pieces are the island's. @public (relay/src/storeShop.ts) */
export const SHARED_FROM: LocalDate = '2026-12-17';

/** Whether a Tokyo day's pieces are the island's. */
export const sharedOn = (day: LocalDate): boolean => day >= SHARED_FROM;
