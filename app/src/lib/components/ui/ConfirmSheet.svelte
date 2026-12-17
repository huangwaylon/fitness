<script lang="ts">
  // A sheet that asks (docs/design.md "Forms and confirms"): a paper Sheet with no ✕, its footer キャンセル (paper) + the
  // verb (leaf, or coral: `danger`), the verb wider (.two-cta). A backdrop tap, a swipe down and Esc are キャンセル.
  // `disabled` sinks the verb (aria-disabled: the tap boops, onyes isn't called); `cancel` another word for キャンセル;
  // `focusNo` focuses キャンセル on open (the safe default: on for `danger` unless set); `yes` / `no` the buttons' data hooks (data-confirm-yes / -no
  // by default); `sfx` the verb's (default confirm). Everything else is Sheet's (title, name, cream, bare, onclose…).
  //   <ConfirmSheet bind:open name="gym.stop" title={…} verb={t('gym.ctl.stop')} danger onyes={…}><p>…</p></ConfirmSheet>
  // The verb is the act's noun (削除, リセット, 保存, 停止); the title asks (「〇〇を削除しますか？」).
  import type { ComponentProps } from 'svelte';
  import { scoped } from '#lib/i18n/index.ts';
  // (a part pinned to its own language, お金's, holds its strings in it: i18n pinLocale)
  const { t } = scoped();
  import Sheet from './Sheet.svelte';

  type SheetProps = ComponentProps<typeof Sheet>;
  /** (Omit over each member of Sheet's name | timed union) */
  type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
  type Props = Without<SheetProps, 'verb' | 'footer' | 'asks'> & {
    verb: string;
    onyes: () => void;
    danger?: boolean;
    disabled?: boolean;
    cancel?: string;
    focusNo?: boolean;
    sfx?: string;
    yes?: string;
    no?: string;
  };
  let { open = $bindable(), verb, onyes, danger = false, disabled = false, cancel, focusNo, sfx = 'confirm', yes = 'confirm-yes', no = 'confirm-no', children, ...rest }: Props = $props();

  let sheet: Sheet | undefined = $state();
  /** `run` once nothing is unsaved, else after 破棄する (Sheet's guard). */
  export const guard = (run: () => void): void => (sheet ? sheet.guard(run) : run());
  const focusSoon = (el: HTMLElement) => queueMicrotask(() => el.focus());
</script>

<Sheet bind:this={sheet} bind:open {...(rest as Without<SheetProps, "open" | "children">)} asks>
  {@render children()}
  {#snippet footer()}
    <div class="two-cta">
      <button type="button" class="btn paper" data-sfx="back" {...{ [`data-${no}`]: '' }} {@attach (focusNo ?? danger) && focusSoon}
        onclick={() => (open = false)}>{cancel ?? t('common.cancel')}</button>
      <button type="button" class="btn" class:danger aria-disabled={disabled || undefined} data-sfx={sfx}
        {...{ [`data-${yes}`]: '' }} onclick={() => disabled || onyes()}>{verb}</button>
    </div>
  {/snippet}
</Sheet>
