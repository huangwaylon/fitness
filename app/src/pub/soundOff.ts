// The viewer's stand-in (vite.pub.config.ts) for lib/sound/sound.svelte.ts, the app's sound: the viewer plays nothing
// (the kit's cues, a Sheet's open and close, ask it and are silent), and none of the player, the music or K.K.'s list
// (static/audio, outside the umeway build's checkout) comes into its build. The app's signatures, doing nothing.
import { DEFAULT_SOUND } from '#lib/sound/settings.ts';

export const sound = { settings: { ...DEFAULT_SOUND }, weather: 'sunny', shift: 0, heavy: false, playing: null, unlocked: false };
export const floor = { video: false, mic: false, place: null, covered: (): boolean => false };
const nop = (): void => {};
export const musicHeard = (): boolean => false, hearsMusic = (): boolean => false, covered = (): boolean => false;
export const wantMusic = nop, videoFocus = nop, setSound = nop, play = nop, announce = nop, waspMusic = nop, prefetchKK = nop, dropPrefetched = nop, setPlace = nop, prefetchPlace = nop;
export const micFocus = (): string | null => null;
export const audioState = (): string => 'none';
export const musicNow = (): { key: string | null; pos: number | null; sched: number | null } => ({ key: null, pos: null, sched: null });
export const eventJingle = (): boolean => false;
export const startSound = (): (() => void) => nop;
