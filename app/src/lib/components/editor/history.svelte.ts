// The layout editor's ⌘Z (Editor.svelte; docs/island-layout.md "The editor"): each action's before and after, undo
// reverting it over the island as it is now (edits.ts revert: a partner's changes since stay), redo again; the last
// 200 kept. Kept as plain data, never the Layouts: the caches keyed by a layout (layout/fields.ts, height.ts, mesh.ts:
// the 3D preview's ~4 MB of rasters a layout) live as long as it does. Raw: the layouts aren't proxied.
import { Layout } from '#lib/layout/model.ts';
import { revert } from './edits.ts';

type Snap = Pick<Layout, 'codes' | 'objects' | 'homes'>;
interface Action { before: Snap; after: Snap; label: string }
const snap = (l: Layout): Snap => ({ codes: l.codes, objects: l.objects, homes: l.homes });
const unsnap = (s: Snap): Layout => new Layout(s.codes, s.objects, s.homes);

/** `now`: the island as it is; `send`: a new layout's ops out (store.apply); `say`: the action's word in the toast. */
export function editHistory(o: { now: () => Layout; send: (next: Layout) => void; say: (text: string) => void }) {
  let undos = $state.raw<Action[]>([]);
  let redos = $state.raw<Action[]>([]);
  return {
    get canUndo() {
      return undos.length > 0;
    },
    get canRedo() {
      return redos.length > 0;
    },
    /** An action done (`before` → `after`): undoable, and nothing to redo any more. */
    push(before: Layout, after: Layout, label: string) {
      undos = [...undos.slice(-199), { before: snap(before), after: snap(after), label }];
      redos = [];
    },
    undo() {
      const a = undos.at(-1);
      if (!a) return;
      undos = undos.slice(0, -1);
      o.send(revert(o.now(), unsnap(a.before), unsnap(a.after)));
      redos = [...redos, a];
      o.say(`取り消した: ${a.label}`);
    },
    redo() {
      const a = redos.at(-1);
      if (!a) return;
      redos = redos.slice(0, -1);
      o.send(revert(o.now(), unsnap(a.after), unsnap(a.before)));
      undos = [...undos, a];
      o.say(`やり直した: ${a.label}`);
    }
  };
}
