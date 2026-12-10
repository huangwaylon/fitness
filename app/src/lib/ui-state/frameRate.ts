// The 3D engines' full frame rate (docs/design.md "Frame rate"): the island, the rooms and the museum draw at most 30
// a second (half the GPU and CPU work of 60), paced by world3d/pace.ts. The ambience stays at ≤ 30 and a still scene
// draws nothing.

export const FPS = 30;
/** At rest (no finger for REST_MS) the ambience draws REST_FPS a second, the island and the museum alike (the battery and
 *  the phone's heat: the user's call, 2026-11-07, "idle stays 12 fps"). */
export const REST_MS = 2000, REST_FPS = 12;
