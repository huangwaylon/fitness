// The import's commit and Undo import (BankImport.svelte; docs/finance.md "The desk's import"): a run's batches sent
// in order, the run kept on this computer BEFORE the first goes (a commit that fails partway is undone as a whole one
// is: its groups taken are in the record's fin_log under the run), and the last run put back (batches.ts undoRun over
// its fin_log rows). The sending and the storage are the caller's (injected). Pure but for them.
import type { FinLogRow } from '#lib/contract/finance.ts';
import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
import { undoRun, type Batch } from './batches.ts';

type Send = (b: Batch) => Promise<{ ok: boolean; error?: string }>;
type Data = Record<string, unknown>;

/** The last run sent from this computer (Undo import, after a reload too). */
const RUN_KEY = DEVICE.moneyLastRun;
export const lastRunKept = (): string | null => readJson<string>(localKV(), RUN_KEY);
export const keepLastRun = (run: string | null): void => void writeJson(localKV(), RUN_KEY, run);

/** A run's id from its groups' (`<run>-<i>`: commit.ts importRun). @internal (exported for the tests) */
export const runOf = (batches: readonly Batch[]): string | null => (batches.length ? batches[0].id.replace(/-\d+$/, '') : null);

/** The run's batches sent in order, `keep(run)` first (Undo import finds what got in however far it went); the first
 *  refused or out of reach stops it: which (its label), and how many went in before it. */
export async function sendRun(batches: readonly Batch[], send: Send, keep: (run: string) => void): Promise<{ ok: true } | { ok: false; label: string; error: string; done: number }> {
  const run = runOf(batches);
  if (!run) return { ok: true };
  keep(run);
  for (const [i, b] of batches.entries()) {
    const r = await send(b);
    if (!r.ok) return { ok: false, label: b.label, error: r.error ?? '', done: i };
  }
  return { ok: true };
}

/** Undo import: the run's fin_log rows read (`readRun`), put back over the record as it is now (`current`), sent in
 *  order; how many slots were left as they are (changed since). */
export async function undoImportRun(run: string, o: { readRun: (run: string) => Promise<FinLogRow[] | { error: string }>; current: (type: 'fin_e' | 'fin_b', id: string) => Data | null; send: Send; now: number; id: () => string }): Promise<{ ok: true; skipped: number } | { ok: false; error: string }> {
  const rows = await o.readRun(run);
  if ('error' in rows) return { ok: false, error: `Couldn’t read the import (${rows.error})` };
  const inv = undoRun(rows, o.current, o.now, o.id);
  for (const b of inv.batches) {
    const r = await o.send(b);
    if (!r.ok) return { ok: false, error: `Couldn’t undo the import (${r.error ?? ''})` };
  }
  return { ok: true, skipped: inv.skipped };
}
