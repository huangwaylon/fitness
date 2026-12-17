// お金's strings (`fin.*`, but the menu tile's, which is the main catalog's: panel.money): a catalog of their own, merged
// in when the sheet's chunk or the /money app loads (as 結婚式's, wedding.ts). usage.test, linebreaks.test and fonts.test
// read them. `moneyEnglish`: their English and the shared catalog's alone (お金 in English, the island's parts not
// fetched: components/finance/lang.svelte.ts).
import ja from './money.ja.json';
import { addStrings } from './index.ts';

export const moneyEnglish = addStrings(ja, () => import('./money.en.json'));
