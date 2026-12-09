// The board's reads and writes in the app (lib/calendar/sync.svelte.ts CalIO, over the member's `cal_get` and
// `cal_mark`; the friends' viewer has its own over the link), and where the app keeps a calendar's last name pick
// (`island.calMe.<id>`, CalStore).
import type { CalIO, CalIOResult, CalSaved, CalStore } from '#lib/calendar/sync.svelte.ts';
import { calDataOf } from '#lib/contract/calendar.ts';
import type { ApiResult } from '#lib/sync/transport.ts';
import { LIVE, localKV, readJson, remove, writeJson } from '#lib/sync/storage.ts';
import { getCal, markCal } from './api.ts';

/** A refusal as the board takes it: `cal_mark`'s (bad_request with the reply's error, busy), offline; else busy (tried
 *  again later). */
function refused(r: Extract<ApiResult<object>, { ok: false }>): CalIOResult {
  if (r.error === 'offline') return { ok: false, error: 'offline' };
  if (r.error === 'bad_request' && (r.detail === 'stale' || r.detail === 'gone' || r.detail === 'bad')) return { ok: false, error: r.detail };
  return { ok: false, error: 'busy' };
}

/** `ongone`: the calendar deleted meanwhile (the board's sync stops; the sheet goes back to its list). */
export function appIO(id: string, ongone: () => void = () => {}): CalIO {
  const seen = (r: CalIOResult): CalIOResult => (!r.ok && r.error === 'gone' && ongone(), r);
  return {
    async read() {
      const r = await getCal(id);
      if (!r.ok) return seen(refused(r));
      const data = calDataOf({ ...r.cal, marks: r.marks });
      return data ? { ok: true, data } : { ok: false, error: 'bad' };
    },
    async write(m, cells, keepalive) {
      const r = await markCal(id, m, cells, keepalive);
      if (!r.ok) return seen(refused(r));
      const data = calDataOf(r.data);
      return data ? { ok: true, data } : { ok: false, error: 'bad' };
    }
  };
}

/** A calendar's last pick on this phone and its marks not sent (`clear`: the calendar gone, they go too). */
export const calStore = (id: string): CalStore & { clear(): void } => ({
  load: () => readJson<CalSaved>(localKV(), `${LIVE.calMe}.${id}`),
  save: (s) => void writeJson(localKV(), `${LIVE.calMe}.${id}`, s),
  clear: () => remove(localKV(), `${LIVE.calMe}.${id}`)
});
