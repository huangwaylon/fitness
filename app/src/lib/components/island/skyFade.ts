// The first person's blend as the sky shows it (IslandScene, SkyEyes.svelte): snapped at its ends, so once the glide is
// done the faded layer is exactly gone and the other whole (Island3D's oneyes tells the view only on a change past 1e-4,
// so the blend's last step may never be told: it ended 1 − 0.99998 short, a near-invisible layer still composited).
/** The eyes' share of the sky at blend `mix` (0 the island's camera … 1 the eyes): 0 or 1 within 1e-3 of either end. */
export const skyMix = (mix: number): number => (mix >= 1 - 1e-3 ? 1 : mix <= 1e-3 ? 0 : mix);
