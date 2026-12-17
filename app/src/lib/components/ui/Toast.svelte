<script lang="ts" module>
  import type { Component } from 'svelte';
  import type { Who } from '#lib/types.ts';
  /** A person's face (characters/PersonFace.svelte: the app's shell binds it, so a bare page's toasts load no looks). */
  let personFace = $state<Component<{ person: Who; size: number }> | null>(null);
  export const bindPersonFace = (c: Component<{ person: Who; size: number }>): void => void (personFace = c);
</script>

<script lang="ts">
  // NH-style notification banner (a floating layer, so it alone gets --sh-float; cream at every time of day). Lives in the top layer (popover).
  // ToastHost renders it inside the open sheet's <dialog> when there is one: a popover outside a modal dialog is
  // inert. Slides down below the status row, holds (the store decides how long), slides up: the store
  // sets `leaving` for the slide-out and then drops it, so it never depends on a Svelte outro.
  // Left: a 36px icon on a pebble (partner's villager for partner events, a visitor's head for their words, しずえ for system ones). Right: one official reaction icon. Tap or swipe up to dismiss.
  // (しずえ, the reaction and the ✕: islandKit's, bound by the island's shell, loaded on a bare page by the first toast
  // that draws one: a plain toast's first frame is its text, the figure in a moment after)
  // `plain` (toasts.plain: お金's screens): no figure, no reaction, no kit asked for; お金's colours (fin-palette.css on
  // the banner) and the system font; at the foot as the snackbar is (docs/finance.md "Toasts").
  import { islandKit, wantIslandKit } from './islandKit.svelte.ts';
  import { t, type Locale } from '#lib/i18n/index.ts';
  import Phrases from './Phrases.svelte';
  import { staticUrl } from '#lib/staticUrl.ts';

  /** What the snackbar stands over (`over`): mark a control docked at the screen's foot `data-toast-floor`. */
  const FLOOR = '.level-acts, [data-toast-floor]';

  interface Props {
    text: string;
    /** A partner event: show that person's villager icon. */
    person?: Who;
    /** A special character's words or gift: their head icon's file id (visitorRoles npcIcon). */
    npc?: string;
    /** Official reaction icon on the right (`reactions/<id>`). */
    reaction?: string;
    /** A button on the banner (e.g. 取り消す); replaces the reaction icon. */
    action?: { label: string; run: () => void; sfx?: string };
    /** A lasting banner (英語すごろく's invitation): high, no timeout, no tap-to-dismiss; it goes by its action or its ✕. */
    onclose?: () => void;
    /** Under a toast shown in the same slot. */
    below?: boolean;
    /** The snackbar, as an undo's, with no button (a popup's confirmation, kept off the level under the title bar). */
    low?: boolean;
    /** Hover / touch / focus on the banner holds it; leaving lets it time out again (WCAG 2.2.1). */
    onhold?: (on: boolean) => void;
    /** The person dismissed it (tap or swipe). */
    ondismiss?: () => void;
    /** Sliding out (the store drops it right after). */
    leaving?: boolean;
    /** お金's plain banner (toasts.plain). */
    plain?: boolean;
    /** Its text's language (the store's Toast `lang`), its own ✕'s label in it: never the sheet's it shows in (an island
     *  banner over お金 in English is read in the island's Japanese). */
    lang?: Locale;
  }
  let { text, person, npc, reaction, action, onclose, below = false, low = false, onhold, ondismiss, leaving = false, plain = false, lang, ...rest }: Props & Record<`data-${string}`, unknown> = $props();
  /** The snackbar (an undo, a retry, a low confirmation): small, at the bottom over the floor; else the notice, high. */
  const snack = $derived((!!action || low) && !onclose);
  /** At the foot, over the floor: the snackbar, and every plain banner. */
  const foot = $derived(snack || plain);
  const face = $derived(snack ? 24 : 36);
  const kit = $derived(islandKit.current);
  // (a person's face is the shell's, a visitor's an image: しずえ, a reaction or the ✕ need the kit)
  $effect(() => {
    if (!plain && ((!person && !npc) || (reaction && !snack) || onclose)) wantIslandKit();
  });

  let gone = $state(false);
  let startY = 0;

  function topLayer(node: HTMLElement) {
    try {
      node.showPopover?.();
    } catch {
      /* no popover support: stays a fixed element */
    }
    return {
      destroy() {
        try {
          if (node.matches(':popover-open')) node.hidePopover();
        } catch {
          /* already gone */
        }
      }
    };
  }

  let el: HTMLElement | undefined = $state();
  function dismiss() {
    // Focus was on the banner (取り消す): keep it inside the sheet it lives in, not on <body>.
    if (el?.contains(document.activeElement)) el.closest('dialog')?.focus();
    gone = true;
    ondismiss?.();
  }
  /** The snackbar's one place: bottom centre, 8 px over the floor, the highest of what is docked at the foot of the
   *  screen it shows on (FLOOR: a sheet level's actions, theme.css .level-acts, wherever a short level holds them; the
   *  island's say button, catch plates and partner face; the shop's bars and card). Its own sheet's when it's in one
   *  (ToastHost), else the page's. Measured while it shows: plates come and go under it (it glides, `bottom`'s transition):
   *  every 150 ms its first second (what came with it settling), then every 500 ms and at a resize (each check a wake-up:
   *  ~7 a second the whole time it showed). */
  let over = $state<number | null>(null);
  const bottomOf = (o: number | null) => (o === null ? undefined : `max(var(--snack-bottom), ${o}px)`);
  $effect(() => {
    if (!foot || !el) return;
    const scope: ParentNode = el.closest('dialog') ?? document;
    const banner = el;
    let first = true;
    const place = () => {
      let top = innerHeight;
      for (const f of scope.querySelectorAll(FLOOR)) {
        if (scope === document && f.closest('dialog')) continue;
        // (a level on its way out is no floor: NavLevels' levelMotion holds it where it was, so its sticky foot sits up
        // the screen, and the banner glided down under the pointer once it went)
        if (f.closest('[data-lvl-out]')) continue;
        const r = f.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top > 0 && r.top < top) top = r.top;
      }
      const o = top >= innerHeight ? null : innerHeight - top + (plain ? 12 : 8);
      // its first place is where it comes up (up-in), not the end of a glide from the screen's foot: that crossed the
      // floor's controls for ~3 frames, and a press on one then with the lift on the banner was lost (the tent bar's
      // 取り消す: the gate's room-batch flakes, 12-16 and 12-17)
      if (first && o !== null) {
        banner.style.transition = 'none';
        banner.style.bottom = bottomOf(o)!;
        void banner.offsetHeight;
        banner.style.removeProperty('transition');
      }
      first = false;
      over = o;
    };
    place();
    const f = requestAnimationFrame(place); // the level under it may be rendered in the same update
    let tick = setInterval(place, 150);
    const calm = setTimeout(() => (clearInterval(tick), (tick = setInterval(place, 500))), 1000);
    addEventListener('resize', place);
    return () => { cancelAnimationFrame(f); clearInterval(tick); clearTimeout(calm); removeEventListener('resize', place); };
  });
  /** Held by the pointer or the focus on it. Unmounted held (its sheet closed by Esc with 取り消す focused: no focusout
   *  comes), it's let go, so the banner re-hosted keeps its time left, never the hold's minute. */
  let held = false;
  const setHeld = (on: boolean) => {
    if (held === on) return;
    held = on;
    onhold?.(on);
  };
  const hold = (on: boolean) => () => setHeld(on);
  $effect(() => () => setHeld(false));
  /** Focus leaving the banner altogether (not moving between its two buttons). */
  function blur(e: FocusEvent) {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setHeld(false);
  }
</script>

{#if !gone}
  <div bind:this={el} class="banner" class:snack class:plain class:fin-palette={plain} class:lasting={!!onclose} class:below class:leaving style:bottom={bottomOf(over)} role="status" {lang} popover="manual" use:topLayer
    onpointerenter={hold(true)} onpointerleave={hold(false)} onfocusin={hold(true)} onfocusout={blur} {...rest}>
    <!-- With a button, a tap only holds the banner (so it can be read and undone: a near miss on 取り消す never sends it);
         a swipe down (toward where the snackbar sits) ends it. A swipe: a move while pressed, never a mouse passing
         over a banner that slid in under it. Then this layer is pointer-only (no "close" that does nothing for a screen
         reader or the keyboard): 取り消す is the one control, and the banner ends by itself. -->
    {#if !onclose}<button type="button" class="hit" data-sfx={action ? 'none' : 'back'} aria-label={action ? undefined : t('common.close', undefined, lang)} aria-hidden={action ? true : undefined}
      tabindex={action ? -1 : undefined} onclick={() => !action && dismiss()}
      onpointerdown={(e) => (startY = e.clientY)} onpointermove={(e) => e.buttons > 0 && (foot ? e.clientY - startY > 12 : e.clientY - startY < -12) && dismiss()}></button>{/if}
    {#if !plain}<span class="pebble" aria-hidden="true">
      {#if person}{#if personFace}{@const Face = personFace}<Face {person} size={face} />{/if}
      {:else if npc}<img src={staticUrl(`room/npc/${npc}.webp`)} alt="" width={face} height={face} decoding="async" />
      {:else if kit}<kit.Host head size={face} animate={false} eager />{/if}
    </span>{/if}
    <span class="txt"><Phrases {text} /></span>
    {#if action}<button type="button" class="{plain ? 'plain-act' : snack ? 'snack-act' : 'btn small'} act" data-sfx={action.sfx ?? 'undo'} data-toast-act onclick={() => { action.run(); dismiss(); }}>{action.label}</button>
    {:else if reaction && !foot}<span class="re" aria-hidden="true">{#if kit}<kit.OfficialArt key="reactions/{reaction}" size={28} eager />{/if}</span>{/if}
    {#if onclose && kit && !plain}{@const Close = kit.NavButton}<Close kind="close" data-toast-close onclick={() => { onclose(); dismiss(); }} />{/if}
  </div>
{/if}

<style>
  .banner {
    position: fixed; inset: auto 0; margin: 0 auto; z-index: var(--z-toast); overflow: hidden;
    top: calc(var(--ui-top) + 56px); min-height: 52px; width: min(100% - 2 * var(--side), 420px);
    display: flex; align-items: center; gap: 10px; padding: 6px 12px 6px 6px; border-radius: var(--r-pill);
    background: var(--c-card); color: var(--c-ink); border: 0; box-shadow: 0 var(--lip-h) 0 var(--c-lip), var(--sh-float);
    font: 700 var(--fs-body)/1.2 var(--font-ui);
    animation: in 320ms var(--ease-bounce) both;
  }
  .banner:popover-open { inset: auto 0; top: calc(var(--ui-top) + 56px); }
  /* 島: below the HUD row, so a banner never covers the dumbbell, the bowl or the leaf menu. */
  :global(:root:has(.island)) .banner:not(.snack, .plain) { top: calc(var(--hud-top) + var(--hit) + var(--lip-h) + 12px); }
  /* the sync chip sits under the HUD row (Hud.svelte), so the banner goes under it */
  :global(:root:has(.island .chip)) .banner:not(.snack, .plain) { top: calc(var(--hud-top) + var(--hit) + var(--lip-h) + 56px); }
  .hit { position: absolute; inset: 0; z-index: 1; appearance: none; border: 0; padding: 0; background: none; cursor: pointer; touch-action: none; border-radius: inherit; }
  .pebble {
    width: 40px; height: 40px; flex: none; border-radius: 50%; display: grid; place-items: center; overflow: hidden;
    background: color-mix(in srgb, var(--c-yuzu) 40%, var(--c-cream));
  }
  /* The whole message, wrapped by phrase (a long one grows the banner): at its spaces and <wbr>s only (i18n/phrases.ts),
     a number never cut */
  .txt { flex: 1; min-width: 0; }
  /* The snackbar (undo, retry, a low confirmation; docs/design.md "Banner"): one line or two of small type, a 24 px
     face, sized to its words; bottom centre, in the thumb zone by the tap it answers, over the floor (`over`). */
  .banner.snack, .banner.snack:popover-open {
    --snack-bottom: calc(var(--pad-bottom) + 12px);
    top: auto; bottom: var(--snack-bottom); width: max-content; max-width: min(100% - 2 * var(--side), 360px);
    min-height: 44px; gap: 8px; padding: 4px 4px 4px 8px; font-size: var(--fs-s); line-height: 1.25;
    box-shadow: inset 0 0 0 1.5px var(--c-lip), 0 var(--lip-s) 0 var(--c-lip), var(--sh-drop);
    animation: up-in 200ms var(--ease-soft) both; transition: bottom 200ms var(--ease-soft);
  }
  /* (with its :popover-open twin: the open banner's own rule above is one class stronger, and kept the 4px, the text's
     last character against the pill's edge) */
  .banner.snack:not(.plain, :has(.act)), .banner.snack:not(.plain, :has(.act)):popover-open { padding-right: 14px; }
  .snack .pebble { width: 28px; height: 28px; background: none; }
  .snack .txt { overflow-wrap: anywhere; }
  /* its button: a leaf-tinted pill, 36 tall, its hit the bar's whole 44 */
  .snack-act {
    appearance: none; border: 0; cursor: pointer; height: 36px; padding: 0 14px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-leaf) 22%, var(--c-card)); color: var(--c-leaf-text);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c-leaf) 70%, var(--c-card));
    font: 700 var(--fs-s)/1 var(--font-ui); white-space: nowrap;
  }
  .snack-act::before { content: ''; position: absolute; inset: -4px -4px -4px 0; }
  @keyframes up-in { from { transform: translateY(12px); opacity: 0; } to { transform: none; opacity: 1; } }
  .re { flex: none; line-height: 0; }
  /* the action (取り消す, 参加): the kit's small leaf button above the dismiss layer, 44 tall, on the right */
  .act { position: relative; z-index: 2; flex: none; width: auto; min-height: 44px; margin: 0 -6px 0 0; padding: 0 14px; }
  .act.snack-act { min-height: 0; margin: 0; }
  /* a lasting banner: its ✕ after the action */
  .lasting { gap: 8px; padding-right: 4px; }
  .lasting .act { margin-right: 0; }
  /* お金's (`plain`): its palette and the system font, no figure; at the foot, 16px in from each side past the safe
     areas, ≤ 480px wide, 16px over the home indicator's area or 12px over a floor (a sheet's footer, the desk's tab bar) */
  .banner.plain, .banner.plain:popover-open {
    --snack-bottom: calc(var(--safe-bottom) + 16px);
    top: auto; bottom: var(--snack-bottom); inset-inline: calc(16px + var(--safe-left)) calc(16px + var(--safe-right));
    width: fit-content; max-width: 480px; margin-inline: auto; min-height: 48px; gap: 12px; padding: 12px 16px;
    border: 1px solid var(--line); border-radius: 12px; background: var(--f-surface); color: var(--ink); box-shadow: var(--shadow-overlay);
    font: 500 15px/1.4 -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", system-ui, sans-serif;
    animation: up-in 200ms var(--ease-soft) both; transition: bottom 200ms var(--ease-soft);
  }
  .plain .txt { overflow-wrap: anywhere; }
  .plain-act {
    appearance: none; border: 0; cursor: pointer; min-height: 36px; padding: 0 12px; border-radius: 8px; background: none;
    color: var(--accent); font: inherit; font-weight: 600; white-space: nowrap;
  }
  .plain-act:active { background: var(--sunken); }
  .act.plain-act { margin: 0; }
  .banner.below { translate: 0 68px; }
  .banner.leaving { pointer-events: none; animation: out 200ms var(--ease-soft) both; } /* (toast.svelte.ts TOAST_OUT_MS: it goes then) */
  .banner.plain.leaving { animation: down-out 160ms var(--ease-soft) both; }
  .banner.snack.leaving { animation: down-out 160ms var(--ease-soft) both; }
  @keyframes out { to { transform: translateY(-120%); opacity: 0; } }
  @keyframes down-out { to { transform: translateY(8px); opacity: 0; } }
  @keyframes in { from { transform: translateY(-120%); opacity: 0; } to { transform: none; opacity: 1; } }
</style>
