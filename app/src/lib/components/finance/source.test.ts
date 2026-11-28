// お金's writes (components/finance/source.ts): what a phone sends is what its own fold reads back, so an entry typed
// with untidy text never vanishes from the list while it waits in the queue; each action's op (an edit, a delete's
// `del`, a restore, a cost stopped, started again or deleted) and the toast that says it (保存できませんでした when the
// op couldn't be queued). The e2e (money*.spec) leave these to this file.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinTemplate, FinType } from '#lib/contract/finance.ts';
import { finFold } from '#lib/finance/fold.ts';
import { ledgerOf } from '#lib/finance/ledger.ts';
import { retiredTemplate, restoredTemplate } from '#lib/finance/recurring.ts';
import '#lib/i18n/money.ts';
import { deleteTemplate, newEntryId, newTemplateId, removeEntry, restoreEntry, saveEntry, saveTemplate, type MoneySource } from './source.ts';

const h = vi.hoisted(() => ({ toasts: [] as string[] }));
vi.mock('#lib/ui-state/toast.svelte.ts', () => ({ toasts: { show: (text: string) => void h.toasts.push(text) } }));
beforeEach(() => void (h.toasts = []));

function fakeSource(ok = true): MoneySource & { sent: { type: FinType; data: Record<string, unknown> }[] } {
  const sent: { type: FinType; data: Record<string, unknown> }[] = [];
  return {
    me: 'A', names: { A: 'ウェイ', B: 'うめ' }, today: '2026-11-28', ledger: ledgerOf([]), pending: new Set(), offline: true, sent,
    send(type, data) {
      if (!ok) return false;
      sent.push({ type, data });
      return true;
    },
    refresh: () => Promise.resolve()
  };
}

const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費', ...o });

describe('a phone’s money writes', () => {
  it('an entry with a doubled space, a tab or a line break in its note is sent clean and shows at once (offline too)', () => {
    const src = fakeSource();
    saveEntry(src, e({ desc: 'ランチ  with\tうめ\nさん ' }), false);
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

describe('each action’s op and its toast', () => {
  const tpl: FinTemplate = { id: 't1', desc: '家賃', cat: '住居', payer: 'B', amt: 120000, ps: null, months: [], day: 27, from: '2026-01', to: null };
  it('an add or an edit: the entry live (a delete cleared), never the import’s mark; 追加しました / 保存しました', () => {
    const src = fakeSource();
    saveEntry(src, e(), false);
    saveEntry(src, e({ imp: 1, del: 5, amt: 2000 }), true);
    expect(src.sent).toEqual([{ type: 'fin_e', data: e() }, { type: 'fin_e', data: e({ amt: 2000 }) }]);
    expect(h.toasts).toEqual(['追加しました', '保存しました']);
  });
  it('a delete sets `del` (now); a restore sends it back without; 削除しました / 元に戻しました', () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-28T03:00:00Z') });
    try {
      const src = fakeSource();
      removeEntry(src, e({ imp: 1 }));
      restoreEntry(src, e({ del: 123, imp: 1 }));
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
    saveEntry(src, e(), false);
    deleteTemplate(src, tpl);
    expect(h.toasts).toEqual(['保存できませんでした。', '保存できませんでした。']);
  });
  it('new ids: an entry’s a UUID, a cost’s `t` and 16 hex, each its own (the contract’s id characters, ≤ 64)', () => {
    const ids = [newEntryId(), newEntryId(), newTemplateId(), newTemplateId()];
    expect(new Set(ids).size).toBe(4);
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[2]).toMatch(/^t[0-9a-f]{16}$/);
  });
});
