// 予定調整カレンダー on the relay (docs/sharing.md, docs/backend.md; the contract app/src/lib/contract/calendar.ts): the
// record's `cal` and `cal_mark` side tables (never `events`), the members' `/api` actions (cal_list, cal_get, cal_save,
// cal_del, cal_mark), a calendar's data as its share's snapshot and a mark's reply (data), a mark batch applied
// (apply: the friends' `POST /share/mark` through share.ts ShareCore.mark, the app's keyed cal_mark), and the backup's
// rows. One row a (calendar, member): their marks packed, a char a day (CalRow). Free of the Workers runtime
// (test/calendar.test.ts).
import { ISO_AT, isWho, type Who } from '../../app/src/lib/contract/api.ts';
import {
  calCellsOf, calDataOf, calDraftOf, calShareDays, inCalRange, isCalId, isCalMemberId, withCells, CAL_LIVE_MAX,
  type CalCell, type CalData, type CalDef, type CalMarkReply, type CalMarks, type CalMember, type CalRow
} from '../../app/src/lib/contract/calendar.ts';
import { newShareId, shareExp, type SharePreset, type ShareRow } from '../../app/src/lib/contract/share.ts';
import { fail, type Rec, type Sql } from './sql.ts';

/** The tables (storeSchema.ts MIGRATIONS step 22): a calendar a row; a member's marks in it a row (CalRow JSON). */
export const CAL_TABLES = [
  'CREATE TABLE IF NOT EXISTS cal (id TEXT PRIMARY KEY, title TEXT NOT NULL, months TEXT NOT NULL, members TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, upd TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cal_mark (cal TEXT NOT NULL, member TEXT NOT NULL, marks TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (cal, member)) WITHOUT ROWID'
];

const CAL_ACTIONS = ['cal_list', 'cal_get', 'cal_save', 'cal_del', 'cal_mark'] as const;
export type CalAction = (typeof CAL_ACTIONS)[number];
export const isCalAction = (v: unknown): v is CalAction => (CAL_ACTIONS as readonly unknown[]).includes(v);

/** What a calendar asks of 共有 (share.ts ShareCore): its newest live link, a new one, the live ones' expiry moved on
 *  to a horizon, every one of them deleted (with their visits). */
interface CalShares {
  live(ref: string): ShareRow | null;
  liveAll(): Map<string, ShareRow>;
  add(me: Who, ref: string, days: SharePreset): ShareRow;
  extend(ref: string, exp: string): void;
  drop(ref: string): void;
}

export interface CalIO {
  sql: Sql;
  tx<R>(fn: () => R): R;
  now(): number;
  rand?: (b: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
  shares: CalShares;
  /** `cal` (info, a refusal warn): an edit's outcome, never a title or a name. */
  log?(e: 'cal', d: { op: 'make' | 'edit' | 'del'; ok: boolean; why?: string }): void;
}

type CalCols = { id: string; title: string; months: string; members: string; by: string; at: string; upd: string };
const COLS = 'id, title, months, members, by, at, upd';
const iso = (ms: number): string => new Date(ms).toISOString();
const STALE: CalMarkReply = { ok: false, error: 'stale' };
const GONE: CalMarkReply = { ok: false, error: 'gone', why: 'off' };

/** A stored row's months and members (stored by this file: the JSON is its own). */
const defOf = (r: CalCols): CalDef => ({ id: r.id, title: r.title, months: JSON.parse(r.months) as string[], members: JSON.parse(r.members) as CalMember[], by: r.by as Who, at: r.at, upd: r.upd });

export class CalCore {
  constructor(private io: CalIO) {}

  private rand(n: number): Uint8Array<ArrayBuffer> {
    const b = new Uint8Array(n);
    return this.io.rand ? this.io.rand(b) : crypto.getRandomValues(b);
  }
  /** A member id (8 hex) not in `taken`. */
  private memberId(taken: Set<string>): string {
    for (;;) {
      const id = Array.from(this.rand(4), (b) => b.toString(16).padStart(2, '0')).join('');
      if (!taken.has(id)) return (taken.add(id), id);
    }
  }

  private row(id: string): CalCols | undefined {
    return this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal WHERE id = ?`, id).toArray()[0];
  }
  private marksOf(id: string): CalMarks {
    const out: CalMarks = {};
    for (const r of this.io.sql.exec<{ member: string; marks: string }>('SELECT member, marks FROM cal_mark WHERE cal = ?', id).toArray()) out[r.member] = JSON.parse(r.marks) as CalRow;
    return out;
  }

  /** A calendar's data (its share's snapshot, a mark's reply): 1 + M rows by its primary key; null when there's none. */
  data(id: string): CalData | null {
    const r = isCalId(id) ? this.row(id) : undefined;
    return r ? this.dataOf(defOf(r)) : null;
  }
  /** A calendar's data from its row already read: its marks' M rows. */
  private dataOf(d: CalDef): CalData {
    return { id: d.id, title: d.title, months: d.months, members: d.members, marks: this.marksOf(d.id), upd: d.upd };
  }

  /** A mark batch (already of its shape: isCalMemberId, calCellsOf) on calendar `id` as member `m`: gone `off` when
   *  there's no such calendar (a link left dangling by a restore answers as a read does), `stale` when the member or a
   *  date isn't in it any more (nothing applied); else the member's row patched cell by cell
   *  (withCells: last writer wins a cell, nobody else's touched; deleted when emptied) in one transaction, and the
   *  calendar's data. */
  apply(id: string, m: string, cells: CalCell[]): CalMarkReply {
    return this.io.tx(() => {
      const r = this.row(id);
      if (!r) return GONE;
      const d = defOf(r);
      if (!d.members.some((x) => x.id === m) || !cells.every(([date]) => inCalRange(d.months, date))) return STALE;
      const held = this.io.sql.exec<{ marks: string }>('SELECT marks FROM cal_mark WHERE cal = ? AND member = ?', id, m).toArray()[0];
      const next = withCells(held ? (JSON.parse(held.marks) as CalRow) : {}, d.months, cells);
      if (!Object.keys(next).length) this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', id, m);
      else this.io.sql.exec('INSERT INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?) ON CONFLICT (cal, member) DO UPDATE SET marks = excluded.marks, at = excluded.at', id, m, JSON.stringify(next), iso(this.io.now()));
      return { ok: true, data: this.dataOf(d) };
    });
  }

  // ---------------------------------------------------------------- the members' actions

  /** A phone's `/api` calendar action (any of the three keys). */
  api(me: Who, action: CalAction, b: Rec): Rec & { ok: boolean } {
    switch (action) {
      case 'cal_list': return this.list();
      case 'cal_get': return this.get(b);
      case 'cal_save': return this.save(me, b);
      case 'cal_del': return this.del(b);
      case 'cal_mark': return this.mark(b);
    }
  }

  /** `cal_list {}`: every calendar, the newest `upd` first, with its marking members' count (`n`) and newest live link. */
  private list(): Rec & { ok: boolean } {
    const n = new Map(this.io.sql.exec<{ cal: string; n: number }>('SELECT cal, count(*) AS n FROM cal_mark GROUP BY cal').toArray().map((r) => [r.cal, Number(r.n)]));
    const live = this.io.shares.liveAll();
    const cals = this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal ORDER BY upd DESC, id`).toArray().map((r) => ({ ...defOf(r), n: n.get(r.id) ?? 0, share: live.get(r.id) ?? null }));
    return { ok: true, cals };
  }

  /** `cal_get {id}`: the calendar, its marks, its newest live link; `bad_request` `gone` when there's none. */
  private get(b: Rec): Rec & { ok: boolean } {
    if (!isCalId(b.id)) return fail('bad_request');
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    return { ok: true, cal: defOf(r), marks: this.marksOf(b.id), share: this.io.shares.live(b.id) };
  }

  /** `cal_save {id?, upd?, title, months, members}` (calDraftOf's rules). Without `id`: a new calendar and its link
   *  (calShareDays), `cap` past CAL_LIVE_MAX. With it: `upd` must be the stored one (else `stale`: nothing changed);
   *  kept ids renamed, new names given ids, a removed member's row deleted, the months no longer chosen cut from every
   *  row (a row emptied deleted), and when the months change, the live links that end before the new horizon moved
   *  on to it (a title or members edit leaves a link's chosen expiry as it is). */
  private save(me: Who, b: Rec): Rec & { ok: boolean } {
    const op = b.id === undefined ? 'make' : 'edit';
    const r = this.io.tx(() => (op === 'make' ? this.make(me, b) : this.edit(b)));
    this.io.log?.('cal', { op, ok: r.ok, ...(r.ok ? {} : { why: typeof r.detail === 'string' && ['cap', 'stale', 'gone'].includes(r.detail) ? r.detail : 'bad' }) });
    return r;
  }

  private make(me: Who, b: Rec): Rec & { ok: boolean } {
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    if (Number(this.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM cal').toArray()[0]?.n ?? 0) >= CAL_LIVE_MAX) return fail('bad_request', 'cap');
    const now = this.io.now(), at = iso(now);
    let id: string;
    do id = newShareId((x) => (x.set(this.rand(x.length)), x));
    while (this.row(id));
    const taken = new Set<string>();
    const members = d.members.map((x) => ({ id: this.memberId(taken), name: x.name }));
    this.io.sql.exec('INSERT INTO cal (id, title, months, members, by, at, upd) VALUES (?, ?, ?, ?, ?, ?, ?)', id, d.title, JSON.stringify(d.months), JSON.stringify(members), me, at, at);
    const share = this.io.shares.add(me, id, calShareDays(d.months, now));
    return { ok: true, cal: defOf(this.row(id)!), share };
  }

  private edit(b: Rec): Rec & { ok: boolean } {
    if (!isCalId(b.id) || typeof b.upd !== 'string') return fail('bad_request');
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    if (r.upd !== b.upd) return fail('bad_request', 'stale');
    const was = defOf(r), now = this.io.now();
    const known = new Set(was.members.map((x) => x.id)), taken = new Set(known), kept = new Set<string>();
    // (a kept id once; an id the calendar never had, or one given twice, is a new name's)
    const members = d.members.map((x) => (x.id && known.has(x.id) && !kept.has(x.id) ? (kept.add(x.id), { id: x.id, name: x.name }) : { id: this.memberId(taken), name: x.name }));
    for (const id of known) if (!kept.has(id)) this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', r.id, id);
    const monthsChanged = was.months.join() !== d.months.join();
    if (was.months.some((m) => !d.months.includes(m))) {
      for (const x of this.io.sql.exec<{ member: string; marks: string }>('SELECT member, marks FROM cal_mark WHERE cal = ?', r.id).toArray()) {
        const row = JSON.parse(x.marks) as CalRow;
        const next = Object.fromEntries(Object.entries(row).filter(([m]) => d.months.includes(m)));
        if (Object.keys(next).length === Object.keys(row).length) continue;
        if (Object.keys(next).length) this.io.sql.exec('UPDATE cal_mark SET marks = ?, at = ? WHERE cal = ? AND member = ?', JSON.stringify(next), iso(now), r.id, x.member);
        else this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', r.id, x.member);
      }
    }
    // (`upd` always moves on: a save in the same millisecond as the last is still another version)
    const upd = iso(Math.max(now, Date.parse(r.upd) + 1));
    this.io.sql.exec('UPDATE cal SET title = ?, months = ?, members = ?, upd = ? WHERE id = ?', d.title, JSON.stringify(d.months), JSON.stringify(members), upd, r.id);
    if (monthsChanged) this.io.shares.extend(r.id, shareExp(now, calShareDays(d.months, now)));
    return { ok: true, cal: defOf(this.row(r.id)!), share: this.io.shares.live(r.id) };
  }

  /** `cal_del {id}`: the calendar, its marks and its links (their visits too: the link then answers gone `off`). One
   *  already gone is ok. */
  private del(b: Rec): Rec & { ok: boolean } {
    if (!isCalId(b.id)) return fail('bad_request');
    const id = b.id;
    this.io.tx(() => {
      this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ?', id);
      this.io.sql.exec('DELETE FROM cal WHERE id = ?', id);
      this.io.shares.drop(id);
    });
    this.io.log?.('cal', { op: 'del', ok: true });
    return { ok: true };
  }

  /** `cal_mark {id, m, c}`: the friends' write's core (apply) on a member's key, none of the friends' budgets. Its
   *  refusals are `/api` Fails with the CalMarkReply error as the detail: `bad` (malformed), `gone` (no such
   *  calendar), `stale` (the member or a date not in it); else the CalMarkReply ok body. */
  private mark(b: Rec): Rec & { ok: boolean } {
    const cells = calCellsOf(b.c);
    if (!isCalId(b.id) || !isCalMemberId(b.m) || !cells) return fail('bad_request', 'bad');
    const r = this.apply(b.id, b.m, cells);
    return r.ok ? r : fail('bad_request', r.error);
  }

  // ---------------------------------------------------------------- the backup

  /** The backup's rows: `cal` `[id, title, monthsJSON, membersJSON, by, at, upd]`, `cal_mark` `[cal, member,
   *  marksJSON, at]`. */
  dumpRows(): { cal: unknown[][]; cal_mark: unknown[][] } {
    const cal = this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal ORDER BY at, id`).toArray().map((r) => [r.id, r.title, r.months, r.members, r.by, r.at, r.upd]);
    const cal_mark = this.io.sql.exec<{ cal: string; member: string; marks: string; at: string }>('SELECT cal, member, marks, at FROM cal_mark ORDER BY cal, member').toArray().map((r) => [r.cal, r.member, r.marks, r.at]);
    return { cal, cal_mark };
  }

  /** A dump's rows into the record (inside the load's transaction): a calendar once by its id (the draft rules, its
   *  members' ids), a member's marks once (its calendar held and naming it; calDataOf against the calendar). One held
   *  is kept as it is; the rest counted `skipped`. */
  load(rows: { cal?: unknown[]; cal_mark?: unknown[] }): { cal: number; cal_mark: number; skipped: number } {
    const out = { cal: 0, cal_mark: 0, skipped: 0 };
    const isAt = (v: unknown): v is string => typeof v === 'string' && ISO_AT.test(v);
    const json = (v: unknown): unknown => {
      try {
        return typeof v === 'string' ? JSON.parse(v) : undefined;
      } catch {
        return undefined;
      }
    };
    for (const r of rows.cal ?? []) {
      const [id, title, months, members, by, at, upd] = Array.isArray(r) ? (r as unknown[]) : [];
      const ms = json(months), mb = json(members);
      const d = calDraftOf({ title, months: ms, members: mb });
      const ids = Array.isArray(mb) ? mb.map((x) => (x as { id?: unknown })?.id) : [];
      if (!isCalId(id) || 'problem' in d || typeof title !== 'string' || d.title !== title || !isWho(by) || !isAt(at) || !isAt(upd) || !ids.every(isCalMemberId) || new Set(ids).size !== ids.length) {
        out.skipped++;
        continue;
      }
      const mem = d.members.map((x, i) => ({ id: ids[i] as string, name: x.name }));
      const w = this.io.sql.exec('INSERT OR IGNORE INTO cal (id, title, months, members, by, at, upd) VALUES (?, ?, ?, ?, ?, ?, ?)', id, d.title, JSON.stringify(d.months), JSON.stringify(mem), by, at, upd) as { rowsWritten?: number };
      if (w.rowsWritten !== 0) out.cal++;
    }
    for (const r of rows.cal_mark ?? []) {
      const [cal, member, marks, at] = Array.isArray(r) ? (r as unknown[]) : [];
      const c = isCalId(cal) ? this.row(cal) : undefined;
      const def = c && defOf(c);
      const row = json(marks);
      const data = def && isCalMemberId(member) && def.members.some((x) => x.id === member) && row && typeof row === 'object'
        ? calDataOf({ id: def.id, title: def.title, months: def.months, members: def.members, marks: { [member]: row }, upd: def.upd })
        : null;
      const kept = data?.marks[member as string];
      if (!data || !kept || !Object.keys(kept).length || !isAt(at)) {
        out.skipped++;
        continue;
      }
      const w = this.io.sql.exec('INSERT OR IGNORE INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?)', cal as string, member as string, JSON.stringify(kept), at) as { rowsWritten?: number };
      if (w.rowsWritten !== 0) out.cal_mark++;
    }
    return out;
  }
}
