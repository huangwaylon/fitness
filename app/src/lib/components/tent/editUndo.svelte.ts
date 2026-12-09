// もようがえ's 取り消す (TentEdit.svelte; steps.ts: each change a batch, its undo a step): each room's steps on this
// phone, newest last, kept while the page is (a close and an opening keep them); ⌘Z, the bar's 取り消す and a toast's
// (`key`: that one) take one back. A step is off the stack only once it's done: one refused (a room grown since whose
// smaller self would leave pieces outside, the room full) stays to be taken back later.
import { cue } from '#lib/sound/cues.ts';
import type { Step } from './steps.ts';

const undos = new Map<string, { step: Step; key: number }[]>();
const UNDO_MAX = 30;
let undoKeys = 0;

/** `sc`: the room's scope; `run`: a step done as one batch (false: refused); `ready`: before one's taken back (a held
 *  piece put back), whether it may be (false: refused, said). */
export function editUndo(o: { sc: () => string; run: (step: Step) => boolean; ready: (step: Step) => boolean }) {
  const stack = () => undos.get(o.sc()) ?? (undos.set(o.sc(), []), undos.get(o.sc())!);
  /** How many steps there are to take back (the button's state). */
  let n = $state(stack().length);
  return {
    get n() {
      return n;
    },
    /** A change's undo onto the stack: its key (a toast's 取り消す takes back that one); -1: none. */
    remember(step: Step | null): number {
      if (!step) return -1;
      const st = stack(), key = ++undoKeys;
      st.push({ step, key });
      if (st.length > UNDO_MAX) st.shift();
      n = st.length;
      return key;
    },
    /** The last change (or the one `key` names) taken back; false when it can't be. */
    takeBack(key?: number): boolean {
      const st = stack(), i = key === undefined ? st.length - 1 : st.findIndex((e) => e.key === key);
      if (i < 0) return false;
      const e = st[i];
      if (!o.ready(e.step)) return false;
      if (!o.run(e.step)) {
        cue('boop');
        return false;
      }
      st.splice(st.indexOf(e), 1);
      n = st.length;
      cue('undo');
      return true;
    }
  };
}
