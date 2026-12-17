// The its lib tests' shared fixture (draft.test.ts, hotels.test.ts, bookings.test.ts, view.test.ts): the contract's
// example status at 2026-11-13 12:00 JST, FY2026's seasons, a draft searching the whole roster.
import example from '../../../../its/contract-example.json';
import type { ItsStatus } from './contract.ts';
import { parseStatus } from './client.ts';
import { ROSTER } from '#lib/its/roster.ts';
import { draftOf, type Draft } from './draft.ts';

export { example };
export const jst = (s: string) => Date.parse(`${s}+09:00`);
/** 2026-11-13 12:00 JST. */
export const NOW = jst('2026-11-13T12:00:00');
export const TODAY = '2026-11-13';
/** The seasons as FY2026's pages give them (the real table gains a row each fiscal year; 2027 stays unknown here). */
export const FY2026 = { 2026: { summer: ['2026-07-01', '2026-09-30'], winter: ['2026-12-19', '2027-03-31'] } } as const;
export const STATUS = parseStatus(example.status)!;
export const status = (over: Partial<ItsStatus> = {}): ItsStatus => ({ ...STATUS, ...over });
/** The example's settings as a draft, searching the whole roster (the example's own list is two names). */
export const draft = (over: Partial<Draft> = {}): Draft => ({ ...draftOf(STATUS.settings), search: ROSTER.map((r) => r.name), ...over });
