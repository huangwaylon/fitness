// お金's list rows' swipe (EntryList.svelte, its own chunk): a row dragged left shows its trailing 削除 (`.entry__action`,
// behind the row), held open past half its width, else back; one row open at a time, and any other tap closes it
// (a tap on a row then only closes, never opens an edit). Pointer events throughout: the rows are
// `touch-action: pan-y`, so a vertical drag still scrolls the list natively and a sideways one is ours. While open the
// action is in the tab order and read by VoiceOver; closed, neither (the edit form's delete is their way).

/** How far a drag goes before it is a swipe or a scroll (px). */
const SLOP = 8;

/** The open row's state on the row itself: `data-swiped` (fin.css slides it by the action's width). */
function setOpen(li: HTMLElement, open: boolean): void {
  li.toggleAttribute('data-swiped', open);
  const action = li.querySelector<HTMLElement>('.entry__action');
  if (!action) return;
  action.tabIndex = open ? 0 : -1;
  if (open) action.removeAttribute('aria-hidden');
  else action.setAttribute('aria-hidden', 'true');
}

export function rowSwipe(list: HTMLElement): () => void {
  let open: HTMLElement | null = null;
  /** The next click goes nowhere: the one a drag (a mouse's) or a closing tap ends on; a new gesture clears it. */
  let eat = false;
  let drag: { li: HTMLElement; slide: HTMLElement; id: number; x: number; y: number; from: number; width: number; at: number; claimed: boolean } | null = null;

  const close = () => {
    if (open) setOpen(open, false);
    open = null;
  };
  const swallow = () => void (eat = true);
  const eaten = (e: Event) => void (eat && ((eat = false), e.stopPropagation(), e.preventDefault()));

  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button > 0) return;
    eat = false;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('.entry__action')) return;
    const li = target?.closest<HTMLElement>('li.entry--swipe');
    // with a row open, a tap anywhere but its action only closes it (on that row: at the pointer's up, below)
    if (open && open !== li) (close(), swallow());
    const slide = li?.querySelector<HTMLElement>('.entry__slide');
    const action = li?.querySelector<HTMLElement>('.entry__action');
    if (!li || !slide || !action) return;
    drag = { li, slide, id: e.pointerId, x: e.clientX, y: e.clientY, from: li === open ? -action.offsetWidth : 0, width: action.offsetWidth, at: 0, claimed: false };
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.claimed) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) return void (drag = null);
      if (Math.abs(dx) <= SLOP) return;
      drag.claimed = true;
      drag.slide.style.transition = 'none';
      try {
        drag.slide.setPointerCapture(e.pointerId);
      } catch {
        /* (a synthetic pointer) */
      }
    }
    e.preventDefault();
    // past the action's width it gives, as iOS's rows do; never right of rest
    const raw = drag.from + dx, w = drag.width;
    drag.at = Math.min(0, raw < -w ? -w + (raw + w) / 3 : raw);
    drag.slide.style.transform = `translateX(${drag.at}px)`;
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.claimed) {
      // a plain tap on the open row: closed, and its edit not opened
      if (d.from) (close(), swallow());
      return;
    }
    d.slide.style.transition = '';
    d.slide.style.transform = '';
    swallow();
    const keep = e.type === 'pointerup' ? d.at < -d.width / 2 : d.from < 0;
    if (keep) {
      if (open && open !== d.li) close();
      setOpen(d.li, true);
      open = d.li;
    } else if (open === d.li) close();
  }
  /** Esc closes the open row, and only that (never the sheet round the list too). */
  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  /** A tap outside the list closes the open row too. */
  const outside = (e: PointerEvent) => void (open && !(e.target instanceof Node && list.contains(e.target)) && close());
  /** The action used (its confirmation opens): the row closes behind it. */
  const acted = (e: Event) => void (e.target instanceof Element && e.target.closest('.entry__action') && queueMicrotask(close));

  // (said on the list: the swipe is in, its chunk arrived)
  list.setAttribute('data-fin-swipe', '');
  list.addEventListener('pointerdown', down);
  list.addEventListener('pointermove', move, { passive: false });
  list.addEventListener('pointerup', up);
  list.addEventListener('pointercancel', up);
  list.addEventListener('keydown', key);
  list.addEventListener('click', eaten, true);
  list.addEventListener('click', acted);
  document.addEventListener('pointerdown', outside, true);
  return () => {
    list.removeAttribute('data-fin-swipe');
    list.removeEventListener('pointerdown', down);
    list.removeEventListener('pointermove', move);
    list.removeEventListener('pointerup', up);
    list.removeEventListener('pointercancel', up);
    list.removeEventListener('keydown', key);
    list.removeEventListener('click', eaten, true);
    list.removeEventListener('click', acted);
    document.removeEventListener('pointerdown', outside, true);
  };
}
