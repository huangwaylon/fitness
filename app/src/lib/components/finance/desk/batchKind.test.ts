// The batch-kind table (batchKind.ts): every kind's id reads back as that kind, the stored prefixes keep parsing, and
// every producer's kind is a history kind (history.ts groupsOf names its groups by it).
import { describe, expect, it } from 'vitest';
import type { FinLogRow } from '#lib/contract/finance.ts';
import { changeOf, groupsOf } from '../history.ts';
import { gridBatch } from './batches.ts';
import { GRID_KINDS, HISTORY_KIND, idFor, KIND, kindOf, type BatchKind } from './batchKind.ts';

const KINDS = Object.keys(KIND) as BatchKind[];
const entry = (id: string, cat: string) => JSON.stringify({ id, k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'x', cat });
const rowsOf = (g: string, n: number): FinLogRow[] =>
  Array.from({ length: n }, (_, i) => [100 - i, '2026-11-03T01:00:00.000Z', 'A', 'fin_e', `e${i}`, entry(`e${i}`, 'A'), entry(`e${i}`, 'B'), g] as FinLogRow);
const groupKind = (g: string, n: number) => groupsOf(rowsOf(g, n).map((r) => changeOf(r)!))[0].kind;

describe('the batch kinds', () => {
  it('a new id of each kind reads back as that kind, its prefix the stored one', () => {
    for (const k of KINDS) {
      const id = idFor(k);
      expect(id.startsWith(KIND[k]), k).toBe(true);
      expect(kindOf(id), k).toBe(k);
      // (a run's groups `<run>-<i>` too)
      expect(kindOf(`${id}-3`), k).toBe(k);
    }
  });
  it('the prefixes already stored keep parsing', () => {
    expect(['dke1', 'dkl1', 'dkg1', 'dkx1', 'dkb1', 'dkn1', 'dkt1', 'dkr1', 'dkc1', 'dkp1', 'dku1', 'dki1-0', 'run-abc-0', 'run-rebuild-20261205_ab-2'].map(kindOf))
      .toEqual(['edit', 'line', 'grid', 'clear', 'bulk', 'add', 'tpl', 'recur', 'cfg', 'personal', 'undo', 'import', 'run', 'run']);
    for (const g of [null, undefined, '', 'sync-1', 'imp-2026', 'abc']) expect(kindOf(g), String(g)).toBeNull();
  });
  it('no prefix is another’s (an id has one kind)', () => {
    for (const a of KINDS) for (const b of KINDS) if (a !== b) expect(KIND[a].startsWith(KIND[b]), `${a} ${b}`).toBe(false);
  });
  it('every producer’s kind is a history kind: two rows a group named by HISTORY_KIND; one row a single change unless an undo or an import', () => {
    for (const k of KINDS) {
      const g = `${idFor(k)}-0`;
      expect(groupKind(g, 2), k).toBe(HISTORY_KIND[k]);
      expect(groupKind(g, 1), k).toBe(HISTORY_KIND[k] === 'undo' || HISTORY_KIND[k] === 'import' ? HISTORY_KIND[k] : 'single');
    }
  });
  it('⌘Z in view only: the grid’s kinds, and only them', () => {
    for (const k of KINDS) expect(gridBatch({ id: idFor(k) }), k).toBe(GRID_KINDS.has(k));
    expect([...GRID_KINDS].sort()).toEqual(['bulk', 'clear', 'edit', 'grid', 'line']);
  });
});
