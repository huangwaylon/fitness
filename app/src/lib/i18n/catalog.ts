// The balloon catalogue's names (`item.name.*`, `recipe.name.*`: ~2,000 items and recipes, official ja/en from
// scripts/catalog.ts): a catalog of their own per language, merged in when it first matters (a present opened, the
// ずかん's カタログ or レシピ page), only the language on screen.
import { perLocaleCatalog } from './index.ts';

/** Load the catalogue's names for `locale` (once). */
export const loadCatalogNames = perLocaleCatalog(() => import('./catalog.ja.json?packed'), () => import('./catalog.en.json?packed'));
