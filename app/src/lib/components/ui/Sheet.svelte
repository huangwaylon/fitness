<script module lang="ts">
  let seq = 0;
  /** How long after a full-height sheet shows its content's own entrances are skipped (Sheet's settle). */
  const SETTLE_MS = 500;
  /** A paper sheet replaced by the next (ActionSheet's follow-up, docs/design.md "Navigation"): until then, a paper sheet
   *  closing goes at once and one opening is there at once, in its place (no sink, no rise). */
  let swapUntil = 0;
  const SWAP_MS = 400;
  /** The paper sheet closing now is replaced by the one opening next (call before both). */
  export const replaceSheet = (): void => void (swapUntil = performance.now() + SWAP_MS);
  const swapping = () => performance.now() < swapUntil;
</script>

<script lang="ts">
  // Bottom sheet on a native <dialog> (focus trap + Esc for free), opening from the thumb. One skin:
  // the chrome surface (paper), radius 32, a lip, the one title bar (NavBar: the title centred, ✕
  // top-right; nothing advertises swipe-down), one CTA in `footer`. Backdrop tap and Esc also close.
  // `footer`: a sticky action row at the bottom, lifted above the on-screen keyboard (--kb from visualViewport); a
  // whole-screen bare sheet fits itself to the visible part above the keyboard instead.
  // Focused inputs scroll to the centre. While open, the page behind is locked (scrollLock).
  // variant="top": the island panel (the leaf menu's ベル row opens it), the screen's height (square corners: Safari's bottom bar sits under its
  // bottom edge, so a rounded corner showed the island there; the safe area on top). It does not scroll itself: it is a flex column, and the panel puts its own title bar (with ‹) and its one
  // scrolling body (`.panel-body`) inside. variant="pop": the same full-height column (けんこう, the island's other
  // sheets). The full-height sheets open from the island at once (the user, 2026-11-08: no zoom, slide or fade, and
  // none closing): no motion of their own, and the opening finishes any their content's levels would start then
  // (settle). variant="full": the pop's column for the info sheets (docs/design.md "Unified kit": 旅行, 結婚式, 登山): the paper edge to
  // edge, body text in --font-body, the kit's scope (`.kit`); the sheet puts its own NavBar, one scroller and
  // a TabBar inside. The default (paper) is also the kit's form sheet: the fields, then 保存 (a leaf .btn) in `footer`;
  // `focusField` puts the keyboard up on its first field. `confirm`: a paper sheet that asks (docs/design.md "Forms and
  // confirms"): no ✕, and it draws the footer itself, キャンセル (paper) + the verb (leaf, or coral: `danger`), the verb
  // wider (.two-cta); `disabled` sinks the verb (aria-disabled: the tap boops, onyes isn't called); `cancel` another word
  // for キャンセル; `focusNo` focuses it on open (the safe default); `yes` / `no` the buttons' data hooks (data-confirm-yes /
  // -no by default); `sfx` the verb's (default confirm). A backdrop tap or Esc still cancels.
  // `keep`: the content stays mounted after a close (in the closed dialog: not drawn, no focus, no taps), so the next
  // opening shows it at once instead of building it again; a few at most (ui-state/keptSheets.ts: the least recently
  // opened let go, all of them when the page is hidden or on a lost WebGL context; `keep` false while closed lets it go
  // too). The sheet resets what each opening resets itself.
  // `bare`: a paper sheet whose content draws its own frame (お金's sheets, the old shared-expense app's: its title bar,
  // one scroller, its footer): no title bar or padding of the sheet's, the dialog a column its content fills; 'full':
  // the whole screen, square corners (お金's forms and 定期の支出, as the old app's full panels).
  // `tunes`: its open and close tunes (panel-open / panel-close; mounted already open, on the first tap: that is an open too).
  // `timed`: its openings timed for the log (`perf.sheet`, ui-state/sheetTiming.ts), and the `sheet` of an error while
  // it's the topmost (a sheet of tabs: the shown one's, 健康 | ごはん; untimed, its name's first word when that's a log
  // sheet: the shop counter's, the tent's, すごろく's); `name` (else `timed` as it opened): its usage counter's id (`sheet:<name>`, a stable token, never the title's
  // i18n key: a rename split the series).
  // A full-height sheet (top, pop, full) joins ui.up once its first frame is out: the island hides under it then; its
  // close ends the banner (an undo held by it goes out).
  // A paper sheet is dragged down from its title bar to dismiss, as ✕ (a confirm's: キャンセル; ui/sheetSwipe.ts, its own
  // chunk), nothing drawn for it; `swipe`: a grabber over its top edge too, and its content's `data-sheet-grip` (お金's
  // title bars) a grip (お金's alone: nav.test). Full-height sheets never. The discard question still stops a form's.
  // Esc is ‹ while a ‹ shows in it (the visible [data-nav-back] of its NavBar), else ✕; what's open inside takes it
  // first (a popover's `dismiss` stopEsc, `ondismiss` false). A paper sheet rises in 240 ms and sinks in 200 ms (a
  // 120 ms crossfade with reduced motion); one replacing another (`replaceSheet`, ActionSheet's follow-up) does neither.
  // `verb`: the form's one footer action, a slim bar (48 with its padding) above the keyboard, the verb a normal-size
  // leaf button at its end (`wide`: the bar's width, a narrow form's), no キャンセル.
  // A half-filled form in it (`dirty`, or one registered inside it: ui/discard.svelte.ts) makes every close ask first,
  // 「入力した内容を破棄しますか？」 [破棄する] [編集を続ける], in a paper sheet over it; a caller's own ✕ goes through `guard`.
  // The banner (ToastHost) is the topmost open sheet's; closing, its banner moves to the next host (the sheet under it,
  // else the shell's) with its time left: an undo outlives the sheet it was made in.
  import { untrack, type Snippet } from 'svelte';
  import { onScrim } from './scrim.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import ToastHost from './ToastHost.svelte';
  import NavBar from './NavBar.svelte';
  import { withKeyboardInset } from './keyboardInset.svelte.ts';
  import { lockScroll } from './scrollLock.ts';
  import { cue } from '#lib/sound/cues.ts';
  import { count, logOn, sheetShown } from '#lib/sync/log.ts';
  import { logSheetOf, type LogSheet } from '#lib/contract/log.ts';
  import { timeSheet } from '#lib/ui-state/sheetTiming.ts';
  import { keepSheet, unkeepSheet } from '#lib/ui-state/keptSheets.ts';
  import { t } from '#lib/i18n/index.ts';
  import { provideDiscard } from './discard.svelte.ts';
  import Self from './Sheet.svelte';
  import { sinkSheet } from './sheetGhost.ts';

  interface Confirm {
    verb: string;
    onyes: () => void;
    danger?: boolean;
    disabled?: boolean;
    cancel?: string;
    focusNo?: boolean;
    sfx?: string;
    yes?: string;
    no?: string;
  }
  interface Verb {
    label: string;
    onclick: () => void;
    /** Sunk (aria-disabled: the tap boops, onclick isn't called). */
    disabled?: boolean;
    danger?: boolean;
    /** The bar's width (a narrow form's), not at its end. */
    wide?: boolean;
    /** Its data hook (without `data-`). */
    hook?: string;
    sfx?: string;
  }
  interface Base {
    open: boolean;
    /** The dialog's accessible name (default: the title). */
    label?: string;
    /** The title bar's title (centred). */
    title?: string;
    variant?: 'paper' | 'top' | 'pop' | 'full';
    onclose?: () => void;
    /** ‹ (a paper sheet opened in place of its parent's row: ツール's): it closes, then this reopens the parent. */
    onback?: (() => void) | null;
    /** A paper sheet's sub-step (its second screen: a form from its list): ‹ back to the step under it, in this sheet
     *  (`to`: that step's title, ‹'s name). */
    stepBack?: { back: () => void; to: string } | null;
    /** A backdrop tap or Esc: false keeps the sheet open (トレイル's: a level inside goes back first). */
    ondismiss?: () => boolean;
    children: Snippet;
    footer?: Snippet;
    /** A form's one action, in the slim footer bar (instead of `footer`). */
    verb?: Verb;
    /** A confirm: no ✕, its footer キャンセル + the verb (`true`: the caller draws that footer). */
    confirm?: boolean | Confirm;
    /** On open, focus the first input / textarea / select (a form sheet: the keyboard comes up with it). */
    focusField?: boolean;
    /** Keep the content mounted after a close (the next opening at once). */
    keep?: boolean;
    /** Sound its open and close tunes. */
    tunes?: boolean;
    /** A cream surface, as the cream room it opens from (the shop counter's confirm). */
    cream?: boolean;
    /** The content draws its own frame (title bar, scroller, footer); 'full': the screen's height. */
    bare?: boolean | 'full';
    /** A form with input not saved (a form that is the sheet itself; forms inside it register: guardForm). */
    dirty?: () => boolean;
    /** A grabber too, and a drag down from it (or a `data-sheet-grip`) dismisses (ui/sheetSwipe.ts). */
    swipe?: boolean;
  }
  /** `timed`: its openings timed for the log, by this name; `name`: its usage counter's id (default: `timed`): one at least. */
  type Props = Base & ({ name: string; timed?: LogSheet } | { name?: string; timed: LogSheet });
  let { open = $bindable(), title, label = title ?? '', variant = 'paper', onclose, onback = null, stepBack = null, ondismiss, children, footer, confirm = false, focusField = false, keep = false, tunes = false, cream = false, bare = false, timed, name, dirty, swipe = false, verb }: Props = $props();

  /** The forms inside it (guardForm), and the close waiting on 破棄する while the question is up. */
  const forms = new Set<() => boolean>();
  let asking = $state<(() => void) | null>(null);
  const unsaved = () => !!dirty?.() || [...forms].some((f) => f());
  /** 破棄する given: what it runs asks nothing again (a guard inside a guard: NavBar's ✕ round a caller's). */
  let passing = false;
  /** Close (or anything else that throws the input away) once nothing is unsaved, else after 破棄する. */
  export function guard(run: () => void) {
    if (!passing && unsaved()) asking = run;
    else run();
  }
  provideDiscard({ form: (f) => (forms.add(f), () => void forms.delete(f)), ask: (run) => (passing ? run() : (asking = run)), guard });
  function discard() {
    const run = asking;
    asking = null;
    passing = true;
    try {
      run?.();
    } finally {
      passing = false;
    }
  }
  /** The confirm's own footer. */
  const ask = $derived(typeof confirm === 'object' ? confirm : null);
  const hook = (h: string) => ({ [`data-${h}`]: '' });
  const focusSoon = (el: HTMLElement) => queueMicrotask(() => el.focus());
  const cls = $derived(variant === 'full' ? 'pop full kit' : variant);
  let dlg: HTMLDialogElement | undefined = $state();
  const id = ++seq;
  /** The topmost open sheet hosts the banner. */
  const hosts = $derived(open && ui.sheets.at(-1) === id);
  /** The content is mounted while closed (`keep`, from its first opening until let go). */
  let kept = $state(false);
  const paper = $derived(variant === 'paper');
  /** Dragged down from its title bar (every paper sheet), or its grabber too (`swipe`). */
  const swipes = $derived(swipe || paper);
  $effect(() => () => unkeepSheet(id));
  // (`keep` turned off while closed, a level holding a map: let go now)
  $effect(() => {
    if (!keep && kept && !open) untrack(() => ((kept = false), unkeepSheet(id)));
  });

  $effect(() => {
    if (!open) return;
    untrack(() => {
      ui.sheets = [...ui.sheets.filter((x) => x !== id), id];
      // the log's usage counter, by a stable id (never its text: sync/log.ts)
      if (logOn()) count(`sheet:${name ?? timed}`);
    });
    return () => untrack(() => void (ui.sheets = ui.sheets.filter((x) => x !== id)));
  });
  // (apart: a tab switched while open moves the error events' `sheet`, never counts an opening)
  $effect(() => {
    const at = timed ?? logSheetOf(name);
    if (open && at) return sheetShown(at);
  });

  $effect(() => {
    if (open) return lockScroll();
  });

  let wasOpen = false;
  $effect(() => {
    const o = open;
    if (!tunes || o === wasOpen) return;
    wasOpen = o;
    cue(o ? 'panel-open' : 'panel-close');
  });

  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) {
      const d = dlg;
      if (timed) untrack(() => timeSheet(d, timed, kept));
      if (keep)
        untrack(() => {
          kept = true;
          keepSheet(id, () => (kept = false), () => !!dlg?.open);
        });
      // a form's first field takes the focus in showModal itself (autofocus), never a control on the way: from a field
      // focused in the tap (MoneyView's keyboard primer), iOS keeps its keyboard up only while the focus goes field to
      // field; a later focus() outside a tap raises none
      const field = focusField ? dlg.querySelector<HTMLInputElement>('input, textarea, select') : null;
      if (field) field.autofocus = true;
      d.classList.toggle('swapped', paper && swapping());
      dlg.showModal();
      if (variant !== 'paper') untrack(() => (settle(d), whenUp(d)));
      // else the sheet itself, not the first control (no stray focus ring); showModal's own focus on that control may
      // have scrolled it (the undo banner's とりけす comes first), so start at the top
      if (!field) dlg.focus({ preventScroll: true });
      else if (document.activeElement !== field) field.focus({ preventScroll: true });
      dlg.scrollTop = 0;
      // (and every scroller round the field, a bare sheet's own: the form opens at its top, its title bar and first field
      // in sight above the keyboard, never scrolled to the field)
      for (let n = field?.parentElement; n && n !== dlg; n = n.parentElement) n.scrollTop = 0;
    } else if (!open && dlg.open) {
      dlg.style.removeProperty('transform');
      dlg.close();
    }
  });
  // a paper sheet's sink: its picture taken before its content goes (ui/sheetGhost.ts), the dialog closed at once
  $effect.pre(() => {
    if (!open && dlg?.open && untrack(() => paper) && !swapping()) untrack(() => sinkSheet(dlg!));
  });

  /** The sheet is up once its first frame is out (in ui.up while it stays open: the island hidden under it then, not in
   *  the tap's frame, where restyling the island held up the sheet's first frame). */
  function whenUp(d: HTMLDialogElement) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (d.open && !ui.up.includes(id)) ui.up = [...ui.up, id];
    }));
  }
  /** A full-height sheet shown at rest: the slide-ins and fades its content starts as it shows (a kept page back from
   *  display: none, a first mount, a chart drawn a moment later) end at once, for SETTLE_MS; anything looping plays on. */
  function settle(d: HTMLDialogElement) {
    const done = (a: Animation) => {
      const t = a.effect?.getTiming();
      if (!a.currentTime && t && Number.isFinite(t.iterations ?? 1)) a.finish();
    };
    for (const a of d.getAnimations?.({ subtree: true }) ?? []) done(a);
    const started = (e: AnimationEvent) => {
      if (e.target instanceof Element) for (const a of e.target.getAnimations()) if ((a as CSSAnimation).animationName === e.animationName) done(a);
    };
    d.addEventListener('animationstart', started);
    setTimeout(() => d.removeEventListener('animationstart', started), SETTLE_MS);
  }
  $effect(() => {
    if (!open) untrack(() => ui.up.includes(id) && (ui.up = ui.up.filter((x) => x !== id)));
  });
  $effect(() => () => untrack(() => (ui.up = ui.up.filter((x) => x !== id))));

  /** The native close event (`open = false`); a late one, after the sheet was opened again at
   *  once (the event is queued: トレイル's openTrail straight after ✕), isn't a close. (Its banner stays: ToastHost.) */
  function closed() {
    if (dlg?.open) return;
    open = false;
    onclose?.();
  }

  /** Dismissed by hand (the backdrop, a swipe, Esc with no ‹): Ⓑ (✕ sounds it through its data-sfx); a sheet closed by its
   *  own button (保存, 買う！) sounds that button instead. */
  function dismissed(): boolean {
    if (ondismiss && !ondismiss()) return false;
    if (unsaved()) {
      asking = () => (open = false);
      return false;
    }
    cue('back');
    return true;
  }
  /** Its NavBar's ‹ when one shows (not a sheet's inside it, nor a level's kept unseen). */
  function shownBack(): HTMLElement | undefined {
    if (!dlg) return;
    return [...dlg.querySelectorAll<HTMLElement>('[data-nav-back]')].find((b) => b.closest('dialog') === dlg && !b.closest('[inert]') && (b.checkVisibility?.() ?? b.offsetParent !== null));
  }
  /** Esc: what's open inside first (`ondismiss`; a listener after this one that takes it, preventDefault: a row open in
   *  place, a popover), then ‹ if one shows, else ✕. Decided as the keydown ends (on the window, after every other
   *  listener) and prevented there: a cancel event's default, Chromium's, can't be prevented twice in a row (‹ ‹ by Esc
   *  closed the sheet). The dialog's cancel the fallback (the focus outside it); the sheet closes itself (a paper one's
   *  sink), never natively. */
  function keyed(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !(e.target instanceof Element) || e.target.closest('dialog') !== dlg) return;
    const late = (l: Event) => {
      removeEventListener('keydown', late);
      if (l !== e || e.defaultPrevented) return;
      e.preventDefault();
      esc();
    };
    addEventListener('keydown', late);
    setTimeout(() => removeEventListener('keydown', late));
  }
  function cancelled(e: Event) {
    e.preventDefault();
    esc();
  }
  function esc() {
    if (!open) return;
    if (ondismiss && !ondismiss()) return;
    const back = shownBack();
    if (back) return void back.click();
    if (unsaved()) return void (asking = () => (open = false));
    cue('back');
    open = false;
  }

  /** ‹: this closes, the parent (onback) reopens. */
  const backUp = () => guard(() => ((open = false), onback?.()));

  /** The drag's module fetched as the sheet opens; let go past its mark, dismissed as by the backdrop. */
  function swipeDown(d: HTMLDialogElement) {
    let off: (() => void) | undefined, gone = false;
    import('./sheetSwipe.ts').then((m) => void (gone || (off = m.sheetSwipe(d, () => (dismissed() ? ((open = false), true) : false)))), () => {});
    return () => ((gone = true), off?.());
  }

  /** A tap on the scrim (ui/scrim.ts). */
  /** The press began on the scrim (a finger slid off a control inside and lifted outside the box is no tap on it). */
  let pressedOut = false;
  function backdrop(e: MouseEvent) {
    if (pressedOut && onScrim(e, dlg) && dismissed()) open = false;
  }
</script>

<dialog bind:this={dlg} class={cls} class:cream class:bare={!!bare} class:whole={bare === 'full'} class:swipe={swipes} class:toasting={hosts && !!toasts.current?.action} tabindex="-1" aria-label={label}
  onclose={closed} oncancel={cancelled} onkeydown={keyed} onpointerdown={(e) => (pressedOut = onScrim(e, dlg))} onclick={backdrop} data-sfx="self" {@attach open && withKeyboardInset} {@attach open && swipes && swipeDown}>
  {#if open || kept}
    {#if open}<ToastHost active={hosts} />{/if}
    {#if swipe}<div class="grab" data-sheet-grabber aria-hidden="true"></div>{/if}
    <div class="inner">
      {#if paper && !bare}<div class="bar" data-sheet-grip><NavBar {title} onback={stepBack ? stepBack.back : onback ? backUp : null} backTo={stepBack?.to} onclose={confirm ? null : () => guard(() => (open = false))} /></div>{/if}
      {@render children()}
    </div>
    {#if ask}
      <div class="foot"><div class="two-cta">
        <button type="button" class="btn paper" data-sfx="back" {...hook(ask.no ?? 'confirm-no')} {@attach ask.focusNo && focusSoon}
          onclick={() => (open = false)}>{ask.cancel ?? t('common.cancel')}</button>
        <button type="button" class="btn" class:danger={ask.danger} aria-disabled={ask.disabled || undefined} data-sfx={ask.sfx ?? 'confirm'}
          {...hook(ask.yes ?? 'confirm-yes')} onclick={() => ask.disabled || ask.onyes()}>{ask.verb}</button>
      </div></div>
    {:else if verb}
      <div class="foot slim" class:wide={verb.wide}>
        <button type="button" class="btn small" class:danger={verb.danger} aria-disabled={verb.disabled || undefined} data-sfx={verb.sfx ?? 'confirm'}
          {...verb.hook ? hook(verb.hook) : {}} onclick={() => verb.disabled || verb.onclick()}>{verb.label}</button>
      </div>
    {:else if footer}<div class="foot">{@render footer()}</div>{/if}
    {#if asking}
      <Self bind:open={() => true, (v) => { if (!v) asking = null; }} label={t('common.discard.q')} name="discard"
        confirm={{ verb: t('common.discard.yes'), danger: true, sfx: 'undo', cancel: t('common.discard.keep'), yes: 'discard-yes', no: 'discard-keep', onyes: discard }}>
        <p class="ask" data-discard-ask>{t('common.discard.q')}</p>
      </Self>
    {/if}
  {/if}
</dialog>

<style>
  dialog {
    margin: auto auto 0; padding: 0; border: 0; width: 100%; max-width: var(--col);
    max-height: calc(var(--vh-fill) - var(--ui-top) - 24px);
    background: var(--surface); color: var(--text);
    border-radius: var(--r-sheet) var(--r-sheet) 0 0; box-shadow: var(--sh-float);
    /* vertical only: a stray wide child can never turn a sheet into a 2-D pan */
    overflow: hidden auto; overscroll-behavior: contain;
  }
  dialog:focus { outline: none; }
  dialog.cream { --surface: var(--c-cream); }
  /* the paper sheet's motion (design.md "Navigation"): up in 240ms, ease-out, no overshoot (down: ui/sheetGhost.ts);
     replacing another (`swapped`) at once */
  dialog[open] { animation: if-sheet-up var(--dur-sheet) var(--ease-out); }
  dialog::backdrop { background: var(--scrim); }
  dialog[open]::backdrop { animation: if-fade-in var(--dur-sheet) var(--ease-out); }
  dialog.swapped[open], dialog.swapped[open]::backdrop { animation: none; }
  /* The content can scroll above the keyboard too (the footer is lifted by --kb). */
  .inner { padding: 0 calc(var(--side) + var(--safe-right)) calc(var(--safe-bottom) + 18px + var(--kb, 0px)) calc(var(--side) + var(--safe-left)); }
  dialog:has(> .foot) > .inner { padding-bottom: calc(8px + var(--kb, 0px)); }
  /* the title bar: 10px from the sheet's top edge, the content 8px under it; it stays put while a long sheet scrolls,
     so ✕ is always in reach (a long sheet like the menu editor would scroll it away) */
  .bar {
    position: sticky; top: 0; z-index: 3; padding: 10px 0 6px; margin-bottom: 2px;
    background: var(--surface);
  }
  .foot {
    /* `bottom`, not a transform: it can never lift the row above a short sheet's top */
    position: sticky; bottom: var(--kb, 0px); z-index: 2;
    padding: 10px calc(var(--side) + var(--safe-right)) var(--pad-foot) calc(var(--side) + var(--safe-left));
    background: linear-gradient(transparent, var(--surface) 30%);
  }
  /* `verb`: the form's slim bar, 48 with its padding (its button 36 + its small lip, its hit 44), the verb at its end (or its width) */
  .foot.slim {
    display: flex; justify-content: flex-end; padding-top: 4px; padding-bottom: calc(6px + var(--safe-bottom));
    background: var(--surface); box-shadow: 0 -1.5px 0 var(--line-soft, rgb(0 0 0 / .08));
  }
  dialog:global([data-kb-open]) > .foot.slim { padding-bottom: 6px; }
  /* (drawn 36, its hit 44: an ::after 4px over and under it, inside the bar's padding) */
  .foot.slim .btn { position: relative; min-height: 36px; margin: 0; padding: 0 20px; box-shadow: inset 0 0 0 2px var(--lip-c), 0 var(--lip-s) 0 var(--lip-c); }
  .foot.slim .btn::after { content: ''; position: absolute; inset: -4px 0; }
  .foot.slim .btn:is(:disabled, [aria-disabled='true']) { box-shadow: none; transform: translateY(2px); }
  .foot.slim.wide .btn { width: 100%; }
  /* The top panel: paper (--surface) so its cream cards have a body; a non-scrolling flex column whose `.panel-body`
     is the one scroller. It fills the screen from the top edge (the safe area over its title bar) to the bottom edge
     (the home indicator's safe area inside its scroller's padding), so switching tabs never changes its height and no
     sliver of island shows under it; its corners square (rounded ones showed the island in them, over Safari's bottom
     bar). --body-pad is the scroller's
     bottom padding. */
  dialog.top, dialog.pop {
    --body-pad: calc(var(--safe-bottom) + 18px + var(--kb, 0px));
    margin: 0 auto; height: var(--vh-fill); max-height: none;
    border-radius: 0; box-shadow: var(--sh-float);
    overflow: hidden; display: none; flex-direction: column;
  }
  /* at once, no motion (the paper sheet's slide up is theirs to skip) */
  dialog.top[open], dialog.pop[open] { display: flex; animation: none; }
  /* (child combinators throughout: a sheet opened from inside the panel, BuyConfirm say, is a dialog nested in this one's
     .inner, and must not take the panel's rules) */
  dialog.top > .inner, dialog.pop > .inner {
    flex: 1; min-height: 0; display: flex; flex-direction: column;
    padding: var(--ui-top) calc(var(--side) + var(--safe-right)) 0 calc(var(--side) + var(--safe-left));
  }
  /* bare: the content's own frame fills a column (its scroller inside); whole: the screen's height, square */
  dialog.bare { overflow: hidden; }
  dialog.bare[open] { display: flex; flex-direction: column; }
  dialog.bare > .inner { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 0; }
  dialog.bare.whole { height: var(--vh-fill); max-height: none; border-radius: 0; }
  /* …and while the keyboard is up, just the visible part above it (withKeyboardInset's --kb-top / --kb-h: iOS leaves
     100dvh and a fixed box's bottom behind the keyboard, and scrolls the page under them), so its title bar and first
     field stay in sight, its scroller ending at the keyboard; nothing under it left to pad */
  dialog.bare.whole:global([data-kb-open]) { top: var(--kb-top); bottom: auto; margin-top: 0; height: var(--kb-h); }
  dialog.bare.whole:global([data-kb-open]) > .inner { --kb: 0px; }
  /* A snackbar is up (Toast.svelte): the last row can scroll clear of it… */
  dialog.toasting > .inner { padding-bottom: calc(var(--safe-bottom) + 72px + var(--kb, 0px)); }
  /* …and a footer's buttons (買う！, 保存) rise above it instead of sitting under it (the bar: 44px, 12px over the bottom) */
  dialog.toasting > .foot { padding-bottom: calc(var(--pad-bottom) + 12px + 44px + var(--lip-s) + 8px); }
  dialog.top.toasting > .inner, dialog.pop.toasting > .inner { padding-bottom: 0; }
  dialog.top.toasting, dialog.pop.toasting { --body-pad: calc(var(--safe-bottom) + 96px + var(--kb, 0px)); }
  /* the info sheets: the app's paper, the column edge to edge (the sheet's header and scroller pad themselves), dense
     body text in the system font (titles, labels, numbers set their own --font-ui / --font-num) */
  dialog.full { font: 400 var(--fs-body)/1.45 var(--font-body); font-variant-numeric: tabular-nums; }
  dialog.full > .inner { padding: 0; }
  /* `swipe`: the grabber over the top edge, and the grips taken from the page's own panning */
  .grab { position: absolute; z-index: 4; top: 0; left: 50%; width: 72px; height: 20px; margin-left: -36px; touch-action: none; }
  .grab::before { content: ''; position: absolute; top: 6px; left: 18px; right: 18px; height: 5px; border-radius: 3px; background: var(--line-input, rgba(0, 0, 0, 0.18)); }
  dialog.swipe :global([data-sheet-grip]) { touch-action: none; }
  /* the question before throwing input away (then 編集を続ける · 破棄する) */
  .ask { margin: 0; padding: 0 0 8px; text-align: center; font: 700 var(--fs-talk)/1.4 var(--font-ui); }
</style>
