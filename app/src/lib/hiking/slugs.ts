// トレイル's slugs alone (docs/hiking.md "Entry"): a trip's hike day's `hike.trail` is one (travel/trips.test pins it),
// without the trails' write-ups (trails.ts), which the friends' viewer would otherwise load. trails.test pins them equal
// to TRAILS'.

/** The trails' slugs, in trails.ts' order. */
export const TRAIL_SLUGS = ['lake-22', 'snow-lake', 'lake-valhalla', 'talapus-lake', 'mount-pilchuck', 'bridal-veil', 'skyline-loop', 'enchantments', 'fuji-yoshida', 'kinpu-odarumi', 'utsukushigahara', 'akagi-kurobi', 'akigawa-shiroyama', 'ono-yama'] as const;
