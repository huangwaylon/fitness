// The viewer's own words (docs/sharing.md "The viewer"); the trails' are lib/hiking/strings.ts's. LangSwitch's label
// (`link.lang`) merged into the app's i18n, as the 共有リンク page's catalog has it, without that catalog.
import { addStrings } from '#lib/i18n/index.ts';

addStrings({ 'link.lang': '言語' }, async () => ({ default: { 'link.lang': 'Language' } }));

export const P = {
  /** No token, or a malformed one: the only thing the page says. */
  check: { ja: 'リンクを確認してください', en: 'Please check the link' },
  offline: { ja: '読み込めませんでした。通信を確認して、もう一度', en: "Couldn't load. Check the connection and try again" },
  gone: { ja: 'この共有は終了しました', en: 'This share has ended' },
  busy: { ja: '混み合っています。しばらくしてからもう一度', en: 'Busy right now. Try again in a while' },
  loading: { ja: '読み込み中…', en: 'Loading…' },
  tabs: { ja: 'ページ', en: 'Pages' },
  tabList: { ja: 'リスト', en: 'List' },
  tabMap: { ja: '地図', en: 'Map' },
  none: { ja: 'まだトレイルがありません', en: 'No trails yet' },
  viaAlltrails: { ja: 'コース情報：AllTrails', en: 'Trail info via AllTrails.' },
  viaYamap: { ja: 'コース情報：YAMAP', en: 'Course info via YAMAP.' }
} as const;
