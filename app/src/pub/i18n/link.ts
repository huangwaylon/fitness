// The viewer's strings (`link.*`: src/pub, its trips' pages): a catalog of their own, the app's i18n merged with it. Imported after i18n/travel.ts: on this page a
// guide's 🔒 (travel/Txt, Links) says 非公開, not the app's オンラインで表示 (the visitor never gets the trip note); its
// English after the trips' (their part's import first, so its strings land after theirs).
import '#lib/i18n/travel.ts';
import ja from './link.ja.json';
import { addStrings } from '#lib/i18n/index.ts';

const privately = (c: Record<string, string>) => ({ ...c, 'travel.locked': c['link.private'], 'travel.lockedLink': c['link.private'] });
addStrings(privately(ja), () => import('#lib/i18n/travel.en.json').then(() => import('./link.en.json')).then((m) => ({ default: privately(m.default) })));
