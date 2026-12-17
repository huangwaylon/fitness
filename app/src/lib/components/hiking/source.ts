// Where トレイル's screens read their trails (docs/hiking.md "Screens"): one small seam, set once on Trails.svelte and
// read by its parts through Svelte's context. The app's (appSource.ts: the bundle's guide, the record's hikes,
// their photos and start times, all editable) or a share's (shareSource.ts: a `trails` snapshot, read-only: the
// umeway viewer mounts the same screens). Read-only hides every write and every private part: ＋ and 編集, 共有,
// 歩きはじめる, オフライン用に保存, a photo's add / 削除 / list pick, the start's picker, saved places, the packing note.
// Those are the app's parts (`app`, appSource.ts): the screens import none of the app's store, sync, offline or places
// code themselves, so the viewer's bundle carries none of it.
import { getContext, setContext, type Component } from 'svelte';
import type { TrackFile } from '#lib/contract/hikeTrack.ts';
import type { Place } from '#lib/contract/places.ts';
import type { L, Trail } from '#lib/hiking/types.ts';
import type { Plan } from '#lib/offline/plan.ts';
import type { PlacesLayer } from '../map/places/layer.svelte.ts';

/** The saved places near a trail's track (map/places/layer.svelte.ts), as TrailView reads them. */
export type TrailPlaces = Pick<PlacesLayer, 'near' | 'pts' | 'on' | 'selected' | 'select' | 'toggle'>;

/** The app's own parts: its writes and what's private to it. */
export interface AppParts {
  /** 共有 for the trails (null: not paired yet). */
  readonly share: (() => void) | null;
  setStart(slug: string, hm: string | null): boolean;
  /** A registered hike removed, held for its 取り消す (the banner shown): true when it went. */
  removeHike(id: string): boolean;
  /** The `hiking` trip note's private values (PlanCard's `{p:}`), or null: locked. */
  note(): Record<string, string> | null;
  /** Whether a trail's area is saved for offline. */
  saved(slug: string): boolean;
  SaveButton: Component<{ plan: Plan | null; name: L }>;
  places(path: () => readonly (readonly number[])[] | null): TrailPlaces;
  PlaceFloat: Component<{ p: Place; bottom: number; onclose: () => void; h?: number }, object, 'h'>;
  photos: {
    readonly me: string | null;
    /** What's waiting from earlier sent (a trail opened, back online). */
    resume(): void;
    add(slug: string, files: readonly Blob[]): Promise<{ added: number; why?: 'ready' | 'photo' | 'send' }>;
    setCover(slug: string, id: string | null): boolean;
    /** One's own photo removed, held for its 取り消す. */
    remove(slug: string, id: string): void;
  };
}

/** A trail's photo as the screens draw it: its pictures' URLs and the full one's size. `who`: its sender (the app's:
 *  削除 is theirs alone); none in a share. */
export interface TrailPic { id: string; w: number; h: number; thumb: string; full: string; who?: string }

export interface TrailSource {
  /** Every trail listed: the guide's and the registered hikes. */
  readonly trails: readonly Trail[];
  trail(slug: string | null): Trail | null;
  /** A registered hike's own track (null: none, or not in yet); a guide trail's is its static file (load.ts). */
  ownTrack(t: Trail): TrackFile | null;
  /** A trail's photos, oldest first. */
  pics(slug: string): readonly TrailPic[];
  /** The photo a trail's card shows (contract/hikePic.ts coverPic), or null: its shipped picture (shipsPic), else none. */
  cover(t: Trail): TrailPic | null;
  /** The start time moved for a trail (`7:30`), or null: the plan's own. */
  start(slug: string): string | null;
  /** The app's parts; none: read-only (nothing written, nothing private shown). */
  readonly app?: AppParts;
}

/** Whether a trail's card may show the build's own picture (static hiking/thumbs, bands): a guide trail's. */
export const shipsPic = (t: Trail): boolean => !t.user;

const KEY = Symbol('trails');
export const provideSource = (s: TrailSource): TrailSource => setContext(KEY, s);
export const useSource = (): TrailSource => getContext<TrailSource>(KEY);
