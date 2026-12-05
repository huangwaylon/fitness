// The desk's older table import's names (desk/ImportPanel.svelte, importFormats.ts: both rewritten in お金 v3, then
// this file goes): the readers are contract/table.ts's, a statement's lines contract/sources/'s. Re-exports only.
import { sonyFutsu } from './sources/sony-futsu.ts';

export { decodeBytes, delimOf, parseTable, readDate, readYen } from './table.ts';
export { BANK_DATE, CURRENCY } from './sources/sony-futsu.ts';
/** A table's statement lines (the Sony format) in its order; its other rows counted. */
export const bankLines = sonyFutsu.read;
