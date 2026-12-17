<script lang="ts">
  // お金's own app's pairing (docs/finance.md "The /money app"): a one-time pairing code (8 letters, `ABCD-EFGH`, 5
  // minutes, once) from a paired phone's 設定, redeemed for this member's key; or the key pasted. Every failure is said
  // under the field. In お金's palette and type (fin.css), as the desk's pairing; each quoted name kept on one line. In a
  // browser tab holding another person's island key, FinConfirm asks before it's replaced.
  import Phrases from '../ui/Phrases.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { tabOnly, unsentMoney } from './pair.ts';
  import { finAccent } from './accent.svelte.ts';
  import './fin-palette.css';
  import './fin.css';
  import { withKeyboardInset } from '../ui/keyboardInset.svelte.ts';
  import { t } from './lang.svelte.ts';
  import { caught } from '#lib/quiet.ts';
  import FinConfirm from './FinConfirm.svelte';
  import { Ask } from './ask.svelte.ts';

  let mode = $state<'code' | 'key'>('code');
  let value = $state('');
  let busy = $state(false);
  let msg = $state('');
  const replace = new Ask();

  /** A code as typed: its 8 letters (no 0 O 1 I; any case, a dash or spaces anywhere), shown `ABCD-EFGH`. */
  const letters = $derived(value.toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, ''));
  const ready = $derived(mode === 'code' ? letters.length === 8 : /^[0-9a-f]{32,128}$/.test(value.trim().toLowerCase()));

  function onInput(e: Event) {
    const v = (e.currentTarget as HTMLInputElement).value;
    value = mode === 'code' ? (() => {
      const l = v.toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, '').slice(0, 8);
      return l.length > 4 ? `${l.slice(0, 4)}-${l.slice(4)}` : l;
    })() : v.replace(/[^0-9a-fA-F]/g, '').toLowerCase().slice(0, 128);
    msg = '';
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    busy = true;
    try {
      const r = mode === 'code' ? await money.redeem(`${letters.slice(0, 4)}-${letters.slice(4)}`, replace.ask) : await money.pairKey(value.trim().toLowerCase(), replace.ask);
      if (r === 'wrong') ((msg = t('fin.pair.wrong')), (value = ''));
      else if (r === 'wait') msg = t('fin.pair.wait');
      else if (r === 'offline') msg = t('fin.pair.offline');
      else if (r === 'kept') msg = t('fin.pair.kept');
    } catch (err) {
      // (a bug, or storage refusing the key: said, logged, the button given back)
      caught(err, 'fin.pair');
      msg = t('fin.pair.wait');
    } finally {
      busy = false;
    }
  }
  /** The lead in runs: a quoted name (「…」) whole, the prose between by phrase. */
  const leadRuns = $derived(t('fin.pair.lead').split(/(「[^」]*」)/).filter(Boolean));
  /** This tab holds a desk key of its own (このセッションだけ), which this width can't send with. */
  const tab = tabOnly();
  /** Here because the key stopped working (rotated): said, with what's still to send (kept: it goes once paired again as
   *  the same member; another's code drops it, sync/storeKey.ts). */
  const queued = money.rekey ? unsentMoney() : 0;
  function swap() {
    mode = mode === 'code' ? 'key' : 'code';
    value = '';
    msg = '';
  }
</script>

<div class="pair fin" data-fin-accent={finAccent.current} {@attach withKeyboardInset}>
  <form class="fcard stack" onsubmit={submit} data-fin-pair={mode} data-kb-scroll>
    <p class="lead" data-fin-pair-lead>{#each leadRuns as r, i (i)}{#if r.startsWith('「')}<span class="nb">{r}</span>{:else}<Phrases text={r} />{/if}{/each}</p>
    {#if money.rekey}<p class="field__hint" role="status" data-fin-pair-rekey><Phrases text={t('fin.pair.rekey')} />{#if queued}<br /><Phrases text={t('fin.pair.rekeyQueued', { count: queued, name: money.names[money.me] })} />{/if}</p>{/if}
    {#if tab}<p class="field__hint" data-fin-pair-tab><Phrases text={t('fin.pair.tabOnly')} /></p>{/if}
    <div class="field">
      <label class="field__label" for="fin-pair">{t(mode === 'code' ? 'fin.pair.code' : 'fin.pair.key')}</label>
      <input id="fin-pair" class="finput code" autocomplete="one-time-code" autocapitalize={mode === 'code' ? 'characters' : 'off'} spellcheck="false" enterkeyhint="go"
        placeholder={mode === 'code' ? 'ABCD-EFGH' : ''} {value} oninput={onInput} data-fin-pair-field data-sfx="none" />
      <p class="field__error msg" role="status" data-fin-pair-msg><Phrases text={msg} /></p>
    </div>
    <button type="submit" class="fbtn fbtn--primary fbtn--block" aria-disabled={!ready} disabled={busy} data-fin-pair-go data-sfx="confirm">{t('fin.pair.go')}</button>
  </form>
  <button type="button" class="fbtn fbtn--sm swap" data-fin-pair-swap data-sfx="tick" onclick={swap}>{t(mode === 'code' ? 'fin.pair.useKey' : 'fin.pair.useCode')}</button>
  {#if replace.text !== null}
    <FinConfirm title={t('fin.pair.replaceTitle')} body={replace.text} verb={t('fin.pair.replace')} onyes={() => replace.answer(true)} onno={() => replace.answer(false)} />
  {/if}
</div>

<style>
  .pair {
    flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 12px; width: 100%; max-width: 420px; margin: 0 auto; box-sizing: border-box;
    padding: 0 calc(var(--side) + var(--safe-right)) calc(var(--safe-bottom) + 40px + var(--kb, 0px)) calc(var(--side) + var(--safe-left));
  }
  .lead { text-align: center; font-weight: 600; line-height: var(--lh-tight); }
  .nb { white-space: nowrap; }
  .code { min-height: 56px; text-align: center; font-size: 1.4rem; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: .08em; }
  .msg { min-height: 1.3em; text-align: center; }
  .fbtn[aria-disabled='true'] { opacity: 0.45; }
  .pair .swap { align-self: center; color: var(--accent); }
</style>
