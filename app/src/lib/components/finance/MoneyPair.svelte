<script lang="ts">
  // お金's own app's pairing (docs/finance.md "The /money app"): the one-time code the island's ホームに追加 shows (8
  // letters, `ABCD-EFGH`, 5 minutes, once), redeemed for this member's key; or, its fallback, the key pasted as on /pair.
  // Every failure is said under the field (wrong, busy, unreachable), never silence. The guest's key never pairs
  // (メンバー専用). In the page's own type (the old app's system font, never the island's display face); the lead's
  // quoted names (「お金」, 「ホームに追加」) each kept on one line.
  import Phrases from '../ui/Phrases.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { withKeyboardInset } from '../ui/keyboardInset.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { caught } from '#lib/quiet.ts';

  let mode = $state<'code' | 'key'>('code');
  let value = $state('');
  let busy = $state(false);
  let msg = $state('');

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
      const r = mode === 'code' ? await money.redeem(`${letters.slice(0, 4)}-${letters.slice(4)}`) : await money.pairKey(value.trim().toLowerCase());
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
  function swap() {
    mode = mode === 'code' ? 'key' : 'code';
    value = '';
    msg = '';
  }
</script>

<div class="pair" {@attach withKeyboardInset}>
  <form class="card form" onsubmit={submit} data-fin-pair={mode} data-kb-scroll>
    <p class="lead" data-fin-pair-lead>{#each leadRuns as r, i (i)}{#if r.startsWith('「')}<span class="nb">{r}</span>{:else}<Phrases text={r} />{/if}{/each}</p>
    <label class="lbl" for="fin-pair">{t(mode === 'code' ? 'fin.pair.code' : 'fin.pair.key')}</label>
    <input id="fin-pair" class="input code" autocomplete="one-time-code" autocapitalize={mode === 'code' ? 'characters' : 'off'} spellcheck="false" enterkeyhint="go"
      placeholder={mode === 'code' ? 'ABCD-EFGH' : ''} {value} oninput={onInput} aria-describedby="fin-pair-msg" data-fin-pair-field data-sfx="none" />
    <p id="fin-pair-msg" class="msg" role="status" data-fin-pair-msg><Phrases text={msg} /></p>
    <button type="submit" class="btn" aria-disabled={!ready} disabled={busy} data-fin-pair-go data-sfx="confirm">{t('fin.pair.go')}</button>
  </form>
  <button type="button" class="swap" data-fin-pair-swap data-sfx="tick" onclick={swap}>{t(mode === 'code' ? 'fin.pair.useKey' : 'fin.pair.useCode')}</button>
</div>

<style>
  .pair {
    flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 12px; width: 100%; max-width: 420px; margin: 0 auto; box-sizing: border-box;
    padding: 0 calc(var(--side) + var(--safe-right)) calc(var(--safe-bottom) + 40px + var(--kb, 0px)) calc(var(--side) + var(--safe-left));
  }
  .lead { margin: 0; text-align: center; font: 600 var(--fs-body)/1.5 var(--font-body); }
  .nb { white-space: nowrap; }
  .lbl { font: 600 var(--fs-s)/1.2 var(--font-body); color: var(--text-soft); padding-left: 4px; }
  .code { min-height: 56px; text-align: center; font: 600 max(var(--fs-input), 1.4rem)/1 var(--font-num) !important; letter-spacing: .08em !important; }
  .msg { min-height: 1.3em; margin: 0; text-align: center; font: 600 var(--fs-s)/1.3 var(--font-body); color: var(--coral-text); }
  .btn { margin: 0; }
  .swap {
    align-self: center; appearance: none; border: 0; background: none; cursor: pointer; min-height: var(--hit); padding: 0 12px;
    font: 600 var(--fs-s)/1 var(--font-body); color: var(--leaf-text);
  }
</style>
