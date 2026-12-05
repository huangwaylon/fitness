// The money contract (contract/finance.ts): the four ops read (known keys only, integer yen and basis points, the id
// shapes, the import's mark), the texts cleaned as the record keeps them, the slots, the split's exact arithmetic and
// the all-time balance.
import { describe, expect, it } from 'vitest';
import {
  FIN_AMT_MAX, FIN_BP, FIN_CFG_DEFAULT, FIN_RULES_MAX, finClean, finConfigOf, finEntryOf, finImportOf, finInstanceId, finNet, finSplit, finTemplateOf, finValid, type FinEntry
} from './finance.ts';
import { finSlot, isFinType } from './finSlot.ts';
import { mulberry32 } from '../random.ts';

const T = Date.parse('2026-11-20T03:00:00.000Z');
const UUID = '0b9f7a52-3c1e-4d8a-9f00-1a2b3c4d5e6f';
const entry = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: UUID, k: 'x', d: '2026-11-03', amt: 1200, payer: 'A', ps: 5000, desc: 'lunch', cat: 'Dining', ...extra });
const tpl = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'rent-1', desc: 'Rent', cat: 'Rent', payer: 'B', amt: 90000, ps: null, months: [], day: 31, from: '2026-01', to: null, ...extra });
const cfg = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'cfg', cats: ['Food', 'Home'], split: { A: 8000, B: 2000 }, notes: ['weekly shop'], ...extra });

describe('the types', () => {
  it('knows its four types', () => {
    expect(['fin_e', 'fin_t', 'fin_c', 'fin_b'].every(isFinType)).toBe(true);
    for (const t of ['fin', 'fin_y', 'fin_x', 'todo', 1, null]) expect(isFinType(t)).toBe(false);
  });
});

describe('an entry', () => {
  it('reads an expense, a settlement, a deleted one and an imported one (the import only)', () => {
    expect(finEntryOf(entry())).toEqual(entry());
    expect(finEntryOf(entry({ k: 's', ps: 0, cat: '' }))).toMatchObject({ k: 's', ps: 0 });
    expect(finEntryOf(entry({ del: T }))).toMatchObject({ del: T });
    expect(finEntryOf(entry({ id: 'rent-1#2026-02' }))).toMatchObject({ id: 'rent-1#2026-02' });
    expect(finEntryOf(entry({ desc: '' }))).toMatchObject({ desc: '' });
    expect(finEntryOf(entry({ imp: 1 }))).toBeNull();
    expect(finEntryOf(entry({ imp: 1 }), { imp: true })).toMatchObject({ imp: 1 });
    expect(finEntryOf(entry({ imp: true }), { imp: true })).toBeNull();
    // a refund: an expense's negative amount (never a settlement's, never 0)
    expect(finEntryOf(entry({ amt: -800 }))).toMatchObject({ amt: -800 });
    expect(finEntryOf(entry({ amt: -FIN_AMT_MAX }))).not.toBeNull();
    for (const bad of [entry({ amt: -FIN_AMT_MAX - 1 }), entry({ k: 's', ps: 0, amt: -5 }), entry({ amt: -0.5 })]) expect(finEntryOf(bad), JSON.stringify(bad)).toBeNull();
  });

  it('refuses anything malformed', () => {
    for (const extra of [
      { id: '' }, { id: 'x'.repeat(65) }, { id: 'a b' }, { id: 'a/b' }, { id: 7 },
      { k: 'e' }, { d: '2026-02-30' }, { d: '2026-11-3' },
      { amt: 0 }, { amt: 12.5 }, { amt: FIN_AMT_MAX + 1 }, { amt: '1200' },
      { payer: 'G' }, { payer: 'a' },
      { ps: -1 }, { ps: 10001 }, { ps: 0.5 }, { ps: '5000' }, { ps: null },
      { k: 's', ps: 5000 },
      { desc: ' lunch' }, { desc: 'a\nb' }, { desc: 'x'.repeat(201) }, { cat: 'x'.repeat(41) }, { cat: undefined },
      { del: 5 }, { del: null },
      { extra: 1 }
    ]) expect(finEntryOf(entry(extra)), JSON.stringify(extra)).toBeNull();
    expect(finEntryOf(entry({ amt: FIN_AMT_MAX, ps: FIN_BP }))).not.toBeNull();
    expect(finEntryOf(entry({ id: 'x'.repeat(64) }))).not.toBeNull();
  });
});

describe('a template', () => {
  it('reads a fixed and a variable cost, a quarterly one and a retired one', () => {
    expect(finTemplateOf(tpl())).toEqual(tpl());
    expect(finTemplateOf(tpl({ amt: null, ps: 7500 }))).toMatchObject({ amt: null, ps: 7500 });
    expect(finTemplateOf(tpl({ months: [1, 4, 7, 10] }))).toMatchObject({ months: [1, 4, 7, 10] });
    expect(finTemplateOf(tpl({ to: '2026-06' }))).toMatchObject({ to: '2026-06' });
    // retired in its first month: it never ran
    expect(finTemplateOf(tpl({ from: '2026-06', to: '2026-05' }))).not.toBeNull();
    expect(finTemplateOf(tpl({ del: T }))).toMatchObject({ del: T });
  });

  it('refuses anything malformed, and an id with no room for its instances', () => {
    for (const extra of [
      { id: 'a#b' }, { id: 'x'.repeat(57) }, { desc: '' }, { payer: 'G' },
      { amt: 0 }, { amt: undefined }, { ps: 10001 }, { ps: undefined },
      { months: [4, 1] }, { months: [1, 1] }, { months: [0] }, { months: [13] }, { months: null },
      { day: 0 }, { day: 32 }, { day: 1.5 },
      { from: '2026-13' }, { from: '2026-1' }, { from: null }, { to: '2026' }, { to: undefined },
      { extra: 1 }
    ]) expect(finTemplateOf(tpl(extra)), JSON.stringify(extra)).toBeNull();
    const id = 'x'.repeat(56);
    expect(finTemplateOf(tpl({ id }))).not.toBeNull();
    expect(finEntryOf(entry({ id: finInstanceId(id, '2026-12') }))).not.toBeNull();
  });
});

describe('the config', () => {
  it('reads every key, the split each person’s own', () => {
    expect(finConfigOf(cfg())).toEqual({ cats: ['Food', 'Home'], split: { A: 8000, B: 2000 }, notes: ['weekly shop'] });
    expect(finConfigOf(cfg({ split: { A: 8000, B: 8000 }, notes: [] }))).not.toBeNull();
    expect(finConfigOf({ ...FIN_CFG_DEFAULT, id: 'cfg' })).toEqual(FIN_CFG_DEFAULT);
  });

  it('refuses another id, a missing key, empty categories, repeats and a share out of range', () => {
    for (const d of [
      cfg({ id: 'x' }), cfg({ cats: [] }), cfg({ cats: ['A', 'A'] }), cfg({ cats: [''] }), cfg({ cats: ['x'.repeat(41)] }),
      cfg({ cats: Array.from({ length: 51 }, (_, i) => `c${i}`) }), cfg({ notes: undefined }), cfg({ split: { A: 8000 } }),
      cfg({ split: { A: 8000, B: 2000, G: 0 } }), cfg({ split: { A: 0.8, B: 0.2 } }), cfg({ split: [8000, 2000] }), cfg({ extra: 1 })
    ]) expect(finConfigOf(d), JSON.stringify(d)).toBeNull();
  });
});

describe('the config\'s import rules (optional: an older config without them reads as before)', () => {
  const rule = (o: Record<string, unknown> = {}) => ({ p: 'マーケット', m: 'share', ...o });
  it('reads each rule\'s known keys; absent keys stay absent', () => {
    expect(finConfigOf(cfg({ rules: [rule({ cat: 'Food', payer: 'B', ps: 7000, min: 100, max: 5000 }), { p: 'ATM', m: 'skip' }] }))).toEqual({
      cats: ['Food', 'Home'], split: { A: 8000, B: 2000 }, notes: ['weekly shop'],
      rules: [{ p: 'マーケット', m: 'share', cat: 'Food', payer: 'B', ps: 7000, min: 100, max: 5000 }, { p: 'ATM', m: 'skip' }]
    });
    expect(finConfigOf(cfg({ rules: [] }))).toMatchObject({ rules: [] });
    expect(finConfigOf(cfg())).not.toHaveProperty('rules');
  });
  it('the bounds: 200 rules, a pattern 1…60 characters of one clean line, the modes, a share only on a shared rule, min ≤ max', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ p: `p${i}`, m: 'own' }));
    const cases: [unknown, boolean][] = [
      [many(FIN_RULES_MAX), true], [many(FIN_RULES_MAX + 1), false], [[rule({ p: 'お'.repeat(60) })], true], [[rule({ p: 'お'.repeat(61) })], false],
      [[rule({ p: '' })], false], [[rule({ p: ' a' })], false], [[rule({ p: 'a\u200bb' })], false], [[rule({ m: 'settle' })], true], [[rule({ m: 'x' })], false],
      [[rule({ ps: 0 })], true], [[rule({ ps: FIN_BP + 1 })], false], [[rule({ m: 'own', ps: 5000 })], false], [[rule({ cat: '' })], true],
      [[rule({ cat: 'カ'.repeat(41) })], false], [[rule({ payer: 'G' })], false], [[rule({ min: 5, max: 5 })], true], [[rule({ min: 6, max: 5 })], false],
      [[rule({ min: 0 })], false], [[rule({ max: FIN_AMT_MAX + 1 })], false], [[rule({ re: 'x' })], false], [['x'], false], [[null], false], [{}, false]
    ];
    for (const [rules, want] of cases) expect(finConfigOf(cfg({ rules })) !== null, JSON.stringify(rules).slice(0, 80)).toBe(want);
  });
  it('cleans a rule\'s texts as the record keeps them, idempotent, leaving what it can\'t read for the check', () => {
    const c = finClean('fin_c', cfg({ rules: [rule({ p: '  マー\nケット ', cat: ' Food ' }), 7] }));
    expect(c.rules).toEqual([rule({ p: 'マー ケット', cat: 'Food' }), 7]);
    expect(finClean('fin_c', c)).toEqual(c);
  });
});

describe('cleaning', () => {
  it('cleans texts as the record keeps them, then they read', () => {
    const e = finClean('fin_e', entry({ desc: '  lunch\n with​ friends ', cat: ' Dining ' }));
    expect(e).toMatchObject({ desc: 'lunch with friends', cat: 'Dining' });
    expect(finEntryOf(e)).not.toBeNull();
    const c = finClean('fin_c', cfg({ cats: [' Food', 'Food', '', 'Home'], notes: ['  a  b '] }));
    expect(c).toMatchObject({ cats: ['Food', 'Home'], notes: ['a b'] });
    expect(finConfigOf(c)).not.toBeNull();
  });
});

describe('the bounds, each edge on both sides', () => {
  const ok = (v: unknown) => v !== null;
  it('an entry: amounts 1…1億, shares 0…100 %, real calendar days, ids, texts counted in characters (code points)', () => {
    const cases: [Record<string, unknown>, boolean][] = [
      [{ amt: 1 }, true], [{ amt: FIN_AMT_MAX }, true], [{ amt: FIN_AMT_MAX + 1 }, false], [{ amt: 0 }, false],
      [{ ps: 0 }, true], [{ ps: FIN_BP }, true], [{ ps: FIN_BP + 1 }, false], [{ k: 's', ps: 0 }, true], [{ k: 's', ps: 1 }, false],
      [{ d: '2028-02-29' }, true], [{ d: '2000-02-29' }, true], [{ d: '2026-02-29' }, false], [{ d: '2100-02-29' }, false],
      [{ d: '2026-04-31' }, false], [{ d: '2026-12-31' }, true], [{ d: '2026-00-10' }, false], [{ d: '2026-11-03T00:00' }, false],
      [{ id: 'a#b#2026-01' }, true], [{ id: 'A:b_c-9' }, true], [{ id: 'x'.repeat(64) }, true], [{ id: 'x'.repeat(65) }, false], [{ id: 'é' }, false],
      // 200 characters, whatever their UTF-16 length: an emoji is one (two code units)
      [{ desc: 'x'.repeat(200) }, true], [{ desc: 'x'.repeat(201) }, false], [{ desc: '😀'.repeat(200) }, true], [{ desc: '😀'.repeat(201) }, false],
      [{ desc: 'お'.repeat(200) }, true], [{ cat: 'カ'.repeat(40) }, true], [{ cat: 'カ'.repeat(41) }, false], [{ cat: '' }, true],
      [{ desc: 'a\u200bb' }, false], [{ desc: 'e\u0301' }, false], [{ desc: 'é' }, true],
      [{ del: 1e12 }, true], [{ del: 1e12 - 1 }, false], [{ del: 1e14 }, true], [{ del: 1e14 + 1 }, false], [{ del: T + 0.5 }, false]
    ];
    for (const [extra, want] of cases) expect(ok(finEntryOf(entry(extra))), JSON.stringify(extra)).toBe(want);
  });

  it('a template: its id leaves room for `#YYYY-MM`, the day 1…31, every month at most once, any year', () => {
    const cases: [Record<string, unknown>, boolean][] = [
      [{ id: 'A:b_c-'.padEnd(56, 'x') }, true], [{ id: 'x'.repeat(57) }, false], [{ id: 'a#1' }, false],
      [{ day: 1 }, true], [{ day: 31 }, true], [{ amt: 1, ps: 0 }, true], [{ amt: FIN_AMT_MAX, ps: FIN_BP }, true], [{ amt: FIN_AMT_MAX + 1 }, false],
      [{ months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, true], [{ months: [12] }, true], [{ months: [1.5] }, false],
      [{ from: '1999-12', to: '2000-01' }, true], [{ to: '2026-01' }, true], [{ desc: '😀'.repeat(200) }, true], [{ desc: ' ' }, false]
    ];
    for (const [extra, want] of cases) expect(ok(finTemplateOf(tpl(extra))), JSON.stringify(extra)).toBe(want);
    // the longest template id's instance is an entry id
    expect(finEntryOf(entry({ id: finInstanceId('x'.repeat(56), '9999-12') }))).not.toBeNull();
  });

  it('the config: 50 categories and presets at most, each share 0…100 %', () => {
    const n = (k: number, p: string) => Array.from({ length: k }, (_, i) => `${p}${i}`);
    const cases: [Record<string, unknown>, boolean][] = [
      [{ cats: n(50, 'c') }, true], [{ cats: n(51, 'c') }, false], [{ notes: n(50, 'n') }, true], [{ notes: n(51, 'n') }, false],
      [{ notes: ['😀'.repeat(200)] }, true], [{ notes: ['x'.repeat(201)] }, false], [{ cats: ['カ'.repeat(40)] }, true],
      [{ split: { A: 0, B: FIN_BP } }, true], [{ split: { A: FIN_BP + 1, B: 0 } }, false], [{ split: null }, false], [{ notes: [''] }, false]
    ];
    for (const [extra, want] of cases) expect(ok(finConfigOf(cfg(extra))), JSON.stringify(extra).slice(0, 80)).toBe(want);
  });
});

describe('cleaning: whatever is typed, the record keeps what it cleaned (a property over random text)', () => {
  // the awkward characters: controls, breaks of every kind, zero-width and bidi marks, combining marks that compose
  // only once a stripped character between them goes (e ZWSP U+0301, ka ZWJ U+3099, the conjoining jamo), lone
  // surrogates, emoji, blank space of other widths
  const POOL = ['a', 'Z', 'e', 'か', '한', '\u1100', '\u1161', '\u0301', '\u3099', '😀', '\ud83d', '\udc00', ' ', '  ', '\t', '\n', '\r\n', '\u0085',
    '\u2028', '\u00a0', '\u3000', '\u0007', '\u007f', '\u200b', '\u200d', '\u202e', '\u2066', '\ufeff', ',', '#'];
  const text = (r: () => number, max: number) => Array.from({ length: Math.floor(r() * max) }, () => POOL[Math.floor(r() * POOL.length)]).join('');

  it('the cleaned op always reads (entry, template, config), and cleaning it again changes nothing', () => {
    const r = mulberry32(20261129);
    for (let i = 0; i < 3000; i++) {
      const long = i % 10 === 0 ? 260 : 24;
      const e = finClean('fin_e', entry({ desc: text(r, long), cat: text(r, long) }));
      expect(finEntryOf(e), JSON.stringify(e.desc)).not.toBeNull();
      expect(finClean('fin_e', e)).toEqual(e);
      const desc = `x${text(r, long)}`;
      const t = finClean('fin_t', tpl({ desc, cat: text(r, 12) }));
      expect(finTemplateOf(t), JSON.stringify(desc)).not.toBeNull();
      const c = finClean('fin_c', cfg({ cats: ['Food', ...Array.from({ length: 3 }, () => text(r, long))], notes: Array.from({ length: 3 }, () => text(r, long)) }));
      expect(finConfigOf(c), JSON.stringify(c)).not.toBeNull();
      expect(finClean('fin_c', c)).toEqual(c);
    }
  });

  it('composes what a stripped character kept apart, and drops a list’s items that clean to nothing or to a repeat', () => {
    expect(finClean('fin_e', entry({ desc: 'cafe\u200b\u0301' })).desc).toBe('café');
    expect(finClean('fin_c', cfg({ cats: ['Food', 'Fo\u200bod', '\u200b', ' Home '] })).cats).toEqual(['Food', 'Home']);
    // (an item not a string kept, so the config is refused, never quietly accepted without it)
    const odd = finClean('fin_c', cfg({ cats: [1, 'Food'], notes: ['a', null] }));
    expect([odd.cats, odd.notes]).toEqual([[1, 'Food'], ['a', null]]);
    expect(finConfigOf(odd)).toBeNull();
    // (numbers and the rest untouched: the contract refuses a wrong type, cleaning never coerces one)
    expect(finClean('fin_e', entry({ amt: '1200', desc: 5 }))).toMatchObject({ amt: '1200', desc: 5 });
  });
});

describe('an import\'s row (finImportOf: the relay\'s and record.ts\'s one parse)', () => {
  it('cleans, checks it as its type\'s op (never marked imp any more), names its slot; never a bank line', () => {
    expect(finImportOf({ type: 'fin_e', data: entry({ desc: ' lunch ' }) })).toEqual({
      type: 'fin_e', d: entry(), slot: `fin_e|${UUID}`, entry: finEntryOf(entry())
    });
    expect(finImportOf({ type: 'fin_e', data: entry({ imp: 1 }) })).toBeNull();
    expect([finValid('fin_e', entry()), finValid('fin_e', entry({ imp: 1 })), finValid('fin_b', entry())]).toEqual([true, false, false]);
    expect(finImportOf({ type: 'fin_b', data: { id: 'A:x', acct: 'sony', d: '2026-11-03', yen: -700, bal: 10, memo: 'm' } })).toBeNull();
    expect(finImportOf({ type: 'fin_t', data: tpl() })).toEqual({ type: 'fin_t', d: tpl(), slot: 'fin_t|rent-1', entry: null });
    expect(finImportOf({ type: 'fin_c', data: cfg() })).toMatchObject({ slot: 'fin_c|cfg', entry: null });
    // (a template or the config never marked)
    expect(finImportOf({ type: 'fin_t', data: tpl() })?.d.imp).toBeUndefined();
  });

  it('refuses a row not {type, data}, a type not the money\'s, data its type refuses or with no slot', () => {
    for (const bad of [null, 'x', [], {}, { type: 'fin_e' }, { type: 'fin_e', data: [] }, { type: 'food', data: entry() }, { type: 'fin_e', data: entry({ amt: 0 }) },
      { type: 'fin_t', data: tpl({ id: 'a#b' }) }, { type: 'fin_c', data: cfg({ id: 'x' }) }, { type: 'fin_c', data: cfg({ cats: [1] }) }]) {
      expect(finImportOf(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('the slots', () => {
  it('one per type and id; the config one', () => {
    expect(finSlot('fin_e', entry())).toBe(`fin_e|${UUID}`);
    expect(finSlot('fin_t', tpl())).toBe('fin_t|rent-1');
    expect(finSlot('fin_c', cfg())).toBe('fin_c|cfg');
    expect(finSlot('fin_c', cfg({ id: 'other' }))).toBeNull();
    expect(finSlot('fin_t', tpl({ id: 'a#b' }))).toBeNull();
    expect(finSlot('fin_e', entry({ id: 'a b' }))).toBeNull();
  });
});

describe('the split', () => {
  it('rounds the payer’s part half up, the other takes the rest', () => {
    expect(finSplit(3, 5000)).toEqual({ payerYen: 2, otherYen: 1 });
    expect(finSplit(1, 5000)).toEqual({ payerYen: 1, otherYen: 0 });
    expect(finSplit(99, 5000)).toEqual({ payerYen: 50, otherYen: 49 });
    expect(finSplit(101, 8000)).toEqual({ payerYen: 81, otherYen: 20 });
    expect(finSplit(101, FIN_BP)).toEqual({ payerYen: 101, otherYen: 0 });
    expect(finSplit(101, 0)).toEqual({ payerYen: 0, otherYen: 101 });
    expect(finSplit(0, 5000)).toEqual({ payerYen: 0, otherYen: 0 });
    expect(finSplit(FIN_AMT_MAX, 3333)).toEqual({ payerYen: 33_330_000, otherYen: 66_670_000 });
  });

  it('throws on anything but integer yen and basis points', () => {
    for (const [a, p] of [[1.5, 5000], [-FIN_AMT_MAX - 1, 5000], [NaN, 5000], [FIN_AMT_MAX + 1, 5000], [100, 0.5], [100, -1], [100, 10001], [100, NaN]] as const) {
      expect(() => finSplit(a, p), `${a} ${p}`).toThrow(TypeError);
    }
  });
});

describe('the split never loses or invents a yen', () => {
  it('adds back to the amount and lands within half a yen of the exact share, over many random amounts and shares', () => {
    const r = mulberry32(20261128);
    for (let i = 0; i < 20000; i++) {
      const amt = i % 4 === 0 ? 1 + Math.floor(r() * 1000) : 1 + Math.floor(r() * FIN_AMT_MAX);
      const ps = i % 5 === 0 ? [0, 2500, 3333, 5000, 6667, 7500, 8000, FIN_BP][i % 8] : Math.floor(r() * (FIN_BP + 1));
      const { payerYen, otherYen } = finSplit(amt, ps);
      expect(Number.isInteger(payerYen) && Number.isInteger(otherYen)).toBe(true);
      expect(payerYen + otherYen).toBe(amt);
      expect(payerYen >= 0 && otherYen >= 0).toBe(true);
      // exactly: |payerYen·FIN_BP − amt·ps| ≤ FIN_BP / 2, a half up on the tie
      const diff = payerYen * FIN_BP - amt * ps;
      expect(diff > -FIN_BP / 2 && diff <= FIN_BP / 2, `${amt} ${ps}`).toBe(true);
    }
  });

  it('is the old app’s arithmetic exactly (Math.round(amt × fraction)), so a row moved over keeps its yen', () => {
    // 45 × 0.7 is 31.499… in floats: the old app gave the payer 31, and so does finSplit (exact half-up would give 32
    // and move the balance by a yen on import)
    expect(finSplit(45, 7000).payerYen).toBe(31);
    // every whole-percent share and every amount the old app's rows reach agree with Math.round(amt × fraction)
    for (let pct = 0; pct <= 100; pct++) {
      const fraction = pct === 100 ? 1 : Number(`0.${String(pct).padStart(2, '0')}`);
      for (let amt = 1; amt <= 20000; amt++) if (finSplit(amt, pct * 100).payerYen !== Math.round(amt * fraction)) throw new Error(`${amt} ${pct}%`);
    }
  });
});

describe('the split is symmetric around zero (a refund cancels its expense to the yen)', () => {
  it('finSplit(−amt) is −finSplit(amt), over many random amounts and shares; never −0', () => {
    const r = mulberry32(20261205);
    for (let i = 0; i < 20000; i++) {
      const amt = 1 + Math.floor(r() * (i % 3 ? 1000 : FIN_AMT_MAX)), ps = Math.floor(r() * (FIN_BP + 1));
      const pos = finSplit(amt, ps), neg = finSplit(-amt, ps);
      expect([neg.payerYen, neg.otherYen]).toEqual([-pos.payerYen || 0, -pos.otherYen || 0]);
      expect(neg.payerYen + neg.otherYen).toBe(-amt);
    }
    expect(Object.is(finSplit(-1, 0).payerYen, 0)).toBe(true);
    expect(finSplit(-45, 7000)).toEqual({ payerYen: -31, otherYen: -14 });
  });

  it('an expense and its full refund net to 0, whatever the split', () => {
    for (const ps of [0, 3333, 5000, 7000, 8000, FIN_BP]) {
      const x = { amt: 4567, ps, payer: 'A' as const }, r = { ...x, amt: -4567 };
      expect(finNet([x, r]), String(ps)).toBe(0);
    }
  });
});

describe('the balance', () => {
  const e = (payer: 'A' | 'B', amt: number, ps: number, extra: Partial<FinEntry> = {}): FinEntry => ({ ...(entry({ payer, amt, ps }) as unknown as FinEntry), ...extra });

  it('nets every live entry from A’s side, a settlement of what’s owed bringing it to 0', () => {
    expect(finNet([])).toBe(0);
    expect(finNet([e('A', 1000, 5000)])).toBe(500);
    expect(finNet([e('A', 1000, 5000), e('B', 3000, 8000)])).toBe(500 - 600);
    expect(finNet([e('A', 1000, 5000), e('B', 500, 0, { k: 's' })])).toBe(0);
    expect(finNet([e('A', 1000, 5000), e('A', 9999, 0, { del: T })])).toBe(500);
  });
});
