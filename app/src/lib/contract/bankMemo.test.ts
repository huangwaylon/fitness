// A bank line's memo (contract/bankMemo.ts) and the money's text fold (contract/fold.ts). Made-up memos only.
import { describe, expect, it } from 'vitest';
import { bankMemo, memoDesc, memoParts } from './bankMemo.ts';

const merchantKey = (memo: string): string => memoParts(memo).merchant;
import { fold, foldKey } from './fold.ts';

// The statement's shapes (bankMemo.ts), each with MADE-UP shops: the raw 摘要 as the file prints it (U+3000 in the
// Visa prefix, once or around a run of spaces), and what is read from it.
const W = '　';
const SHAPES: [string, string, string, Partial<ReturnType<typeof memoParts>>][] = [
  ['a debit', `Visaデビット 01${W}482913${W}ミドリ食堂 中目黒店`, 'ミドリ食堂 中目黒店', { ref: '482913', nfc: false, via: null }],
  ['contactless', `Visaデビット 01${W}104752${W}ツバキ亭 恵比寿西口店/NFC`, 'ツバキ亭 恵比寿西口店', { ref: '104752', nfc: true }],
  ['romanized (the network\'s name, the first days)', `Visaデビット 01${W}551020${W}EXAMPLE.CO.JP`, 'EXAMPLE.CO.JP', { ref: '551020' }],
  ['romanized and contactless', `Visaデビット 01${W}551021${W}KAEDE CAFE/NFC`, 'KAEDE CAFE', { ref: '551021', nfc: true }],
  ['no approval number, padded', `Visaデビット 01${W}        ${W}EXAMPLE.CO.JP`, 'EXAMPLE.CO.JP', { ref: null }],
  ['a shop\'s own leading digits', `Visaデビット 01${W}300118${W}0770アオバ薬局 池袋Part2店`, '0770アオバ薬局 池袋Part2店', { ref: '300118' }],
  ['leading digits, no approval number', `Visaデビット 01${W}0770アオバ薬局`, '0770アオバ薬局', { ref: null }],
  ['through Rakuten Pay', `Visaデビット 01${W}777001${W}ラクテンペイ　サクラ書房`, 'サクラ書房', { ref: '777001', via: 'rakuten-pay' }],
  ['a transfer', '振込　ﾔﾏﾀﾞ ﾀﾛｳ', '振込 ヤマダ タロウ', { ref: null, nfc: false, via: null }],
  ['a salary', '給与振込　ｶ)ﾚｲｼｮｳｼﾞ', '給与振込 カ)レイショウジ', {}],
  ['the card\'s bill', 'ﾗｸﾃﾝｶ-ﾄﾞｻ-ﾋﾞｽ', 'ラクテンカ-ドサ-ビス', {}],
  ['debit cashback', 'ﾃﾞﾋﾞﾂﾄﾘﾖｳｷﾔﾂｼﾕﾊﾞﾂｸ', 'デビツトリヨウキヤツシユバツク', {}],
  ['an ATM', 'カード　セブンATM', 'カード セブンATM', {}],
  ['interest', '円リッチプログラム利息特典', '円リッチプログラム利息特典', {}],
  ['interest at the term', '決算利息', '決算利息', {}]
];

describe('the memo', () => {
  it('kept as printed: NFKC, one clean line, the Visa prefix and its numbers in it; the 参考情報 after a middle dot', () => {
    expect(bankMemo('Visaデビット　01　345678　ＯＫ ＳＴＯＲＥ ')).toBe('Visaデビット 01 345678 OK STORE');
    expect(bankMemo(`Visaデビット 01${W}482913${W}ツバキ亭/NFC`)).toBe('Visaデビット 01 482913 ツバキ亭/NFC');
    expect(bankMemo('振込　ﾔﾏﾀﾞ\nﾀﾛｳ')).toBe('振込 ヤマダ タロウ');
    expect(bankMemo('振込 ヤマダ', 'ＡＵＧＵＳＴ')).toBe('振込 ヤマダ · AUGUST');
    expect([bankMemo('', 'IKBR'), bankMemo('利息', ' ')]).toEqual(['IKBR', '利息']);
    expect(bankMemo('x'.repeat(300))).toHaveLength(200);
  });

  it.each(SHAPES)('%s: the shop, the flags and the approval number read', (_, raw, shop, o) => {
    const p = memoParts(bankMemo(raw));
    expect({ shop: p.shop, ...Object.fromEntries(Object.keys(o).map((k) => [k, p[k as keyof typeof p]])) }).toEqual({ shop, ...o });
    // (a raw 摘要 reads as its stored memo: NFKC first)
    expect(memoParts(raw)).toEqual(p);
    expect(p.shop).not.toMatch(/^Visa|デビット|\/NFC$|^ラクテンペイ/);
  });

  it('the 参考情報: never the shop or the merchant; an entry\'s memo the shop and it', () => {
    const m = bankMemo('給与振込　ｶ)ﾚｲｼｮｳｼﾞ', 'OCTOBER');
    expect(memoParts(m)).toMatchObject({ shop: '給与振込 カ)レイショウジ', info: 'OCTOBER', merchant: merchantKey('給与振込 カ)レイショウジ') });
    expect(memoDesc(m)).toBe('給与振込 カ)レイショウジ · OCTOBER');
    expect(memoDesc(bankMemo(`Visaデビット 01${W}104752${W}ツバキ亭 恵比寿西口店/NFC`))).toBe('ツバキ亭 恵比寿西口店');
    expect(memoDesc(bankMemo(`Visaデビット 01${W}482913`))).toBe('Visaデビット 01 482913');
    expect(memoDesc(bankMemo('', 'IKBR'))).toBe('IKBR');
  });

  it('the merchant key: folded, no digits, dates, flags or punctuation, so a shop\'s lines match across exports', () => {
    expect(merchantKey('Visaデビット 01 345678 オーケー 戸越店')).toBe(merchantKey('オーケー戸越店'));
    expect(merchantKey('Visaデビット 01 345678 ツバキ亭/NFC')).toBe(merchantKey('Visaデビット 01 111111 ツバキ亭'));
    expect(merchantKey('Visaデビット 01 777001 ラクテンペイ サクラ書房')).toBe(merchantKey('サクラ書房'));
    expect(merchantKey('Visaデビット 01 300118 0770アオバ薬局')).toBe(merchantKey('Visaデビット 01 0771アオバ薬局'));
    expect(merchantKey('AMAZON.CO.JP 2026/11/03 #1234')).toBe(merchantKey('Amazon co jp'));
    expect(merchantKey('オーケー')).not.toBe(merchantKey('オケ'));
    expect(merchantKey('12345')).toBe('');
  });
});

describe('the fold', () => {
  it('width, case and kana folded, small kana full size, dashes one, the words apart', () => {
    expect(fold('ｱｲｳ ぁ')).toBe('アイウ ア');
    expect(fold('ＯＫ　Ｓｔｏｒｅ')).toBe('ok store');
    expect(fold('らーめん')).toBe(fold('ラ－メン'));
    expect(fold('きっぷ')).toBe(fold('キツプ'));
    expect(fold('  a \t b  ')).toBe('a b');
    expect(fold(fold('ﾊﾟﾝ ¥1,480'))).toBe(fold('ﾊﾟﾝ ¥1,480'));
  });

  it('an amount found however it is typed; a list\'s commas kept', () => {
    expect([fold('¥1,480'), fold('￥１，４８０'), fold('1480')]).toEqual(['1480', '1480', '1480']);
    expect(fold('a,b')).toBe('a,b');
  });

  it('the key: no spaces or punctuation, its dashes kept', () => {
    expect(foldKey('OK STORE')).toBe(foldKey('ok-store'.replace('-', '')));
    expect(foldKey('ok.store (戸越)')).toBe('okstore戸越');
    expect(foldKey('ok-store')).toBe('ok-store');
  });
});
