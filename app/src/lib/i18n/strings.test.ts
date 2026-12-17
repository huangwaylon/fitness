// A lazily loaded part's strings (index.ts addStrings): its Japanese at once, its English fetched only once English is
// wanted, whether the part came before the switch or after it; Japanese meanwhile. perLocaleCatalog: a chunk a language.
import { describe, expect, it, vi } from 'vitest';
import { addStrings, loadEnglish, perLocaleCatalog, t } from './index.ts';
import { i18n } from './state.svelte.ts';

describe('addStrings', () => {
  it('English only once wanted, for a part before the switch and one after', async () => {
    const early = vi.fn(async () => ({ default: { 'zz.early': 'Early' } }));
    addStrings({ 'zz.early': '前' }, early);
    expect([t('zz.early'), early.mock.calls.length]).toEqual(['前', 0]);
    await loadEnglish();
    expect([t('zz.early', undefined, 'en'), early.mock.calls.length]).toEqual(['Early', 1]);
    const rev = i18n.rev;
    let land!: () => void;
    const late = vi.fn(() => new Promise<{ default: Record<string, string> }>((r) => (land = () => r({ default: { 'zz.late': 'Late' } }))));
    addStrings({ 'zz.late': '後' }, late);
    await Promise.resolve();
    expect(t('zz.late', undefined, 'en')).toBe('後'); // (Japanese till it lands)
    land();
    await vi.waitFor(() => expect(t('zz.late', undefined, 'en')).toBe('Late'));
    expect(i18n.rev).toBeGreaterThan(rev); // (what's on screen reads it again)
  });
});

describe('perLocaleCatalog', () => {
  it("each language's chunk once, only that language merged; a failed load asked for again; rev only when asked", async () => {
    let fail = true;
    const ja = vi.fn(async () => {
      if (fail) throw new TypeError('Load failed');
      return { default: { 'zz.cat': '猫' } };
    });
    const en = vi.fn(async () => ({ default: { 'zz.cat': 'Cat' } }));
    const load = perLocaleCatalog(ja, en);
    const rev = i18n.rev;
    await expect(load('ja')).rejects.toThrow('Load failed');
    fail = false;
    await load('ja');
    await load('ja');
    expect([ja.mock.calls.length, en.mock.calls.length, t('zz.cat', undefined, 'ja'), i18n.rev]).toEqual([2, 0, '猫', rev]);
    await perLocaleCatalog(ja, async () => ({ default: { 'zz.dog': 'Dog' } }), { rev: true })('en');
    expect([t('zz.dog', undefined, 'en'), i18n.rev]).toEqual(['Dog', rev + 1]);
  });
});
