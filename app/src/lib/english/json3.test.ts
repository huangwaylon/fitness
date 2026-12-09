import { describe, expect, it } from 'vitest';
import { captionFiles, captionWords, normWord, type Json3 } from './json3.ts';

/** events: [start ms, [[text, offset ms | undefined], …]] */
const json3 = (events: [number, [string, number | undefined][]][]): Json3 => ({
  events: events.map(([tStartMs, segs]) => ({ tStartMs, segs: segs.map(([utf8, tOffsetMs]) => ({ utf8, ...(tOffsetMs === undefined ? {} : { tOffsetMs }) })) }))
});

describe('json3 captions', () => {
  it('normWord, captionFiles', () => {
    expect(normWord("Don’t!")).toBe('dont');
    expect(captionFiles('abc')).toEqual(['abc.en-orig.json3', 'abc.en.json3']);
  });

  it('words in time order, [sounds] and >> dropped, each to the next word (at most span s)', () => {
    const d = json3([[2000, [['>> so', 0], [' [laughs] yeah-right', 300]]], [1000, [['first', undefined]]]]);
    expect(captionWords(d)).toEqual([
      { w: 'first', t: 1, e: 1.6 }, { w: 'so', t: 2, e: 2.3 }, { w: 'yeah', t: 2.3, e: 2.3 }, { w: 'right', t: 2.3, e: 2.9 }
    ]);
    expect(captionWords(d, { span: 0.8 }).at(-1)!.e).toBeCloseTo(3.1);
  });

  it('spell: a numeral as the words a line spells', () => {
    const d = json3([[0, [['500', 0]]]]);
    expect(captionWords(d, { spell: (w) => (w === '500' ? ['five', 'hundred'] : [w]) }).map((x) => x.w)).toEqual(['five', 'hundred']);
  });

  it("loose: an event's own first word 2 s or more after the last (its start the caption's), else not", () => {
    const d = json3([[0, [['one', 0], [' two', 400]]], [3000, [['three', undefined]]], [3500, [['four', undefined]]]]);
    expect(captionWords(d, { loose: true }).map((x) => [x.w, !!x.loose])).toEqual([['one', false], ['two', false], ['three', true], ['four', false]]);
    expect(captionWords(d).some((x) => x.loose)).toBe(false);
  });

  it('pause: a sentence ends at a >> turn and before a long gap', () => {
    const d = json3([[0, [['hi', 0], [' there', 300]]], [1000, [['>> yes', 0]]], [4000, [['ok', 0]]]]);
    expect(captionWords(d, { pause: 1.3 }).map((x) => [x.w, x.end])).toEqual([['hi', false], ['there', true], ['yes', true], ['ok', false]]);
  });
});
