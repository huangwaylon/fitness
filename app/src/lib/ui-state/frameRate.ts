// The 3D engines' full frame rate (docs/design.md "Frame rate"): the island, the rooms and the museum draw at most 30
// a second (half the GPU and CPU work of 60), paced by world3d/pace.ts. The ambience stays at ≤ 30 and a still scene
// draws nothing.

export const FPS = 30;
/** At rest: no finger for REST_MS (the shadow map's slower redraws; the log's perf.rest). The ambience draws a steady
 *  FPS at rest too, the island and the museum alike, none when nothing moves (the user, 2026-12-15: no 12 fps tier). */
export const REST_MS = 2000;
