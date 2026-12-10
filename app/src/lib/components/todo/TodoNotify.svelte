<script lang="ts">
  // やること's 「この端末に通知」 (docs/todo.md "Reminders"; push.svelte.ts over lib/push/phone.ts): this phone's switch at
  // the foot of the lists, off by default. A tap asks the notification permission first (in the tap), then subscribes
  // and hands it to the relay; on only once the relay took it. Where it can't work, one line says why (a Safari tab: the
  // Home Screen app; refused: the Settings app; an unsupported browser; a relay without push yet: 準備中). On: テスト通知.
  // Only items whose reminder names this phone's person notify it (the note).
  //   <TodoNotify />
  import { t } from '#lib/i18n/index.ts';
  import type { TestResult } from '#lib/push/phone.ts';
  import { PushToggle } from '../ui/pushToggle.svelte.ts';
  import { pushState, syncPhone, todoPush } from './push.svelte.ts';

  /** The stored switch, shared with 編集's opt-in (DueFields) and kept fresh by each opening's refresh. */
  const on = $derived(pushState.phone);
  // (the switch's turn and test: ui/pushToggle, as 保養所's)
  const sw = new PushToggle({
    on: () => pushState.phone, off: () => (pushState.phone = false), enable: todoPush.enable, disable: todoPush.disable, test: todoPush.test,
    vapid: () => pushState.status?.vapidPublic ?? null, usable: (s) => s === 'ok' || s === 'denied', enabled: syncPhone, disabled: syncPhone, tried: syncPhone
  });
  const line = $derived(
    sw.support === 'install' ? 'pushInstall' : sw.support === 'unsupported' ? 'pushUnsupported' : sw.support === 'denied' ? 'pushDenied'
      : sw.why === 'soon' ? 'pushSoon' : sw.why === 'failed' ? 'pushFailed' : null
  );
  const TESTED: Record<TestResult, string> = { sent: 'todo.pushSent', wait: 'todo.pushWait', soon: 'todo.pushSoon', failed: 'todo.pushFailed' };
  const usable = $derived(sw.support === 'ok' || sw.support === 'denied');
  const test = () => void (sw.busy || sw.test());
</script>

<div class="notify" data-todo-notify>
  <button type="button" class="prow" role="switch" aria-checked={on} aria-disabled={sw.busy || (!on && !usable) || undefined} aria-describedby="todo-notify-why"
    data-todo-push={on ? 'on' : 'off'} data-sfx="self" onclick={() => sw.toggle()}>
    <span class="prl">{t('todo.push')}<small id="todo-notify-why">{line ? t(`todo.${line}`) : t('todo.pushNote')}</small></span>
    <span class="sw" aria-hidden="true"><i></i></span>
  </button>
  {#if on}
    <div class="test">
      <button type="button" class="text-link" data-todo-push-test data-sfx="tick" aria-disabled={sw.busy || undefined} onclick={test}>{t('todo.pushTest')}</button>
      {#if sw.tested}<span class="hint" role="status" data-todo-push-tested={sw.tested}>{t(TESTED[sw.tested])}</span>{/if}
    </div>
  {/if}
</div>

<style>
  .notify { display: grid; gap: 6px; }
  .test { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 0 4px; }
  .hint { font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); }
</style>
