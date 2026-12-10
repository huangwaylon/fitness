// ボット's shared strings (`bots.*`: the tabs, the one verdict word table `bots.w.*`, the page's skeleton): a catalog
// of their own, merged in when ボット's chunk loads (each bot's lib imports it), so the island's first load carries only
// the menu's 「要対応」 (bots.attention, bots.say). usage.test, linebreaks.test and fonts.test read them.
import ja from './bots.ja.json';
import { addStrings } from './index.ts';

/** bots.* in English, asked alone (with the shared en.json): Jobs, English on any phone (JobsPage), needs these and
 *  never every part's (R9c UI-L3: loadEnglish on a Japanese phone fetched each part's English for the session). */
export const botsEnglish = addStrings(ja, () => import('./bots.en.json'));
