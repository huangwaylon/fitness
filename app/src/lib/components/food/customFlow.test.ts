// マイ食品's 保存 with a photo (customFlow.svelte.ts save): the photo kept on this phone first (customPics keepPhoto, till
// the relay has it); one storage refused is never named by the food the other phones read (review X-04: a broken
// picture there for good), the food saved again without it, and said.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ kept: true, saves: [] as Record<string, unknown>[], said: [] as string[] }));
vi.mock('./customPics.svelte.ts', () => ({ keepPhoto: async () => h.kept, drainPhotos: vi.fn(async () => {}) }));
vi.mock('#lib/store/meals.ts', () => ({
  saveCustom: (e: Record<string, unknown>) => (h.saves.push(e), { ok: true, id: (e.id as string) ?? 'c1' }),
  logCustom: vi.fn(),
  removeCustom: vi.fn()
}));
vi.mock('./banners.ts', () => ({ said: (k: string) => void h.said.push(k), addedTo: vi.fn(), undoable: vi.fn() }));

const { CustomFlow } = await import('./customFlow.svelte.ts');

const env = () => ({ levels: { backOver: vi.fn(), has: () => true, go: vi.fn(), swap: vi.fn() }, me: () => 'A' }) as never;
const flush = () => new Promise((ok) => setTimeout(ok, 0));

beforeEach(() => {
  h.kept = true;
  h.saves = [];
  h.said = [];
});

describe('マイ食品 saved with a photo', () => {
  const save = async () => {
    const f = new CustomFlow(env());
    f.draft = { ...f.draft, n: 'おにぎり', k: '180' } as never;
    f.setPhoto({ blob: new Blob(['x'], { type: 'image/webp' }), id: 'ab'.repeat(16) });
    expect(f.save({ k: 'custom', id: null } as never)).toBe(true);
    await flush();
  };

  it('kept: the food names it, once', async () => {
    await save();
    expect(h.saves.map((s) => s.img)).toEqual(['ab'.repeat(16)]);
    expect(h.said).not.toContain('food.photoKeepFailed');
  });

  it('not kept (storage full): saved again without it, so no phone names a picture the relay never gets; said', async () => {
    h.kept = false;
    await save();
    expect(h.saves).toHaveLength(2);
    expect([h.saves[1].id, h.saves[1].img, h.saves[1].n]).toEqual(['c1', undefined, 'おにぎり']);
    expect(h.said).toContain('food.photoKeepFailed');
  });
});
