// 共有's strings (`share.*`): a catalog of their own, merged in when the 共有 sheet's chunk loads (as やること's,
// todo.ts), so the island's first load doesn't carry them. usage.test and linebreaks.test read them.
import ja from './share.ja.json';
import { addStrings } from './index.ts';

addStrings(ja, () => import('./share.en.json'));
