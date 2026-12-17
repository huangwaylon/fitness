// お金's phone writes (source.ts): what a phone sends is what its own fold reads back; each action's op and its toast;
// a write from a form opened before another phone's change.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinTemplate, FinType } from '#lib/contract/finance.ts';
import { finFold } from '#lib/finance/fold.ts';
import { ledgerOf, type FinRow } from '#lib/finance/ledger.ts';
import { retiredTemplate, restoredTemplate } from '#lib/finance/recurring.ts';
import '#lib/i18n/money.ts';
import { finLang } from './lang.svelte.ts';
import { deleteTemplate, newEntryId, newId, newTemplateId, removeEntry, restoreEntry, saveEntry, saveTemplate, type MoneySource } from './source.ts';

const h = vi.hoisted(() => ({ toasts: [] as string[], langs: [] as (string | undefined)[] }));
vi.mock('#lib/ui-state/toast.svelte.ts', () => ({ toasts: { show: (text: string, _ms?: number, o?: { lang?: string }) => void (h.toasts.push(text), h.langs.push(o?.lang)) } }));
beforeEach(() => void ((h.toasts = []), (h.langs = [])));

function fakeSource(ok = true, rows: FinRow[] = []): MoneySource & { sent: { type: FinType; data: Record<string, unknown>; base?: Record<string, unknown> }[] } {
  const sent: { type: FinType; data: Record<string, unknown>; base?: Record<string, unknown> }[] = [];
  return {
    me: 'A', names: { A: 'ウェイ', B: 'うめ' }, today: '2026-11-28', ledger: ledgerOf(rows), pending: new Set(), offline: true, sent,
    send(type, data, base) {
      if (!ok) return false;
      sent.push({ type, data, ...(base ? { base } : {}) });
      return true;
    },
    refresh: () => Promise.resolve()
  };
}

const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費', ...o });

describe('a phone’s money writes', () => {
  it('an entry with a doubled space, a tab or a line break in its note is sent clean and shows at once (offline too)', () => {
    const src = fakeSource();
    saveEntry(src, e({ desc: 'ランチ  with\tうめ\nさん ' }));
    removeEntry(src, e({ id: 'e2', desc: 'a  b' }));
    const events = src.sent.map((s, i) => ({ id: `q${i}`, ...s }));
    const { ledger, pending } = finFold([], events);
    expect(ledger.bad).toBe(0);
    expect(ledger.all.get('e1')?.desc).toBe('ランチ with うめ さん');
    expect(ledger.all.get('e2')?.del).toBeTypeOf('number');
    expect([...pending]).toEqual(['e1', 'e2']);
  });
  it('a recurring cost’s name likewise', () => {
    const src = fakeSource();
    const tpl: FinTemplate = { id: 't1', desc: '家賃  （サンプル）', cat: '住居', payer: 'B', amt: 120000, ps: null, months: [], day: 31, from: '2026-01', to: null };
    saveTemplate(src, tpl, 'fin.toast.added');
    const { ledger } = finFold([], src.sent.map((s, i) => ({ id: `q${i}`, ...s })));
    expect(ledger.bad).toBe(0);
    expect(ledger.templates.map((x) => x.desc)).toEqual(['家賃 （サンプル）']);
  });
});

describe('a write over the entry as this phone has it (its base: the record refuses it stale if the other phone changed it meanwhile, LM-04)', () => {
  const tpl: FinTemplate = { id: 't1', desc: '家賃', cat: '住居', payer: 'B', amt: 120000, ps: null, months: [], day: 27, from: '2026-01', to: null };
  it('an edit, a delete, a restore and a cost\'s edit carry the slot as the ledger holds it; an add none', () => {
    const held = e({ amt: 1500 });
    const src = fakeSource(true, [{ type: 'fin_e', d: { ...held } }, { type: 'fin_t', d: { ...tpl } }]);
    saveEntry(src, e({ id: 'new1' }));
    saveEntry(src, e({ amt: 1500, desc: 'メモ' }), e());
    removeEntry(src, e());
    saveTemplate(src, { ...tpl, amt: 130000 }, 'fin.toast.saved', tpl);
    expect(src.sent.map((x) => x.base ?? null)).toEqual([null, held, held, tpl]);
  });
  it('a restore\'s base is the deleted entry (its del with it)', () => {
    const gone = e({ del: Date.parse('2026-11-20T00:00:00Z') });
    const src = fakeSource(true, [{ type: 'fin_e', d: { ...gone } }]);
    restoreEntry(src, gone);
    expect(src.sent[0].base).toEqual(gone);
  });
});

describe('each action’s op and its toast', () => {
  const tpl: FinTemplate = { id: 't1', desc: '家賃', cat: '住居', payer: 'B', amt: 120000, ps: null, months: [], day: 27, from: '2026-01', to: null };
  it('an add or an edit: the entry live (a delete cleared); 追加しました / 保存しました', () => {
    const src = fakeSource();
    saveEntry(src, e());
    saveEntry(src, e({ del: 5, amt: 2000 }), e());
    expect(src.sent).toEqual([{ type: 'fin_e', data: e() }, { type: 'fin_e', data: e({ amt: 2000 }) }]);
    expect(h.toasts).toEqual(['追加しました', '保存しました']);
  });
  it('a delete sets `del` (now); a restore sends it back without; 削除しました / 元に戻しました', () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-28T03:00:00Z') });
    try {
      const src = fakeSource();
      removeEntry(src, e());
      restoreEntry(src, e({ del: 123 }));
      expect(src.sent.map((s) => s.data)).toEqual([{ ...e(), del: Date.parse('2026-11-28T03:00:00Z') }, e()]);
      expect(h.toasts).toEqual(['削除しました', '元に戻しました']);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a cost stopped (to: last month), started again (to: null), deleted (`del`); a save never carries a `del`', () => {
    const src = fakeSource();
    saveTemplate(src, retiredTemplate(tpl, '2026-11'), 'fin.toast.retired');
    saveTemplate(src, restoredTemplate({ ...tpl, to: '2026-10', del: 9 }), 'fin.toast.restored');
    deleteTemplate(src, tpl);
    expect(src.sent.map((s) => [s.type, s.data.to, s.data.del])).toEqual([['fin_t', '2026-10', undefined], ['fin_t', null, undefined], ['fin_t', null, expect.any(Number)]]);
    expect(src.sent[1].data).not.toHaveProperty('del');
    expect(h.toasts).toEqual(['停止しました', '元に戻しました', '削除しました']);
  });
  it('an op that can’t be queued (no key, the guest) says 保存できませんでした, never 追加しました', () => {
    const src = fakeSource(false);
    saveEntry(src, e());
    deleteTemplate(src, tpl);
    expect(h.toasts).toEqual(['保存できませんでした。', '保存できませんでした。']);
  });
  it('each toast read in お金’s language (its `lang`), never the app’s: 日本語, the desk’s English', () => {
    const src = fakeSource();
    saveEntry(src, e());
    finLang.desk = true;
    try {
      saveEntry(src, e({ id: 'e2' }));
      saveEntry(fakeSource(false), e());
    } finally {
      finLang.desk = false;
    }
    expect(h.langs).toEqual(['ja', 'en', 'en']);
  });
  it('new ids: an entry’s 32 hex, a cost’s `t` and 16 hex, the desk’s its prefix and 20; each its own', () => {
    const ids = [newEntryId(), newEntryId(), newTemplateId(), newTemplateId(), newId('dkb'), newId('dkb')];
    expect(new Set(ids).size).toBe(6);
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[2]).toMatch(/^t[0-9a-f]{16}$/);
    expect(ids[4]).toMatch(/^dkb[0-9a-f]{20}$/);
  });
  it('without randomUUID (an insecure dev context): still hex, its length, its own', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array<ArrayBuffer>) => real.getRandomValues(b) });
    try {
      const ids = [newEntryId(), newEntryId(), newTemplateId()];
      expect([ids[0].length, ids[2].length, new Set(ids).size]).toEqual([32, 17, 3]);
      expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a write from a form opened before another phone’s change', () => {
  const tpl: FinTemplate = { id: 't1', desc: '家賃', cat: '住居', payer: 'B', amt: 120000, ps: null, months: [], day: 27, from: '2026-01', to: null };
  // the record has moved on since the form opened: うめ's phone renamed the cost and changed the entry
  const now: FinRow[] = [{ type: 'fin_e', d: { ...e({ amt: 2000, desc: 'スーパー（うめ）' }) } }, { type: 'fin_t', d: { ...tpl, desc: '家賃（新）', amt: 130000 } }];
  it('a delete (the form’s or a row’s) writes the entry as it is now, not as the form opened', () => {
    const src = fakeSource(true, now);
    removeEntry(src, e());
    expect(src.sent[0].data).toMatchObject({ amt: 2000, desc: 'スーパー（うめ）', del: expect.any(Number) });
  });
  it('an entry edited: only the fields the form changed, over the entry as it is now (うめ’s amount and note stay)', () => {
    const src = fakeSource(true, now);
    saveEntry(src, e({ cat: '日用品' }), e());
    // (its base the entry as the ledger has it)
    expect(src.sent).toEqual([{ type: 'fin_e', data: e({ amt: 2000, desc: 'スーパー（うめ）', cat: '日用品' }), base: e({ amt: 2000, desc: 'スーパー（うめ）' }) }]);
    expect(h.toasts).toEqual(['保存しました']);
  });
  it('an edit of an entry another phone deleted since: nothing sent (never revived), said', () => {
    const src = fakeSource(true, [{ type: 'fin_e', d: { ...e(), del: Date.parse('2026-11-20T00:00:00Z') } }]);
    saveEntry(src, e({ amt: 3000 }), e());
    expect(src.sent).toEqual([]);
    expect(h.toasts).toEqual(['この記録はほかの端末で削除されています。']);
  });
  it('a cost stopped or started again: only what the form changed, over the cost as it is now', () => {
    const src = fakeSource(true, now);
    saveTemplate(src, retiredTemplate(tpl, '2026-11'), 'fin.toast.retired', tpl);
    saveTemplate(src, restoredTemplate(retiredTemplate({ ...tpl, day: 5 }, '2026-11')), 'fin.toast.restored', retiredTemplate(tpl, '2026-11'));
    expect(src.sent.map((s) => [s.data.desc, s.data.amt, s.data.day, s.data.to])).toEqual([['家賃（新）', 130000, 27, '2026-10'], ['家賃（新）', 130000, 5, null]]);
  });
  it('an edit, a stop or a restart of a cost another phone deleted since: nothing sent (never revived), said', () => {
    const src = fakeSource(true, [{ type: 'fin_t', d: { ...tpl, del: 5 } }]);
    saveTemplate(src, { ...tpl, amt: 125000 }, 'fin.toast.saved', tpl);
    saveTemplate(src, retiredTemplate(tpl, '2026-11'), 'fin.toast.retired', tpl);
    expect(src.sent).toEqual([]);
    expect(h.toasts).toEqual(['この定期の支出はほかの端末で削除されています。', 'この定期の支出はほかの端末で削除されています。']);
  });
  it('a cost deleted writes it as it is now (a name typed and not saved never recorded)', () => {
    const src = fakeSource(true, now);
    deleteTemplate(src, tpl);
    expect(src.sent[0].data).toMatchObject({ desc: '家賃（新）', amt: 130000, del: expect.any(Number) });
  });
});
