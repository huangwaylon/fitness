// The calendar board's strings (`calboard.*`: components/calboard, the friends' viewer's and the app's カレンダー
// sheet's alike): a catalog of their own, merged in when the board's chunk loads (Board imports this).
import ja from './calboard.ja.json';
import { addStrings } from './index.ts';

addStrings(ja, () => import('./calboard.en.json'));
