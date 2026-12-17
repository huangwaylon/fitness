// ask.svelte.ts: a sheet's question as a promise of its answer.
import { describe, expect, it } from 'vitest';
import { Ask } from './ask.svelte.ts';

describe('Ask', () => {
  it('open while asked; the verb answers yes, キャンセル no, and closes it', async () => {
    const q = new Ask();
    const yes = q.ask('Replace?');
    expect(q.text).toBe('Replace?');
    q.answer(true);
    expect([await yes, q.text]).toEqual([true, null]);
    const no = q.ask('Replace?');
    q.answer(false);
    expect([await no, q.text]).toEqual([false, null]);
  });
  it('a second question answers the first no; an answer with none open does nothing', async () => {
    const q = new Ask();
    const first = q.ask('one');
    const second = q.ask('two');
    expect([await first, q.text]).toEqual([false, 'two']);
    q.answer(true);
    q.answer(false);
    expect(await second).toBe(true);
  });
});
