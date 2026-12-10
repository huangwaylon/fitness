<script lang="ts">
  // Pairing: paste your key, or open `…/pair#key=…` once inside the installed PWA (storage is per-app on
  // iOS). `whoami` confirms the person; the key is kept in localStorage and sent in each request body.
  import { leave } from '#lib/ui-state/leave.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { isKey, keyFromHash, setKey } from '#lib/sync/pairing.ts';
  import { whoami } from '#lib/sync/transport.ts';
  import { isStandalone } from '#lib/standalone.ts';
  import { onMount } from 'svelte';
  import { t, i18n, setLocale } from '#lib/i18n/index.ts';
  import '#lib/i18n/visitors.ts'; // the guard's line (the visitors' catalog)
  import '#lib/i18n/sheets.ts';
  import Bubble from '#lib/components/characters/Bubble.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import OfficialArt from '#lib/components/characters/OfficialArt.svelte';
  import { withKeyboardInset } from '#lib/components/ui/keyboardInset.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { staticUrl } from '#lib/staticUrl.ts';
  import { replaceUrl } from '#lib/ui-state/leave.ts';
  import Segmented from '#lib/components/ui/Segmented.svelte';

  let code = $state('');
  let busy = $state(false);
  /** The key refused (`wrong`: Copper turns it away) or not checked (`wait`: Booker asks to wait); its words derived, so
   *  a 言語 switch changes them. */
  let refused = $state<'wrong' | 'wait' | null>(null);
  const msg = $derived(refused === 'wrong' ? t('pair.wrong') : refused === 'wait' ? t('pair.wait') : '');
  let standalone = $state(true);

  const ready = $derived(isKey(code));
  /** The language switch: the friends' viewer's look (pub/LangSwitch: Segmented s), the app's names (設定's, お金's), each
   *  read in its own voice; the app's locale. */
  const LANGS = [{ id: 'ja', label: '日本語', lang: 'ja' }, { id: 'en', label: 'English', lang: 'en' }] as const;

  onMount(() => {
    standalone = isStandalone();
    const fromHash = keyFromHash(location.hash);
    if (fromHash) {
      void replaceUrl(location.pathname + location.search); // don't leave the key in the URL
      code = fromHash;
      void pair();
    }
  });

  function onInput(e: Event) {
    code = (e.currentTarget as HTMLInputElement).value.replace(/[^0-9a-fA-F]/g, '').toLowerCase().slice(0, 128);
    refused = null;
  }

  async function pair() {
    if (!ready || busy) return;
    busy = true;
    const r = await whoami(code);
    busy = false;
    if (r.ok) {
      setKey(code, r.me);
      week.reset();
      void week.refresh();
      // (in /pair's place: back from the island never returns to the pairing form)
      leave({ replace: true });
      // the guest's key (docs/design.md "The guest"): a word of welcome to the island
      if (r.me === 'G') toasts.show(t('guest.welcome'), 4200, { reaction: 'joy' });
    } else {
      refused = r.error === 'unauthorized' || r.error === 'bad_request' ? 'wrong' : 'wait';
      if (r.error === 'unauthorized') code = '';
    }
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    void pair();
  }
</script>

<!-- The dodo airport brings you to the island; しずえ greets you; paste the key. -->
<!-- The key field and the button ride above the on-screen keyboard (--kb, withKeyboardInset): the page gains --kb of
     bottom padding so it can scroll, and on focus the whole form (field + つなぐ) scrolls to just above the keyboard
     (data-kb-scroll). No transform and no sticky lift: either would move the button over the art or the field. -->
<main class="pair sheet-copy" {@attach withKeyboardInset}>
  <div class="lang"><Segmented items={LANGS} value={i18n.locale} label={t('pair.lang')} attr="pair-lang" size="s" onpick={setLocale} /></div>

  <div class="port" aria-hidden="true"><OfficialArt key="deco/airport" width="100%" eager /></div>

  <Bubble text={t('pair.title')} host="wave" size="var(--pair-host)" />

  <form class="card" onsubmit={submit} data-kb-scroll>
    <label class="lbl" for="code">{t('pair.code')}</label>
    <input
      id="code"
      class="code money"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      inputmode="text"
      enterkeyhint="go"
      placeholder="••••••"
      value={code}
      oninput={onInput}
      aria-describedby="pair-msg"
      data-sfx="none"
    />
    <!-- A key that can't be right yet (too short) says what a key looks like (as `ready` checks it) and where it comes from,
         instead of a silent grey button. -->
    <p id="pair-msg" class="msg" class:info={!msg} role="status"><Phrases text={msg || (code && !ready ? t('pair.keyHint') : '')} /></p>
    {#if msg}
      <!-- the gate's police (NH's Copper turns a wrong key away; Booker asks to wait while it can't be checked) -->
      {@const guard = refused === 'wrong' ? 'copper' : 'booker'}
      <p class="guard" data-gate={guard}>
        <img src={staticUrl(`room/npc/${guard}.webp`)} alt={t(`cast.name.${guard}`)} width="44" height="44" />
        <span>{t(guard === 'copper' ? 'chat.sp.copper.wrong' : 'chat.sp.booker.wait')}</span>
      </p>
    {/if}
    <button type="submit" class="btn" aria-disabled={!ready} disabled={busy} data-sfx="confirm">{t('pair.go')}</button>
  </form>
  <p class="hint" class:strong={!standalone}><Phrases text={t('pair.hint')} /></p>
</main>

<style>
  .pair {
    --pair-host: 72px;
    max-width: 420px; margin: 0 auto; min-height: var(--vh-page); display: flex; flex-direction: column; align-items: stretch; justify-content: center;
    gap: 14px; position: relative;
    padding: calc(var(--ui-top) + 60px) calc(var(--side) + var(--safe-right)) calc(var(--safe-bottom) + 20px + var(--kb, 0px)) calc(var(--side) + var(--safe-left));
  }
  /* top-right, as the viewer's title bar has it (a 48px bar's middle) */
  .lang { position: absolute; top: calc(var(--ui-top) + 8px); right: calc(var(--side) + var(--safe-right)); min-height: 44px; display: flex; align-items: center; }
  .port { width: 220px; margin: 0 auto; }
  /* しずえ's only instruction here: always room for 2 lines, also on compact screens. */
  .pair :global(.talk) { --talk-lines: 2; min-height: calc(var(--pair-host) + 4px); }
  form { display: grid; gap: 8px; padding: 14px 16px 10px; }
  .lbl { font-weight: 700; font-size: var(--fs-talk); text-align: center; }
  .code {
    width: 100%; min-height: 56px; text-align: center; font-size: max(var(--fs-input), 1.1rem) !important; letter-spacing: .02em !important;
    border-radius: var(--r-btn); border: 0; background: var(--c-card); color: var(--c-ink); box-shadow: inset 0 0 0 2px var(--c-edge), inset 0 4px 0 var(--c-lip);
  }
  .code::placeholder { color: var(--c-ink-soft); opacity: .5; }
  .msg { min-height: 1.4em; margin: 0; font-weight: 700; text-align: center; }
  .msg:not(.info):not(:empty) { background: var(--c-coral); color: var(--c-ink); border-radius: var(--r-chip); padding: 4px 8px; }
  .msg.info { color: var(--text-soft); font-size: var(--fs-s); }
  .guard { margin: 0; display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: var(--fs-s); white-space: pre-line; word-break: keep-all; }
  .guard img { flex: none; width: 44px; height: 44px; }
  .hint { margin: 0; text-align: center; color: var(--text-soft); padding: 10px 14px; font-weight: 700; font-size: var(--fs-s); }
  .hint.strong { background: var(--c-yuzu); color: var(--c-ink); border-radius: var(--r-btn); }
  @media (max-height: 700px), (max-width: 359px) {
    .pair { --pair-host: 56px; gap: 10px; }
    .port { width: 160px; }
  }
  @media (max-height: 599px) { .port { display: none; } }
</style>
