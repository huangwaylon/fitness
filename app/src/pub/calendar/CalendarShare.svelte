<script lang="ts">
  // The friends' viewer, a `calendar` share (docs/calendar.md "The viewer"): the title bar (the calendar's title,
  // 日本 | EN: the page's one level) over the board (components/calboard/Board.svelte), on a CalIO of the link's own:
  // reads `POST /share`, writes `POST /share/mark` (markWrite.ts), the name and unsent marks kept under a hash of the
  // token (VIEWER.calMarks: FNV-1a, the token itself never stored). A reply saying the link went hands back to the page (`ongone`: a read's with that reply, a
  // write's reads the link again for its card). The snackbar's banner hosted here (no sheet round the page).
  import { onDestroy } from 'svelte';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { calStore, calSync, type CalIO, type CalIOResult } from '#lib/calendar/sync.svelte.ts';
  import { VIEWER } from '#lib/sync/storage.ts';
  import { fnv1a } from '#lib/random.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import Board from '#lib/components/calboard/Board.svelte';
  import FullTitle from '#lib/components/calboard/FullTitle.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import ToastHost from '#lib/components/ui/ToastHost.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import { calOf, shareRead, type ShareRead } from '../shareRead.ts';
  import { markWrite } from './markWrite.ts';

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
      const d = calOf(r);
      if (d) return { ok: true, data: d };
      ongone({ ok: false, error: 'gone', why: 'off' });
      return { ok: false, error: 'gone' };
    },
    write: async (m, cells, keepalive) => gone(await markWrite(token, m, cells, keepalive))
  };
  // (one board a link: App keys this on the read's data)
  // svelte-ignore state_referenced_locally
  const sync = calSync(io, data, calStore(VIEWER.calMarks(fnv1a(token).toString(16).padStart(8, '0'))));
  onDestroy(() => sync.dispose());
  let page = $state<HTMLElement>();
</script>

{#snippet lang()}<LangSwitch />{/snippet}
<div class="page" data-pub-calendar={sync.data.id} bind:this={page}>
  <NavBar pad title={sync.data.title} trailing={lang} />
  <div class="ft"><FullTitle title={sync.data.title} root={page} /></div>
  <Board {sync} pad />
  <ToastHost active={!ui.sheets.length} />
</div>

<style>
  .page { min-height: var(--vh-page); }
  .ft { padding: 0 calc(12px + var(--safe-right)) 0 calc(12px + var(--safe-left)); }
  /* (the snackbar's figure is the island's, never drawn here: no empty place kept for it) */
  .page :global(.banner .pebble:empty) { display: none; }
  .page :global(.banner.snack) { padding-left: 14px; }
</style>
