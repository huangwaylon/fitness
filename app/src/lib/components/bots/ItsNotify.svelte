<script lang="ts">
  // 保養所's 通知 (docs/bots.md; lib/its/push.ts): this phone's switch 「仮押さえと予約確定を通知する」, off by
  // default. A tap asks the notification permission first (in the tap), then subscribes and hands it to the Worker;
  // on only once the Worker took it. Where it can't work, one line says why (an iPhone's Safari tab: add it to the Home
  // Screen; notifications refused: the Settings app; an unsupported browser; a Worker without push yet: 準備中). On:
  // テスト通知 (waits PUSH_TEST_EVERY_SEC after each test, counting down on the button: the Worker's rate). A note: Focus
  // and Sleep can hold a notification back, and the site's mail still comes. Opening the tab with the Worker's push
  // read keeps the subscription fresh (refreshPush) and clears the app's badge. The guest's phone too (its own
  // subscription, by=G); not in demo mode (no 保養所). Folded in 設定 (ItsPage: its row's summary reads `on`); applies at once, not with 保存.
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { t, i18n } from '#lib/i18n/index.ts';
  import { PUSH_TEST_EVERY_SEC, type ItsPushStatus } from '#lib/its/contract.ts';
  import { disablePush, enablePush, pushOn, pushSupport, refreshPush, testPush } from '#lib/its/push.ts';
  import { PushToggle } from '../ui/pushToggle.svelte.ts';

  /** The Worker's push status (absent: a Worker without push; its key null: push off there). */
  let { push, on = $bindable(pushOn()) }: { push: ItsPushStatus | undefined; on?: boolean } = $props();
  /** テスト通知 waits PUSH_TEST_EVERY_SEC after each test (the Worker's rate), counting down on the button. */
  let waitUntil = $state(0);
  let nowMs = $state(Date.now());
  const left = $derived(Math.max(0, Math.ceil((waitUntil - nowMs) / 1000)));
  $effect(() => {
    if (!left) return;
    const id = setInterval(() => (nowMs = Date.now()), 250);
    return () => clearInterval(id);
  });

  const vapid = $derived(push?.vapidPublic ?? null);
  // (the switch's turn and test: ui/pushToggle, as やること's; the countdown, refresh and badge here)
  const sw = new PushToggle({
    on: () => on, off: () => (on = false), enable: enablePush, disable: disablePush, test: testPush, vapid: () => vapid,
    usable: (s) => (s === 'ok' && !!vapid) || s === 'denied', enabled: (r) => (on = r === 'on'),
    tried: (r) => {
      nowMs = Date.now();
      waitUntil = nowMs + PUSH_TEST_EVERY_SEC * 1000;
      if (r !== 'sent') on = pushOn();
    }
  });
  /** The Worker can take a subscription. */
  const ready = $derived(!!vapid);
  const lang = () => (i18n.locale === 'en' ? 'en' : 'ja');
  /** The line under the switch: why it can't be used, or why the last turn-on failed. */
  const line = $derived(
    sw.support === 'install' ? 'install' : sw.support === 'unsupported' ? 'unsupported' : sw.support === 'denied' ? 'denied' : !ready ? 'soon'
      : sw.why && sw.why !== 'on' ? sw.why : null
  );
  const usable = $derived(sw.support === 'ok' && ready);

  // once a mount, with the Worker's key read: the subscription kept fresh (a revoked permission turns it off);
  // `fresh` once that's done (data-its-push-fresh)
  let refreshed = false;
  let fresh = $state(false);
  $effect(() => {
    const key = vapid;
    if (refreshed || !key) return;
    refreshed = true;
    untrack(() => void refreshPush(key, lang()).then((v) => {
      on = v;
      sw.support = pushSupport();
      fresh = true;
    }));
  });
  // opening 保養所: the app icon's badge (a push set it) goes
  $effect(() => void (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.()?.catch(() => {}));

  const test = () => void (sw.busy || left || sw.test());
</script>

<div class="notify" data-its-notify data-its-push-fresh={fresh ? '' : undefined}>
  <button type="button" class="prow" role="switch" aria-checked={on} aria-disabled={sw.busy || (!on && !usable && sw.support !== 'denied')} aria-describedby={line ? 'its-notify-why' : undefined}
    data-its-push={on ? 'on' : 'off'} data-sfx="self" onclick={() => sw.toggle()}>
    <span class="prl">{t('its.push.switch')}<small>{t('its.push.hint')}</small></span>
    <span class="sw" aria-hidden="true"><i></i></span>
  </button>
  {#if line}<p class="hint" class:bad={line === 'failed' || line === 'denied'} id="its-notify-why" data-its-push-why={line}><Phrases text={t(`its.push.why.${line}`)} /></p>{/if}
  {#if on}
    <div class="test">
      <button type="button" class="btn small paper" data-its-push-test data-sfx="tick" aria-disabled={sw.busy || left > 0} data-its-push-wait={left || undefined} onclick={test}>{left ? t('its.push.testWait', { n: left }) : t('its.push.test')}</button>
      {#if sw.tested}<p class="hint" class:bad={sw.tested === 'failed'} role="status" data-its-push-tested={sw.tested}><Phrases text={t(`its.push.tested.${sw.tested}`, { n: PUSH_TEST_EVERY_SEC })} /></p>{/if}
    </div>
  {/if}
  <p class="hint" data-its-push-note><Phrases text={t('its.push.note')} /></p>
</div>

<style>
  .notify { display: grid; gap: 8px; }
  .hint { margin: 0 4px; font-size: var(--fs-s); font-weight: 700; line-height: var(--lh); color: var(--text-soft); }
  .hint.bad { color: var(--coral-text); }
  /* nothing to turn on here (a Safari tab, a Worker without push): the control row's can't (theme.css .prow), the line
     under it says why */
  .test { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .test .btn { margin: 0; }
  .test .hint { flex: 1; min-width: 10em; }
  /* (the switch: theme.css .sw) */
</style>
