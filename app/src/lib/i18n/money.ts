// お金's strings (`fin.*`, but the menu tile's, which is the main catalog's: panel.money): a catalog of their own, merged
// in when the sheet's chunk or the /money app loads (as 結婚式's, wedding.ts). usage.test, linebreaks.test and fonts.test
// read them.
import ja from './money.ja.json';
import { addStrings } from './index.ts';

addStrings(ja, () => import('./money.en.json'));
