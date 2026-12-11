// Every key the app keeps in Web Storage, in one registry, and guarded access to it.
// Live data lives under `island.*`. The demo lives under `island-demo.*` (localStorage and sessionStorage), so it
// can never read or overwrite a live key, queue or cache. The snapshot cache itself is in IndexedDB (cache.ts).
import type { Who } from '#lib/types.ts';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const LIVE = {
  key: 'island.key',
  me: 'island.me',
  queue: 'island.queue',
  /** Events the server acked whose rows the snapshot cache hasn't fetched back yet (queue.ts `ackedEvents()`). */
  acked: 'island.acked',
  /** `{ at }`: when the record last acked one of this phone's events (queue.ts lastSentAt: 設定's 未送信 row). */
  sentAt: 'island.sentAt',
  /** `{ day, t }`: the relay time of the last shared-world change this phone heard that Tokyo day (sync/live.ts: the
   *  hello's `since`, so a reload hears only what's new). */
  since: 'island.liveSince',
  /** `{ k, es }`: the live socket's kept intents not yet acked (sync/live.ts's outbox: ≤ 120, today's), whose person key
   *  by its hash `k`: a kill or a reload offline loses none, they go after the next welcome. */
  outbox: 'island.liveOutbox',
  /** `{ off }`: the relay's clock less this device's, as last measured (sync/live.ts): what the phone stamps before the
   *  first welcome is on the relay's clock too. */
  offset: 'island.liveOffset',
  /** This device's id, made once (sync/live.ts deviceId): the hello's `dev`, so the relay replaces only this device's
   *  earlier socket, never my other devices'. */
  device: 'island.device',
  /** sessionStorage: this tab's id (sync/live.ts deviceId: the hello's `dev` is the device's and the tab's, so two tabs
   *  of one browser are two devices to the relay; a reload keeps it). */
  tab: 'island.tab',
  /** `{ me, d, cs }`: the day's claims I counted (`cs`: claim → tally key; store/actions.ts): a race lost after a reload
   *  or a kill still takes its catch back. Today's only, mine only. */
  counted: 'island.counted',
  /** `{ day, events }`: today's shared world as this phone folded it (store/world.svelte.ts: mine and the partner's). */
  world: 'island.world',
  /** `{ <morning>: { A?, B? } }`: both people's wishes on shooting stars by the morning each brings its fragment
   *  (store/world.svelte.ts: kept past the day they were made in). */
  wishes: 'island.wishes',
  /** `{ day, watered }`: yesterday's watered flowers (world.ts FLOWERS ids), both people's (store/world.svelte.ts: today's hybrids). */
  worldPrev: 'island.worldPrev',
  /** `[entry…]`: the tent's room, each piece's (and the wallpaper's and the floor's) winning op (store/tent.svelte.ts). */
  tent: 'island.tent',
  /** `[entry…]`: the island's layout, each id's winning op (store/layout.svelte.ts: objects, terrain chunks, a reset,
   *  the homes' looks). */
  layout: 'island.layout',
  /** `{ [who]: at }`: the newest board post (its last change, ms) this phone had seen when it last opened the board, by
   *  who I am (components/board/posts.svelte.ts: the 「！」 over the board). */
  boardSeen: 'island.boardSeen',
  /** The relay's `wx` (live-protocol.ts Wx): Tokyo's real sky by the hour, for opening offline (sync/wx.ts). */
  wx: 'island.wx',
  /** `{ me, s }`: ボット's last status read by each tab (components/bots/lastKnown.ts: shown at once, marked 更新中, as
   *  the page opens; whose phone it was: `me`). */
  botsIts: 'island.botsLast.its',
  botsGym: 'island.botsLast.gym',
  botsJobs: 'island.botsLast.jobs',
  /** `{ v, s, build, os, ring, pending, day }`: the phone's log (sync/log.ts): its events not yet sent, the batches the
   *  relay hasn't acked, today's count. Dropped first when storage is full. */
  log: 'island.log',
  /** `{ me, pending }` under `island.calMe.<id>`: a カレンダー's last name picked on this phone and its marks not sent
   *  (lib/calendar/sync.svelte.ts calStore). */
  calMe: 'island.calMe',
  /** `1`: お金's /money page was let go here (この端末を外す in a browser tab, which shares this storage with the island:
   *  components/finance/standalone.svelte.ts) — it asks for a code again, the island's key left as it was. */
  moneyOff: 'island.moneyOff',
  /** localStorage: ジム's settings as the bot last answered (components/bots/gymActs.svelte.ts), shown at once on its next
   *  open; dropped with them. */
  gymConfig: 'island.gymConfig'
} as const;

export const DEMO = {
  /** localStorage: today's demo taps, shared by both players' tabs. */
  events: 'island-demo.events',
  /** sessionStorage: `plain` | `harvest`, sticky for the tab once `?demo` was opened. */
  mode: 'island-demo.mode',
  /** sessionStorage: which player this tab is (`?demo&as=B`). */
  as: 'island-demo.as',
  /** sessionStorage: how many weeks of history the demo makes (`?demo&weeks=60`; default 8). */
  weeks: 'island-demo.weeks',
  /** sessionStorage: `none` for a demo without any Health rows (`?demo&health=none`: a couple whose data hasn't come yet). */
  health: 'island-demo.health',
  /** localStorage: the demo's relay (sync/live-local.ts): `{ day, log }`, the day's shared world both tabs keep. */
  relay: 'island-demo.relay',
  /** localStorage: the demo's music stages (sync/live-local.ts: the room's `music`, the last record per stage). */
  music: 'island-demo.music',
    /** localStorage: when each player's tab last left (sync/live-local.ts: the relay's welcome `gone`). */
  gone: 'island-demo.gone',
  /** localStorage `island-demo.world.<A|B>`: the demo's shared world as each player's tab folded it (store/world.svelte.ts). */
  world: 'island-demo.world',
  /** localStorage `island-demo.counted.<A|B>`: the claims each player's tab counted today (store/actions.ts). */
  counted: 'island-demo.counted',
  /** localStorage: the demo's tent (store/tent.svelte.ts), both players' tabs' (kept for good, as the sheet). */
  tent: 'island-demo.tent',
  /** localStorage: the demo's layout (store/layout.svelte.ts), both players' tabs'. */
  layout: 'island-demo.layout',
  /** localStorage: the demo's board seen marks (components/board/posts.svelte.ts), by player. */
  boardSeen: 'island-demo.boardSeen',
  /** localStorage: the demo's 畑 pick (DEVICE.farmSeed's). */
  farmSeed: 'island-demo.farm.seed'
} as const;

/** This phone's own preferences (not data, never synced; shared by the live app and the demo). */
export const DEVICE = {
  /** localStorage: `{ music, sfx, volume }` (lib/sound/settings.ts; all off by default). */
  sound: 'island.sound',
  /** localStorage: `{c, src}`, the crop this phone plants next (store/farm.svelte.ts). The one key outside `island.`:
   *  kept as it shipped (a rename would need a one-time move, for a pick). */
  farmSeed: 'farm.seed',
  /** localStorage: the language last shown (`ja` / `en`), so an English launch loads its strings before the first paint
   *  (the `locale` pref stays the truth). */
  locale: 'island.locale',
  /** localStorage: `ja` / `en`: お金's own language on this device (its 設定 → 言語; moneyLocale), apart from the island's:
   *  the island's sheet and the /money app share it where they share storage. */
  moneyLocale: 'island.money.locale',
  /** localStorage, raw: お金's colour (`indigo`…: finance/accent.svelte.ts), read by both its views. */
  moneyAccent: 'island.money.accent',
  /** localStorage, raw: `paid` | `share`, the summary card's view (finance/SummaryCard.svelte). */
  moneySummary: 'island.money.summary',
  /** localStorage: the desk's import split (a breakpoint: desk/ImportPanel.svelte), its columns' widths
   *  (desk/EntryTable.svelte), its last import run (desk/importRun.ts). */
  moneyImportSplit: 'island.money.importSplit',
  moneyDeskCols: 'island.money.desk.cols',
  moneyLastRun: 'island.money.lastRun',
  /** localStorage: `[text…]`: my own phrases for my villager's balloon, the last few, newest first (world/say.ts). */
  says: 'island.says',
  /** localStorage: `[code…]`: the tent's pieces I picked last, newest first (tent/TentEdit.svelte's さいきん tab). */
  tentRecent: 'island.tentRecent',
  /** localStorage: `{tab, sort}`: もようがえ's tray as I left it (tent/TentEdit.svelte). */
  tentShelf: 'island.tentShelf',
  /** localStorage: `[code…]`: the NEW pieces I picked once (NEW goes), newest first. */
  tentSeen: 'island.tentSeen',
  /** localStorage: `{ <food id>: <category> }`: the latest logged foods' categories from the catalog (components/food/foodUi.ts
   *  loggedCat), so ごはん's rows show their tiles on open, before the catalog is in. */
  foodCats: 'island.foodCats',
  /** localStorage: `{ <repeat id>: [day, from] }`: the いつもの this phone updated by itself (components/food/repNote.ts):
   *  that day its row says 「11/20から新しい値で記録します」 (`from`), till tapped; older ones dropped. */
  foodRepAuto: 'island.foodRepAuto',
  /** localStorage: `{ [who]: day }`: the Tokyo day this phone last showed the tent's HHA letter, by who I am (the demo's
   *  tabs share it; tent/TentRoom.svelte). */
  tentRated: 'island.tentRated',
  /** localStorage: how many times this phone said 「いまの かぐを おいてね」 (a tap on another piece while one is held:
   *  the hint shows the first few times only; tent/TentEdit.svelte). */
  tentHoldHint: 'island.tentHoldHint',
  /** localStorage: `1` | `0`: this device's WebGL is a software renderer (asked once: a throwaway context costs
   *  seconds under SwiftShader; world3d/Island3D.svelte draws at its lightest on one). */
  softGL: 'island.softGL',
  /** localStorage: `{tent?, shop?, museum?}` (each `1`): the rooms whose 「2ほんゆびで うごかせるよ」 this phone has
   *  shown (the shop's: once panned in; rooms/PanHint.svelte). */
  panHint: 'island.panHint',
  /** localStorage: `1`: this phone showed しずえ's 「はたけを タップで うえられますよ！」 (starts held, an empty plot of mine:
   *  once; routes/+page.svelte). */
  farmHint: 'island.farmHint',
  /** localStorage: `1`: this phone showed しずえ's snowball line (the first snowy day: once; routes/+page.svelte). */
  snowHint: 'island.snowHint',
  /** localStorage: `1` | `0`: the rooms' and the museum's first-person view (ui-state/firstPerson.svelte.ts; off by default). */
  fpv: 'island.fpv',
  /** localStorage: the first person's lens (vertical degrees, 50–130: a pinch at the eyes; rooms/lens.svelte.ts). */
  fpvFov: 'island.fpvFov',
  /** localStorage: `1` | `0`: the rooms' カメラめせん, the characters' heads turned to the camera (rooms/shot.svelte.ts). */
  faceCam: 'island.faceCam',
  /** localStorage: `{[id]: at}`: the museum's new finds whose card was opened on this phone (their NEW cleared; `at`
   *  their first find's time; components/museum/MuseumRoom.svelte, those past their day dropped). */
  museumSeen: 'island.museumSeen',
  /** localStorage: the Tokyo date whose midnight Happy New Year! this phone played (lib/sound/sound.svelte.ts: once,
   *  not again after a reload). */
  newYearIntro: 'island.newYearIntro',
  /** localStorage: `{[who]: {[id]: Saved}}`: English Study's place in each clip begun on this phone, each player's (its question,
   *  the answers, the study time not sent yet: lib/english/session.ts), so a lesson left resumes there. */
  englishLesson: 'island.english.lesson',
  /** localStorage: `{[who]: day}`: the last study day English Study's おかえりなさい was shown for (once a gap). */
  englishBack: 'island.english.back',
  /** localStorage: `true` | `false`: English Study's むずかしめの質問を増やす on this phone (lib/english/prefs.ts; off by default). */
  englishHard: 'island.english.hard',
  /** localStorage: 英語すごろく's game in play on this phone (lib/sugoroku/game.ts Game), so a game closed half-way resumes. */
  sugoroku: 'island.sugoroku',
  /** localStorage: 英語すごろく's online game on this phone (lib/sugoroku/online.svelte.ts): `{g, log, held}`, its moves. */
  sugorokuOnline: 'island.sugoroku.online',
  /** localStorage: the online games whose invitation this phone answered (参加 or ✕: lib/sugoroku/invite.svelte.ts),
   *  their ids, the last 20: never invited to them again. */
  sugorokuAnswered: 'island.sugoroku.answered',
  /** localStorage: 英語すごろく's last game's team stars on this phone (the end's 「前回より…」). */
  sugorokuLast: 'island.sugoroku.last',
  /** localStorage: `{[who]: {[clip]: day}}`: the clips 別の動画にする passed over on this phone, each kept 14 days
   *  (lib/english/prefs.ts): today's clip skips them. */
  englishSkip: 'island.english.skip',
  /** localStorage: `true` | `false`: English Study's 場面のあらすじ strip under the player shown on this phone
   *  (lib/english/prefs.ts; shown by default). */
  englishScenes: 'island.english.scenes',
  /** localStorage: −1 | 0 | 1 | 2: English Study's 字幕の大きさ (YouTube's captions fontSize) on this phone
   *  (lib/english/prefs.ts; 1, 大, by default). */
  englishCcSize: 'island.english.ccSize',
  /** localStorage: `true` | `false`: 体重's 〰 傾向線 on this phone (components/health/session.svelte.ts; on by default). */
  weightLine: 'island.health.weightLine',
  /** localStorage: `{[who]: {lines: {[clip/q]: {video, title, line, first, last?, step, heard?}}, day?: [day, n]}}`:
   *  English Study's 聞けたセリフ on this phone (lib/english/shelf.ts): each line caught in 聞き取りチャレンジ as caught, how,
   *  its step back and its first 聞けた; today's returns. */
  englishCaught: 'island.english.caught',
  /** localStorage: `{[who]: {r, k, i, set, n, rev?}}`: where English Study's フレーズ deck is on this phone
   *  (lib/english/deck.ts): the round, the shard, the card, this set's clips, the cards revealed so far. */
  englishDeck: 'island.english.deck',
  /** localStorage: `km` | `mi`: りょこう's distances on this phone (lib/units.ts; km by default). */
  travelUnits: 'island.travel.units',
  /** localStorage: `1` | `0`: けっこんしき's plan shows the finished tasks under すべて on this phone (hidden by default). */
  weddingDone: 'island.weddingDone',
  /** localStorage: `{ on, endpoint, key, lang, at }`: 保養所's 通知 on this phone (lib/its/push.ts; off by default): on
   *  once the its-bot Worker took the subscription, what it was given (the endpoint, the VAPID key, the language) and
   *  when (refreshed weekly). Never synced. */
  itsPush: 'island.itsPush',
  /** localStorage: the same shape: やること's reminders on this phone (components/todo/push.ts, lib/push/phone.ts; off by
   *  default): on once the relay took the subscription (the one itsPush's Worker has too). Never synced. */
  todoPush: 'island.todoPush',
  /** localStorage: `1`: the installed app asked the browser to keep its storage (sync/persist.ts: once). */
  persistAsked: 'island.persistAsked',
  /** localStorage: the Tokyo day (days since the epoch) this phone last logged its storage's use (sync/persist.ts
   *  storageDaily: storage.use). */
  storageDay: 'island.storageDay',
  /** localStorage: the service worker's cache entries in all, as storage.use last counted them (perf.boot `ents`). */
  cacheEnts: 'island.cacheEnts',
  /** localStorage: `{[feature]: {[Tokyo day]: n}}`: this phone's openings of each feature, the last 14 days
   *  (ui-state/featureUse.ts): its most used made ready after a launch. Never synced or sent. */
  featureUse: 'island.featureUse',
  /** localStorage: `{[id]: {name, source, bytes, at, done, tileVersion}}`: the map areas saved on this phone
   *  (lib/offline/areas.svelte.ts), a mirror of their records (lib/offline/store.ts): one listed the store hasn't was
   *  evicted (「消えました」); one the store has and this lost is listed again. */
  offlineAreas: 'island.offlineAreas',
  /** localStorage: `string[]`: the areas a 削除 began on (areas.svelte.ts remove): one cut off as the page went is
   *  finished at the next look, never listed again. */
  offlineDeleting: 'island.offlineDeleting',
  /** localStorage: `{slug, d, dir, t, s?}`: the hike under way on this phone (components/hiking/resume.ts): its trail, the metres
   *  along the trail's own route last matched, the way walked, when; no coordinates. 終了 removes it, 12 h without a fix
   *  ends it. Never synced or sent. */
  hikeNow: 'island.hikeNow',
  /** localStorage: `true` once an iPhone's Safari tab said a hike's notification needs the Home Screen app
   *  (components/hiking/map/notify.ts): said once a phone. */
  hikeNotifyHint: 'island.hikeNotifyHint',
  /** localStorage: `{center, zoom}`: 保存した場所's map as last left (components/places/PlacesView.svelte), its next first view. */
  placesCam: 'island.placesCam',
  /** localStorage: `1` a map had a fix here, `2` the 「毎回たずねられる」 hint shown (components/map/askAgain.ts). */
  geoAsked: 'island.geoAsked',
  /** localStorage: `true` | `false`: the 保存した場所 layer on this phone's other maps (the trail's, the trip's: one
   *  switch, components/map/places/layer.svelte.ts; on by default; unset, trailPlaces's value). */
  mapPlaces: 'island.mapPlaces',
  /** localStorage: when this phone last hid the app (ms; gone once it's shown again: sync/log.ts app.open's `coldS`). */
  hiddenAt: 'island.hiddenAt',
  /** localStorage: when the app reloaded itself as it was hidden, to take a deploy (ms; ui-state/update.svelte.ts): the next
   *  load's app.open says so (sync/log.ts `hr`, `hrS`), and its `vis` whether it loaded still hidden (the reload ran out
   *  of sight) or only once the player was back (iOS froze it first). */
  hiddenReload: 'island.hiddenReload'
} as const;

/** sessionStorage: this tab's own small keys about the app's builds (not data: lost, a reload or a guard only resets). */
export const SESSION = {
  /** お金's key for this tab alone (finance/pair.ts: このセッションだけ, gone with the tab). */
  moneyKey: 'island.money.sessionKey',
  /** The LINE menu's link key for ジム's page, this tab's (lib/gym/linkKey.ts; gym/early.ts inlines the same name). */
  gymLink: 'island.gymLink',
  /** When the app was last hidden (ms; ui-state/update.svelte.ts freshUntil: a return after AWAY_MS is a safe moment; the e2e
   *  back-dates it). */
  hiddenAt: 'island.tabHiddenAt',
  /** The deployed version a reload at a safe moment was last made for (ui-state/update.svelte.ts doneFor). */
  updateFor: 'island.updateFor',
  /** The deployed version a reload at a hide was last made for (a build it can't work with, a chunk lost). */
  staleFor: 'island.staleFor',
  /** The deployed version a chunk's failure last reloaded the page for (ui-state/reload.ts reloadUnlessLeaving). */
  chunkReloadFor: 'island.chunkReloadFor',
  /** When the app last reloaded itself (ms; ui-state/reload.ts: not twice in RELOAD_WINDOW_MS). */
  reloadAt: 'island.reloadAt'
} as const;

/** The friends' viewer's (umeway.github.io, another origin: pub/), never the app's own. */
export const VIEWER = {
  /** sessionStorage: `ja` / `en`, the visitor's language this session (pub/LangSwitch.svelte; never the app's locale). */
  shareLang: 'island.share.lang',
  /** localStorage `cal:<FNV-1a of the token, 8 hex>` = `{ me, pending }`: a calendar link's name picked and its marks not
   *  sent (pub/calendar/CalendarShare.svelte, lib/calendar/sync.svelte.ts calStore); the token itself never stored. */
  calMarks: (token8: string) => `cal:${token8}`
} as const;

/** The island scene's own small keys (not data: losing them only replays a greeting or a balloon). */
export const SCENE = {
  /** localStorage `if-<beat>` = the Tokyo day a startup beat (open, morning, evening, lowweek) last played. */
  beat: (beat: string) => `if-${beat}`,
  /** localStorage `hf-got.<A|B>` = `{ day, ats }`: the partner's high-fives this person's phone heard that Tokyo day, by
   *  their tap's relay time (world/highFives.ts: each one's banner once; per person: the demo's two tabs share it). */
  highFivesGot: (me: string) => `hf-got.${me}`,
  /** localStorage `bells-seen` = `{ date, parts: { A, B } }`: today's ベル per person and fruit already shown flying into
   *  the wallet, so only new earnings fly in. */
  bellsSeen: 'bells-seen',
  /** localStorage `scene-day` = `{ date, picked: [uid…] }`: the day items (shells, fossils, the bottle, fragments, weeds)
   *  this phone picked up, dug or pulled today (world/sceneDay.ts; a new day starts empty). */
  day: 'scene-day',
  /** localStorage `fruit-day` = `{ date, dropped: [id…], picked: [id…] }`: today's met fruit this phone has shown
   *  falling and picked up (`A:pear`; world/fruitDay.ts; a new day starts empty). */
  fruit: 'fruit-day',
  /** localStorage `scene-wish` = `{ <Tokyo date>: n }`: this phone's wishes on shooting stars, each a star fragment on
   *  that morning's beach (world/stars.ts, sceneDay.ts). */
  wish: 'scene-wish',
  /** localStorage `fireworks-day` = the Tokyo date this phone last showed the both-of-us-met-everything volley
   *  (island/Fireworks.svelte: once a day). */
  fireworks: 'fireworks-day',
  /** localStorage `scene-garden` = `{ date, watered: ['fl:x:z'…] }`: the flowers this phone watered today. */
  garden: 'scene-garden',
  /** localStorage `scene-hybrid` = `date|id|flower`: the last hybrid this phone greeted (a sparkle and a line, once). */
  hybrid: 'scene-hybrid',
  /** localStorage `scene-stretch` = `{ date, morning, done }`: today's group stretching on this phone (island/stretching.ts):
   *  whether the island was opened 06:00–08:00 (the tape deck's morning) and whether it already played. */
  stretch: 'scene-stretch',
  /** localStorage `scene-franklin` = `{ date, asked, fed }`: Turkey Day on this phone (island/visitor.svelte.ts): whether
   *  Franklin asked for his fish and whether a catch made him happy. */
  franklin: 'scene-franklin',
  /** localStorage `scene-wendell` = `{ date, asked, fed }`: Wendell on the beach on this phone (island/visitor.svelte.ts):
   *  whether he asked for a fish and whether a catch fed him. */
  wendell: 'scene-wendell',
  /** localStorage `scene-veg-ask` = `{ date, asked, done }`: today's おねがい on this phone (island/vegAsk.svelte.ts):
   *  whether the asker said what they want and whether it was handed over. */
  vegAsk: 'scene-veg-ask',
  /** localStorage `scene-wedding` = the date the wedding day's confetti last burst on this phone (island/Wedding.svelte). */
  wedding: 'scene-wedding',
  /** localStorage `scene-presence.<A|B|G>` = `{ here, gone, at }`: what the relay last said of who's online, for this
   *  person's phone (ui-state/cast.ts: a reload's villagers asleep or awake as they were, till the welcome). */
  presence: (me: string) => `scene-presence.${me}`,
  /** localStorage `scene-birthday` = `{ date, confetti, candles }`: a birthday on this phone (world/birthday.ts): whether the
   *  confetti has burst and whether the cake's candles are out. */
  birthday: 'scene-birthday'
} as const;

/** Why something could not be kept on the phone: `full` (quota) or `unavailable` (private mode, blocked, broken). */
export type StorageProblem = 'full' | 'unavailable';

const win = typeof window !== 'undefined' ? window : null;
const safe = <T>(f: () => T): T | null => {
  try {
    return f();
  } catch {
    return null; // Safari with storage blocked throws on mere access
  }
};

let local: KV | null = safe(() => win?.localStorage ?? null);
let session: KV | null = safe(() => win?.sessionStorage ?? null);
let listener: ((p: StorageProblem) => void) | null = null;

/** localStorage keys of what's gone: ききみみ's (its levels, timer, games copy, ずかん, story, stages… and its mic's),
 *  retired with it on 2026-11-16; ボット's メニュー tab's last status (its row is 定期処理's since 2026-11-24); the live
 *  socket's ticketless fallback (2026-11-24); the やること list a close left (one list since 2026-11-25); English Study's
 *  self-rated フレーズの復習 (聞けたセリフ since 2026-11-28, lib/english/shelf.ts); the island's もようがえ decorations
 *  (placed in /editor's layout since 11-10; their store gone 2026-12-09). Each load
 *  removes them (routes/+layout.ts; nothing once they're gone). */
const RETIRED = ['island.kikimimiLv', 'island.kikimimiTimer', 'island.kikimimiGames', 'island.kikimimiRecent', 'island.kikiZukan',
  'island.kikiWeekGoal', 'island.kikiSame', 'island.kikiJa', 'island.kikiStory', 'island.kikiOnboarded', 'island.kikiStage',
  'island.kikiLandmarks', 'island.kikiMada', 'island.kikiTiles', 'island.mic', 'island.micProbe', 'island.botsLast.kalori',
  'island.liveTicket', 'island.todoLeft', 'island.english.phrases', 'island.decor', 'island-demo.decor'] as const;

/** The retired keys removed from this phone's localStorage (none there: nothing happens). */
export function clearRetired(kv: KV | null = local): void {
  if (kv) for (const k of RETIRED) safe(() => kv.removeItem(k));
}

/** Tests: swap the stores. */
export function configureStorage(o: { local?: KV | null; session?: KV | null }): void {
  if (o.local !== undefined) local = o.local;
  if (o.session !== undefined) session = o.session;
}

export const localKV = (): KV | null => local;
export const sessionKV = (): KV | null => session;

/** The store shows a banner for these (once per kind and session). One listener. */
export function onStorageProblem(fn: ((p: StorageProblem) => void) | null): void {
  listener = fn;
}

export function reportStorageProblem(e: unknown): StorageProblem {
  const name = (e as { name?: unknown } | null)?.name;
  const p: StorageProblem = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'full' : 'unavailable';
  listener?.(p);
  return p;
}

export function readJson<T>(kv: KV | null, k: string): T | null {
  try {
    const s = kv?.getItem(k);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

/** The language this device last showed (DEVICE.locale): `en`, else `ja`. */
export const deviceLocale = (): 'ja' | 'en' => (readJson(localKV(), DEVICE.locale) === 'en' ? 'en' : 'ja');

/** お金's language as kept on this device (DEVICE.moneyLocale), else null (never set: /money's launch shows the
 *  device's language, which its first use then keeps). */
export function keptMoneyLocale(): 'ja' | 'en' | null {
  const v = readJson(localKV(), DEVICE.moneyLocale);
  return v === 'ja' || v === 'en' ? v : null;
}

/** お金's language on this device. Never set: the device's language (deviceLocale: the island's as last shown) as お金
 *  is first used, stored at once, so nothing switches under the reader and the island's later 言語 never moves it. */
export function moneyLocale(): 'ja' | 'en' {
  const v = keptMoneyLocale();
  if (v) return v;
  const now = deviceLocale();
  writeJson(localKV(), DEVICE.moneyLocale, now);
  return now;
}

/** False (and reported) when it could not be stored: the caller keeps it in memory for this session. */
export function writeJson(kv: KV | null, k: string, v: unknown): boolean {
  return writeRaw(kv, k, JSON.stringify(v));
}

export function writeRaw(kv: KV | null, k: string, v: string): boolean {
  if (!kv) return false;
  try {
    kv.setItem(k, v);
    return true;
  } catch (e) {
    reportStorageProblem(e);
    return false;
  }
}

/** A raw string as stored (no JSON: a key kept as plain text, お金's accent and summary), null for none or no store. */
export function readRaw(kv: KV | null, k: string): string | null {
  try {
    return kv?.getItem(k) || null;
  } catch {
    return null;
  }
}

export function remove(kv: KV | null, k: string): void {
  safe(() => kv?.removeItem(k));
}

/** True the first time this is asked on `date` on this phone (it then remembers the date under `key`, as JSON): a
 *  greeting's or a beat's once a day. */
export function firstOn(key: string, date: string): boolean {
  if (readJson<string>(local, key) === date) return false;
  writeJson(local, key, date);
  return true;
}

// ---------- who I am ----------

export const getKey = (): string | null => safe(() => local?.getItem(LIVE.key) ?? null);
/** Who this phone is paired as (`G`: the guest). */
export const getStoredMe = (): Who | null => readJson<Who>(local, LIVE.me);
export const storeMe = (me: Who): boolean => writeJson(local, LIVE.me, me);
