// The tent's names (`tent.item.*`, `tent.wall.*`, `tent.floor.*`: NH's own ja/en from scripts/room-models.ts): a
// catalog of their own per language, merged in when a piece's name is first wanted, only the language on screen.
import { addCatalog, i18n, t, type Locale } from './index.ts';

const loading: Partial<Record<Locale, Promise<void>>> = {};

/** Load the tent's names for `locale` (once). */
export function loadTentNames(locale: Locale): Promise<void> {
  return (loading[locale] ??= (locale === 'ja' ? import('./tent.ja.json?packed') : import('./tent.en.json?packed')).then(
    (m) => {
      addCatalog(locale === 'ja' ? { ja: m.default, en: {} } : { ja: {}, en: m.default });
      // (what reads a name reads it again: t's rev)
      i18n.rev++;
    },
    (e: unknown) => {
      delete loading[locale];
      throw e;
    }
  ));
}

/** A piece's name key: a wallpaper's (`w…`), a floor's (`g…`), else an item's. */
export const pieceKey = (code: string): string => (code[0] === 'w' ? `tent.wall.${code}` : code[0] === 'g' ? `tent.floor.${code}` : `tent.item.${code}`);

/** A piece's name (NH's) in the language on screen, its names loaded the first time one's wanted (reactive: read
 *  again once they're in; until then the key's fallback). */
export function pieceName(code: string): string {
  loadTentNames(i18n.locale).catch(() => {});
  return t(pieceKey(code));
}
