// The island's strings (everything of the main catalog no bare page names: the world, the HUD, the menu, the island's
// sheets): a catalog of their own, merged in as the island's shell loads (routes/AppShell.svelte; routes/+layout.ts
// first, for an English phone, so their English comes with the catalog's), so お金's, 共有リンク's and ジム's first
// load carries only ja.json, the strings they name (i18n/island.test.ts holds the split). usage.test, linebreaks.test
// and fonts.test read them with the main catalogs.
import ja from './island.ja.json';
import { addStrings } from './index.ts';

/** The island's English alone (ボット's Jobs tab names itself with bots.say and bots.attention, here). */
export const islandEnglish = addStrings(ja, () => import('./island.en.json'));
