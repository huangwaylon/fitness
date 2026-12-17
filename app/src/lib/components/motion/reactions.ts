// The motion and reaction catalogues (design.md "Motion") as data.
// A "step" is one motion + one emote + optional fx on one actor; reactions are short step lists.
import type { EmoteIcon } from '#lib/art.ts';
import type { Cue } from '#lib/sound/cues.ts';

/** CSS keyframe primitives (tokens.css Builder A block), prefix `if-`. */
export type Motion =
  | 'squish' | 'hop' | 'hop2' | 'wiggle' | 'turn' | 'nod' | 'laugh' | 'surprise' | 'shy' | 'stretch'
  | 'proud' | 'dance' | 'shake' | 'bow' | 'headshake' | 'hum'
  // a snowball thrown (island/snowThrow.svelte.ts: the 3D villager's cast)
  | 'throw'
  // group stretching (island/stretching.ts, NH's ラジオ体操): Posture Warm-Up, Side Bends, Jump
  | 'warmup' | 'sidebend' | 'leap'
  // the visitors' own (island/visitor.svelte.ts, visitorLife.ts): Jack's twirl, Gulliver's sleeping twitch, Celeste's
  // look up at the sky and point, Franklin's flap, Reese and Cyrus leaning together, a samba, a wake-up stand
  | 'twirl' | 'twitch' | 'lookup' | 'point' | 'flap' | 'nuzzle' | 'samba';

/** Durations in ms (must match the keyframes). */
export const MOTION_MS: Record<Motion, number> = {
  squish: 220, hop: 600, hop2: 900, wiggle: 700, turn: 1400, nod: 520, laugh: 620, surprise: 420, shy: 1000,
  stretch: 1400, proud: 900, dance: 1600, shake: 480, bow: 1100, headshake: 600, hum: 2400, throw: 620,
  warmup: 2000, sidebend: 2000, leap: 2000,
  twirl: 900, twitch: 420, lookup: 1800, point: 1400, flap: 900, nuzzle: 1600, samba: 2000
};

export type FxKind = 'sparkles' | 'hearts' | 'notes' | 'sweat' | 'zzz' | 'confetti' | 'puff' | 'glint';
/** How long each effect lives (ms; characters/Fx.svelte draws it that long, the director keeps an actor's that long);
 *  zzz loops until removed. */
export const FX_MS: Record<FxKind, number> = {
  sparkles: 700 + 3 * 90, hearts: 1200 + 2 * 150, notes: 1100 + 2 * 220, sweat: 900, zzz: Infinity,
  confetti: 1600, puff: 500, glint: 600
};

/** The villagers (mine, the partner's, and a third: the guest's on a member's phone, B's on the guest's: ui-state/cast.ts),
 *  しずえ, the visitor of the day on centre stage (island/visitor.svelte.ts) and K.K. on his stool (island/kk.svelte.ts). */
export type ActorId = 'mine' | 'partner' | 'third' | 'host' | 'visitor' | 'kk';

export interface Step {
  actor: ActorId | 'both';
  /** Delay from the start of the reaction. */
  at?: number;
  motion?: Motion;
  emote?: EmoteIcon;
  fx?: FxKind;
  /** Turn to face: the other villager, the jar, or back to as drawn. */
  face?: 'other' | 'jar' | 'home';
  /** しずえ pose for the duration (wave / stand / bow). */
  pose?: 'wave' | 'stand' | 'bow';
  /** The sound under this step (sound/cues.ts; docs/design.md "Cues"). Only events and taps sound: the startup
   *  beats, idle life, naps, the dance and R2 (an answer already confirmed, the coins are its reward) stay silent. */
  cue?: Cue;
}

export type ReactionId =
  | 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R11' | 'R12' | 'R13' | 'R14'
  | 'R15' | 'R16' | 'R17' | 'R18' | 'R19';

export interface Reaction {
  name: string;
  steps: Step[];
  /** Total length; the actors are busy (no idle life) until then. */
  ms: number;
}

/** Villager reactions (+ the matching しずえ beat where there is one). Villagers get floating marks
 *  (`mark-*`, ours) and the official colour glyphs (love, surprise, glee, inspiration, curiosity,
 *  thought, daydreaming), never the player's cat faces (Villager also maps any stray one).
 *  しずえ keeps the accent-heavy cat faces (joy, laughter, pride, flourish, shocked, sleepy). */
export const REACTIONS: Record<ReactionId, Reaction> = {
  R1: { name: 'first open', ms: 2200, steps: [
    { actor: 'mine', motion: 'wiggle', emote: 'mark-note' },
    { actor: 'partner', at: 400, motion: 'wiggle', emote: 'glee' },
    { actor: 'host', at: 200, motion: 'hop', emote: 'joy', pose: 'wave', cue: 'announce' }
  ] },
  R2: { name: 'cheer', ms: 2200, steps: [
    { actor: 'mine', motion: 'hop2', emote: 'mark-heart', fx: 'notes' },
    { actor: 'mine', at: 120, fx: 'sparkles' },
    { actor: 'host', at: 300, motion: 'hop', emote: 'joy', fx: 'notes', pose: 'wave' }
  ] },
  R3: { name: 'partner data', ms: 2600, steps: [
    { actor: 'partner', motion: 'surprise', emote: 'surprise', cue: 'emote-surprise' },
    { actor: 'partner', at: 900, motion: 'hop', emote: 'mark-note' },
    { actor: 'mine', at: 600, motion: 'nod' }
  ] },
  R4: { name: 'high-five (a tap on the partner)', ms: 2200, steps: [
    { actor: 'both', motion: 'hop', emote: 'mark-sparkle', fx: 'sparkles', face: 'other', cue: 'emote-joy' },
    { actor: 'both', at: 1600, face: 'home' }
  ] },
  R5: { name: 'high-five received', ms: 2400, steps: [{ actor: 'mine', motion: 'hop2', emote: 'love', fx: 'hearts', cue: 'emote-love' }] },
  R6: { name: 'fruit ripe', ms: 2200, steps: [{ actor: 'mine', motion: 'proud', emote: 'mark-sparkle', fx: 'sparkles', cue: 'emote-joy' }] },
  R7: { name: 'fruit stage up', ms: 2200, steps: [{ actor: 'mine', motion: 'nod', emote: 'inspiration', cue: 'emote-idea' }] },
  R8: { name: 'all ripe', ms: 2400, steps: [{ actor: 'mine', motion: 'dance', emote: 'glee', fx: 'confetti', cue: 'emote-joy' }] },
  R9: { name: 'tap mine', ms: 2200, steps: [{ actor: 'mine', motion: 'squish', cue: 'villager-tap' }] }, // no ♪ (the say button opens the phrases)
  R11: { name: 'morning stretch', ms: 2200, steps: [
    { actor: 'mine', motion: 'stretch', emote: 'mark-sparkle' },
    { actor: 'partner', at: 500, motion: 'stretch', emote: 'mark-note' }
  ] },
  R12: { name: 'evening nudge', ms: 2400, steps: [
    { actor: 'partner', motion: 'turn', face: 'other' },
    { actor: 'partner', at: 1400, motion: 'nod', emote: 'mark-bang' },
    { actor: 'partner', at: 2300, face: 'home' }
  ] },
  R13: { name: 'fall asleep', ms: 2200, steps: [{ actor: 'both', emote: 'mark-zzz', fx: 'zzz' }] },
  R14: { name: 'woken up', ms: 2200, steps: [{ actor: 'mine', motion: 'surprise', emote: 'surprise', fx: 'sweat', cue: 'emote-surprise' }] },
  R15: { name: 'low week', ms: 2200, steps: [{ actor: 'mine', motion: 'shy', emote: 'thought' }] },
  R16: { name: 'dance together', ms: 1600, steps: [{ actor: 'both', motion: 'dance', emote: 'glee', fx: 'notes' }] },
  R17: { name: 'sync problem', ms: 2200, steps: [
    { actor: 'mine', motion: 'shy', emote: 'mark-sweat', cue: 'trouble' },
    { actor: 'host', at: 200, motion: 'headshake', emote: 'sheepishness', fx: 'sweat', pose: 'bow' }
  ] },
  R18: { name: 'jar tapped', ms: 1200, steps: [
    { actor: 'both', motion: 'turn', face: 'jar', emote: 'curiosity', cue: 'jar-tap' },
    { actor: 'both', at: 1200, face: 'home' }
  ] },
  R19: { name: 'harvest', ms: 2400, steps: [
    { actor: 'both', motion: 'dance', emote: 'pose-viva', fx: 'confetti' },
    { actor: 'both', at: 1600, emote: 'glee' },
    { actor: 'host', at: 300, motion: 'bow', emote: 'pride', fx: 'sparkles', pose: 'bow' }
  ] }
};

/** Idle-life actions (design.md "Motion"). */
export type IdleAction =
  | 'look' | 'wiggle' | 'hop' | 'peek' | 'treeshake' | 'chat' | 'dance' | 'stretch';

interface IdleEntry {
  action: IdleAction;
  weight: number;
  /** Day only: skipped in the evening and at night (tod night). */
  day?: boolean;
  /** Hours [from, to) the action is allowed in. */
  hours?: [number, number];
  /** Minimum gap between two of these, per actor (ms). */
  every?: number;
  /** Involves both villagers. */
  pair?: boolean;
}

/** Idle life stays in the background. Small body motions only (no emote bubbles, no notes:
 *  emotes are for events), mostly the quiet ones. Outings to points of interest come on their own odds
 *  (island/ambient.ts OUTING_ODDS). */
export const IDLE_POOL: IdleEntry[] = [
  { action: 'look', weight: 14 },
  { action: 'wiggle', weight: 8 },
  { action: 'hop', weight: 6, day: true },
  { action: 'peek', weight: 6, day: true, every: 120_000 }, // a glance up at the jar in the HUD
  { action: 'treeshake', weight: 5, day: true, every: 60_000 },
  { action: 'chat', weight: 8, every: 60_000, pair: true },
  { action: 'dance', weight: 3, pair: true },
  { action: 'stretch', weight: 6, hours: [5, 10] }
];

/** しずえ's idle moves (every 20–30 s at most). */
export const HOST_IDLE = ['swap', 'wiggle', 'hop'] as const;
/** Random emote when しずえ is tapped with nothing left to read. */
export const HOST_TAP: EmoteIcon[] = ['joy', 'laughter', 'pride', 'flourish'];

/** Isolated so tests / the gallery can list them. */
export const REACTION_IDS = Object.keys(REACTIONS) as ReactionId[];
