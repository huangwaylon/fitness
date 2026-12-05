// A bank statement's lines and their identity (docs/finance.md "The record", "The desk's import"): THE one place for
// the accounts, the key namespace and every rule that reads a statement row (the desk's import, desk/importStage.ts, and the rebuild,
// relay/scripts/fin-rebuild.ts). Never on a phone. Pure.
//
// - A line's key: `<P>:` + UUID v5 (NS_V2) of `acct|d|yen|n`: the account, the date, the signed yen (out < 0) and n,
//   the line's order among the file's lines of the same date and yen (0-based). Never the 摘要: the bank rewrites it
//   (a card network's romanized name, then the shop's). Once stored, a key is the line's for good.
// - The chain: each balance is the one before plus the line's yen; a break means a line missing or changed.
// - The Visa debit's 摘要 (`Visaデビット NN NNNNNN shop`): the memo is the shop, the approval number derived.
import type { PersonId } from '../types.ts';

/** The accounts a member's statement can come from: the format the desk reads and its currency. */
const ACCOUNTS = Object.freeze({ sony: { fmt: 'sony', cur: 'JPY' } } as const);
export type AcctId = keyof typeof ACCOUNTS;
export const isAcct = (v: unknown): v is AcctId => typeof v === 'string' && Object.hasOwn(ACCOUNTS, v);

/** The namespace of v2 line keys (any fixed UUID: the same one makes the same keys). */
export const NS_V2 = 'b5c1e0d2-7a43-4f19-9e6b-2d8a1c3f5e70';

/** SHA-1 of bytes (the UUID v5's hash; synchronous, so staging stays pure). */
function sha1(msg: Uint8Array): Uint8Array {
  const len = msg.length, words = new Uint32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= msg[i] << (24 - (i % 4) * 8);
  words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
  words[words.length - 1] = len * 8;
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let o = 0; o < words.length; o += 16) {
    for (let t = 0; t < 80; t++) w[t] = t < 16 ? words[o + t] : ((x) => (x << 1) | (x >>> 31))(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16]);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  [h0, h1, h2, h3, h4].forEach((h, i) => out.set([h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255], i * 4));
  return out;
}

/** A UUID v5 (RFC 4122: SHA-1 of the namespace's bytes and the name's UTF-8), as Python's uuid.uuid5 makes it. */
export function uuid5(name: string, ns: string): string {
  const nsBytes = Uint8Array.from(ns.replace(/-/g, '').match(/../g)!.map((x) => parseInt(x, 16)));
  const nameBytes = new TextEncoder().encode(name);
  const msg = new Uint8Array(16 + nameBytes.length);
  msg.set(nsBytes);
  msg.set(nameBytes, 16);
  const h = sha1(msg).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A statement's line as read (statement.ts): `n` its row in the file (1 = the first), `yen` signed (money out < 0), `bal` the
 *  balance after (null: none), `memo` the 摘要 as kept (splitMemo), `apv` the Visa approval number, `note`
 *  the text after the balance, `cur` the currency code, `bad` what can't be read. */
export interface BankLine {
  n: number;
  d: string | null;
  rawD: string;
  yen: number | null;
  bal: number | null;
  memo: string;
  apv: string | null;
  note: string;
  cur: string;
  bad: string[];
}

/** A line's key: `<P>:` + uuid5(NS_V2, `acct|d|yen|n`). */
export const bankKey = (owner: PersonId, acct: AcctId, d: string, yen: number, n: number): string => `${owner}:${uuid5(`${acct}|${d}|${yen}|${n}`, NS_V2)}`;

/** The keys of a file's lines, in its order: n counts the lines of the same date and yen before each. */
export function keyLines(owner: PersonId, acct: AcctId, lines: readonly { d: string; yen: number }[]): string[] {
  const seen = new Map<string, number>();
  return lines.map(({ d, yen }) => {
    const k = `${d}|${yen}`, n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return bankKey(owner, acct, d, yen, n);
  });
}

/** The days either side a file's first line looks for the stored line it chains onto. */
const CHAIN_DAYS = 7;
const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);

/**
 * The first line (index) whose balance doesn't follow (the one before's balance + its yen), or -1. The first line
 * chains onto a stored line (`stored`: the account's lines already kept, its own key excluded) of a date up to
 * CHAIN_DAYS before it whose balance + its yen is its balance; none stored by then: nothing to chain onto. A file with
 * no balances (every `bal` null): -1 (no chain to check: the desk says so). A line without a balance in a file with
 * them breaks.
 */
export function chainBreak(lines: readonly { d: string; yen: number; bal: number | null }[], stored: readonly { d: string; bal: number | null }[] = []): number {
  if (!lines.length || lines.every((l) => l.bal === null)) return -1;
  const first = lines[0];
  if (first.bal === null) return 0;
  const before = stored.filter((s) => s.bal !== null && s.d <= first.d && dayMs(first.d) - dayMs(s.d) <= CHAIN_DAYS * 86_400_000);
  const anyBefore = stored.some((s) => s.d <= first.d);
  if (anyBefore && !before.some((s) => s.bal! + first.yen === first.bal)) return 0;
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i - 1].bal, c = lines[i];
    if (p === null || c.bal === null || p + c.yen !== c.bal) return i;
  }
  return -1;
}

/** The Visa debit's 摘要 prefix (NFKC): the card's tag and the approval number. */
const VISA = /^Visa\s*デビット\s*(\d+)\s*(\d*)\s*/;

/** A 摘要 (NFKC, joined) as the line keeps it: the Visa prefix and approval number dropped; the approval number apart. */
export function splitMemo(raw: string): { memo: string; apv: string | null } {
  const s = raw.normalize('NFKC').trim();
  const m = VISA.exec(s);
  return m ? { memo: s.slice(m[0].length).trim(), apv: m[2] || null } : { memo: s, apv: null };
}

const SMALL = 'ァィゥェォャュョッヮヵヶ', BIG = 'アイウエオヤユヨツワカケ';
const DASHES = /[‐‑‒–—―−ー－-]/g;
const DROP = /[\s・･/,、。()（）＊*'’"`&＆.]/g;

/** A text folded to compare: NFKC, upper case, hiragana as katakana, small kana full size, every dash-like mark one
 *  `-` (folded, not dropped: オーケー stays apart from オケ), spaces and punctuation gone. */
export function fold(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC').toUpperCase()) {
    const c = ch.codePointAt(0)!;
    const kata = c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
    const i = SMALL.indexOf(kata);
    out += i >= 0 ? BIG[i] : kata;
  }
  return out.replace(DASHES, '-').replace(DROP, '');
}

/** A memo's merchant: the memo without the Visa prefix, dates, digits and signs, folded (the same shop's lines alike). */
export const merchantKey = (memo: string): string =>
  fold(splitMemo(memo).memo.replace(/\d{1,4}[/年.-]\d{1,2}([/月.-]\d{1,2}日?)?/g, '').replace(/\d+/g, '')).replace(/[#%$@!?:;~_+=]/g, '');
