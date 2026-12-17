// The import's commit and Undo import (importRun.ts): the run kept before its first group goes, so a commit that fails
// partway is undone as a whole one; the run's fin_log rows put back. Made-up rows only.
import { describe, expect, it } from 'vitest';
import type { FinLogRow } from '#lib/contract/finance.ts';
import type { Batch } from './batches.ts';
import { runOf, sendRun, undoImportRun } from './importRun.ts';

const ent = (id: string) => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 8000, desc: 'x', cat: '' });
const batch = (i: number): Batch => ({ id: `run-X-${i}`, label: `Import ${i + 1}/3`, ops: [{ type: 'fin_e', before: null, after: ent(`e${i}`) }] });

describe('the commit', () => {
  it('keeps the run before the first group goes; one refused stops it, the groups before it in', async () => {
    const order: string[] = [];
    const sent: Batch[] = [];
    const r = await sendRun([batch(0), batch(1), batch(2)], async (b) => (order.push(b.id), b.id.endsWith('-1') ? { ok: false, error: 'offline' } : (sent.push(b), { ok: true })), (run) => order.push(`keep ${run}`));
    expect(r).toEqual({ ok: false, label: 'Import 2/3', error: 'offline', done: 1 });
    expect(order).toEqual(['keep run-X', 'run-X-0', 'run-X-1']);
    // (Undo import of that run: the group that got in put back, nothing else)
    const rows: FinLogRow[] = sent.flatMap((b, j) => b.ops.map((o, k): FinLogRow => [j * 10 + k, '', 'A', o.type, String(o.after.id), null, JSON.stringify(o.after), `${b.id}`]));
    const undo: Batch[] = [];
    const u = await undoImportRun('run-X', { readRun: async (run) => (run === 'run-X' ? rows : []), current: (t, id) => (t === 'fin_e' && id === 'e0' ? ent('e0') : null), send: async (b) => (undo.push(b), { ok: true }), now: 5, id: () => 'dku1' });
    expect(u).toEqual({ ok: true, skipped: 0 });
    expect(undo.flatMap((b) => b.ops.map((o) => [o.after.id, o.after.del]))).toEqual([['e0', 5]]);
  });

  it('every group taken: ok; none to send: nothing kept', async () => {
    const kept: string[] = [];
    expect(await sendRun([batch(0)], async () => ({ ok: true }), (r) => kept.push(r))).toEqual({ ok: true });
    expect(await sendRun([], async () => ({ ok: true }), (r) => kept.push(r))).toEqual({ ok: true });
    expect([kept, runOf([]), runOf([batch(2)])]).toEqual([['run-X'], null, 'run-X']);
  });

  it('Undo import says why it stopped: the rows unread, a group refused', async () => {
    const o = { current: () => null, now: 1, id: () => 'u' };
    expect(await undoImportRun('run-X', { ...o, readRun: async () => ({ error: 'budget' }), send: async () => ({ ok: true }) })).toEqual({ ok: false, error: 'Couldn’t read the import (budget)' });
  });
});
