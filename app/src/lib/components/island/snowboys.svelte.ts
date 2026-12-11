// Snowboys on the island (docs/design.md "Snowballs", contract/snow.ts): the day's two snowballs stacked (world/snowball.ts
// stackedOf), drawn as NH's: the body ball (critters/dung-beetle-ball) and the face (deco/snow-head) scaled to their sizes
// the day it's built, NH's melting snowboy (deco/snowboy-1..3) at its body's size the three days after, gone on the
// fourth; each on a blob of shadow (white on white reads by it). A tap: his line (a perfect one's 「ぼく、 かんぺき！」, a
// sparkle round him; built, his Frozen piece's name: tent/frozen.ts), and the three days after a perfect one, a large
// snowflake a day each (the day's claim, `sf:<me>:t`, the goal fruit's way into the pocket). snowballs.svelte.ts runs
// it (the builder's reward is there, at the stack).
import { week } from '#lib/store/week.svelte.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { recordGoods } from '#lib/store/actions.ts';
import { SNOWFLAKE, snowboyStage, talkGift } from '#lib/contract/snow.ts';
import { ballR, type Stack } from '#lib/world/snowball.ts';
import { islandDay } from './ambientClock.ts';
import type { World } from './camera.svelte.ts';
import { probe, thing } from '../world3d/things3.ts';
import { SHOWN, bareRect, hitRect, hitSources, pick, propBox, type Seen } from './hitbox.ts';
import { boxSpeaker, type SaySpeaker } from '#lib/world/say.ts';
import { echo3d, fx3d } from './to3d.svelte.ts';
import { popAt } from './farmUi.svelte.ts';
import { turnTo } from './avatar.ts';
import { cue } from '#lib/sound/cues.ts';
import { i18n, t } from '#lib/i18n/index.ts';
import { loadTentNames, pieceName } from '#lib/i18n/tent.ts';
import type { LocalDate } from '#lib/types.ts';

/** The ball's model and its size across at size 1 (snowballs.svelte.ts's), the face's (±4.96 model units × DECOR_U 3),
 *  NH's melting snowboy's body (the same ball at DECOR_U). */
export const BALL_KEY = 'critters/dung-beetle-ball', BALL_U = 13.9;
const HEAD_KEY = 'deco/snow-head', HEAD_U = 29.8, MELT_U = 29.8;
/** NH's melting snowboy's height as a share of his body's width, by stage (assets.json: 11, 8.6, 5.5 of 9.92). */
const MELT_H = [0, 1.11, 0.87, 0.55];
/** The face sits this share of its radius into the body's top. */
const SINK = 0.15;
/** The snowflake's word this far under his foot on screen (px: FarmPop's tag stands over its point, ~28 px and 6 off). */
const FLAKE_DY = 38;
/** His balloon's colour (the old fixed snowboy's). */
const VOICE = '#DDEBFA';

/** A snowboy standing today: his day, where, his sizes (0–100), perfect, his melting stage (0–3). */
export interface SnowboyRow extends Stack { d: LocalDate; stage: number }

type Say = (name: string, parts: string | string[], from: SaySpeaker, o?: { colour?: string }) => void;

export function useSnowboys(w: World, o: { enabled: () => boolean; say?: Say; today: () => Stack | null }) {
  const date = $derived(islandDay());
  /** The record's snowboys standing today (a day's last row), and today's from the rolls till the record has it. */
  // (by its JSON: a new model, its rows the same, keeps the list and so the models and taps as they are)
  const json = $derived.by(() => {
    const byDay = new Map<string, SnowboyRow>();
    for (const r of week.model?.state.snowboys ?? []) {
      const stage = snowboyStage(r.d, date);
      if (stage !== null) byDay.set(r.d, { d: r.d, at: r.at, b: r.b, h: r.h, perfect: r.perfect, stage });
    }
    const now = o.today();
    if (now && !byDay.has(date)) byDay.set(date, { ...now, d: date, stage: 0 });
    return JSON.stringify([...byDay.values()].sort((a, b) => (a.d < b.d ? -1 : 1)));
  });
  const list = $derived(JSON.parse(json) as SnowboyRow[]);
  const rb = (r: SnowboyRow) => ballR(r.b / 100), rh = (r: SnowboyRow) => ballR(r.h / 100);
  /** His height (u): the two balls, or the melting model's at his body's size. */
  const tall = (r: SnowboyRow) => (r.stage === 0 ? 2 * rb(r) + (2 - SINK) * rh(r) : rb(r) * 2 * MELT_H[r.stage]);
  const id3 = (r: SnowboyRow) => `snowboy-${r.d}`;

  // ---------- the 3D island ----------
  $effect(() => {
    const offs = list.flatMap((r) => {
      const [x, z] = r.at, k = rb(r), blob = k * 1.15;
      if (r.stage > 0) return [thing(w, { x, z, h: tall(r), m3: { key: `deco/snowboy-${r.stage}`, id: id3(r), size: (2 * k) / MELT_U, blob } })()];
      return [
        // (whole at once with his head, never the ball model's critter fade-in under a face already there)
        thing(w, { x, z, h: tall(r), lift: k, m3: { key: BALL_KEY, id: id3(r), size: (2 * k) / BALL_U, blob, pop: true } })(),
        thing(w, { x, z, h: tall(r), lift: 2 * k + (1 - SINK) * rh(r), m3: { key: HEAD_KEY, id: `${id3(r)}-head`, size: (2 * rh(r)) / HEAD_U } })()
      ];
    });
    return () => offs.forEach((off) => off());
  });

  // ---------- taps ----------
  const boxOf = (r: SnowboyRow) => {
    const k = rb(r);
    return propBox(w, id3(r), r.at[0], r.at[1], k * 2.2, tall(r));
  };
  const targets = () => list.flatMap((r) => {
    if (!w.inView(r.at[0], r.at[1], tall(r))) return [];
    const box = boxOf(r), rr = { ...box, right: box.left + box.width, bottom: box.top + box.height };
    return [{ box: hitRect(rr), body: bareRect(rr), x: r.at[0], z: r.at[1], id: r.d }];
  });
  $effect(() => {
    const src = () => targets().flatMap((x) => (x.box ? [{ box: x.box, kind: 'snowboy' }] : []));
    hitSources.add(src);
    return () => void hitSources.delete(src);
  });
  const hit = (px: number, py: number, seen: Seen, bare = false) => (o.enabled() ? pick(targets().filter((x) => seen(x.x, x.z)), px, py, bare) : null);

  /** Talked to: his line where he stands; the days after a perfect one, the day's large snowflake once a person. */
  function talk(r: SnowboyRow) {
    const [x, z] = r.at;
    turnTo(x);
    echo3d(id3(r), 0.4);
    cue('footstep-snow', { gain: 1.2 });
    const me = shared.me;
    const gift = talkGift(r.perfect, r.stage) && !!me && shared.share({ kind: 'pick', id: `sf:${me}:t`, what: SNOWFLAKE, at: [x, z] }).fresh;
    const line = gift ? 'world.snowboy.gift' : r.perfect && r.stage === 0 ? 'world.snowboy.perfect' : r.stage >= 2 ? 'world.snowboy.melt' : `world.snowboy.${talks++ % 3}`;
    if (r.perfect) fx3d('sparkle', x, z, tall(r) * 0.6, { size: 1.2 });
    o.say?.(t('world.snowboy'), t(line), speaker(r), { colour: VOICE });
    const h = heard(r.d);
    (h.line = line), h.talks++;
    if (gift) {
      h.flakes++;
      recordGoods(SNOWFLAKE, `pick:sf:${me}:t`);
      flake(x, z, tall(r));
    }
  }
  let talks = 0;
  /** What each said last, how often he was talked to, the snowflakes he gave on this phone and the Frozen piece he
   *  gave his builder (the e2e's probe). */
  const said = new Map<string, { line: string | null; talks: number; flakes: number; piece: string | null }>();
  const heard = (d: string) => said.get(d) ?? (said.set(d, { line: null, talks: 0, flakes: 0, piece: null }), said.get(d)!);
  const speaker = (r: SnowboyRow): SaySpeaker => boxSpeaker(() => boxOf(r), () => list.some((x) => x.d === r.d));
  /** A large snowflake into my pocket: a sparkle over him, its word just under his feet (his balloon is over him). */
  function flake(x: number, z: number, h: number) {
    fx3d('sparkle', x, z, h, { size: 1.6 });
    cue('fruit-pick');
    const p = w.screenAt(x, z, 0);
    popAt(t('world.snow.flake'), p.sx, p.sy + FLAKE_DY);
  }

  /** The builder's moment (snowballs.svelte.ts, at my stack): a perfect one's sparkle and line; `gift` a snowflake. */
  function built(s: Stack, gift: boolean, piece: string | null) {
    const r: SnowboyRow = { ...s, d: date, stage: 0 }, [x, z] = s.at, h = heard(date);
    fx3d('snow', x, z, 0, { size: 2 });
    if (s.perfect) {
      fx3d('sparkle', x, z, tall(r) * 0.7, { size: 1.6 });
      const line = piece ? 'world.snowboy.piece' : 'world.snowboy.perfect';
      const say = () => o.say?.(t('world.snowboy'), t(line, { name: piece ? pieceName(piece) : '' }), speaker(r), { colour: VOICE });
      if (piece) void loadTentNames(i18n.locale).then(say, say);
      else say();
      (h.line = line), (h.piece = piece);
    }
    if (gift) (h.flakes++, flake(x, z, tall(r)));
  }

  const rows = () => list.map((r) => ({ ...r, id3: id3(r), box: boxOf(r), said: heard(r.d) }));
  $effect(() => probe(w, { probes: { snowboys: rows }, boxes: { snowboy: (d: string) => ((r) => (r ? { ...boxOf(r), foot: [...w.clientAt(r.at[0], r.at[1])] } : null))(list.find((x) => x.d === d)) } }));

  return {
    claims: (px: number, py: number, seen: Seen = SHOWN, bare = false): string | null => hit(px, py, seen, bare)?.id ?? null,
    tap(px: number, py: number, seen: Seen = SHOWN, bare = false): boolean {
      const best = hit(px, py, seen, bare), r = best && list.find((x) => x.d === best.id);
      if (!r) return false;
      talk(r);
      return true;
    },
    built
  };
}
