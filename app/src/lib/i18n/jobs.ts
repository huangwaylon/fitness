// ボット → Jobs' strings (`jobs.*`): English only, by design (the user's ask, 2026-11-24: the page reads English
// whatever the app's language), the one catalog in both languages' place; merged in when ボット's chunk loads (lib/jobs
// imports it), so the island's first load doesn't carry them. The page's shared parts (bots.*, the dates) are English
// there too (JobsPage pins it; this asks for bots.ts botsEnglish alone: the shared en.json and bots.*, never every
// part's English), and the tab's name in the bar (BotsSheet). usage.test and fonts.test read them.
import en from './jobs.en.json';
import { addCatalog } from './index.ts';
import { botsEnglish } from './bots.ts';
import { islandEnglish } from './island.ts';
import { gymEnglish } from './gym.ts';
import { itsEnglish } from './its.ts';
import { swallowed } from '#lib/quiet.ts';

addCatalog({ ja: en, en });
// (the parts the page reads, in English on any phone: bots.*, the island's (the tab's name: bots.say,
// bots.attention), ジム's and 保養所's rows (gym.*, its.*), and the shared en.json; never every part's: R9c UI-L3)
void Promise.all([botsEnglish, islandEnglish, gymEnglish, itsEnglish].map((p) => p.load())).catch(() => swallowed('i18n.en'));
