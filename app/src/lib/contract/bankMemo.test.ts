// A bank line's memo (contract/bankMemo.ts) and the money's text fold (contract/fold.ts). Made-up memos only.
import { describe, expect, it } from 'vitest';
import { bankMemo, memoParts, merchantKey } from './bankMemo.ts';
import { fold, foldKey } from './fold.ts';

describe('the memo', () => {
  it('kept as printed: NFKC, one clean line, the Visa prefix and its numbers in it', () => {
    expect(bankMemo('Visaデビット　12　345678　ＯＫ ＳＴＯＲＥ ')).toBe('Visaデビット 12 345678 OK STORE');
    expect(bankMemo('振込　ﾔﾏﾀﾞ\nﾀﾛｳ')).toBe('振込 ヤマダ タロウ');
    expect(bankMemo('x'.repeat(300))).toHaveLength(200);
  });

  it('its parts, read: the shop without the Visa prefix, the approval number, the merchant key', () => {
    expect(memoParts('Visaデビット 12 345678 OK STORE')).toEqual({ shop: 'OK STORE', ref: '345678', merchant: 'okstore' });
    expect(memoParts('Visa デビット 1234 ミドリ商店')).toEqual({ shop: 'ミドリ商店', ref: null, merchant: 'ミドリ商店' });
    expect(memoParts(' 振込 ヤマダ ')).toMatchObject({ shop: '振込 ヤマダ', ref: null });
    // (a raw 摘要 reads the same: NFKC first)
    expect(memoParts('Visaデビット　12　345678　OK STORE')).toEqual(memoParts('Visaデビット 12 345678 OK STORE'));
  });

  it('the merchant key: folded, no digits, dates or punctuation, so a shop\'s lines match across exports', () => {
    expect(merchantKey('Visaデビット 12 345678 オーケー 戸越店')).toBe(merchantKey('オーケー戸越店'));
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
