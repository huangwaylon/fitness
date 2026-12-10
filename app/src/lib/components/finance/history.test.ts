// お金's change history, its pure part (components/finance/history.ts): finlog rows read as changes (no-ops dropped,
// deletes and restores stated), grouped by batch and named, the balance moved, the words a person reads, the feed paged
// a group-count at a time (a group never cut at a page's end, a month's window ending the read, a refusal kept), the
// CSV's table (formula-safe through exportRows.ts).
import { describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinLogRow as LogRow } from '#lib/contract/finance.ts';
import { finLang } from './lang.svelte.ts';
import { toCsv } from './desk/exportRows.ts';
import {
  changeLine, changeOf, feedGroups, FEED_START, fieldDiffs, groupLine, groupsOf, historyTable, logError, monthWindow, netText, readFeed, readWhole, whenText, whoName, type Change, type LogPage
} from './history.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 3200, payer: 'A', ps: 5000, desc: 'スーパー', cat: 'Groceries', ...o });
const J = (v: unknown) => JSON.stringify(v);
let seq = 100;
/** A finlog row (newest first as the feed reads them: seq counts down). */
const row = (before: unknown, after: unknown, o: { who?: string; g?: string | null; type?: string; id?: string; at?: string } = {}): LogRow =>
  [seq--, o.at ?? '2026-11-28T12:04:00.000Z', o.who ?? 'B', o.type ?? 'fin_e', o.id ?? String((after as { id?: string }).id ?? 'e1'), before === null ? null : J(before), J(after), o.g ?? null] as LogRow;
const ch = (r: LogRow): Change => changeOf(r)!;

describe('a row as a change', () => {
  it('an edit: its fields before → after, the balance it moved (A paid, half: ¥200 more is ¥100 more owed to A)', () => {
    const c = ch(row(e(), e({ amt: 3400 })));
    expect([c.kind, c.fields, c.net]).toEqual(['edit', [['amt', 3200, 3400]], 100]);
    expect(changeLine(c, names)).toBe('スーパー ¥3,200 → ¥3,400');
    expect(fieldDiffs(c, names)).toEqual([{ k: 'amt', label: '金額', was: '¥3,200', now: '¥3,400' }]);
  });
  it('the other fields in the desk\'s words: a label, the payer by name, a share as %', () => {
    expect(changeLine(ch(row(e(), e({ cat: 'Dining', payer: 'B', ps: 6000 }))), names)).toBe('スーパー カテゴリー Groceries → Dining、支払った人 ウェイ → うめ、分担 支払った人 50% → 支払った人 60%');
  });
  it('an add, a delete and a restore are stated (and move the balance)', () => {
    const add = ch(row(null, e()));
    expect([add.kind, add.net, changeLine(add, names)]).toEqual(['add', 1600, 'スーパー 追加 ¥3,200']);
    expect(fieldDiffs(add, names).find((f) => f.k === 'amt')).toEqual({ k: 'amt', label: '金額', was: null, now: '¥3,200' });
    const del = ch(row(e(), e({ del: 5 })));
    expect([del.kind, del.net, changeLine(del, names)]).toEqual(['del', -1600, 'スーパー 削除']);
    expect(fieldDiffs(del, names)).toEqual([{ k: 'del', label: '状態', was: '有効', now: '削除' }]);
    const back = ch(row(e({ del: 5 }), e()));
    expect([back.kind, back.net, changeLine(back, names)]).toEqual(['restore', 1600, 'スーパー 元に戻す']);
  });
  it('an old row marked by the older import (`imp`, before the rebuild) still moves the balance: never read as ¥0', () => {
    expect(ch(row(null, { ...e(), imp: 1 })).net).toBe(1600);
    expect(ch(row({ ...e(), imp: 1 }, e({ amt: 3400 }))).net).toBe(100);
    expect(ch(row({ ...e(), imp: 1 }, { ...e({ del: 5 }), imp: 1 })).net).toBe(-1600);
  });
  it('a no-op is never a change: the same data, a delete again (only its time moved), only the import\'s mark', () => {
    expect(changeOf(row(e(), e()))).toBeNull();
    expect(changeOf(row(e({ del: 5 }), e({ del: 9 })))).toBeNull();
    expect(changeOf(row(e(), { ...e(), imp: 1 }))).toBeNull();
    expect(changeOf([1, 'x', 'A', 'fin_e', 'e1', null, 'not json', null])).toBeNull();
    expect(changeOf([1, 'x', 'A', 'nope', 'e1', null, J(e()), null] as unknown as LogRow)).toBeNull();
  });
  it('a cost and the config: their names, no balance', () => {
    const tpl = ch(row({ id: 't1', desc: '家賃', amt: 90000 }, { id: 't1', desc: '家賃', amt: null }, { type: 'fin_t', id: 't1' }));
    expect([changeLine(tpl, names), tpl.net]).toEqual(['家賃 ¥90,000 → 金額は変動', 0]);
    const cfg = ch(row({ id: 'cfg', split: { A: 5000, B: 5000 } }, { id: 'cfg', split: { A: 6000, B: 5000 } }, { type: 'fin_c', id: 'cfg' }));
    expect(changeLine(cfg, names)).toBe('設定 既定の分担 ウェイ 50% · うめ 50% → ウェイ 60% · うめ 50%');
  });
  it('a row of an older relay (no g) is a change of no batch', () => {
    const r = row(e(), e({ amt: 1 }));
    expect(ch(r.slice(0, 7) as unknown as LogRow).g).toBeNull();
  });
});

describe('batches', () => {
  it('one batch\'s rows are one group (一括変更 n件), a row of none its own; the balance summed', () => {
    const rows = [row(e({ id: 'a' }), e({ id: 'a', cat: 'X' }), { g: 'dkb1', who: 'A' }), row(e({ id: 'b' }), e({ id: 'b', cat: 'X' }), { g: 'dkb1', who: 'A' }),
      row(e({ id: 'c' }), e({ id: 'c', amt: 3000 }), { g: null }), row(e({ id: 'd' }), e({ id: 'd', amt: 3000 }), { g: null })];
    const g = groupsOf(rows.map(ch));
    expect(g.map((x) => [x.kind, x.rows.length])).toEqual([['bulk', 2], ['single', 1], ['single', 1]]);
    expect(groupLine(g[0], names)).toBe('一括変更 2件');
    expect(groupLine(g[1], names)).toBe('スーパー ¥3,200 → ¥3,000');
    expect(g[1].net).toBe(-100);
    expect(new Set(g.map((x) => x.key)).size).toBe(3);
    // a range's Delete (desk/EntryTable newId('dkx')): 消去 n件
    const cleared = groupsOf([row(e({ id: 'a' }), e({ id: 'a', desc: '' }), { g: 'dkx1' }), row(e({ id: 'b' }), e({ id: 'b', desc: '' }), { g: 'dkx1' })].map(ch));
    expect(groupLine(cleared[0], names)).toBe('消去 2件');
  });
  it('a ⌘Z reads 取り消し (its line when one row); the desk\'s import 取り込み n件', () => {
    const undo1 = groupsOf([ch(row(e({ amt: 3400 }), e(), { g: 'dkuX', who: 'A' }))]);
    expect([undo1[0].kind, groupLine(undo1[0], names)]).toEqual(['undo', '取り消し: スーパー ¥3,400 → ¥3,200']);
    const undo2 = groupsOf([ch(row(e({ id: 'a', del: 1 }), e({ id: 'a' }), { g: 'dkuY' })), ch(row(e({ id: 'b', del: 1 }), e({ id: 'b' }), { g: 'dkuY' }))]);
    expect(groupLine(undo2[0], names)).toBe('取り消し 2件');
    // the desk's 取り込み: a member's batch `dki…` (its first event id the group), 取り込み n件 by that member
    const desk = groupsOf([ch(row(null, e({ id: 'a' }), { g: 'dkiX-0', who: 'B' })), ch(row(null, e({ id: 'b' }), { g: 'dkiX-0', who: 'B' }))]);
    expect([desk[0].kind, groupLine(desk[0], names), whoName(desk[0].who, names)]).toEqual(['import', '取り込み 2件', 'うめ']);
    // (the desk's English: the same groups)
    finLang.desk = true;
    expect([groupLine(undo1[0], names), groupLine(undo2[0], names), groupLine(desk[0], names)])
      .toEqual(['Undo: スーパー ¥3,400 → ¥3,200', 'Undo (2)', 'Import 2']);
    // an import's bank lines (`fin_b`) said apart from its entries, their subject the memo
    const mixed = groupsOf([ch(row(null, e({ id: 'a' }), { g: 'dkiY-0', who: 'A' })), ch(row(null, { id: 'A:x1', acct: 'sony', d: '2026-11-03', yen: -500, bal: 1000, memo: 'OK STORE' }, { g: 'dkiY-0', who: 'A', type: 'fin_b' }))]);
    expect(groupLine(mixed[0], names)).toBe('Import 1 · 1 bank lines');
    expect(changeLine(mixed[0].rows[1], names)).toBe('OK STORE added');
    finLang.desk = false;
    expect(groupLine(mixed[0], names)).toBe('取り込み 1件・明細 1件');
    // (a desk's one-cell edit is a batch of one: its line)
    expect(groupsOf([ch(row(e(), e({ amt: 1 }), { g: 'dke1', who: 'A' }))])[0].kind).toBe('single');
  });
  it('words: who, when in Tokyo, the balance moved', () => {
    expect([whoName('A', names), whoName('B', names)]).toEqual(['ウェイ', 'うめ']);
    expect(whenText('2026-11-28T12:04:00.000Z')).toBe('11/28 21:04');
    expect(whenText('2026-11-28T15:30:00.000Z', true)).toBe('2026-11-29 00:30');
    expect([netText(200, names), netText(-1600, names), netText(0, names)]).toEqual(['Balance: うめ owes ウェイ ¥200', 'Balance: ウェイ owes うめ ¥1,600', '']);
    expect(logError({ error: 'unavailable', detail: 'HTTP 429' })).toBe('budget');
    expect(logError({ error: 'offline' })).toBe('offline');
  });
});

describe('the feed', () => {
  /** finlog over `rows` (newest first), `limit` a page, the read's cursors kept. */
  function finlog(rows: LogRow[], limit: number) {
    const asked: (number | undefined)[] = [];
    const read = async (after?: number): Promise<LogPage> => {
      asked.push(after);
      const from = after === undefined ? 0 : rows.findIndex((r) => r[0] < after);
      const page = from < 0 ? [] : rows.slice(from, from + limit);
      return { rows: page, ...(from >= 0 && from + limit < rows.length ? { next: page.at(-1)![0] } : {}) };
    };
    return { read, asked };
  }
  // 5 single edits, then a batch of 4, then 3 singles (newest first)
  const all = (): LogRow[] => [
    ...Array.from({ length: 5 }, (_, i) => row(e({ id: `s${i}` }), e({ id: `s${i}`, amt: 100 + i }))),
    ...Array.from({ length: 4 }, (_, i) => row(e({ id: `b${i}` }), e({ id: `b${i}`, cat: 'X' }), { g: 'dkb9' })),
    ...Array.from({ length: 3 }, (_, i) => row(e({ id: `t${i}` }), e({ id: `t${i}`, amt: 200 + i }), { at: '2026-10-15T00:00:00.000Z' }))
  ];

  it('reads on till the groups asked for show, a batch never cut at a page\'s end', async () => {
    const { read, asked } = finlog(all(), 3);
    const f = await readFeed(FEED_START, read, 5);
    // (pages of 3: the batch starts on page 2, so its group is held back there: five singles shown)
    expect(feedGroups(f).map((g) => g.rows.length)).toEqual([1, 1, 1, 1, 1]);
    expect(asked).toEqual([undefined, f.rows[2][0]]);
    const rest = await readFeed(f, read, 6);
    // (its last row on page 3, the next group's on page 4: all of it shown once that's read)
    expect(asked.length).toBe(4);
    expect(rest.done).toBe(true);
    expect(feedGroups(rest).map((g) => g.rows.length)).toEqual([1, 1, 1, 1, 1, 4, 1, 1, 1]);
  });
  it('a month: rows after it skipped, the read ends past its start', async () => {
    const { read, asked } = finlog([row(e(), e({ amt: 1 }), { at: '2026-12-01T00:00:00.000Z' }), ...all(), row(e(), e({ amt: 9 }), { at: '2026-09-01T00:00:00.000Z' })], 4);
    const span = monthWindow('2026-10');
    expect(span).toEqual({ since: '2026-09-30T15:00:00.000Z', until: '2026-10-31T15:00:00.000Z' });
    const f = await readFeed(FEED_START, read, 30, span);
    expect(f.done).toBe(true);
    expect(feedGroups(f, span).map((g) => g.rows[0].id)).toEqual(['t0', 't1', 't2']);
    expect(asked.length).toBe(4);
  });
  it('the export reads it all, waiting out the record\'s busy; the tab left mid-wait: no read after, nothing to save', async () => {
    vi.useFakeTimers();
    try {
      const busyOnce = () => {
        let n = 0;
        const log = finlog(all(), 5);
        return vi.fn(async (after?: number) => (n++ === 1 ? { error: 'busy' } : log.read(after)));
      };
      const waits: number[] = [];
      const read = busyOnce();
      const whole = readWhole(read, {}, new AbortController().signal, (rows) => waits.push(rows));
      await vi.advanceTimersByTimeAsync(15_000);
      const got = await whole;
      expect([got?.done, got?.rows.length, got?.error, waits]).toEqual([true, 12, undefined, [5]]);
      // left during the wait
      const gone = new AbortController(), read2 = busyOnce();
      const left = readWhole(read2, {}, gone.signal, () => {});
      await vi.advanceTimersByTimeAsync(1000);
      gone.abort();
      expect(await left).toBeNull();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(read2).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a filter keeps what it matches; a refusal keeps what was read, with the error', async () => {
    const f = await readFeed(FEED_START, finlog(all(), 100).read, 30, { keep: (c) => c.g !== null });
    expect(feedGroups(f, { keep: (c) => c.g !== null }).map((g) => g.kind)).toEqual(['bulk']);
    let n = 0;
    const flaky = async (after?: number) => (n++ ? { error: 'budget' } : finlog(all(), 3).read(after));
    const r = await readFeed(FEED_START, flaky, 30);
    expect([r.error, r.rows.length, r.done]).toEqual(['budget', 3, false]);
    // (a filtered page short, even empty, with a next: read on)
    const pages: LogPage[] = [{ rows: [], next: 50 }, { rows: all().slice(0, 2) }];
    const short = await readFeed(FEED_START, async () => pages.shift()!, 30);
    expect([short.done, feedGroups(short).length]).toEqual([true, 2]);
  });
});

describe('the export', () => {
  it('a row a change, a batch named on each; a formula-like memo kept as text in the CSV', () => {
    const g = groupsOf([ch(row(e({ id: 'a', desc: '=SUM(A1)' }), e({ id: 'a', desc: '=SUM(A1)', cat: 'X' }), { g: 'dkb1', who: 'A' })),
      ch(row(e({ id: 'b' }), e({ id: 'b', cat: 'X' }), { g: 'dkb1', who: 'A' })), ch(row(e({ id: 'c' }), e({ id: 'c', del: 3 }), { who: 'B' }))]);
    // (the desk's: in English, as the desk is)
    finLang.desk = true;
    const t = historyTable(g, names);
    finLang.desk = false;
    expect(t[0]).toEqual(['When', 'Who', 'Batch', 'Kind', 'ID', 'Subject', 'Change', 'Balance effect (A side)', 'Group']);
    expect(t[1]).toEqual(['2026-11-28 21:04', 'ウェイ', 'Bulk change (2)', 'Entry', 'a', '=SUM(A1)', 'Category: Groceries → X', 0, 'dkb1']);
    expect(t[3]).toEqual(['2026-11-28 21:04', 'うめ', '', 'Entry', 'c', 'スーパー', 'deleted', -1600, '']);
    expect(toCsv(t)).toContain(",'=SUM(A1),");
  });
});
