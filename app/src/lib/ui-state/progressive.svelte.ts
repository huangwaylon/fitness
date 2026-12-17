// A long grid built a slice per frame (hundreds of tiles at once are a long task on a phone): the first screenful at
// once, then `step` more each frame till all are in; back to `first` when what `reset` reads changes (a new tab, a new
// result list). すがた's closet and villagers, 図鑑. Call in a component's init.

/** `limit`: how many to build now. */
export function progressive(total: () => number, reset: () => unknown, first: number, step: number): { readonly limit: number } {
  let limit = $derived.by(() => {
    reset();
    return first;
  });
  $effect(() => {
    if (limit >= total()) return;
    const raf = requestAnimationFrame(() => (limit += step));
    return () => cancelAnimationFrame(raf);
  });
  return {
    get limit() {
      return limit;
    }
  };
}
