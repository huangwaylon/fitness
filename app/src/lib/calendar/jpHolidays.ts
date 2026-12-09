// Japan's public holidays (祝日法), worked out for any year 2020–2099 (docs/calendar.md "The board"): the fixed days,
// the Happy Monday ones, the equinoxes by formula (valid 1980–2099), 国民の休日 (a plain day between two holidays) and
// 振替休日 (a Sunday holiday's next plain day); the 2020 and 2021 Olympic moves. A port of ume-calendar's holidays.js,
// with each name in both languages. Pure.
import type { Pair } from '#lib/i18n/pair.ts';
import { addDays, isoWeekday, nthWeekday } from '#lib/time/dates.ts';

const NAMES = {
  newYear: { ja: '元日', en: "New Year's Day" },
  comingOfAge: { ja: '成人の日', en: 'Coming of Age Day' },
  foundation: { ja: '建国記念の日', en: 'National Foundation Day' },
  emperor: { ja: '天皇誕生日', en: "Emperor's Birthday" },
  spring: { ja: '春分の日', en: 'Vernal Equinox Day' },
  showa: { ja: '昭和の日', en: 'Showa Day' },
  constitution: { ja: '憲法記念日', en: 'Constitution Day' },
  greenery: { ja: 'みどりの日', en: 'Greenery Day' },
  children: { ja: 'こどもの日', en: "Children's Day" },
  marine: { ja: '海の日', en: 'Marine Day' },
  mountain: { ja: '山の日', en: 'Mountain Day' },
  aged: { ja: '敬老の日', en: 'Respect for the Aged Day' },
  autumn: { ja: '秋分の日', en: 'Autumnal Equinox Day' },
  sports: { ja: 'スポーツの日', en: 'Sports Day' },
  culture: { ja: '文化の日', en: 'Culture Day' },
  labor: { ja: '勤労感謝の日', en: 'Labor Thanksgiving Day' },
  between: { ja: '国民の休日', en: "Citizens' Holiday" },
  substitute: { ja: '振替休日', en: 'Substitute Holiday' }
} as const satisfies Record<string, Pair>;
type Name = keyof typeof NAMES;

/** The Olympics' moves (海の日, スポーツの日, 山の日). */
const OLYMPICS: Record<number, { marine: string; sports: string; mountain: string }> = {
  2020: { marine: '07-23', sports: '07-24', mountain: '08-10' },
  2021: { marine: '07-22', sports: '07-23', mountain: '08-08' }
};

const pad = (n: number) => String(n).padStart(2, '0');
/** A month's nth Monday as `MM-DD` (month 1–12). */
const monday = (y: number, m: number, n: number) => nthWeekday(y, m, 1, n).slice(5);

function forYear(y: number): Map<string, Name> {
  const out = new Map<string, Name>();
  const add = (md: string, n: Name) => out.set(`${y}-${md}`, n);
  const eq = 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4);
  const o = OLYMPICS[y];
  add('01-01', 'newYear');
  add(monday(y, 1, 2), 'comingOfAge');
  add('02-11', 'foundation');
  add('02-23', 'emperor');
  add(`03-${pad(Math.floor(20.8431 + eq))}`, 'spring');
  add('04-29', 'showa');
  add('05-03', 'constitution');
  add('05-04', 'greenery');
  add('05-05', 'children');
  add(o?.marine ?? monday(y, 7, 3), 'marine');
  add(o?.mountain ?? '08-11', 'mountain');
  add(monday(y, 9, 3), 'aged');
  add(`09-${pad(Math.floor(23.2488 + eq))}`, 'autumn');
  add(o?.sports ?? monday(y, 10, 2), 'sports');
  add('11-03', 'culture');
  add('11-23', 'labor');
  const named = [...out.keys()];
  // 国民の休日: a plain day between two holidays
  for (const d of named) {
    const mid = addDays(d, 1);
    if (!out.has(mid) && named.includes(addDays(d, 2))) out.set(mid, 'between');
  }
  // 振替休日: a holiday on a Sunday moves to the next day that isn't one
  for (const d of named) {
    if (isoWeekday(d) !== 7) continue;
    let n = addDays(d, 1);
    while (out.has(n)) n = addDays(n, 1);
    out.set(n, 'substitute');
  }
  return out;
}

const years = new Map<number, Map<string, Name>>();
/** A date's holiday (`YYYY-MM-DD`), its name in both languages, or null. */
export function jpHoliday(date: string): Pair | null {
  const y = Number(date.slice(0, 4));
  let list = years.get(y);
  if (!list) years.set(y, (list = forYear(y)));
  const n = list.get(date);
  return n ? NAMES[n] : null;
}
