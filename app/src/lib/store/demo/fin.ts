// お金's demo rows (`?demo`, docs/finance.md; test mode only, made up, never anyone's money): a config, three recurring
// costs and this month's and last month's entries as the two members would have logged them, relative to the scene's
// day, so a pinned date gives the same ledger every time (hermetic). The guest's snapshot drops them (rows.ts demoCache:
// contract/guest.ts rowsFor), as the record does.
import type { EventRow, EventType } from '#lib/contract/api.ts';
import type { PersonId } from '#lib/types.ts';
import { addDays, jstMs, localDateAt } from '#lib/time/dates.ts';
import { finInstanceId } from '#lib/contract/finance.ts';

/** The config: the categories, the even default split, the note presets. */
const CFG = { id: 'cfg', cats: ['食費', '外食', '日用品', '家賃', '光熱費', '交通', '旅行', 'その他'], split: { A: 5000, B: 5000 }, notes: ['スーパー', 'コンビニ', 'ランチ', 'ドラッグストア'] };
/** The recurring costs: rent (A, fixed), electricity (B, variable), a subscription (B, fixed). */
const TEMPLATES = [
  { id: 'tdemo-rent', desc: '家賃', cat: '家賃', payer: 'A', amt: 98_000, ps: null, months: [], day: 27, from: '2026-01', to: null },
  { id: 'tdemo-power', desc: '電気代', cat: '光熱費', payer: 'B', amt: null, ps: null, months: [], day: 15, from: '2026-01', to: null },
  { id: 'tdemo-video', desc: '動画サブスク', cat: 'その他', payer: 'B', amt: 1_490, ps: null, months: [], day: 5, from: '2026-01', to: null }
] as const;
/** Entries a month: [day, payer, amount, payer's share (bp), note, category]; days past the scene's today are skipped. */
const ENTRIES: [number, PersonId, number, number, string, string][] = [
  [1, 'A', 3_280, 5000, 'スーパー', '食費'],
  [2, 'B', 1_150, 5000, 'ランチ', '外食'],
  [3, 'A', 6_400, 5000, '居酒屋', '外食'],
  [3, 'B', 2_090, 5000, 'ドラッグストア', '日用品'],
  [6, 'B', 4_870, 5000, 'スーパー', '食費'],
  [9, 'A', 12_000, 10000, '靴', 'その他'],
  [12, 'B', 880, 5000, 'コンビニ', '食費'],
  [16, 'A', 2_400, 5000, '電車', '交通'],
  [20, 'B', 7_300, 5000, 'スーパー', '食費'],
  [24, 'A', 15_800, 5000, '温泉の宿', '旅行']
];

/** A day of a month, clamped to its last (a 31st in November is the 30th). */
const dayInMonth = (month: string, day: number): string => {
  const last = Number(addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1).slice(8));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

/** The money's rows as the record would hold them by `now` (Tokyo): oldest first, a row a slot. */
export function demoFinRows(now: number): EventRow[] {
  const today = localDateAt(now), month = today.slice(0, 7), prev = addDays(`${month}-01`, -1).slice(0, 7);
  const out: EventRow[] = [];
  // (never a row stamped after `now`: an entry of today's at 21:00 seen in a morning's demo put the record's newest row
  // in the future, and the island read its week from it: Sunday's harvest popped up over the HUD, the island e2e red
  // from e33d237de. A row that would be later is written a moment before now instead, 100 ms apart)
  let early = 0;
  const row = (d: string, who: PersonId, id: string, type: EventType, data: Record<string, unknown>, min = 0) => {
    const late = jstMs(d, 21, min), at = late <= now ? late : now - 60_000 + early++ * 100;
    out.push([new Date(at).toISOString(), who, id, type, JSON.stringify(data)]);
  };
  const start = `${prev}-01`;
  row(start, 'A', 'fdemo-cfg', 'fin_c', CFG);
  TEMPLATES.forEach((t, i) => row(start, t.payer, `fdemo-${t.id}`, 'fin_t', t, i + 1));
  let n = 0;
  for (const m of [prev, month]) {
    for (const [day, payer, amt, ps, desc, cat] of ENTRIES) {
      const d = dayInMonth(m, day);
      if (d > today) continue;
      const id = `edemo-${m}-${String(++n).padStart(2, '0')}`;
      row(d, payer, id, 'fin_e', { id, k: 'x', d, amt, payer, ps, desc, cat });
    }
  }
  // last month's recurring costs, recorded (its electricity with the month's bill); this month's not yet
  for (const [t, amt] of [[TEMPLATES[0], 98_000], [TEMPLATES[1], 6_120], [TEMPLATES[2], 1_490]] as const) {
    const id = finInstanceId(t.id, prev), d = dayInMonth(prev, t.day);
    row(d, t.payer, id, 'fin_e', { id, k: 'x', d, amt, payer: t.payer, ps: 5000, desc: t.desc, cat: t.cat });
  }
  // うめ squared last month on its last day (a settlement: her share 0)
  const sd = addDays(`${month}-01`, -1);
  row(sd, 'B', 'edemo-settle', 'fin_e', { id: 'edemo-settle', k: 's', d: sd, amt: 30_000, payer: 'B', ps: 0, desc: '', cat: '' }, 30);
  return out.sort((x, y) => x[0].localeCompare(y[0]));
}
