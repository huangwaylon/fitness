<script lang="ts">
  // The friends' viewer, a `calendar` share (docs/calendar.md "The viewer"): the title bar (the calendar's title,
  // 日本 | EN: the page's one level) over the board (components/calboard/Board.svelte), on a CalIO of the link's own:
  // reads `POST /share`, writes `POST /share/mark` (markWrite.ts), the name and unsent marks kept under a hash of the
  // token (local.ts). A reply saying the link went hands back to the page (`ongone`: a read's with that reply, a
  // write's reads the link again for its card). The snackbar's banner hosted here (no sheet round the page).
  import { onDestroy } from 'svelte';
  import { calDataOf, type CalData } from '#lib/contract/calendar.ts';
  import { calSync, type CalIO, type CalIOResult } from '#lib/calendar/sync.svelte.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import Board from '#lib/components/calboard/Board.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import ToastHost from '#lib/components/ui/ToastHost.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import { shareRead, type ShareRead } from '../shareRead.ts';
  import { markWrite } from './markWrite.ts';
  import { calStore } from './local.ts';

  let { token, data, ongone }: { token: string; data: CalData; ongone: (r?: ShareRead) => void } = $props();

  function gone(r: CalIOResult): CalIOResult {
    if (!r.ok && r.error === 'gone') ongone();
    return r;
  }
  const io: CalIO = {
    read: async () => {
      const r = await shareRead(token);
      if (!r.ok) {
        // (the page's card from this reply: no second read)
        if (r.error === 'gone') ongone(r);
        return { ok: false, error: r.error };
      }
      const d = r.kind === 'calendar' ? calDataOf(r.data.cal) : null;
      if (d) return { ok: true, data: d };
      ongone({ ok: false, error: 'gone', why: 'off' });
      return { ok: false, error: 'gone' };
    },
    write: async (m, cells, keepalive) => gone(await markWrite(token, m, cells, keepalive))
  };
  // (one board a link: App keys this on the token)
  // svelte-ignore state_referenced_locally
  const sync = calSync(io, data, calStore(token));
  onDestroy(() => sync.dispose());
</script>

{#snippet lang()}<LangSwitch />{/snippet}
<div class="page" data-pub-calendar={sync.data.id}>
  <NavBar pad title={sync.data.title} trailing={lang} />
  <Board {sync} pad />
  <ToastHost active={!ui.sheets.length} />
</div>

<style>
  .page { min-height: var(--vh-page); }
  /* (the snackbar's figure is the island's, never drawn here: no empty place kept for it) */
  .page :global(.banner .pebble:empty) { display: none; }
  .page :global(.banner.snack) { padding-left: 14px; }
</style>
