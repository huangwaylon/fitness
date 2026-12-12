// The farm's taps on the island (docs/farming.md "Playing", world/farmTap.ts): a plot's harvest, watering, planting,
// the picker and its word; the partner's watering shown at once (farmLive.svelte.ts).
import { t } from '#lib/i18n/index.ts';
import { cue } from '#lib/sound/cues.ts';
import { CROPS, FARM, needsWater, seedKey } from '#lib/contract/farm.ts';
import { layoutPlots, plotAt, plotsAround } from '#lib/layout/field.ts';
import { tileAt, tileMid } from '#lib/layout/grid.ts';
import { layout as layoutStore } from '#lib/store/layout.svelte.ts';
import { week } from '#lib/store/week.svelte.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { dig, harvestMany, plantMany, water as waterPlots, type Seed } from '#lib/store/farm.svelte.ts';
import { undoBanner } from '#lib/ui-state/toast.svelte.ts';
import { villagerNameOf } from '#lib/ui-state/viewer.ts';
import { shopView } from '#lib/model/shop.ts';
import { farmTap, plantingRun } from '#lib/world/farmTap.ts';
import type { Who } from '#lib/types.ts';
import type { World } from './camera.svelte.ts';
import { aboutLine, cropName, openPicker, popAt } from './farmUi.svelte.ts';
import { farmNow } from './farm.ts';
import { loadNames } from './catchLine.ts';
import { heardWater } from './farmLive.svelte.ts';
import { partnerTurnTo, turnTo } from './avatar.ts';
import { sceneSfx } from './sceneTaps.ts';
import { site } from './site.svelte.ts';
import { fx3d } from './to3d.svelte.ts';

/** SceneTaps' own: the island, its flourish at a world spot (a puff, a splash), its timers. */
export interface FarmCtx {
  w: World;
  spawn: (f: { kind: 'grass' | 'flower'; x: number; y: number; lift?: number; v?: string }) => void;
  later: (fn: () => void, ms: number) => void;
}

export function createFarmTaps({ w, spawn, later }: FarmCtx) {
  /**
   * A tap on a plot (docs/farming.md "Playing", world/farmTap.ts): it acts where it is (nobody walks; my villager turns
   * to it), any plot anyone's: the ripe plants of its 3 × 3 harvest (a plate a crop), a plant's tap waters the growing
   * ones there (NH's golden can), an empty plot plants the 3 × 3's empty plots (with 取り消す; the crop: `forced`, the
   * picker's pick, else this planting run's, else the one kind I hold, else the picker, whose pick runs this again),
   * else a word (the time to ripe; ほる); the verb pops over the plot (FarmPop). False: no field there.
   */
  function farmAt(x: number, z: number, forced?: Seed): boolean {
    const m = week.model, layout = site.layout ?? layoutStore.current;
    const [c, r] = tileAt(x, z);
    const tile = layout ? plotAt(layout, c, r) : undefined;
    if (!m || !layout || !tile) return false;
    const { farm, now, wet } = farmNow(m.state);
    const pocket = shopView(m.state, m.me).pocket, have = (k: string) => pocket.get(k) ?? 0;
    const kinds = (['start', 'crop'] as const).flatMap((src) => CROPS.flatMap((c) => (have(seedKey(c, src)) > 0 ? [{ c, src }] : [])));
    const around = plotsAround(layout, tile).map((n) => ({ ...n, plant: farm.plots.get(n.p) }));
    const plot = around.find((n) => n.p === tile.p)!;
    const act = farmTap({ plot, around, now, wet, seed: forced ?? plantRun.crop(performance.now()), kinds, have });
    const there = act.a === 'harvest' ? around.find((n) => n.p === act.ops[0].p)! : plot;
    const [px, pz] = tileMid(there.c, there.r);
    if (act.a !== 'pick') turnTo(px);
    const top = w.screenAt(px, pz, 6), pop = (text: string, dig?: () => void) => popAt(text, top.sx, top.sy, dig);
    // a word naming a crop waits on the crops' names (their own chunk: catchLine.ts loadNames), never a raw key
    const named = (then: () => void) => void loadNames().then(then, () => {});
    switch (act.a) {
      case 'harvest': {
        // NH's pick-up: a puff where I tapped, a sparkle over each plant picked (40 ms apart), one pop a tap (a semitone
        // up each quick tap after), a plate a crop counting up
        const ops = act.ops;
        harvestMany(ops);
        const [tx, tz] = tileMid(plot.c, plot.r);
        spawn({ kind: 'grass', x: tx, y: tz });
        ops.forEach((o, i) => {
          const n = around.find((a) => a.p === o.p)!, [sx, sz] = tileMid(n.c, n.r);
          later(() => harvestSparkle(sx, sz), i * 40);
        });
        const t0 = performance.now();
        harvestRun = { k: t0 - harvestRun.at <= HARVEST_RUN_MS ? Math.min(5, harvestRun.k + 1) : 0, at: t0 };
        cue('scene-harvest', { step: harvestRun.k });
        const [ux, uy] = w.screenU(px, pz, 4);
        void Promise.all([import('./harvestPlate.ts'), loadNames()]).then(([{ showHarvest }]) => showHarvest(ux, uy, ops), () => {});
        return true;
      }
      case 'water':
        // the record's ops, and the partner told at once (one `act` over the room: their phone waters the same 3 × 3
        // there, farmLive.svelte.ts); a drop over each plant watered (40 ms apart, ≤ 9), one splash and sound
        waterPlots(act.ps);
        shared.share({ kind: 'act', act: 'water', id: plot.p });
        plotDrops(act.ps.map((p) => around.find((a) => a.p === p)!));
        spawn({ kind: 'flower', x: px, y: pz, lift: 8, v: '#8FD0F5' });
        sceneSfx('water');
        pop(t('world.farm.water', { n: act.ps.length, k: FARM.maxYield }));
        return true;
      case 'plant': {
        // one event held for its 取り消す (the shop's banner); the shovel and a puff over the tapped plot
        const { ps, c: crop, src } = act, sent = plantMany(ps, crop, src), n = ps.length;
        if (!sent.ok) return true;
        // (its 取り消す ends the run too)
        const res = plantRun.planted({ c: crop, src }, performance.now(), sent);
        spawn({ kind: 'grass', x: px, y: pz });
        fx3d('swing', px, pz, 0, { v: 'shovel' });
        sceneSfx('dig');
        // one word, the banner with its とりけす (world kana), even if the names never load (then the start's own name)
        const banner = (name: string) => undoBanner(t('world.farm.planted', { name, n }), res, { world: true });
        void loadNames().then(() => banner(cropName(crop)), () => banner(t(`farm.start.${crop}`)));
        return true;
      }
      case 'pick': {
        // (its pick runs this tap again with that crop)
        const out = act.out;
        if (out) named(() => pop(t('world.farm.noneLeft', { name: cropName(out) })));
        openPicker((s) => void farmAt(x, z, s));
        return true;
      }
      case 'none':
        pop(t('world.farm.noSeed'));
        return true;
      default: {
        // who harvested it (growing back), its time to ripe and watering; ほる: its start back to me, 取り消す puts it back
        const c = act.c;
        const digUp = () => {
          const res = dig(plot.p);
          if (!res.ok) return;
          spawn({ kind: 'grass', x: px, y: pz });
          fx3d('swing', px, pz, 0, { v: 'shovel' });
          sceneSfx('dig');
          undoBanner(t('world.farm.dug', { name: cropName(c) }), res, { world: true });
        };
        const v = week.view, nameOf = (w: Who) => (v ? villagerNameOf(v, w) : '');
        named(() => pop(aboutLine(act, cropName(c), m.me, nameOf), digUp));
        return true;
      }
    }
  }
  /** A run of harvest taps (each within HARVEST_RUN_MS of the last): its pop climbs a semitone a tap, at most 5. */
  const HARVEST_RUN_MS = 2500;
  let harvestRun = { k: 0, at: -Infinity };
  /** The planting run (world/farmTap.ts plantingRun): the crop planted again without asking for a minute. */
  const plantRun = plantingRun();

  /** A drop over each plot (40 ms apart). */
  const plotDrops = (ts: readonly { c: number; r: number }[]) =>
    ts.forEach((n, i) => {
      const [sx, sz] = tileMid(n.c, n.r);
      later(() => fx3d('drops', sx, sz, 0), i * 40);
    });
  /** The partner's plot tap watered (its `act` `water`, just now): the 3 × 3's plants that wanted it shown watered here
   *  at once (farmLive.svelte.ts, till the synced field has their ops), their villager turned to it, a drop over each
   *  (the tapped plot's at least) and the sound. */
  function partnerWatered(p: string, who: Who, t: number) {
    const m = week.model, layout = site.layout ?? layoutStore.current, tile = layout && layoutPlots(layout).find((n) => n.p === p);
    if (!m || !layout || !tile) return;
    const { farm, now } = farmNow(m.state);
    const dry = plotsAround(layout, tile).filter((n) => {
      const pl = farm.plots.get(n.p);
      return pl && needsWater(pl, now);
    });
    heardWater(dry.map((n) => n.p), t);
    const [x, z] = tileMid(tile.c, tile.r);
    partnerTurnTo(x, who, t);
    plotDrops(dry.length ? dry : [tile]);
    sceneSfx('water', [x, z]);
  }

  /** A harvested plant's sparkle (a world tap's ripple). */
  const harvestSparkle = (x: number, z: number) => fx3d('sparkle', x, z, 6, { size: 0.6, v: '#FFE27A' });
  return { farmAt, partnerWatered };
}
