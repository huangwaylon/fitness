// What a deploy uploads (docs/ops/runbook.md §1): Cloudflare Pages takes at most 20,000 files a deployment (the Free
// plan), and the build adds Kit's chunks and the 404 copy to static/'s files (892 measured on 2026-11-16: `npm run
// build` gave 14,614 files, _headers aside, with static/ at 13,722). static/'s cap keeps a build allowance and a margin under Pages' cap;
// past it, move something into a pack first (as the rooms' models and the food pictures). The deploy adds up to MAX_KEPT
// older builds' chunks (scripts/deploy-keep.ts) on top: they come out of the same cap.

/** Pages' cap on a deployment's files (the Free plan). */
export const PAGES_MAX_FILES = 20_000;
/** Pages refuses a file over 25 MiB: a built file over this fails the build (scripts/pages-files.ts). */
export const PAGES_FILE_MAX = 20 * 1024 * 1024;
/** The build's own files on top of static/: Kit's chunks and the 404 copy (892 measured), and English Study's banks,
 *  one a clip (lib/english/catalog.ts bankPath: 116 on 2026-11-16, the library's cap 1,600 the same day); with static/
 *  at 9,211 that's ~11.7k of Pages' 20k. */
export const BUILD_FILES = 2_600;
/** The older builds' hashed files a deploy keeps at most (scripts/deploy-keep.ts: a page left open on one). */
export const MAX_KEPT = 3000;
/** Kept free for growth between a check and a deploy. */
export const MARGIN_FILES = 1_000;
/** static/'s share: Pages' cap less the build's own, the kept chunks' and the margin (13,400). */
export const STATIC_MAX_FILES = PAGES_MAX_FILES - BUILD_FILES - MAX_KEPT - MARGIN_FILES;
