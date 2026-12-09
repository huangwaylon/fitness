// YouTube's caption files as json3 (english-captions/<video>.en.json3, or .en-orig: yt-dlp's auto captions), read one
// way: catch-build.ts's catch lines, scripts/english-checks.ts, english-segs.ts, english-wpm.ts (docs/english.md).
export type Json3 = { events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string; tOffsetMs?: number }[] }[] };
/** A caption word: its text (normWord), start and end (s); `loose` (with `loose`): an event's first word whose start is
 *  the caption's, not the word's; `end` (with `pause`): a sentence or turn ends after it. */
export type CaptionWord = { w: string; t: number; e: number; loose?: true; end?: boolean };

/** A word as the captions and the lines are compared: lower case, letters and digits only. */
export const normWord = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/'/g, '');

/** A video's caption files, the original auto captions first. */
export const captionFiles = (video: string) => [`${video}.en-orig.json3`, `${video}.en.json3`];

/** The caption words of a json3 file, in time order, each lasting till the next (at most `span` s, default 0.6).
 *  `spell`: a word as the words a line would spell it (a numeral's); `loose`: mark an event's first word (no offset
 *  of its own) that comes 2 s or more after the word before (its start then is when the caption showed, not when it
 *  was said: the last word of a sentence before a laugh); `pause`:
 *  sentence ends at `>>` turns and before a gap of `pause` s or more. */
export function captionWords(d: Json3, o: { span?: number; spell?: (w: string) => string[]; loose?: boolean; pause?: number } = {}): CaptionWord[] {
  const span = o.span ?? 0.6;
  const out: CaptionWord[] = [];
  let turn = false;
  for (const ev of d.events ?? [])
    for (const s of ev.segs ?? []) {
      const raw = s.utf8 ?? '';
      if (o.pause && />>/.test(raw)) turn = true;
      const t = ((ev.tStartMs ?? 0) + (s.tOffsetMs ?? 0)) / 1000;
      for (const part of raw.replace(/\[[^\]]*\]|>>/g, ' ').split(/[\s\-–]+/)) {
        const n = normWord(part);
        for (const w of o.spell && n ? o.spell(n) : [n]) {
          if (!w) continue;
          if (turn) out[out.length - 1] && (out[out.length - 1].end = true);
          turn = false;
          out.push({ w, t, e: 0, ...(o.pause ? { end: false } : {}), ...(o.loose && s.tOffsetMs === undefined ? { loose: true as const } : {}) });
        }
      }
    }
  out.sort((a, b) => a.t - b.t);
  out.forEach((x, i) => {
    const next = out[i + 1]?.t ?? x.t + span;
    x.e = Math.min(next, x.t + span);
    if (o.pause && next - x.t >= o.pause) x.end = true;
    if (x.loose && i > 0 && x.t - out[i - 1].t >= 2) return;
    delete x.loose;
  });
  return out;
}
