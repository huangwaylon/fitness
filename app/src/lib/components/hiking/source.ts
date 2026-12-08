// Where トレイル's screens read their trails (docs/hiking.md "Screens"): one small seam, set once on Trails.svelte and
// read by its parts through Svelte's context. The app's (appSource.svelte.ts: the bundle's guide, the record's hikes,
// their photos and start times, all editable) or a share's (shareSource.ts: a `trails` snapshot, read-only: the
// umeway viewer mounts the same screens). Read-only hides every write and every private part: ＋ and 編集, 共有,
// 歩きはじめる, オフライン用に保存, a photo's add / 削除 / list pick, the start's picker, saved places, the packing note.
import { getContext, setContext } from 'svelte';
import type { TrackFile } from '#lib/contract/hikeTrack.ts';
import type { Trail } from '#lib/hiking/types.ts';

/** A trail's photo as the screens draw it: its pictures' URLs and the full one's size. `who`: its sender (the app's:
 *  削除 is theirs alone); none in a share. */
export interface TrailPic { id: string; w: number; h: number; thumb: string; full: string; who?: string }

export interface TrailSource {
  /** Nothing written, nothing private shown. */
  readonly ro: boolean;
  /** Every trail listed: the guide's and the registered hikes. */
  readonly trails: readonly Trail[];
  trail(slug: string | null): Trail | null;
  /** A registered hike's own track (null: none, or not in yet); a guide trail's is its static file (load.ts). */
  ownTrack(t: Trail): TrackFile | null;
  /** A trail's photos, oldest first. */
  pics(slug: string): readonly TrailPic[];
  /** The photo a trail's card shows, or null: its shipped picture (`shipped`), else none. */
  cover(t: Trail): TrailPic | null;
  /** Whether a trail's card may show the build's own picture (static hiking/thumbs, bands). */
  shipped(t: Trail): boolean;
  /** The start time moved for a trail (`7:30`), or null: the plan's own. */
  start(slug: string): string | null;
}

const KEY = Symbol('trails');
export const provideSource = (s: TrailSource): TrailSource => setContext(KEY, s);
export const useSource = (): TrailSource => getContext<TrailSource>(KEY);
