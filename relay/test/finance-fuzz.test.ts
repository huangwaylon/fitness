// The shared money (docs/finance.md "The record", "The nightly check") under seeded traffic: both members' devices
// editing, deleting and restoring entries, bank lines linked and unlinked, desk groups (one failing: all or none), lost
// acks resent, the clock stepping back, the guest trying everything. The invariants are listed at their asserts.
import { describe, expect, it } from 'vitest';
import { finNet, type FinEntry } from '../../app/src/lib/contract/finance.ts';
import { linkAgrees } from '../../app/src/lib/contract/finBank.ts';
import { memSql } from './sqlite.ts';
import { keyOf, storeOf } from './fixtures.ts';

type P = 'A' | 'B';
type Op = { id: string; type: string; data: Record<string, unknown>; group?: string; base?: Record<string, unknown> };
const T0 = Date.parse('2026-11-28T03:00:00.000Z');
const CATS = ['Dining', 'Rent', 'Travel'];

function rand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(seed: number, steps: number) {
  const r = rand(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const box = { now: T0 };
  const db = memSql();
  const store = storeOf(db, () => box.now);
  const q = <T,>(s: string, ...b: (string | number)[]) => db.db.prepare(s).all(...b) as T[];
  const count = (s: string) => q<{ n: number }>(s)[0].n;
  let n = 0;
  const id = () => `m${seed}-${++n}`;
  const send = (who: P | 'G', body: Record<string, unknown>) => store.handle({ key: keyOf[who], ...body }, 100) as Record<string, any>;
  // the record's entries as the model expects them (the last kept op of each), and each entry id's kind (fixed)
  const model = new Map<string, FinEntry>();
  // each entry's versions kept, oldest first (a stale copy's base: LM-04)
  const versions = new Map<string, FinEntry[]>();
  const kinds = new Map<string, 'x' | 's'>();
  const acked: { who: P; op: Op }[] = [];
  expect(send('A', { action: 'event', id: id(), type: 'fin_c', data: { id: 'cfg', cats: CATS, split: { A: 5000, B: 5000 }, notes: [] } }).ok).toBe(true);

  const entryOp = (): Op => {
    const eid = `e${1 + Math.floor(r() * 8)}`;
    const k = kinds.get(eid) ?? (r() < 0.2 ? 's' : 'x');
    const held = model.get(eid), x = r();
    let data: Record<string, unknown>;
    if (held && x < 0.2) data = { ...held, del: box.now };                       // a delete (soft: `del`)
    else if (held && held.del !== undefined && x < 0.35) {                        // a restore
      const { del: _d, ...rest } = held;
      data = rest;
    } else {
      const amt = (1 + Math.floor(r() * 50_000)) * (k === 'x' && r() < 0.2 ? -1 : 1);
      data = { id: eid, k, d: '2026-11-28', amt, payer: pick(['A', 'B']), ps: k === 's' ? 0 : Math.floor(r() * 10_001), desc: 'made up', cat: pick([...CATS, '']) };
    }
    // an edit's base: the entry as kept now (a fresh copy), or an older version (a stale copy: refused), or none
    const vs = versions.get(eid) ?? [], y = r();
    const older = vs.slice(0, -1).filter((v) => JSON.stringify(v) !== JSON.stringify(held));
    const base = held && y < 0.4 ? held : held && older.length && y < 0.55 ? pick(older) : undefined;
    return { id: id(), type: 'fin_e', data, ...(base ? { base: base as unknown as Record<string, unknown> } : {}) };
  };
  const lineOp = (who: P): Op => {
    const yen = (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 5) * 1000);
    const lid = `${who}:sony:2026-11-28:${yen}:0`;
    const base = { id: lid, acct: 'sony', d: '2026-11-28', yen, bal: 99_000, memo: 'OK STORE' };
    const x = r();
    // (link a live entry whose sign and payer agree, when one does; else personal, not spending, or gone)
    const ok = [...model.values()].filter((e) => e.del === undefined && linkAgrees(who, yen, e));
    if (x < 0.5 && ok.length) return { id: id(), type: 'fin_b', data: { ...base, x: pick(ok).id } };
    if (x < 0.6 && model.size) return { id: id(), type: 'fin_b', data: { ...base, x: pick([...model.keys()]) } };   // maybe refused
    if (x < 0.85) return { id: id(), type: 'fin_b', data: { ...base, v: pick(['p', 'n']) } };
    return { id: id(), type: 'fin_b', data: { ...base, gone: box.now } };
  };

  const kept = (who: P, op: Op, res: Record<string, unknown>) => {
    if (!res.ok || res.duplicate) return;
    acked.push({ who, op });
    if (op.type === 'fin_e') {
      model.set(String(op.data.id), op.data as unknown as FinEntry);
      versions.set(String(op.data.id), [...(versions.get(String(op.data.id)) ?? []), op.data as unknown as FinEntry]);
      kinds.set(String(op.data.id), op.data.k as 'x' | 's');
    }
  };

  for (let step = 0; step < steps; step++) {
    const at = `seed ${seed} step ${step}`;
    box.now += r() < 0.08 ? -Math.floor(r() * 60_000) : 1000 + Math.floor(r() * 30_000);
    const who: P = pick(['A', 'B']);
    const logN0 = count('SELECT count(*) AS n FROM fin_log'), slots0 = count("SELECT count(*) AS n FROM events WHERE type LIKE 'fin_%'");
    const x = r();
    if (x < 0.1) {
      // the guest, any money op: refused, nothing of it kept or logged
      const op = pick([entryOp(), lineOp('A')]);
      expect(send('G', { action: 'event', ...op }).error, at).toBe('forbidden');
      expect(count('SELECT count(*) AS n FROM fin_log'), at).toBe(logN0);
    } else if (x < 0.2 && acked.length) {
      // a lost ack: sent again by id, nothing changes
      const a = pick(acked);
      expect(send(a.who, { action: 'event', ...a.op }), at).toMatchObject({ ok: true, duplicate: true });
      expect(count('SELECT count(*) AS n FROM fin_log'), at).toBe(logN0);
    } else if (x < 0.35) {
      // a desk group: an entry and a line linking it, all or none; sometimes with a category Settings lacks (refused)
      const g = id(), e = entryOp();
      const bad = r() < 0.4;
      const ops: Op[] = [{ ...e, id: g, group: g, data: { ...e.data, ...(bad ? { cat: 'Nope' } : {}) } }, { ...lineOp(who), group: g }];
      const res = send(who, { action: 'events', events: ops }).results as Record<string, unknown>[];
      expect(res.every((y) => y.ok) || res.every((y) => !y.ok), at).toBe(true);
      if (!res[0].ok) {
        expect(count('SELECT count(*) AS n FROM fin_log'), `${at} group refused, nothing logged`).toBe(logN0);
        expect(count("SELECT count(*) AS n FROM events WHERE type LIKE 'fin_%'"), at).toBe(slots0);
      }
      ops.forEach((o, i) => kept(who, o, res[i]));
    } else {
      const op = r() < 0.6 ? entryOp() : lineOp(who);
      const held = op.type === 'fin_e' ? model.get(String(op.data.id)) : undefined;
      const res = send(who, { action: 'event', ...op });
      // a stale base (not the entry as kept): refused `stale`, whatever else; a fresh one never refused for it
      if (op.base && held && JSON.stringify(op.base) !== JSON.stringify(held)) expect(res, `${at} stale`).toMatchObject({ ok: false, detail: 'stale' });
      else expect(res.detail, `${at} not stale`).not.toBe('stale');
      kept(who, op, res);
      // a refusal writes nothing
      if (!res.ok) expect(count('SELECT count(*) AS n FROM fin_log'), at).toBe(logN0);
    }
    // nothing removed: the slots and the log only grow
    expect(count("SELECT count(*) AS n FROM events WHERE type LIKE 'fin_%'"), at).toBeGreaterThanOrEqual(slots0);
    expect(count('SELECT count(*) AS n FROM fin_log'), at).toBeGreaterThanOrEqual(logN0);
    // the nightly check finds no drift: every slot its last log row's after, the links sound; the slots' net the log's
    // and the model's (each entry's last kept op)
    const c = store.fin.check();
    expect([c.drift, c.slots, c.links.multi, c.links.disagree], at).toEqual([false, 0, 0, 0]);
    expect([c.net, c.logNet], at).toEqual([finNet(model.values()), finNet(model.values())]);
    if (r() < 0.15) {
      // the guest's snapshot holds no money row; each member's money snapshot only their own lines
      const gs = send('G', { action: 'snapshot' });
      expect(gs.rows.events.filter((e: string[]) => e[3].startsWith('fin_')), at).toEqual([]);
      for (const m of ['A', 'B'] as const) {
        const fs = send(m, { action: 'snapshot', kinds: 'fin' });
        expect(fs.rows.events.filter((e: string[]) => e[3] === 'fin_b' && !String(JSON.parse(e[4]).id).startsWith(`${m}:`)), at).toEqual([]);
      }
    }
  }
  return { store, db, acked: acked.length, logN: count('SELECT count(*) AS n FROM fin_log') };
}

describe('the money under both members’ devices, the desk and the guest (seeded)', () => {
  for (const seed of [21, 22, 23, 24, 25, 26])
    it(`seed ${seed}: 250 steps keep every money rule; an injected drift is found`, () => {
      const { store, db, acked, logN } = run(seed, 250);
      expect(acked).toBeGreaterThan(40);
      expect(logN).toBeGreaterThan(30);
      // a slot changed behind the log's back: the nightly check names it
      const row = db.db.prepare("SELECT slot, data FROM events WHERE type = 'fin_e' LIMIT 1").get() as { slot: string; data: string };
      const d = JSON.parse(row.data) as { amt: number };
      db.db.prepare('UPDATE events SET data = ? WHERE slot = ?').run(JSON.stringify({ ...d, amt: d.amt + 1 }), row.slot);
      const c = store.fin.check();
      expect([c.drift, c.ids]).toEqual([true, [row.slot]]);
      // the log's past rewritten (after a check took its head): the digest drifts too
      db.db.prepare('UPDATE events SET data = ? WHERE slot = ?').run(row.data, row.slot);
      expect(store.fin.check().drift).toBe(false);
      db.db.prepare('UPDATE fin_log SET after = ? WHERE seq = 1').run('{"id":"cfg","cats":[],"split":{"A":5000,"B":5000},"notes":[]}');
      const c2 = store.fin.check();
      expect([c2.drift, c2.digest]).toEqual([true, false]);
    });
});
