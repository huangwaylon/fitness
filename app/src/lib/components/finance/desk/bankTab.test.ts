// The Bank tab's logic (bankTab.ts): every line with its status, the filters (Excluded by default), each month's
// totals by status and category beside my share of the shared, and a past decision changed in one group (shared at
// a split, its deleted entry relinked, personal, not spending, pending). Made-up lines only.
import { describe, expect, it, vi } from 'vitest';
import { memoDesc } from '#lib/contract/bankMemo.ts';
import { finBankOf, type FinBank } from '#lib/contract/finBank.ts';
import { finEntryOf, type FinEntry } from '#lib/contract/finance.ts';
import { BATCH_MAX } from './batches.ts';
import { bankMonths, bankRows, DONE, filterRows, lineSet, linesSet, lineText, ownsEntry, pick, statusText, type BankRow } from './bankTab.ts';

// (memoDesc counted: the bench's lines parsed once, not on every ledger change)
vi.mock('#lib/contract/bankMemo.ts', async (orig) => {
  const m = await orig<typeof import('#lib/contract/bankMemo.ts')>();
  return { ...m, memoDesc: vi.fn(m.memoDesc) };
});

const b = (id: string, o: Partial<FinBank> = {}): FinBank => ({ id: `A:sony:${o.d ?? '2026-11-03'}:${o.yen ?? -1000}:${id}`, acct: 'sony', d: '2026-11-03', yen: -1000, bal: 5000, memo: 'Visaデビット 01 123456 ミドリ食堂/NFC', ...o });
const e = (id: string, o: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-04', amt: 3000, payer: 'A', ps: 8000, desc: 'x', cat: '食費', ...o });
const rows = (lines: FinBank[], entries: FinEntry[]) => bankRows(lines, new Map(entries.map((x) => [x.id, x])), 'A');
const row = (lines: FinBank[], entries: FinEntry[], id: string) => rows(lines, entries).find((r) => r.b.id.endsWith(`:${id}`))!;
let n = 0;
const ids = () => `n${n++}`;

describe('the Bank tab', () => {
  const lines = [
    b('1', { v: 'p', cat: '外食' }), b('2', { v: 'p', cat: '外食', yen: -500 }), b('3', { v: 'p', yen: 200, cat: '外食' }), b('4', { v: 'p', d: '2026-10-01', yen: -700 }),
    b('5', { v: 'n', yen: 9000, memo: '給与振込 カ)レイ · OCTOBER' }), b('6', { v: 'p', gone: 1, yen: -99 }), b('7', { x: 'e1', yen: -3000 }), b('8', { d: '2026-11-05' }), b('9', { x: 'gone', d: '2026-11-04' })
  ];
  const entries = [e('e1'), e('e2', { payer: 'B', ps: 5000, amt: 1000 }), e('s', { k: 's', ps: 0 }), e('d', { del: 1 }), e('gone', { del: 2, amt: 1000 })];

  it('every line kept (gone out), newest first, its status, the memo as shown; a line whose entry was deleted pending', () => {
    const rs = rows(lines, entries);
    expect(rs.map((r) => [r.b.id.split(':').at(-1), r.status, r.what])).toEqual([
      ['8', 'pending', 'pending'], ['9', 'pending', 'deleted'], ['5', 'notspend', 'notspend'], ['3', 'personal', 'personal'],
      ['2', 'personal', 'personal'], ['7', 'shared', 'shared'], ['1', 'personal', 'personal'], ['4', 'personal', 'personal']
    ]);
    const at = (id: string) => row(lines, entries, id);
    expect([at('8').label, at('5').label, at('7').cat, at('1').cat]).toEqual(['ミドリ食堂', '給与振込 カ)レイ · OCTOBER', '食費', '外食']);
    // (a day's lines newest first by their balances' chain, whatever their keys)
    const day = [b('a', { d: '2026-12-01', yen: -100, bal: 900 }), b('c', { d: '2026-12-01', yen: 50, bal: 750 }), b('b', { d: '2026-12-01', yen: -200, bal: 700 })];
    expect(rows(day, []).map((r) => r.b.id.split(':').at(-1))).toEqual(['c', 'b', 'a']);
  });

  it('the filters: Excluded (personal and not spending) by default, a status, an import\'s lines, months, words', () => {
    const rs = rows(lines, entries);
    const ids_ = (f: Parameters<typeof filterRows>[1]) => filterRows(rs, f).map((r) => r.b.id.split(':').at(-1));
    const f = { status: 'excluded' as const, from: '', to: '', q: '' };
    expect(ids_(f)).toEqual(['5', '3', '2', '1', '4']);
    expect(ids_({ ...f, status: 'all' })).toHaveLength(8);
    expect(ids_({ ...f, status: 'pending' })).toEqual(['8', '9']);
    expect(ids_({ ...f, status: 'run', keys: new Set([lines[0].id, lines[6].id]) })).toEqual(['7', '1']);
    expect(ids_({ ...f, from: '2026-10', to: '2026-10' })).toEqual(['4']);
    expect(ids_({ ...f, q: 'october' })).toEqual(['5']);
    expect(ids_({ ...f, status: 'all', q: 'みどり 食堂 3000' })).toEqual(['7']);
  });

  it('a month\'s totals by status, personal by category (refunds less) and shared by category, beside my share of the shared', () => {
    const months = bankMonths(rows(lines, entries), entries, 'A');
    expect(months.map((m) => m.month)).toEqual(['2026-11', '2026-10']);
    expect(months[0]).toMatchObject({
      by: { shared: { n: 1, yen: 3000 }, personal: { n: 3, yen: 1300 }, notspend: { n: 1, yen: -9000 }, pending: { n: 2, yen: 2000 } },
      personal: 1300, byCat: [['外食', 1300]], sharedByCat: [['食費', 3000]], shared: 2400 + 500
    });
    expect(months[1]).toMatchObject({ personal: 700, byCat: [['', 700]], shared: 0 });
  });

  it('included as shared: a new expense of the shop\'s name at the split, linked, one group; money in a refund; a shared line\'s split changed', () => {
    const r = row(lines, entries, '8');
    const ops = lineSet(r, { k: 'shared', ps: 5000 }, 'A', 9, () => 'n1');
    expect(ops.map((o) => o.type)).toEqual(['fin_e', 'fin_b']);
    expect(ops[0].after).toEqual({ id: 'n1', k: 'x', d: '2026-11-05', amt: 1000, payer: 'A', ps: 5000, desc: 'ミドリ食堂', cat: '' });
    expect(finBankOf(ops[1].after)).toEqual({ ...lines[7], x: 'n1' });
    const refund = lineSet(row(lines, entries, '3'), { k: 'shared', ps: 8000 }, 'A', 9, () => 'n2');
    expect([finEntryOf(refund[0].after)?.amt, refund[0].after.cat, finBankOf(refund[1].after)?.x]).toEqual([-200, '外食', 'n2']);
    const split = lineSet(row(lines, entries, '7'), { k: 'shared', ps: 10000 }, 'A', 9, ids);
    expect(split.map((o) => [o.type, o.after.ps])).toEqual([['fin_e', 10000]]);
    expect(lineSet(row(lines, entries, '7'), { k: 'shared', ps: 8000 }, 'A', 9, ids)).toEqual([]);
  });

  it('a line a past entry was deleted from: relinked (the entry back, the line linked) or a new entry', () => {
    const own = row(lines, entries, '9');
    expect(own.past?.id).toBe('gone');
    const back = lineSet(own, { k: 'shared', ps: 5000, relink: true }, 'A', 9, ids);
    expect(back.map((o) => [o.type, o.after.id, o.after.del, o.after.x])).toEqual([['fin_e', 'gone', undefined, undefined], ['fin_b', lines[8].id, undefined, 'gone']]);
    expect(finEntryOf(back[0].after)).toEqual(e('gone', { amt: 1000 }));
    // (set personal earlier: its entry deleted, the line's link dropped; the entry of its day and yen found)
    const was = b('10', { v: 'p', d: '2026-11-07' }), old = e('old', { d: '2026-11-07', amt: 1000, del: 3 });
    expect(row([was], [old], '10').past?.id).toBe('old');
    expect(row([was, b('11', { d: '2026-11-07', x: 'old' })], [old], '10').past).toBeNull();
    expect(row([was], [{ ...old, payer: 'B' }], '10').past).toBeNull();
    expect(lineSet(row([was], [old], '10'), { k: 'shared', ps: 8000 }, 'A', 9, () => 'n3').map((o) => o.after.id)).toEqual(['n3', was.id]);
  });

  it('personal, not spending, pending: its entry deleted with the line (a personal one keeps the entry\'s category); one already so writes nothing', () => {
    const r = row(lines, entries, '7');
    const p = lineSet(r, { k: 'personal' }, 'A', 9, ids);
    expect([p[0].after.del, finBankOf(p[1].after)]).toEqual([9, { ...lines[6], x: undefined, v: 'p', cat: '食費' }].map((x) => (typeof x === 'object' ? JSON.parse(JSON.stringify(x)) : x)));
    expect(lineSet(r, { k: 'notspend' }, 'A', 9, ids).map((o) => [o.type, o.after.del ?? o.after.v])).toEqual([['fin_e', 9], ['fin_b', 'n']]);
    expect(finBankOf(lineSet(r, { k: 'pending' }, 'A', 9, ids)[1].after)).toEqual(JSON.parse(JSON.stringify({ ...lines[6], x: undefined })));
    expect(lineSet(row(lines, entries, '1'), { k: 'personal' }, 'A', 9, ids)).toEqual([]);
    expect(finBankOf(lineSet(row(lines, entries, '1'), { k: 'personal', cat: ' 日用品 ' }, 'A', 9, ids)[0].after)?.cat).toBe('日用品');
    expect(lineSet(row(lines, entries, '8'), { k: 'pending' }, 'A', 9, ids)).toEqual([]);
  });

  it('a line linked to a settlement or to the other\'s entry: only unlinked, the entry never deleted (both balances stay)', () => {
    const r = row(lines, entries, '7');
    for (const linked of [e('s', { k: 's', ps: 0 }), e('e2', { payer: 'B', ps: 5000, amt: 1000 })]) {
      const at = { ...r, e: linked } as BankRow;
      for (const to of [{ k: 'personal' }, { k: 'notspend' }, { k: 'pending' }] as const) {
        const o = lineSet(at, to, 'A', 9, ids);
        expect(o.map((x) => x.type), `${linked.id} ${to.k}`).toEqual(['fin_b']);
        expect(finBankOf(o[0].after)?.x).toBeUndefined();
      }
      // (made shared: a new expense of mine linked instead, the old entry left as it is)
      const s = lineSet(at, { k: 'shared', ps: 8000 }, 'A', 9, () => 'n4');
      expect(s.map((o) => [o.type, o.after.id, o.after.del])).toEqual([['fin_e', 'n4', undefined], ['fin_b', lines[6].id, undefined]]);
    }
    expect([ownsEntry(e('x1'), 'A'), ownsEntry(e('s', { k: 's' }), 'A'), ownsEntry(e('b', { payer: 'B' }), 'A'), ownsEntry(undefined, 'A')]).toEqual([true, false, false, false]);
  });

  it('many lines: batches of at most BATCH_MAX ops, a line never split', () => {
    const many = Array.from({ length: BATCH_MAX }, (_, i) => b(String(i), { d: '2026-09-01', yen: -(i + 1) }));
    let k = 0;
    const out = linesSet(rows(many, []), { k: 'shared', ps: 8000 }, 'A', 1, ids, () => `dkp${k++}`, 'Shared');
    expect(out.map((x) => [x.id, x.ops.length])).toEqual([['dkp0', BATCH_MAX], ['dkp1', BATCH_MAX]]);
  });

  it('a line\'s Status cell: a settlement, shared or a refund with its entry\'s split, a deleted entry\'s, a status\'s word', () => {
    const rs = rows([...lines, b('s1', { x: 's', d: '2026-11-02' }), b('r1', { x: 'r', yen: 500, d: '2026-11-02' })], [...entries, e('r', { amt: -500, ps: 5000 })]);
    const at = (id: string) => statusText(rs.find((r) => r.b.id.endsWith(`:${id}`))!);
    expect(['7', 's1', 'r1', '9', '8', '1', '5'].map(at)).toEqual(['Shared 80 : 20', 'Settlement', 'Refund 50 : 50', 'Pending (entry deleted)', 'Pending', 'Personal', 'Not spending']);
  });

  it('a line\'s Change to…: each choice the change it makes, a relink only with a past entry', () => {
    const past = row(lines, entries, '9'), none = row(lines, entries, '8');
    expect(pick(past, 'relink')).toEqual({ k: 'shared', ps: 8000, relink: true });
    expect(pick(none, 'relink')).toBeNull();
    expect([pick(none, 's:5000'), pick(none, 'p'), pick(none, 'n'), pick(none, 'pending'), pick(none, 'custom')])
      .toEqual([{ k: 'shared', ps: 5000 }, { k: 'personal' }, { k: 'notspend' }, { k: 'pending' }, 'custom']);
    expect([pick(none, ''), pick(none, 's:x'), pick(none, 'other')]).toEqual([null, null, null]);
    expect(Object.keys(DONE).sort()).toEqual(['notspend', 'pending', 'personal', 'shared']);
  });

  it('bench, 12k lines: the memos parsed and folded once a line; a ledger change rebuilds from the kept text (BENCH=1 prints the times)', () => {
    const N = 12_000, shops = ['ミドリ食堂', 'AMAZON.CO.JP', 'セブン-イレブン', 'ラクテンペイ ローソン', '振込 カ)レイ'];
    const many = Array.from({ length: N }, (_, i) => b(String(i), { d: `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, yen: -(i + 1), bal: null,
      memo: `Visaデビット 01 ${String(100000 + i)} ${shops[i % shops.length]}/NFC`, ...(i % 3 === 0 ? { x: `e${i}` } : i % 3 === 1 ? { v: 'p' as const, cat: '外食' } : {}) }));
    const ents = new Map(many.filter((l) => l.x).map((l) => [l.x!, e(l.x!, { d: l.d, amt: -l.yen })]));
    const parse = vi.mocked(memoDesc);
    parse.mockClear();
    const t0 = performance.now();
    const first = bankRows(many, ents, 'A');
    const t1 = performance.now();
    expect([first.length, parse.mock.calls.length]).toEqual([N, N]);
    // (a ledger change: every entry a new object (ledgerOf), one changed; the lines the same objects (deskStore bankOf))
    const next = new Map([...ents].map(([k, x]) => [k, { ...x }])).set('e0', e('e0', { desc: 'ほかの' }));
    const again = bankRows(many, next, 'A');
    const t2 = performance.now();
    const shown = filterRows(again, { status: 'all', from: '', to: '', q: 'みどり' });
    const t3 = performance.now();
    const months = bankMonths(again, [...next.values()], 'A');
    const t4 = performance.now();
    expect(months).toHaveLength(12);
    expect(parse.mock.calls.length).toBe(N);
    expect(again.map((r) => r.label)).toEqual(first.map((r) => r.label));
    expect(lineText(many[5])).toBe(lineText(many[5]));
    expect(shown.length).toBe(N / shops.length);
    expect(filterRows(again, { status: 'all', from: '', to: '', q: 'ほかの' }).map((r) => r.b.id)).toEqual([many[0].id]);
    // (timings printed on demand, never asserted: CI's machines vary)
    if (process.env.BENCH) console.info(`bankRows 12k: first ${(t1 - t0).toFixed(1)} ms, again ${(t2 - t1).toFixed(1)} ms, search ${(t3 - t2).toFixed(1)} ms, months ${(t4 - t3).toFixed(1)} ms`);
  });
});
