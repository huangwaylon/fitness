// The source adapters by format (contract/sources/source.ts), and a table's format told from its rows. Pure.
import type { FormatId, Source } from './source.ts';
import { sonyFutsu } from './sony-futsu.ts';

export type { FormatId, Source, SourceLine } from './source.ts';
export { sonyFutsu };

/** Every format an account names (contract/bankKey.ts ACCOUNTS), its adapter. */
export const SOURCES: Readonly<Record<FormatId, Source>> = Object.freeze({ 'sony-futsu': sonyFutsu });

/** The adapter whose format a table is, or null (none: not a statement this app reads). */
export const detectSource = (rows: readonly (readonly string[])[]): Source | null => Object.values(SOURCES).find((s) => s.detect(rows)) ?? null;
