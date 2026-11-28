<script lang="ts">
  // お金's own app's pairing (docs/finance.md "The /money app"): the one-time code the island's ホームに追加 shows (8
  // letters, `ABCD-EFGH`, 5 minutes, once), redeemed for a device token of this member's; or, its fallback, the key pasted as on /pair.
  // The guest's key never pairs (メンバー専用).
  import Phrases from '../ui/Phrases.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { deviceLabel } from './devices.ts';
  import { withKeyboardInset } from '../ui/keyboardInset.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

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
    const r = mode === 'code' ? await money.redeem(`${letters.slice(0, 4)}-${letters.slice(4)}`, deviceLabel(navigator.userAgent, 'お金')) : await money.pairKey(value.trim().toLowerCase());
    busy = false;
    if (r === 'wrong') ((msg = t('fin.pair.wrong')), (value = ''));
    else if (r === 'wait') msg = t('fin.pair.wait');
  }
  function swap() {
    mode = mode === 'code' ? 'key' : 'code';
    value = '';
    msg = '';
  }
</script>

<div class="pair" {@attach withKeyboardInset}>
  <form class="card form" onsubmit={submit} data-fin-pair={mode} data-kb-scroll>
    <p class="lead"><Phrases text={t('fin.pair.lead')} /></p>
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
  .lead { margin: 0; text-align: center; font: 700 var(--fs-body)/1.4 var(--font-ui); }
  .lbl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); padding-left: 4px; }
  .code { min-height: 56px; text-align: center; font: 600 max(var(--fs-input), 1.4rem)/1 var(--font-num) !important; letter-spacing: .08em !important; }
  .msg { min-height: 1.3em; margin: 0; text-align: center; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--coral-text); }
  .btn { margin: 0; }
  .swap {
    align-self: center; appearance: none; border: 0; background: none; cursor: pointer; min-height: var(--hit); padding: 0 12px;
    font: 700 var(--fs-s)/1 var(--font-ui); color: var(--leaf-text);
  }
</style>
