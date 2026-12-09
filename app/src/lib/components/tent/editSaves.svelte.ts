// もようがえ's saved arrangements (TentEdit.svelte; contract/roomSave.ts, steps.ts restoreStep): the sheet's slots, then
// a slot's step in the same paper (‹ back to the slots, ✕ closes, one verb: no キャンセル): 保存 (its name: a changed one
// asks before ‹ or ✕ throws it away), 呼び出す (one batch, one undo; what nobody here has left out, said) or 削除, asked.
import { t } from '#lib/i18n/index.ts';
import '#lib/i18n/rooms.ts'; // its strings, loaded with it
import { pieceName } from '#lib/i18n/tent.ts';
import { formatSyncTime } from '#lib/i18n/format.ts';
import { cue } from '#lib/sound/cues.ts';
import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
import { sendRoomSave } from '#lib/store/actions.ts';
import { saveName, type RoomSaveOp } from '#lib/contract/roomSave.ts';
import { restoreStep, savedPieces, type RoomNow, type Step } from './steps.ts';

type Save = Extract<RoomSaveOp, { name: string }>;

/** `saves`: the room's slots (null: empty); `has`: a piece a saved arrangement may put down; `load`: a step done as one
 *  batch, its undo's key (-1: refused); `takeBack(key)`: that undo; `close`: what's held put back. */
export function editSaves(o: {
  sc: () => RoomSaveOp['sc'];
  clock: () => number;
  now: () => RoomNow;
  saves: () => readonly (Save | null)[];
  has: (item: string) => boolean;
  load: (step: Step) => number;
  takeBack: (key: number) => void;
  close: () => void;
}) {
  let open = $state(false);
  let saving = $state<{ k: 'list' } | { k: 'save' | 'load' | 'del'; n: number }>({ k: 'list' });
  let draft = $state('');
  let was = '';
  let sheet: { guard(run: () => void): void } | undefined = $state();
  const slotName = (n: number) => o.saves()[n - 1]?.name ?? t('tent.saveDefault', { n });
  const listOf = (items: readonly string[]) => {
    const names = [...new Set(items)].map((c) => pieceName(c));
    return names.length > 3 ? t('tent.missingMore', { list: names.slice(0, 3).join('、'), n: names.length - 3 }) : names.join('、');
  };
  function doSave(n: number) {
    const name = saveName(draft) || t('tent.saveDefault', { n });
    const r = o.now();
    if (!sendRoomSave({ sc: o.sc(), n, at: o.clock(), name, pieces: savedPieces(r), wall: r.wall, floor: r.floor, size: r.size })) return void cue('boop');
    cue('confirm');
    open = false;
    toasts.show(t('tent.saved', { name }), 2600);
  }
  function doLoad(n: number) {
    const save = o.saves()[n - 1];
    open = false;
    if (!save) return;
    const { step, missing } = restoreStep(o.now(), save, o.has);
    const key = o.load(step);
    if (key < 0) return void cue('boop');
    cue('confirm');
    const undo = { action: { label: t('common.undo'), run: () => void o.takeBack(key) } };
    if (missing.length) toasts.show(t('tent.loadedMissing', { name: save.name, n: missing.length, list: listOf(missing) }), UNDO_MS + 2000, undo);
    else toasts.show(t('tent.loaded', { name: save.name }), UNDO_MS, undo);
  }
  function doDelete(n: number) {
    open = false;
    if (!o.saves()[n - 1] || !sendRoomSave({ sc: o.sc(), n, at: o.clock(), rm: true })) return;
    cue('undo');
    toasts.show(t('tent.saveDeleted'), 2600);
  }
  const title = $derived(saving.k === 'save' ? t('tent.saveTitle') : saving.k === 'load' ? t('tent.load') : saving.k === 'del' ? t('tent.saveDelete') : t('tent.saves'));
  const step = $derived(saving.k === 'list' ? null : { to: t('tent.saves'), back: () => sheet?.guard(() => (saving = { k: 'list' })) });
  const verb = $derived.by(() => {
    if (saving.k === 'list') return undefined;
    const { k, n } = saving;
    if (k === 'save') return { label: t('common.save'), hook: 'tent-save-ok', sfx: 'none', onclick: (): void => void doSave(n) };
    return { label: t(k === 'load' ? 'tent.load' : 'tent.saveDelete'), danger: k === 'del', hook: 'tent-ask-ok', sfx: 'none', onclick: (): void => void (k === 'load' ? doLoad(n) : doDelete(n)) };
  });
  return {
    get open() {
      return open;
    },
    set open(v: boolean) {
      open = v;
    },
    get saving() {
      return saving;
    },
    get draft() {
      return draft;
    },
    set draft(v: string) {
      draft = v;
    },
    get sheet() {
      return sheet;
    },
    set sheet(v) {
      sheet = v;
    },
    get title() {
      return title;
    },
    get step() {
      return step;
    },
    get verb() {
      return verb;
    },
    /** A changed name asks before it's thrown away. */
    dirty: () => open && saving.k === 'save' && draft !== was,
    slotName, listOf, doSave,
    /** What a slot's arrangement would leave out (nobody here has it). */
    missingOf: (n: number) => (o.saves()[n - 1] ? restoreStep(o.now(), o.saves()[n - 1]!, o.has).missing : []),
    savedAt: (at: number) => formatSyncTime(new Date(at)),
    show() {
      o.close();
      saving = { k: 'list' };
      open = true;
    },
    ask(k: 'save' | 'load' | 'del', n: number) {
      if (k !== 'save' && !o.saves()[n - 1]) return void cue('boop');
      draft = slotName(n);
      was = draft;
      saving = { k, n };
    }
  };
}
