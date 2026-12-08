// A paper sheet's way down (ui/Sheet, docs/design.md "Navigation": paper sinks in 200 ms, a 120 ms fade with reduced
// motion): the dialog itself closes at once (its focus, the page under it and every hook back that moment), and a
// picture of it sinks in its place: a copy of what it showed, in the top layer over everything, inert, hidden from
// VoiceOver, with no hook, id, name or role of the sheet's (nothing finds it), its scrim fading under it. Gone when
// its motion ends.
const STRIP = /^(data-|aria-|id$|name$|for$|role$|tabindex$|popover$|href$)/;

export function sinkSheet(d: HTMLDialogElement): void {
  if (!d.open || typeof d.animate !== 'function' || document.visibilityState === 'hidden') return;
  const r = d.getBoundingClientRect();
  if (!r.height) return;
  const cs = getComputedStyle(d), back = getComputedStyle(d, '::backdrop').backgroundColor;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  layer.setAttribute('popover', 'manual');
  layer.style.cssText = `position:fixed;inset:0;margin:0;padding:0;border:0;width:auto;height:auto;max-width:none;max-height:none;overflow:hidden;background:${back};pointer-events:none;color:inherit`;
  const pic = document.createElement('div');
  pic.className = d.className;
  pic.style.cssText = `position:absolute;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;box-sizing:border-box;overflow:hidden;display:${cs.display};flex-direction:${cs.flexDirection};background:${cs.backgroundColor};color:${cs.color};font:${cs.font};border-radius:${cs.borderRadius};box-shadow:${cs.boxShadow};transform:${cs.transform}`;
  for (const c of d.children) {
    if (c.matches('dialog, [data-toast-live]')) continue;
    const k = c.cloneNode(true) as Element;
    for (const n of k.querySelectorAll('dialog, [data-toast-live]')) n.remove();
    pic.append(k);
  }
  // (a field's typed value, which no attribute carries)
  const fields = d.querySelectorAll<HTMLInputElement>('input, textarea'), copies = pic.querySelectorAll<HTMLInputElement>('input, textarea');
  if (fields.length === copies.length) copies.forEach((c, i) => (c.value = fields[i].value));
  for (const el of [pic, ...pic.querySelectorAll('*')]) for (const a of [...el.attributes]) if (STRIP.test(a.name)) el.removeAttribute(a.name);
  layer.append(pic);
  document.body.append(layer);
  try {
    layer.showPopover();
  } catch {
    /* no popover support: a fixed layer */
  }
  pic.scrollTop = d.scrollTop;
  const ms = reduce ? 120 : 200;
  const gone = () => layer.remove();
  const to = reduce ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: cs.transform === 'none' ? 'none' : cs.transform }, { transform: `translateY(${window.innerHeight - r.top}px)` }];
  pic.animate(to, { duration: ms, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }).finished.then(gone, gone);
  layer.animate([{ backgroundColor: back }, { backgroundColor: 'transparent' }], { duration: ms, fill: 'forwards' });
  // (a hidden page runs no animation: gone anyway)
  setTimeout(gone, ms + 300);
}
