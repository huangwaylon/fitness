// The split's defaults and the viewer's side (finance/split.ts), ported from the shared-expense app's split tests.
import { describe, expect, it } from 'vitest';
import { FIN_BP } from '#lib/contract/finance.ts';
import { defaultSplitFor, percentOf, shareFor } from './split.ts';

describe('defaultSplitFor', () => {
  const config = { split: { A: 8000, B: 2000 } };

  it('reads only the payer’s own value, never mirroring one from the other', () => {
    expect(defaultSplitFor(config, 'A')).toBe(8000);
    expect(defaultSplitFor(config, 'B')).toBe(2000);
    const lopsided = { split: { A: 8000, B: 8000 } };
    expect([defaultSplitFor(lopsided, 'A'), defaultSplitFor(lopsided, 'B')]).toEqual([8000, 8000]);
  });

  it('falls back per person to the even split, whatever the config carries', () => {
    expect(defaultSplitFor({ split: { A: 8000 } as never }, 'B')).toBe(5000);
    for (const v of [NaN, Infinity, undefined, null, 'half', {}, 0.8, -1, 10001]) expect(defaultSplitFor({ split: { A: v, B: 0 } as never }, 'A'), String(v)).toBe(5000);
    expect(defaultSplitFor(undefined, 'A')).toBe(5000);
    expect(defaultSplitFor({ split: { A: 0, B: FIN_BP } }, 'A')).toBe(0);
  });
});

describe('the viewer’s side', () => {
  it('is the payer’s own share for the payer, the rest for the other', () => {
    const e = { payer: 'A' as const, ps: 8000 };
    expect([shareFor(e, 'A'), shareFor(e, 'B')]).toEqual([8000, 2000]);
    expect([shareFor({ payer: 'B', ps: FIN_BP }, 'B'), shareFor({ payer: 'B', ps: FIN_BP }, 'A')]).toEqual([FIN_BP, 0]);
  });

  it('rounds to a whole percent for display, half up', () => {
    expect([0, 5000, 3340, 3350, 8000, FIN_BP, 3333, 6667].map(percentOf)).toEqual([0, 50, 33, 34, 80, 100, 33, 67]);
  });
});
