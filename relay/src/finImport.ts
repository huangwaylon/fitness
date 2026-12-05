// The money's parts the relay's tools share with the record (scripts/record.ts fin-import and verify-dump;
// src/finance.ts): dependency-free but the pure contract, as Node runs the tools by stripping types (no parameter
// properties anywhere they import).
import { isFinType, type FinType } from '../../app/src/lib/contract/finSlot.ts';
import { finImportOf, type FinEntry, type FinLogRow } from '../../app/src/lib/contract/finance.ts';

/** An import request's rows at most (record.ts sends FIN_IMPORT_CHUNK). */
export const FIN_IMPORT_MAX = 500;
/** The import's event ids' prefix (`fin-imp-<slot>`): no phone may send one (store.ts keep), so a slot whose event id
 *  starts with it was written last by the import. */
export const FIN_IMPORT_ID = 'fin-imp-';

/** An import's file read as the relay will read it (record.ts fin-import; contract/finance.ts finImportOf): the rows
 *  it refuses (their indexes), and each slot's first row to send (the relay keeps the first: a repeat is counted a
 *  duplicate here, never sent, so neither a dry run across chunks nor the file's balance counts it twice), with the
 *  counts per type and the entries kept. */
export function finImportPlan(rows: readonly unknown[]): { send: unknown[]; refused: number[]; repeats: number; types: Record<FinType, number>; entries: FinEntry[] } {
  const types: Record<FinType, number> = { fin_e: 0, fin_t: 0, fin_c: 0, fin_b: 0 };
  const send: unknown[] = [], refused: number[] = [], entries: FinEntry[] = [], slots = new Set<string>();
  let repeats = 0;
  for (const [i, r] of rows.entries()) {
    const got = finImportOf(r);
    if (!got) refused.push(i);
    else if (slots.has(got.slot)) repeats++;
    else {
      slots.add(got.slot);
      send.push(r);
      types[got.type]++;
      if (got.entry) entries.push(got.entry);
    }
  }
  return { send, refused, repeats, types, entries };
}

/** A fin_log row as the digest reads it (the nightly check's, finance.ts check; a dump's, finDumpCheck). */
export const finLogRowText = (r: FinLogRow): string => `${JSON.stringify(r)}\n`;

/**
 * A dump's money, checked offline (record.ts verify-dump): fin_log not empty while the dump holds money rows, no
 * longer than the live record's (`live`, its count now: the log only grows), and, once the log has rows, `finHead`
 * there and SHA-256 over the dump's fin_log rows up to `finHead.seq` (as the nightly check reads them) starting with
 * its `h`: the backed-up history is the one the record vouched for. The reasons it fails (counts only, never a row).
 */
export function finDumpCheck(d: { finHead?: unknown; rows: Record<string, unknown[] | undefined> }, live: number | undefined): { log: number; money: number; why: string[] } {
  const log = (d.rows.fin_log ?? []) as unknown[][], why: string[] = [];
  const money = (d.rows.events ?? []).filter((r) => Array.isArray(r) && isFinType(r[3])).length;
  if (money > 0 && log.length === 0) why.push(`fin_log empty beside ${money} money rows`);
  if (live !== undefined && log.length > live) why.push(`fin_log ${log.length} above the live record's ${live}`);
  if (log.length) {
    const h = d.finHead as { seq?: unknown; h?: unknown } | undefined;
    if (!h || typeof h.seq !== 'number' || typeof h.h !== 'string' || !/^[0-9a-f]{8,64}$/.test(h.h)) why.push('no finHead');
    else {
      const hash = new Sha256();
      let top = 0;
      for (const r of log) {
        if (!Array.isArray(r) || typeof r[0] !== 'number' || r[0] > h.seq) break;
        hash.update(finLogRowText([...r.slice(0, 7), r[7] ?? null] as FinLogRow));
        top = r[0];
      }
      if (top !== h.seq || !hash.hex().startsWith(h.h)) why.push(`fin_log's digest up to seq ${h.seq} is not finHead's`);
    }
  }
  return { log: log.length, money, why };
}

// ---------------------------------------------------------------- SHA-256 (the record's calls are synchronous)

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
const ror = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const utf8 = new TextEncoder();

/** SHA-256 fed a piece at a time (the nightly digest of fin_log: never the whole log as one string); `hex()` the digest
 *  of what it has had so far, and it goes on taking more. */
export class Sha256 {
  private readonly h = new Uint32Array(H0);
  private readonly w = new Uint32Array(64);
  private readonly buf = new Uint8Array(64);
  private n = 0;
  private len = 0;

  /** A string's UTF-8. */
  update(s: string): this {
    return this.bytes(utf8.encode(s));
  }

  private bytes(m: Uint8Array): this {
    let i = 0;
    this.len += m.length;
    if (this.n) {
      i = Math.min(64 - this.n, m.length);
      this.buf.set(m.subarray(0, i), this.n);
      this.n += i;
      if (this.n < 64) return this;
      this.block(this.buf, 0);
      this.n = 0;
    }
    for (; i + 64 <= m.length; i += 64) this.block(m, i);
    if (i < m.length) {
      this.buf.set(m.subarray(i), 0);
      this.n = m.length - i;
    }
    return this;
  }

  private block(m: Uint8Array, o: number): void {
    const { w, h } = this;
    for (let i = 0; i < 16; i++, o += 4) w[i] = (m[o] << 24) | (m[o + 1] << 16) | (m[o + 2] << 8) | m[o + 3];
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + w[i - 7] + (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  /** The digest so far, as hex (this one unchanged: a copy is padded). */
  hex(): string {
    const c = new Sha256();
    c.h.set(this.h);
    c.buf.set(this.buf);
    c.n = this.n;
    const bits = this.len * 8;
    const tail = new Uint8Array((this.n < 56 ? 56 : 120) - this.n + 8);
    tail[0] = 0x80;
    const dv = new DataView(tail.buffer);
    dv.setUint32(tail.length - 8, Math.floor(bits / 0x100000000));
    dv.setUint32(tail.length - 4, bits >>> 0);
    c.bytes(tail);
    return Array.from(c.h, (x) => x.toString(16).padStart(8, '0')).join('');
  }
}

/** SHA-256 of a string's UTF-8, as hex (WebCrypto's digest is async; the record answers synchronously). */
export const sha256Hex = (s: string): string => new Sha256().update(s).hex();
