// The field's writes on this phone (docs/farming.md): my plants, waterings, harvests and digs as `farm` ops, shown at
// once (the model steps the unsent row on the stored field as the record will judge it: model/farm.ts) and sent as one
// event held FARM_HOLD_MS (a plot's 3 × 3 planted, a dig and the shop's 苗に戻す UNDO_MS: their 取り消す), each added to
// the held one (its data replaced); the starts bought at the shop's かう (`buy_starts`, with the shop's 5 s 取り消す);
// the picker's last pick (kept on this phone).
import { week } from './week.svelte.ts';
import type { SendResult } from './backend.ts';
import { UNDO_MS } from '#lib/ui-state/toast.svelte.ts';
import { together } from './actions.ts';
import { newId } from '#lib/sync/queue.ts';
import { CROPS, FARM, isFarmCrop, type Crop, type FarmOp, type FarmSrc } from '#lib/contract/farm.ts';
import { DEMO, DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';

/** A batch waits this long for the next tap (a row of plots planted is one event). */
const FARM_HOLD_MS = 2000;

/** A batch: its ops and when it goes (`until`), and its event in the queue (`r`: its data replaced as ops join
 *  or leave it, one fold of the model a tap). Each send's undo and hold keep their own batch, so a later batch never
 *  strands them. */
interface Batch { ops: FarmOp[]; until: number; r: SendResult }
let held: Batch | null = null;

/** `more` ops into the held batch (its event's data replaced) while it holds and has room, else a new one:
 *  held `holdMs` at least. Its undo takes these ops back out; its hold holds the batch (an undo banner touched:
 *  ui-state/toast.svelte.ts undoBanner). Both false / 0 once the batch was sent. */
function add(more: FarmOp[], holdMs = FARM_HOLD_MS): SendResult {
  if (!more.length) return { ok: false };
  const now = Date.now();
  let b = held;
  const ops = b ? [...b.ops, ...more] : more, until = Math.max(b?.until ?? 0, now + holdMs);
  if (b && b.until > now && ops.length <= FARM.batchMax && b.r.replace?.({ ops }, until - now)) {
    b.ops = ops;
    b.until = until;
  } else {
    held = b = { ops: more, until: now + holdMs, r: { ok: false } };
    b.r = week.send('farm', { ops: more }, { holdMs });
    if (!b.r.ok || !b.r.undo) {
      held = null;
      return { ok: b.r.ok };
    }
  }
  const batch = b;
  return {
    ok: true,
    undo: () => takeBack(batch, more),
    hold: (ms) => {
      const granted = batch.r.hold?.(ms) ?? 0;
      if (granted || ms === 0) batch.until = Date.now() + granted;
      return granted;
    }
  };
}

/** `ops` out of batch `b`, the rest sent at what was left of its hold; false once it was sent. */
function takeBack(b: Batch, ops: readonly FarmOp[]): boolean {
  if (!ops.every((o) => b.ops.includes(o))) return false;
  const rest = b.ops.filter((o) => !ops.includes(o));
  if (rest.length ? !b.r.replace?.({ ops: rest }, Math.max(0, b.until - Date.now())) : !b.r.undo?.()) return false;
  b.ops = rest;
  if (!rest.length && held === b) held = null;
  return true;
}

/** A plant, or a plot tap's ripe plants or plants to water of its 3 × 3 (world/farmTap.ts), held 2 s for the next
 *  tap: one replace of the held batch a tap. */
export const plant = (p: string, c: Crop, src: FarmSrc): SendResult => add([{ o: 'plant', p, c, src }]);
export const harvestMany = (ops: readonly { p: string; n: number }[]): SendResult => add(ops.map(({ p, n }) => ({ o: 'harvest', p, n })));
export const water = (ps: readonly string[]): SendResult => add(ps.map((p) => ({ o: 'water', p })));
/** Held for their 取り消す (UNDO_MS): ほる (a plot's word), the shop's 苗に戻す, a plot tap's 3 × 3 planted. */
export const dig = (p: string): SendResult => add([{ o: 'dig', p }], UNDO_MS);
export const digMany = (ps: readonly string[]): SendResult => add(ps.map((p) => ({ o: 'dig', p })), UNDO_MS);
export const plantMany = (ps: readonly string[], c: Crop, src: FarmSrc): SendResult => add(ps.map((p) => ({ o: 'plant', p, c, src })), UNDO_MS);

/** Starts from the shop's かう: `n` of each crop at FARM.startBuy each (the record checks the cover): one `buy_starts` a
 *  crop, all in one group (kept all or none, relay store.ts group, as the shop's ぜんぶ), one undo. */
export function buyStarts(picks: Partial<Record<Crop, number>>): SendResult {
  const list = CROPS.flatMap((c) => (picks[c] ? [[c, picks[c]] as const] : []));
  if (!week.model || !list.length || list.some(([, n]) => !Number.isInteger(n) || n < 1 || n > 99)) return { ok: false };
  const group = newId();
  return together(list.map(([crop, n]) => week.send('buy_starts', { crop, n, v: n * FARM.startBuy }, { holdMs: UNDO_MS, group })));
}

// ---- what I plant next (the pick), this phone's (the demo's apart: a pick in `?demo` never carries into the app)

const seedKey = () => (week.demo ? DEMO.farmSeed : DEVICE.farmSeed);
export interface Seed { c: Crop; src: FarmSrc }
const seedOf = (x: unknown): Seed | null => {
  const s = x as Partial<Seed> | null;
  return s && isFarmCrop(s.c) && (s.src === 'start' || s.src === 'crop') ? { c: s.c, src: s.src } : null;
};

/** Bumped by a pick, so `seed.pick` is read again. */
let picks = $state(0);
/** The pick as last read, by its key and pick (read again only after a pick, or in or out of the demo). */
let read: { k: string; n: number; s: Seed | null } | null = null;
export const seed = {
  get pick(): Seed | null {
    const k = seedKey(), n = picks;
    if (read?.k !== k || read.n !== n) read = { k, n, s: seedOf(readJson(localKV(), k)) };
    return read.s;
  }
};

export function pickSeed(s: Seed | null): void {
  writeJson(localKV(), seedKey(), s);
  picks++;
}
