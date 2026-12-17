// 英語すごろく's speaking step (docs/sugoroku.md "Speaking"), its pure parts: whether a heard or typed sentence is one to
// grade (Whisper's words on silence aren't), on task (the picture's word in it, a mishearing credited; not a bare noun),
// their words against the recast (what changed: the relay's answer is lib/speech/grade.ts's), when the tip opens by
// itself, and the stars. Only the speaking step's chunk imports this (SpeakStep.svelte).
import type { Grade } from '#lib/speech/grade.ts';
import { alignWords, wordsOf } from '#lib/speech/match.ts';
import type { Level } from './game.ts';
import { s } from './i18n.ts';

/** Stars: an on-task sentence, and said again after a tip (game.ts SAID_MAX caps the sum). */
const ON_TASK_STARS = 2;
const RESAID_STARS = 1;
/** 🎤 もう一度 on the 聞こえた文 screen: this many, then the keyboard. */
export const RESAYS = 2;
/** How long the feedback waits for /grade after これでOK before it praises without it. */
export const GRADE_WAIT_MS = 4000;
/** むずかしい's nudge: a sentence of at least this many words. */
export const HARD_WORDS = 6;
/** やさしい's frames. */
export const FRAMES = ['I like ___.', 'There is a ___.'] as const;

const IRREGULAR: Record<string, string> = {
  mouse: 'mice', child: 'children', foot: 'feet', tooth: 'teeth', person: 'people', man: 'men', woman: 'women', goose: 'geese',
  knife: 'knives', leaf: 'leaves', wolf: 'wolves', fish: 'fish', sheep: 'sheep', deer: 'deer'
};
/** A noun and its plurals (the regular ones, and the few irregular a picture may be). */
export function formsOf(w: string): string[] {
  const out = new Set([w, `${w}s`, `${w}es`]);
  if (/[^aeiou]y$/.test(w)) out.add(`${w.slice(0, -1)}ies`);
  if (/fe?$/.test(w)) out.add(w.replace(/fe?$/, 'ves'));
  if (IRREGULAR[w]) out.add(IRREGULAR[w]);
  return [...out];
}

/** How far a heard word may be from the target's form and still count (a mishearing: boring → bowling). */
const slack = (n: number) => (n <= 4 ? 1 : 2);
/** Everyday short words never taken for a misheard target ("the" isn't "tie", "an" isn't "ant"). */
const COMMON = new Set('the and you are was has had his her him she its our out who how why not but for can yes see say get got put use one two all any'.split(' '));
const near = (w: string, f: string) =>
  w.length >= 3 && !COMMON.has(w) && (w[0] === f[0] || f.length > 4) && Math.abs(w.length - f.length) <= 2 && alignWords(w.split(''), f.split('')).dist <= slack(f.length);
/** Whether the sentence uses the target word: a form of it, or a word a small edit away (Whisper mishears a
 *  Japanese-accented word: never nudge for a word they did say); a short target only by a word of its first letter. */
export function targetUsed(text: string, target: string): boolean {
  const forms = formsOf(target.toLowerCase());
  return wordsOf(text).some((w) => forms.some((f) => w === f || near(w, f)));
}

/** What Whisper writes for silence, noise or a cough (its training's captions), normalised by wordsOf. */
const SILENCE = new Set(['', 'you', 'thank you', 'thanks', 'thank you so much', 'thank you very much', 'thanks for watching', 'thank you for watching',
  'thanks for watching bye', 'bye', 'bye bye', 'goodbye', 'please subscribe', 'subscribe', 'okay', 'ok', 'so', 'uh', 'um', 'hmm', 'oh', 'music', 'applause',
  'see you next time', 'see you in the next video']);
/** Whether a take is no sentence to grade: empty, a silence caption, or mostly not Latin letters (「もう一度どうぞ」). */
export function isSilence(text: string): boolean {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ').trim();
  const letters = t.replace(/[\s\p{P}\p{S}\d]/gu, '');
  if (!letters) return true;
  if ([...letters].filter((c) => /[a-z]/i.test(c)).length / [...letters].length < 0.6) return true;
  return SILENCE.has(wordsOf(t).join(' '));
}

/** Words a bare noun phrase is made of besides its noun: determiners, numbers, possessives, everyday adjectives. */
const NOUNISH = new Set(('a an the my your his her our their its this that these those some one two three four five six seven eight nine ten many ' +
  'big small little cute red blue green yellow white black pink brown orange purple new old nice good great happy hot cold long short tall ' +
  'pretty beautiful sweet yummy delicious fresh funny lovely very so').split(' '));
/** A bare noun phrase ("a big dog", "apples"): three words at most, nothing but its noun and words like these. Only
 *  that is nudged for a verb; "So tired today." and other casual sentences are fine. */
export function bareNoun(text: string, target: string): boolean {
  const ws = wordsOf(text);
  if (!ws.length || ws.length > 3) return false;
  const forms = formsOf(target.toLowerCase());
  const nouns = ws.filter((w) => !NOUNISH.has(w));
  return nouns.length === 1 && (forms.includes(nouns[0]) || targetUsed(nouns[0], target));
}

/** A sentence's task check (the phone's, exact): `again` (no sentence heard: say it again, not graded), `target`
 *  (the word missing: a nudge; the relay's `used` credits it too), `verb` (a bare noun phrase: a nudge), `ok`. */
export type Check = 'again' | 'target' | 'verb' | 'ok';
export function check(text: string, target: string, relayUsed = false): Check {
  if (isSilence(text)) return 'again';
  if (!targetUsed(text, target) && !relayUsed) return 'target';
  if (bareNoun(text, target)) return 'verb';
  return 'ok';
}

/** A word of a sentence as shown, and whether it differs from the other sentence's (the most words kept in order). */
export type Word = { w: string; changed: boolean };
const norm = (w: string) => wordsOf(w).join(' ');
/** Their sentence and the recast, word by word: their words not in the recast (a soft underline), the recast's words
 *  not in theirs (bold). Case and punctuation don't count; a tie keeps the earlier words (aligned back to front). */
export function diffWords(mine: string, better: string): { mine: Word[]; better: Word[] } {
  const a = mine.trim().split(/\s+/).filter(Boolean), b = better.trim().split(/\s+/).filter(Boolean);
  const back = (ws: string[]) => ws.map(norm).reverse();
  const { keepA, keepB } = alignWords(back(a), back(b), { lcs: true });
  return { mine: a.map((w, i) => ({ w, changed: !keepA[a.length - 1 - i] })), better: b.map((w, j) => ({ w, changed: !keepB[b.length - 1 - j] })) };
}

/** Whether two sentences say the same words (case and punctuation aside). */
const same = (a: string, b: string): boolean => wordsOf(a).join(' ') === wordsOf(b).join(' ');

const ARTICLES = new Set(['a', 'an', 'the']);
/** Whether the recast only adds or drops an article or changes a plural / -s ending (what Whisper changes itself:
 *  やさしい shows the recast but no tip for these). */
export function onlySmall(mine: string, better: string): boolean {
  const a = wordsOf(mine).filter((w) => !ARTICLES.has(w)), b = wordsOf(better).filter((w) => !ARTICLES.has(w));
  if (a.length !== b.length) return false;
  const ending = (x: string, y: string) => y === `${x}s` || y === `${x}es`;
  return a.every((w, i) => w === b[i] || ending(w, b[i]) || ending(b[i], w));
}

/** The recast shown under 「こう言うともっと自然」: the fix, else the natural version, when it differs from theirs. */
export function recastOf(s: string, g: Grade | null): string {
  if (!g) return '';
  if (!same(g.fixed, s)) return g.fixed;
  return g.verdict !== 'great' && !same(g.natural, s) ? g.natural : '';
}

/** Whether a sentence's tip opens by itself: never in two sentences running after one did (at most 1 in 3), `seen`
 *  being this player's sentences this game, whether each one's tip opened by itself. */
export const tipOpens = (seen: readonly boolean[]): boolean => !seen.slice(-2).some(Boolean);
/** Each player's sentences this game (the game's seed and their seat): whether each tip opened by itself. */
const opened = new Map<string, boolean[]>();
export const tipsOf = (key: string): boolean[] => opened.get(key) ?? [];
export function noteTip(key: string, open: boolean): void {
  const was = tipsOf(key);
  opened.delete(key);
  opened.set(key, [...was, open].slice(-3));
  // (the latest few games' only: a Map keeps its order, so the first key is the oldest touched)
  if (opened.size > 8) opened.delete(opened.keys().next().value!);
}

/** The speaking step's stars: on-task +2, said again after a tip +1. */
export const saidStars = (onTask: boolean, resaid: boolean): number => (onTask ? ON_TASK_STARS + (resaid ? RESAID_STARS : 0) : 0);

/** Whether a sentence is long enough for むずかしい (else the stars and a nudge to try a longer one). */
export const longEnough = (text: string, level: Level): boolean => level < 3 || wordsOf(text).length >= HARD_WORDS;

/** A great sentence's cheer (the relay's tip is empty then): a few in turn, so a game's cheers don't repeat. */
const CHEERS = ['speak.great', 'speak.great2', 'speak.great3', 'speak.great4'] as const;
let cheers = 0;
/** The next cheer's index (cheerOf: its words). */
export const nextCheer = (): number => cheers++ % CHEERS.length;
/** A cheer's words by its index ('' for none, -1). */
export const cheerOf = (k: number): string => (k >= 0 && k < CHEERS.length ? s(CHEERS[k]) : '');
