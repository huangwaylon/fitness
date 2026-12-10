// A room piece's icon on an <img> (もようがえ's tray, the shop): `use:roomIcon={code}`. A loose icon is its URL at once
// (the img's own lazy loading); a packed one (items.ts iconPacked: the rugs', the critters', the wallpapers' and
// floors') is cut from its pack once the img nears the view, so a tab's grid fetches the packs it shows, not all. One
// observer for every icon (a tray lists up to ~1000), and only a packed one not yet near the view watched.
import { iconPacked, iconSrc, iconUrl } from './items.ts';

/** A clear pixel: an icon not cut from its pack yet, a villager's card with no render (walkers.ts: its model only). */
export const BLANK_PX = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** The icons waiting to near the view, and the one observer watching them (null: no IntersectionObserver). */
const nearing = new WeakMap<Element, () => void>();
let shared: IntersectionObserver | null | undefined;
function observer(): IntersectionObserver | null {
  if (shared !== undefined) return shared;
  shared = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        shared!.unobserve(e.target);
        const near = nearing.get(e.target);
        nearing.delete(e.target);
        near?.();
      }
    }, { rootMargin: '160px' })
    : null;
  return shared;
}

export function roomIcon(img: HTMLImageElement, code: string): { update(code: string): void; destroy(): void } {
  let want = code, seen = false;
  /** Watched till it nears the view (a packed icon's), once. */
  const watch = () => {
    if (seen || nearing.has(img)) return;
    const io = observer();
    if (!io) return void (seen = true);
    nearing.set(img, () => ((seen = true), show()));
    io.observe(img);
  };
  const show = () => {
    const c = want;
    if (!iconPacked(c)) return void (img.src = iconUrl(c));
    watch();
    if (!seen) return void (img.src = BLANK_PX);
    void iconSrc(c).then((u) => {
      if (u && want === c) img.src = u;
    });
  };
  show();
  return {
    update(c: string) {
      if (c === want) return;
      want = c;
      show();
    },
    destroy() {
      if (!nearing.delete(img)) return;
      shared?.unobserve(img);
    }
  };
}
