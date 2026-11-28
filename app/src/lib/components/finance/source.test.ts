// お金's writes (components/finance/source.ts): what a phone sends is what its own fold reads back, so an entry typed
// with untidy text never vanishes from the list while it waits in the queue.
import { describe, expect, it } from 'vitest';
import type { FinEntry, FinTemplate, FinType } from '#lib/contract/finance.ts';
import { finFold } from '#lib/finance/fold.ts';
import { ledgerOf } from '#lib/finance/ledger.ts';
import { removeEntry, saveEntry, saveTemplate, type MoneySource } from './source.ts';

function fakeSource(): MoneySource & { sent: { type: FinType; data: Record<string, unknown> }[] } {
  const sent: { type: FinType; data: Record<string, unknown> }[] = [];
  return {
    me: 'A', names: { A: 'ウェイ', B: 'うめ' }, today: '2026-11-28', ledger: ledgerOf([]), pending: new Set(), offline: true, sent,
    send(type, data) {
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
