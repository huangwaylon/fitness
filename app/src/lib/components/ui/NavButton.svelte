<script lang="ts">
  // The one title-bar button (docs/design.md "Navigation"): ‹ back (top-left, only with a level below), ✕ close
  // (top-right, every sheet), or a `tool` (⚙ ＋…: the lead slot on a top level, or before ✕). One size app-wide: a 32px
  // disc drawn in the 44px hit, the kit's control (`--ctl`, `--sh-ctl-s`: cream), the glyph `ui/Icon` at stroke 2.4.
  // `text`: ‹ grown into a labelled pill, a full page's way back (「‹ しま」 in a room, 「‹ 英語」 on /sugoroku).
  // `to`: where ‹ goes / what ✕ closes, for VoiceOver: 「旅行に戻る」 "Back to Trips", 「旅行を閉じる」 "Close Trips" (the
  // visible word inside the name: a pill's `to` is its `text`); none: 戻る / 閉じる.
  // `float`: the HUD's world disc (--disc-world: 44 drawn in a 48 hit, the game object's edge and lip, --sh-float), over
  // a map or the world (a map screen's ‹ ✕, a room's 「‹ しま」 pill); never in a title bar.
  //   <NavButton kind="close" onclick={…} />   <NavButton kind="back" text="しま" to="しま" float onclick={…} />
  //   <NavButton kind="tool" icon="gear" label="設定" sfx="open" onclick={…} />
  import { scoped } from '#lib/i18n/index.ts';
  // (a part pinned to its own language, お金's, holds its strings in it: i18n pinLocale)
  const { t } = scoped();
  import Icon, { type IconName } from './Icon.svelte';

  interface Props {
    kind: 'back' | 'close' | 'tool';
    onclick: () => void;
    /** A visible label beside ‹ (where it goes). */
    text?: string;
    /** Where ‹ goes, or what ✕ closes (its name: 「〇〇に戻る」 / 「〇〇を閉じる」). */
    to?: string;
    /** The accessible name (defaults from `to`, else 戻る / 閉じる, or `text`; a tool's own). */
    label?: string;
    /** The cue: `back` (‹ ✕), `self` (the handler plays its own), a tool's (`open`, `tick`). */
    sfx?: 'back' | 'self' | 'open' | 'tick' | 'undo';
    /** A tool's glyph. */
    icon?: IconName;
    /** It opens a sheet (a tool's ⋯: aria-haspopup). */
    popup?: boolean;
    /** The world disc, floating over a map or the world (44 in 48, the object's edge). */
    float?: boolean;
  }
  let { kind, onclick, text, to, label, sfx = kind === 'tool' ? 'tick' : 'back', icon, popup = false, float = false, ...rest }: Props & Record<`data-${string}`, unknown> = $props();
  const named = $derived(to ? t(kind === 'close' ? 'common.closeOf' : 'common.backTo', { name: to }) : undefined);
  const name = $derived(label ?? named ?? text ?? t(kind === 'back' ? 'common.back' : 'common.close'));
  const glyph = $derived<IconName>(kind === 'tool' ? (icon ?? 'gear') : kind);
</script>

<button type="button" class="nav disc {kind}" class:pill={!!text} class:float aria-label={text && !label && !named ? undefined : name} aria-haspopup={popup ? 'dialog' : undefined}
  data-sfx={sfx} {...rest} {onclick}><Icon name={glyph} size={kind === 'back' ? 20 : 18} stroke={2.4} />{#if text}<span>{text}</span>{/if}</button>

<style>
  /* theme.css .disc: the 32px disc in the 44px hit; ‹ + where it goes (a page's way back) grown into its pill */
  .pill { gap: 2px; padding: 0 14px 0 8px; font: 700 var(--fs-body)/1 var(--font-ui); }
  .pill.float { padding: 0 16px 0 10px; }
</style>
