// What the friends' viewer keeps of a calendar (docs/calendar.md "The viewer"): the name picked and the unsent marks,
// in localStorage under `cal:<hash8(token)>` (FNV-1a of the token, 8 hex): the token itself never stored. A storage
// that can't be read or written (a private tab's, full) keeps nothing.
import type { CalSaved, CalStore } from '#lib/calendar/sync.svelte.ts';
import { isRec } from '#lib/contract/guards.ts';
import { fnv1a } from '#lib/random.ts';

const kv = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

/** The store of the calendar a token opens. */
export function calStore(token: string): CalStore {
  const key = `cal:${fnv1a(token).toString(16).padStart(8, '0')}`;
  return {
    load() {
      try {
        const v: unknown = JSON.parse(kv()?.getItem(key) ?? 'null');
        if (!isRec(v)) return null;
        // (the cells' shapes are sync's to check)
        return { me: typeof v.me === 'string' ? v.me : null, pending: isRec(v.pending) ? (v.pending as CalSaved['pending']) : {}, ...(isRec(v.others) ? { others: v.others as CalSaved['others'] } : {}) };
      } catch {
        return null;
      }
    },
    save(s) {
      try {
        kv()?.setItem(key, JSON.stringify(s));
      } catch {
        /* this visit only */
      }
    }
  };
}
