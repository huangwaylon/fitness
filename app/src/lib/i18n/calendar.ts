// カレンダー's strings (`cal.*`): a catalog of their own, merged in when its sheet's chunk loads (as 共有's, share.ts),
// so the island's first load doesn't carry them. usage.test and linebreaks.test read them.
import ja from './calendar.ja.json';
import { addStrings } from './index.ts';

addStrings(ja, () => import('./calendar.en.json'));
