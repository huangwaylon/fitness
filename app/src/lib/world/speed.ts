// The island's walk speeds, on their own (no imports: the e2e read them too, e.g. shared-world.spec's drift).

/** Walk speeds (u/s): brisk (a goal met walks to its tree, the meet-up), running where a tap sends it (spec §4),
 *  wandering (idle outings; a visitor arriving from the campsite) and strolling (a visitor's amble, slower: NH's
 *  visitors dawdle). A player's two (action, run) are half as fast again as they were (240, 200: the user, 2026-11-04,
 *  "increase the walk speed of players by 50%"); the others are as they were. */
export const SPEED = { action: 360, run: 300, wander: 90, stroll: 48 } as const;

/** A correction's glide (a late join's gap, a walk heard after its end) takes at most this long (ms). */
export const GLIDE_MS = 1500;

/** How long (ms) a correction of `d` u takes at the brisk walk (SPEED.action), at most `cap`. */
export const glideMs = (d: number, cap = GLIDE_MS): number => Math.min(cap, (d / SPEED.action) * 1000);
