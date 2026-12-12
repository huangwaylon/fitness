// The island sheet's お金 source (island.svelte.ts): its writes carry their base (LM-04), and an op the record refused
// says why in お金's words: changed on the other phone (stale), else the plain failure.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sends: [] as unknown[][] }));
vi.mock('#lib/store/week.svelte.ts', () => ({ week: { send: (...a: unknown[]) => (h.sends.push(a), { ok: true }), offline: false, refresh: async () => {} } }));

describe('the island sheet’s お金', () => {
  it('a write hands the week its base; none when there is none', async () => {
    const { islandMoney } = await import('./island.svelte.ts');
    const base = { id: 'e1', amt: 1000 };
    islandMoney.send('fin_e', { id: 'e1', amt: 1500 }, base);
    islandMoney.send('fin_e', { id: 'e2', amt: 1 });
    expect(h.sends).toEqual([['fin_e', { id: 'e1', amt: 1500 }, { base }], ['fin_e', { id: 'e2', amt: 1 }, {}]]);
  });
  it('a refusal says stale when one was, else the failure', async () => {
    await import('./island.svelte.ts');
    const { finRefused } = await import('#lib/store/live.ts');
    expect(finRefused.say?.([{ detail: 'stale' }])).toBe('ほかの端末で変更されていたため、保存できませんでした。内容を確認して、もう一度編集してください。');
    expect(finRefused.say?.([{ detail: 'not a category' }])).toBe('保存できませんでした。');
  });
});
