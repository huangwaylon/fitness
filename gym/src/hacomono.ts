// Client for the ELEMENT gym's hacomono reservation API (the JSON the booking page itself uses).
import { BOOK_URL, GYMS, type AwayGym, type LessonKind } from '../../app/src/lib/gym/contract.ts';
import { at, clockAt, localDateAt, type Day } from './time.ts';
import type { Window } from './store.ts';

export const BASE_URL = 'https://element-gym.hacomono.jp';
const STUDIO_ROOM_ID = 44; // ELEMENT 戸越銀座店 (studio 56)'s room: the booking page (the contract's BOOK_URL) is the Referer
export const SCHEDULE_PATH = '/api/reservation/reservations/choice/reserve-schedule';
/** A 🔎 check must answer within the minute a reply token lasts. */
const TIMEOUT_MS = 15_000;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

export interface Program {
  key: 'training' | 'pilates';
  id: number;
  label: string;
  minutes: number;
}

export const PROGRAMS: readonly Program[] = [
  { key: 'training', id: 1, label: '💪 パーソナルトレーニング', minutes: 30 }, // パーソナルトレーニング(30分)【会員様専用】
  { key: 'pilates', id: 46, label: '🧘 マシンピラティス', minutes: 30 }, // マシンピラティス (30分)【会員様専用：パーソナル】
];

/** A slot at the home gym (戸越銀座店's 自由枠: a program open at a time). */
interface HomeSlot {
  program: Program;
  start: number;
  gym?: undefined;
}

/** A lesson at an away gym (千種店's booth: a fixed schedule), open: its kind, its own end. */
export interface LessonSlot {
  gym: AwayGym;
  kind: LessonKind;
  start: number;
  end: number;
}

export type Slot = HomeSlot | LessonSlot;

/** When the slot finishes. */
export const slotEnd = (s: Slot): number => (s.gym ? s.end : s.start + s.program.minutes * 60_000);

/** True if the slot starts and finishes inside the window (null = any time of day). */
export function matches(slot: Slot, window: Window): boolean {
  if (window === null) return true;
  const [start, end] = window;
  return clockAt(slot.start) >= start && slotEnd(slot) <= at(localDateAt(slot.start), end);
}

export class HacomonoError extends Error {
  override name = 'HacomonoError';
}

export class RateLimited extends HacomonoError {
  override name = 'RateLimited';
  /** Seconds, from a numeric Retry-After header. */
  retryAfter: number | null;

  constructor(retryAfter: number | null) {
    super(`rate limited (retry after ${retryAfter}s)`);
    this.retryAfter = retryAfter;
  }
}

/** At least one program couldn't be fetched. `found` holds the matching slots the others returned. */
export class CheckFailed extends Error {
  override name = 'CheckFailed';
  errors: Error[];
  found: Slot[];
  allFailed: boolean;

  constructor(errors: Error[], found: Slot[], allFailed: boolean) {
    super(errors.map((e) => `${e.name}: ${e.message}`).join('; '));
    this.errors = errors;
    this.found = found;
    this.allFailed = allFailed;
  }
}

interface ScheduleResponse {
  errors?: unknown;
  data: { reserve_schedule: { dates: { times: { start_at: string; is_reservable?: boolean }[] }[] } };
}

/** Reservable "no trainer preference" (トレーナーを指名しない) slots from `from` to `to`. An empty schedule (no dates at
 *  all) is an error: the API returns every requested date, even ones with nothing published yet. */
export async function fetchOpenSlots(program: Program, from: Day, to: Day): Promise<Slot[]> {
  const query = {
    page: 1,
    is_all: false,
    is_flat: false,
    is_fast: false,
    instructor_ids: [null],
    date_from: from,
    date_to: to,
  };
  const params = new URLSearchParams({
    studio_room_id: String(STUDIO_ROOM_ID),
    program_id: String(program.id),
    query: JSON.stringify(query),
  });
  const resp = await fetch(`${BASE_URL}${SCHEDULE_PATH}?${params}`, {
    headers: { 'User-Agent': USER_AGENT, Referer: BOOK_URL, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (resp.status === 429) {
    const retryAfter = resp.headers.get('Retry-After');
    throw new RateLimited(retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null);
  }
  if (resp.status !== 200) throw new HacomonoError(`HTTP ${resp.status}`);
  const data = (await resp.json()) as ScheduleResponse;
  // An empty list or object means no errors.
  if (data.errors && (typeof data.errors !== 'object' || Object.keys(data.errors).length)) {
    throw new HacomonoError(`API errors: ${JSON.stringify(data.errors)}`);
  }
  const dates = data.data.reserve_schedule.dates;
  if (!dates.length) throw new HacomonoError('empty schedule');
  return dates.flatMap((day) =>
    day.times.filter((entry) => entry.is_reservable).map((entry) => ({ program, start: Date.parse(entry.start_at) })),
  );
}

// ---- an away gym's lessons (千種店: fixed lessons per booth, not 自由枠) ----

export const LESSONS_PATH = '/api/master/studio-lessons/schedule';
/** One lessons call answers this many days from its `date_from`, whatever its `date_to` (12-14's probes: 12/19–01/02
 *  answered 12/19–25, 12/26– answered 12/26–27, the last published): an away check asks per this many days. */
export const LESSON_DAYS = 7;
/** Each away gym's studio and booth (room), and its programs' kinds (the user, 12-14: Aブース is weight or machine
 *  pilates by trainer; 114 is either). A program not here: その他 (どちらでも only), logged once. 151 (the new-member
 *  trial) is never one. */
const AWAY_SITES: Readonly<Record<AwayGym, { studio: number; room: number; kinds: Readonly<Record<number, LessonKind>>; never: readonly number[] }>> = {
  chikusa: { studio: 69, room: 69, kinds: { 152: 'weight', 71: 'pilates', 72: 'pilates', 114: 'both' }, never: [151] }
};

interface LessonItem {
  studio_room_id?: unknown; studio_room_space_id?: unknown; program_id?: unknown; start_at?: unknown; end_at?: unknown;
  is_reservable?: unknown; reservation_count?: unknown; is_experience?: unknown;
}
interface LessonsResponse {
  errors?: unknown;
  data?: { studio_lessons?: { studio_room_spaces?: { id?: unknown; space_num?: unknown }[]; items?: LessonItem[] } };
}

/** The open lessons in a lessons answer, in the away gym's booth only: reservable, a place left (reservation_count
 *  under its space's space_num), not a trial (is_experience, or a `never` program). `unknown` gets each program id not
 *  in the site's kinds. Throws HacomonoError on errors, a missing list, no capacity known, or no lesson at all in the
 *  booth unless the range is wholly `ahead` (nothing published there yet). */
export function openLessons(gym: AwayGym, body: unknown, unknown: Set<number> = new Set(), ahead = false): LessonSlot[] {
  const site = AWAY_SITES[gym];
  const data = body as LessonsResponse;
  if (data?.errors && (typeof data.errors !== 'object' || Object.keys(data.errors).length)) {
    throw new HacomonoError(`API errors: ${JSON.stringify(data.errors).slice(0, 200)}`);
  }
  const lessons = data?.data?.studio_lessons;
  if (!lessons || !Array.isArray(lessons.items)) throw new HacomonoError('no lessons in the answer');
  const spaces = new Map((lessons.studio_room_spaces ?? []).map((x) => [x.id, x.space_num]));
  const inRoom = lessons.items.filter((i) => i.studio_room_id === site.room);
  // (a range wholly ahead may have nothing published yet: none open, not a failure; from today the booth always has some)
  if (!inRoom.length) {
    if (ahead) return [];
    throw new HacomonoError('empty schedule');
  }
  // (no lesson's capacity known: the answer changed shape; never read as "all full")
  if (!inRoom.some((i) => typeof spaces.get(i.studio_room_space_id) === 'number')) throw new HacomonoError('no capacity in the answer');
  const out: LessonSlot[] = [];
  for (const i of inRoom) {
    const start = typeof i.start_at === 'string' ? Date.parse(i.start_at) : NaN;
    const end = typeof i.end_at === 'string' ? Date.parse(i.end_at) : NaN;
    const cap = spaces.get(i.studio_room_space_id);
    const program = typeof i.program_id === 'number' ? i.program_id : NaN;
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
    if (i.is_reservable !== true || i.is_experience === true || site.never.includes(program)) continue;
    if (typeof cap !== 'number' || typeof i.reservation_count !== 'number' || i.reservation_count >= cap) continue;
    const kind = site.kinds[program];
    if (!kind) unknown.add(program);
    out.push({ gym, kind: kind ?? 'other', start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** An away gym's open lessons from `from` to `to` (one request: at most LESSON_DAYS days, the caller's to split), its
 *  booking page the Referer. */
export async function fetchOpenLessons(gym: AwayGym, from: Day, to: Day, unknown?: Set<number>): Promise<LessonSlot[]> {
  const site = AWAY_SITES[gym];
  const query = { studio_id: site.studio, studio_room_id: site.room, date_from: from, date_to: to, page: 1 };
  const resp = await fetch(`${BASE_URL}${LESSONS_PATH}?${new URLSearchParams({ query: JSON.stringify(query) })}`, {
    headers: { 'User-Agent': USER_AGENT, Referer: GYMS[gym].book, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (resp.status === 429) {
    const retryAfter = resp.headers.get('Retry-After');
    throw new RateLimited(retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null);
  }
  if (resp.status !== 200) throw new HacomonoError(`HTTP ${resp.status}`);
  return openLessons(gym, await resp.json(), unknown, from > localDateAt(Date.now())).filter((x) => localDateAt(x.start) >= from && localDateAt(x.start) <= to);
}
