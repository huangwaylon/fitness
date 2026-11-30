import { describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';
import { csvCell, exportName, exportTable, toCsv, toTsv } from './exportRows.ts';
import { colName, crc32, toXlsx } from './xlsx.ts';
import { debounced, deskKey, forgetDevice, keepForSession, keepPaired, monthsEnding, pairPlace, recurGrid, replaceAsk, sessionOnly } from './deskParts.ts';
import { abText, balanceLine, fieldValue, psFromA } from './labels.ts';
import { diffFields } from '../history.ts';

const names = { A: 'ウェイ', B: 'うめ' };

describe('CSV', () => {
  it('quotes commas, quotes, line breaks and edge spaces; doubles quotes', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(' pad')).toBe('" pad"');
    expect(csvCell(1234)).toBe('1234');
    expect(csvCell('')).toBe('');
  });
  it('keeps a would-be formula as text', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+81')).toBe("'+81");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('-1,0')).toBe(`"'-1,0"`);
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('＝HYPERLINK("http://x")')).toBe(`"'＝HYPERLINK(""http://x"")"`);
    expect(csvCell('＠SUM(A1)')).toBe("'＠SUM(A1)");
    expect(csvCell('=cmd|\' /C calc\'!A0')).toBe("'=cmd|' /C calc'!A0");
  });
  it('a BOM, CRLF; a TSV without tabs or breaks in a cell', () => {
    expect(toCsv([['a', 1], ['b,c', 2]])).toBe('\ufeffa,1\r\n"b,c",2\r\n');
    expect(toTsv([['a\tb', 'c\nd'], [1, '=x']])).toBe("a b\tc d\n1\t'=x");
  });
  it('a table of the rows: the share per person, kind, state, running balance, id', () => {
    const rows: FinEntry[] = [
      { id: 'e1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'B', ps: 7000, desc: 'カフェ, 2人', cat: 'Dining' },
      { id: 'e2', k: 's', d: '2026-11-02', amt: 300, payer: 'A', ps: 0, desc: '', cat: '', del: 5 }
    ];
    const t = exportTable(rows, names, new Map([['e1', -300]]));
    expect(t[0]).toEqual(['日付', 'メモ', 'カテゴリー', '支払った人', '分担A(%)', '分担B(%)', '金額', '種別', '状態', '残高(A側)', 'ID']);
    expect(t[1]).toEqual(['2026-11-01', 'カフェ, 2人', 'Dining', 'うめ', 30, 70, 1000, '支出', '', -300, 'e1']);
    expect(t[2]).toEqual(['2026-11-02', '', '', 'ウェイ', 0, 100, 300, '精算', '削除', '', 'e2']);
    expect(toCsv(t).split('\r\n')[1]).toBe('2026-11-01,"カフェ, 2人",Dining,うめ,30,70,1000,支出,,-300,e1');
  });
  it('names the file by the view’s months', () => {
    expect(exportName(null, null, '2026-11-28', 'csv')).toBe('okane-2026-11-28.csv');
    expect(exportName('2026-01', null, '2026-11-28', 'xlsx')).toBe('okane-2026-01_2026-11.xlsx');
    expect(exportName(null, '2026-03', '2026-11-28', 'csv')).toBe('okane-始め_2026-03.csv');
    expect(exportName('2026-01', '2026-03', '2026-11-28', 'csv')).toBe('okane-2026-01_2026-03.csv');
  });
  it('the edge cases: a lone CR, a tab or a full-width sign first, a trailing space; numbers never touched', () => {
    expect(csvCell('a\rb')).toBe('"a\rb"');
    expect(csvCell('pad ')).toBe('"pad "');
    expect(csvCell('\tcmd')).toBe("'\tcmd");
    expect(csvCell('－1')).toBe("'－1");
    expect(csvCell('＋81')).toBe("'＋81");
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell(-1200)).toBe('-1200');
    expect(csvCell('¥1,200')).toBe('"¥1,200"');
    expect(toTsv([['＝1+1', 'a\r\n\tb', -3]])).toBe("'＝1+1\ta b\t-3");
  });
  it('a row B paid: B’s share and A’s from the payer’s, a deleted row marked, no balance', () => {
    const t = exportTable([{ id: 'e3', k: 'x', d: '2026-11-03', amt: 999, payer: 'B', ps: 2500, desc: '=1+1', cat: '', del: 9 }], names, new Map());
    expect(t[1]).toEqual(['2026-11-03', '=1+1', '', 'うめ', 75, 25, 999, '支出', '削除', '', 'e3']);
    expect(toCsv(t).split('\r\n')[1]).toBe("2026-11-03,'=1+1,,うめ,75,25,999,支出,削除,,e3");
  });
});

/** The files of a stored zip, read back from its central directory. */
function unzip(b: Uint8Array): Map<string, string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = b.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const n = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < n; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    const data = b.subarray(off + 30 + v.getUint16(off + 26, true), off + 30 + v.getUint16(off + 26, true) + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, new TextDecoder().decode(data));
    p += 46 + nl;
  }
  return out;
}

describe('XLSX', () => {
  it('a valid stored zip of the five parts, strings inline and escaped, numbers as numbers', () => {
    const files = unzip(toXlsx([['日付', '金額'], ['A&B <x>', 1200], ['', -3]]));
    expect([...files.keys()]).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">日付</t></is></c>');
    expect(sheet).toContain('<t xml:space="preserve">A&amp;B &lt;x&gt;</t>');
    expect(sheet).toContain('<c r="B2"><v>1200</v></c>');
    expect(sheet).toContain('<row r="3"><c r="B3"><v>-3</v></c></row>');
    expect(files.get('xl/workbook.xml')).toContain('name="お金"');
  });
  it('the same table, the same bytes; column letters past Z', () => {
    expect(toXlsx([['a']])).toEqual(toXlsx([['a']]));
    expect([0, 25, 26, 51, 52, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('each local header agrees with the central directory: stored, UTF-8 names, its offset and size', () => {
    const b = toXlsx([['x']]);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const end = b.length - 22;
    const n = v.getUint16(end + 10, true), cdSize = v.getUint32(end + 12, true), cdAt = v.getUint32(end + 16, true);
    expect(cdAt + cdSize).toBe(end);
    for (let i = 0, p = cdAt; i < n; i++) {
      const off = v.getUint32(p + 42, true), nl = v.getUint16(p + 28, true);
      expect([v.getUint32(off, true), v.getUint16(off + 6, true), v.getUint16(off + 8, true)]).toEqual([0x04034b50, 0x800, 0]);
      expect([v.getUint32(off + 14, true), v.getUint32(off + 18, true)]).toEqual([v.getUint32(p + 16, true), v.getUint32(p + 20, true)]);
      expect(b.subarray(off + 30, off + 30 + nl)).toEqual(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl;
    }
  });
  it('an export’s rows: dates and would-be formulas as text (never a formula), quotes escaped, characters XML can’t hold dropped', () => {
    const t = exportTable([{ id: 'e1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: '=HYPERLINK("x")\u0007 it\'s', cat: '' }], names, new Map([['e1', 500]]));
    const files = unzip(toXlsx(t));
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">2026-11-01</t></is></c>');
    expect(sheet).toContain('<t xml:space="preserve">=HYPERLINK(&quot;x&quot;) it&apos;s</t>');
    expect(sheet).not.toContain('<f>');
    expect(sheet).not.toContain('r="C2"'); // (an empty cell left out)
    expect(sheet).toContain('<c r="J2"><v>500</v></c>');
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    // every part a relationship names is in the zip, and has its content type
    const types = files.get('[Content_Types].xml')!;
    for (const part of ['/xl/workbook.xml', '/xl/worksheets/sheet1.xml', '/xl/styles.xml']) expect(types).toContain(`PartName="${part}"`);
    expect(files.get('xl/_rels/workbook.xml.rels')!.match(/Target="([^"]+)"/g)!.map((m) => `xl/${m.slice(8, -1)}`).every((p) => files.has(p))).toBe(true);
    // (each part's tags balanced: an XML parser opens it)
    for (const [name, xml] of files) {
      const open = (xml.match(/<[A-Za-z][^>]*[^/]>|<[A-Za-z]>/g) ?? []).filter((x) => !x.startsWith('<?')).length;
      expect(open, name).toBe((xml.match(/<\/[A-Za-z][^>]*>/g) ?? []).length);
    }
  });
});

describe('the 定期 grid', () => {
  const t: FinTemplate = { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 90000, ps: null, months: [], day: 31, from: '2026-09', to: null };
  const q: FinTemplate = { ...t, id: 'tax', desc: '税', months: [10], amt: null };
  it('recorded (deleted still counts), due, not scheduled', () => {
    const all = new Map<string, FinEntry>([
      ['rent#2026-09', { id: 'rent#2026-09', k: 'x', d: '2026-09-30', amt: 90000, payer: 'A', ps: 5000, desc: '家賃', cat: 'Rent' }],
      ['rent#2026-10', { id: 'rent#2026-10', k: 'x', d: '2026-10-31', amt: 91000, payer: 'A', ps: 5000, desc: '家賃', cat: 'Rent', del: 3 }]
    ]);
    const months = monthsEnding('2026-11', 4);
    expect(months).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);
    const g = recurGrid([t, q], all, months);
    expect(g[0].cells.map((c) => c.state)).toEqual(['off', 'rec', 'rec', 'due']);
    expect(g[0].cells[2]).toEqual({ month: '2026-10', state: 'rec', amt: 91000, del: true });
    expect(g[1].cells.map((c) => c.state)).toEqual(['off', 'off', 'due', 'off']);
  });
  it('ended (終了) and not yet started are not scheduled; an instance recorded off schedule still shows; a variable amount is due', () => {
    const ended: FinTemplate = { ...t, id: 'gym', from: '2026-06', to: '2026-09', amt: null };
    const later: FinTemplate = { ...t, id: 'new', from: '2026-11' };
    const all = new Map<string, FinEntry>([['gym#2026-11', { id: 'gym#2026-11', k: 'x', d: '2026-11-02', amt: 500, payer: 'A', ps: 5000, desc: 'ジム', cat: '' }]]);
    const g = recurGrid([ended, later], all, monthsEnding('2026-11', 4));
    expect(g[0].cells.map((c) => c.state)).toEqual(['due', 'due', 'off', 'rec']);
    expect(g[1].cells.map((c) => c.state)).toEqual(['off', 'off', 'off', 'due']);
    expect(monthsEnding('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
  });
});

describe('履歴 and words', () => {
  it('lists the fields that changed, before → after', () => {
    expect(diffFields({ id: 'a', amt: 1, cat: 'x' }, { id: 'a', amt: 2, cat: 'x', del: 9 })).toEqual([['amt', 1, 2], ['del', null, 9]]);
    expect(diffFields(null, { id: 'a', amt: 2 })).toEqual([['amt', null, 2]]);
  });
  it('A\'s share in the table\'s words, and back to the payer\'s', () => {
    expect(abText({ payer: 'A', ps: 6000 })).toBe('60 : 40');
    expect(abText({ payer: 'B', ps: 6000 })).toBe('40 : 60');
    expect(psFromA('A', 3000)).toBe(3000);
    expect(psFromA('B', 3000)).toBe(7000);
  });
  it('the balance as a sentence; a field’s value', () => {
    expect(balanceLine(1200, names)).toBe('うめがウェイに ¥1,200');
    expect(balanceLine(-5, names)).toBe('ウェイがうめに ¥5');
    expect(balanceLine(0, names)).toBe('精算ずみ');
    expect(fieldValue('payer', 'B', names)).toBe('うめ');
    expect(fieldValue('del', null, names)).toBe('有効');
    expect(fieldValue('rules', [{ p: 'x', m: 'own' }, { p: 'y', m: 'skip' }], names)).toBe('2件');
    expect(fieldValue('months', [], names)).toBe('毎月');
    expect(fieldValue('split', { A: 8000, B: 5000 }, names)).toBe('ウェイ 80% · うめ 50%');
  });
  it('a restore, the import’s mark, unchanged arrays; every field’s words', () => {
    expect(diffFields({ id: 'a', amt: 1, del: 9 }, { id: 'a', amt: 1 })).toEqual([['del', 9, null]]);
    expect(diffFields({ id: 't', months: [1, 4] }, { id: 't', months: [1, 4], imp: 1 })).toEqual([['imp', null, 1]]);
    expect(fieldValue('amt', null, names)).toBe('金額は変動');
    expect(fieldValue('amt', 90000, names)).toBe('¥90,000');
    expect(fieldValue('to', null, names)).toBe('なし');
    expect(fieldValue('cat', '', names)).toBe('—');
    expect(fieldValue('k', 's', names)).toBe('精算');
    expect(fieldValue('k', 'x', names)).toBe('支出');
    expect(fieldValue('ps', 7000, names)).toBe('支払った人 70%');
    expect(fieldValue('del', 1_700_000_000_000, names)).toBe('削除');
    expect(fieldValue('months', [1, 4], names)).toBe('1月・4月');
    expect(fieldValue('cats', ['Rent', 'Dining'], names)).toBe('Rent・Dining');
  });
});

describe('the key on a shared computer', () => {
  const kv = (): KV & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  it('moves the key to this session and back, never copies it; 忘れる clears both', () => {
    const local = kv(), session = kv();
    local.setItem(LIVE.key, 'K');
    local.setItem(LIVE.me, '"A"');
    expect(deskKey(local, session)).toBe('K');
    expect(sessionOnly(local, session)).toBe(false);
    keepForSession(local, session, true);
    expect(local.getItem(LIVE.key)).toBeNull();
    expect(deskKey(local, session)).toBe('K');
    expect(sessionOnly(local, session)).toBe(true);
    keepForSession(local, session, false);
    expect(local.getItem(LIVE.key)).toBe('K');
    expect(session.m.size).toBe(0);
    keepForSession(local, session, true);
    forgetDevice(local, session);
    expect(deskKey(local, session)).toBeNull();
    expect(local.getItem(LIVE.me)).toBeNull();
  });
  it('a redeemed key’s place: asked only over another person’s (or an unknown person’s) key', () => {
    const with_ = (key?: string, me?: string) => {
      const l = kv();
      if (key) l.setItem(LIVE.key, key);
      if (me) l.setItem(LIVE.me, me);
      return l;
    };
    expect(pairPlace(with_(), 'KB', 'B', false)).toBe('device');
    expect(pairPlace(with_('KB'), 'KB', 'B', false)).toBe('device');
    expect(pairPlace(with_('old', '"B"'), 'KB', 'B', false)).toBe('device');
    expect(pairPlace(with_('KA', '"A"'), 'KB', 'B', false)).toBe('ask');
    expect(pairPlace(with_('KG', '"G"'), 'KB', 'B', false)).toBe('ask');
    expect(pairPlace(with_('K?', '{junk'), 'KB', 'B', false)).toBe('ask');
    expect(pairPlace(with_('KA', '"A"'), 'KB', 'B', true)).toBe('session');
    expect(replaceAsk(with_('KA', '"A"'))).toContain('ウェイの鍵');
    expect(replaceAsk(with_('KG', '"G"'))).toContain('ゲストの鍵');
    expect(replaceAsk(with_('K?'))).toContain('ほかの人の鍵');
  });
  it('kept for the tab alone: localStorage untouched; on the device over the same person: their unsent island events kept', () => {
    const local = kv(), session = kv();
    local.setItem(LIVE.key, 'KA');
    local.setItem(LIVE.queue, '[1]');
    keepPaired(local, session, 'KB', 'B', 'session');
    expect([local.getItem(LIVE.key), local.getItem(LIVE.queue), deskKey(local, session), sessionOnly(local, session)]).toEqual(['KA', '[1]', 'KB', false]);
    local.setItem(LIVE.me, '"B"');
    keepPaired(local, session, 'KB2', 'B', 'device');
    expect([local.getItem(LIVE.key), local.getItem(LIVE.queue), session.m.size]).toEqual(['KB2', '[1]', 0]);
  });
});

describe('the URL as the view changes', () => {
  it('written once the typing pauses (Safari throttles replaceState), the last view only; flushed at once on hide', () => {
    vi.useFakeTimers();
    try {
      const writes: string[] = [];
      const url = debounced((q) => void writes.push(q), 400);
      for (const q of ['q=か', 'q=かふ', 'q=かふぇ']) (url.set(q), vi.advanceTimersByTime(100));
      expect(writes).toEqual([]);
      vi.advanceTimersByTime(400);
      expect(writes).toEqual(['q=かふぇ']);
      url.set('q=x');
      url.flush();
      url.flush();
      expect(writes).toEqual(['q=かふぇ', 'q=x']);
    } finally {
      vi.useRealTimers();
    }
  });
});
