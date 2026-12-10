// Every text cleaner strips invisible characters BEFORE normalising (contract/text.ts cleanLine's fix, 97313ad2e): a
// zero-width character between a letter and its combining mark, stripped after NFC, left the two apart, and a second
// clean joined them — the relay, which cleans then checks an op is already clean, refused what it had cleaned.
import { describe, expect, it } from 'vitest';
import { cleanText } from './board.ts';
import { cleanNote } from './text.ts';
import { TODO_NOTE } from './todo.ts';
import { hikeClean } from './hike.ts';
import { cleanSay } from './live-protocol.ts';

const CASES = ['e​́', 'Cafe‍́ au lait', 'A⁠̊gström', 'か​゙', 'line1​́\nline2'];

describe('text cleaners: strip, then normalise (cleaning twice changes nothing)', () => {
  for (const [name, clean] of [['board cleanText', cleanText], ['todo cleanNote', (s: string) => cleanNote(s, TODO_NOTE)], ['cleanSay', (s: string) => cleanSay(s) ?? '']] as const)
    it(name, () => {
      for (const s of CASES) {
        const once = clean(s);
        expect(clean(once), JSON.stringify(s)).toBe(once);
        expect(once.normalize('NFC')).toBe(once);
      }
    });
  it('hikeClean (notes)', () => {
    for (const s of CASES) {
      const once = hikeClean({ notes: s });
      if (once && typeof once.notes === 'string') expect(hikeClean({ notes: once.notes })?.notes).toBe(once.notes);
    }
  });
});
