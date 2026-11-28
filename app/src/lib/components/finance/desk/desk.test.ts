import { describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';
import { csvCell, exportName, exportTable, toCsv, toTsv } from './exportRows.ts';
import { colName, crc32, toXlsx } from './xlsx.ts';
import { debounced, deskKey, diffFields, forgetDevice, keepForSession, monthsEnding, recurGrid, sessionOnly } from './deskParts.ts';
import { balanceLine, fieldValue } from './labels.ts';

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
});

describe('履歴 and words', () => {
  it('lists the fields that changed, before → after', () => {
    expect(diffFields({ id: 'a', amt: 1, cat: 'x' }, { id: 'a', amt: 2, cat: 'x', del: 9 })).toEqual([['amt', 1, 2], ['del', null, 9]]);
    expect(diffFields(null, { id: 'a', amt: 2 })).toEqual([['amt', null, 2]]);
  });
  it('the balance as a sentence; a field’s value', () => {
    expect(balanceLine(1200, names)).toBe('うめがウェイに ¥1,200');
    expect(balanceLine(-5, names)).toBe('ウェイがうめに ¥5');
    expect(balanceLine(0, names)).toBe('精算ずみ');
    expect(fieldValue('payer', 'B', names)).toBe('うめ');
    expect(fieldValue('del', null, names)).toBe('有効');
    expect(fieldValue('months', [], names)).toBe('毎月');
    expect(fieldValue('split', { A: 8000, B: 5000 }, names)).toBe('ウェイ 80% · うめ 50%');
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
