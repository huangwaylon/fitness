// トレイル's chrome strings and formats (docs/hiking.md): pairs beside the data like the guides' text (its own chunk, not
// the island's catalogs), in normal Japanese with kanji like every sheet, shown in the reader's locale. Distances and heights follow the phone's km / mi
// switch (lib/units.ts); times, seasons and dates the locale.
import type { Locale } from '#lib/i18n/index.ts';
import type { Diff, Dogs, L, Route } from './types.ts';
import { toMin } from './start.ts';

export const S = {
  title: { ja: '梅ちゃんのトレイル', en: "Ume-chan's Trails" },
  all: { ja: 'すべて', en: 'All' },
  /** The sort chip's sheet and its picks (list.ts SORTS). */
  sort: { ja: '並べ替え', en: 'Sort' },
  sortAuto: { ja: 'おすすめ順', en: 'Suggested' },
  sortDist: { ja: '距離が短い順', en: 'Shortest' },
  sortGain: { ja: '標高差が小さい順', en: 'Least gain' },
  sortTime: { ja: '時間が短い順', en: 'Quickest' },
  regionJp: { ja: '日本', en: 'Japan' },
  regionUs: { ja: 'ワシントン州', en: 'Washington' },
  /** The sheet's tabs (HikingSheet): the list, the overview map (TrailsMap); its 日本 · アメリカ switch. */
  tabs: { ja: 'トレイルの表示', en: 'Trail views' },
  tabList: { ja: 'リスト', en: 'List' },
  tabMap: { ja: '地図', en: 'Map' },
  overviewAria: { ja: 'トレイルの地図', en: 'Map of the trails' },
  frameBar: { ja: '地図の範囲', en: 'Map area' },
  frameUs: { ja: 'アメリカ', en: 'USA' },
  /** How a trail is reached from Tokyo (access.ts): its modes' names, an entry not yet checked. */
  modeCar: { ja: '車', en: 'Car' },
  modeShinkansen: { ja: '新幹線', en: 'Shinkansen' },
  modeTrain: { ja: '電車', en: 'Train' },
  modeBus: { ja: 'バス', en: 'Bus' },
  modeFlight: { ja: '飛行機', en: 'Flight' },
  accessFrom: { ja: '東京から', en: 'From Tokyo' },
  accessUnsure: { ja: '未確認', en: 'unconfirmed' },
  /** The list's sections (list.ts STATUSES). */
  secPlanned: { ja: '予定', en: 'Planned' },
  secWant: { ja: '行きたい', en: 'Want to go' },
  secWalked: { ja: '歩いた', en: 'Hiked' },
  none: { ja: '条件に合うコースはありません', en: 'No trails match' },
  statDist: { ja: '距離', en: 'Distance' },
  statGain: { ja: '標高差', en: 'Gain' },
  statTime: { ja: '時間', en: 'Time' },
  statDiff: { ja: '難易度', en: 'Level' },
  filterBar: { ja: 'コースの絞り込みと並べ替え', en: 'Filter and sort trails' },
  elevation: { ja: '標高グラフ', en: 'Elevation' },
  scrub: { ja: 'ドラッグでコース上の標高を確認', en: 'Drag to inspect elevation along the trail' },
  scrubNone: { ja: '未選択', en: 'None selected' },
  secOverview: { ja: '概要', en: 'Overview' },
  secHike: { ja: 'コース紹介', en: 'The hike' },
  secTips: { ja: 'ヒント・注意点', en: 'Tips & need-to-know' },
  secDetails: { ja: '詳細情報', en: 'Details' },
  secPlan: { ja: '山行予定', en: 'Planned hike' },
  secPlanPast: { ja: '山行日', en: 'Hiked on' },
  /** A past hike's own distance and gain (not the trail's). */
  planActual: { ja: '実際', en: 'Actual' },
  planBy: { ja: '計画者', en: 'Planned by' },
  planCourse: { ja: 'コース定数', en: 'Course rating' },
  planYamap: { ja: 'YAMAPで見る', en: 'View on YAMAP' },
  planYamapAria: { ja: 'YAMAPで見る（新しいタブで開く）', en: 'View on YAMAP (opens in a new tab)' },
  secSchedule: { ja: 'コースタイム', en: 'Schedule' },
  /** A hike's start time (StartChip.svelte, docs/hiking.md "Start time"): its chip, the plan's own once moved, back. */
  startAt: { ja: '出発', en: 'Start' },
  startNone: { ja: '出発時刻', en: 'Start time' },
  startAria: { ja: '出発時刻を変更', en: 'Change the start time' },
  startWas: { ja: '予定', en: 'Plan' },
  startReset: { ja: '元に戻す', en: 'Reset' },
  /** A registered hike's finish from its start and time. */
  startEnd: { ja: '下山 {t}ごろ', en: 'Finish ~{t}' },
  /** The finish after the plan's sunset (the card's and hike mode's). */
  lateSunset: { ja: '日の入り後に下山', en: 'Finishes after sunset' },
  /** (a stop past midnight) */
  nextDay: { ja: '翌', en: '+1 ' },
  factRoute: { ja: 'ルートタイプ', en: 'Route type' },
  factSeason: { ja: 'ベストシーズン', en: 'Best season' },
  factDogs: { ja: '犬', en: 'Dogs' },
  factPermit: { ja: '許可証', en: 'Permit' },
  factLocation: { ja: '場所', en: 'Location' },
  factWalked: { ja: '山行日', en: 'Hiked on' },
  factUpDown: { ja: 'のぼり／くだり', en: 'Up / down' },
  factStandard: { ja: '標準タイム', en: 'Standard time' },
  attribTrail: { ja: 'コース情報・写真：AllTrails', en: 'Trail info & photo via AllTrails.' },
  attribYamap: { ja: '軌跡・記録：YAMAP', en: 'Track & record via YAMAP.' },
  attribPlan: { ja: 'コース・計画：YAMAP', en: 'Course & plan via YAMAP.' },
  attribPhoto: { ja: '写真：', en: 'Photo: ' },
  attribPhotoOpen: { ja: '（', en: ' (' },
  /** After the photo's licence: where it's from and that the card shows it cut down (CC BY / BY-SA's "indicate changes"). */
  attribPhotoVia: { ja: '、Wikimedia Commons、トリミング・縮小）', en: ', via Wikimedia Commons, cropped and resized)' },
  attribUsgs: { ja: '地図 © USGS National Map', en: 'Map © USGS National Map' },
  attribGsi: { ja: '出典：国土地理院（地理院タイル）', en: 'Source: GSI Japan (地理院タイル)' },
  mapAria: { ja: 'コース地図', en: 'Trail map' },
  sheetToggle: { ja: 'コース詳細を開く・閉じる', en: 'Expand or collapse trail details' },
  locate: { ja: '現在地', en: 'My location' },
  /** The in-hike map (docs/hiking.md "In-hike map"): the location disc's modes and toasts, the compass, hike mode. */
  camFollow: { ja: '追従中', en: 'Following' },
  camOff: { ja: '現在地オフ', en: 'Location off' },
  north: { ja: '北を上に', en: 'North up' },
  /** (a refusal sticks until Safari restarts: where to turn it back on) */
  compassDenied: { ja: '向きを表示するには、コンパスへのアクセスを許可してください', en: 'To show which way you face, allow access to the compass' },
  /** (its own line under compassDenied) */
  compassWhere: { ja: '設定 › アプリ › Safari › モーションと画面の向きのアクセス', en: 'Settings › Apps › Safari › Motion & Orientation Access' },
  compassCalib: { ja: '方位が不正確です。スマホを8の字に動かしてください', en: 'Heading is inaccurate. Move your phone in a figure 8' },
  hikeStart: { ja: '歩きはじめる', en: 'Start hiking' },
  /** (歩きはじめる's row: what hike mode shows) */
  hikeStartNote: { ja: 'のこり距離・到着時刻・ルート外れを表示', en: 'Shows the distance left, arrival time and going off the route' },
  hikeEnd: { ja: '終了', en: 'End' },
  /** (終了's banner, with 取り消す) */
  hikeEnded: { ja: 'ナビを終了しました', en: 'Navigation ended' },
  /** The hike's notification (map/notify.ts): its title, its body ({name} the trail, {time} 歩きはじめる's H:MM), and
   *  the once-a-phone line on an iPhone's Safari tab. */
  noteTitle: { ja: '登山中', en: 'Hiking' },
  noteBody: { ja: '{name}・{time} 出発', en: '{name} · started {time}' },
  noteInstall: { ja: '通知はホーム画面のアプリで表示されます', en: 'Notifications show in the Home Screen app' },
  hikeWalked: { ja: '歩いた', en: 'Walked' },
  hikeLeft: { ja: 'のこり', en: 'Left' },
  hikeUp: { ja: 'のぼり', en: 'Climb' },
  /** 到着's label: {goal}到着 ({goal}: 山頂 while the summit is ahead, else ゴール); its value {time}ごろ. */
  hikeSummit: { ja: '山頂', en: 'Summit' },
  hikeGoal: { ja: 'ゴール', en: 'Finish' },
  hikeArrive: { ja: '{goal}到着', en: '{goal} at' },
  hikeAbout: { ja: 'ごろ', en: '' },
  /** The arrival's unit when the track has no heights (its time by distance alone: H-06). */
  hikeByDist: { ja: '距離から', en: 'by distance' },
  /** (before the first fix: the plan's finish, its start moved too) */
  hikePlanned: { ja: '予定', en: 'plan' },
  wake: { ja: '画面をつけたままにする', en: 'Keep the screen on' },
  wakeNote: { ja: '電池の減りが早くなります', en: 'Uses more battery' },
  here: { ja: '現在地', en: 'You' },
  /** {n}: metres to 10 (「90m」), from 1,000 m km to a tenth (「1.2km」). */
  offRoute: { ja: 'ルートから{n}外れています', en: '{n} off the route' },
  /** A hike begun over 1 km from the route (the trailhead still ahead): neutral, not the alert. */
  toRoute: { ja: 'ルートまで{n}', en: '{n} to the route' },
  backOnRoute: { ja: 'ルートに戻りました', en: 'Back on the route' },
  /** No fix for a minute in hike mode (live.svelte.ts lost): the dot grey, the way not known. */
  lost: { ja: '位置が更新されていません（{n}分）', en: 'No location update for {n} min' },
  fork: { ja: '分岐', en: 'Junction' },
  forkIn: { ja: '分岐まで{n}m', en: 'Junction in {n} m' },
  forkDir: { ja: 'ルートは{dir}', en: 'The route goes {dir}' },
  /** (the route's way out too near another for a word: the map's thick line says it) */
  forkHl: { ja: 'ルートは地図の太線', en: 'The route: the thick line on the map' },
  dirRight: { ja: '右', en: 'right' },
  dirLeft: { ja: '左', en: 'left' },
  dirStraight: { ja: '直進', en: 'straight on' },
  thisRoute: { ja: 'このルート', en: 'This route' },
  refRoutes: { ja: '参考ルート', en: 'Other trails' },
  /** The trail's credits while its reference trails are loaded (ODbL: static/hiking/net/LICENSE). */
  attribOsm: { ja: '参考ルート：© OpenStreetMap contributors', en: 'Other trails: © OpenStreetMap contributors' },
  trackFailed: { ja: 'このコースの地図データを読み込めませんでした。', en: "Couldn't load this trail's map data." },
  locked: { ja: 'オンラインで開くと表示されます', en: 'Shows when opened online' },
  /** The list's share disc → 共有 (components/shares: a new share starts on トレイル). */
  share: { ja: '共有', en: 'Sharing' },
  /** A registered hike (user.ts; the form HikeForm.svelte): ＋'s sheet, the form, its errors, a hike's card. */
  add: { ja: 'コースを追加', en: 'Add a trail' },
  edit: { ja: 'コースを編集', en: 'Edit trail' },
  srcYamap: { ja: 'YAMAPのリンクから', en: 'From a YAMAP link' },
  srcGpx: { ja: 'GPXファイルから', en: 'From a GPX file' },
  srcManual: { ja: '手で入力', en: 'Enter by hand' },
  fUrl: { ja: 'YAMAPのリンク', en: 'YAMAP link' },
  urlHint: { ja: '活動日記かモデルコースの共有リンクを貼り付けます', en: "Paste an activity's or a model course's share link" },
  load: { ja: '読み込む', en: 'Load' },
  loading: { ja: '読み込み中…', en: 'Loading…' },
  fFile: { ja: 'GPXファイル', en: 'GPX file' },
  pickFile: { ja: 'ファイルを選ぶ', en: 'Choose a file' },
  fName: { ja: 'コース名', en: 'Name' },
  nameCheck: { ja: '人の名前が入っていないか確認してください', en: "Check that it holds no one's name" },
  fArea: { ja: 'エリア', en: 'Area' },
  fDate: { ja: '日付', en: 'Date' },
  fStatus: { ja: '状況', en: 'Status' },
  fNotes: { ja: 'メモ', en: 'Notes' },
  fHours: { ja: '時間', en: 'h' },
  fMins: { ja: '分', en: 'min' },
  required: { ja: '必須', en: 'Required' },
  clear: { ja: 'クリア', en: 'Clear' },
  needName: { ja: 'コース名を入力してください', en: 'Enter a name' },
  save: { ja: '保存', en: 'Save' },
  remove: { ja: '削除', en: 'Delete' },
  editBtn: { ja: '編集', en: 'Edit' },
  removeAsk: { ja: 'このコースを削除しますか？', en: 'Delete this trail?' },
  removed: { ja: 'コースを削除しました', en: 'Trail deleted' },
  dupe: { ja: 'このコースは登録済みです', en: 'This trail is already saved' },
  errBadLink: { ja: 'YAMAPの活動日記かモデルコースのリンクを貼ってください', en: 'Paste a YAMAP activity or model course link' },
  errNotFound: { ja: '見つかりませんでした（非公開の活動日記は読み込めません）', en: "Not found (a private activity can't be read)" },
  errOffline: { ja: 'オフラインです', en: "You're offline" },
  errCapped: { ja: '今日の読み込みの上限に達しました。明日もう一度お試しください', en: "Today's imports are used up. Try again tomorrow" },
  errTimeout: { ja: 'YAMAPから応答がありませんでした。もう一度お試しください', en: "YAMAP didn't answer. Try again" },
  errUpstream: { ja: 'YAMAPから読み込めませんでした。もう一度お試しください', en: "Couldn't read it from YAMAP. Try again" },
  errTooLarge: { ja: '軌跡が大きすぎて読み込めませんでした', en: 'The track is too large to read' },
  errOther: { ja: '読み込めませんでした。もう一度お試しください', en: "Couldn't load it. Try again" },
  errFigures: { ja: '数字を確認してください：{f}', en: 'Check the number: {f}' },
  errNotReady: { ja: 'まだ記録とつながっていません。少し待ってからもう一度お試しください', en: "Not connected to the record yet. Wait a moment and try again" },
  errSaveHike: { ja: '保存できませんでした。入力を確認してください', en: "Couldn't save it. Check what's entered" },
  errSaveTrack: { ja: 'このGPXの軌跡は保存できません（座標か標高が範囲外です）', en: "This GPX's track can't be saved (a coordinate or elevation is out of range)" },
  errSend: { ja: '保存できませんでした。もう一度お試しください', en: "Couldn't save it. Try again" },
  errGpx: { ja: 'GPXファイルを読み込めませんでした（軌跡が見つかりません）', en: "Couldn't read the GPX file (no track in it)" },
  useGpx: { ja: 'GPXファイルから追加', en: 'Add from a GPX file' },
  secRecord: { ja: '記録', en: 'Your hike' },
  /** The trail's photos (PhotoStrip, PhotoViewer: docs/hiking.md "Photos"). */
  secPhotos: { ja: '写真', en: 'Photos' },
  photoAdd: { ja: '写真を追加', en: 'Add photos' },
  photoAdding: { ja: '追加中…', en: 'Adding…' },
  photoNone: { ja: 'みんなで撮った写真をここに', en: 'Photos from the trail go here' },
  photoFail: { ja: '写真を読み込めませんでした', en: "Couldn't read that photo" },
  photoCover: { ja: 'リストの写真にする', en: 'Use on the list' },
  photoCoverOn: { ja: 'リストの写真', en: 'On the list' },
  photoCoverBack: { ja: 'もとの写真にもどす', en: 'Use the original photo' },
  photoCoverSet: { ja: 'リストの写真を変えました', en: 'List photo changed' },
  photoRemoved: { ja: '写真を削除しました', en: 'Photo deleted' },
  /** The viewer's label and each photo's alt: 「写真 2 / 5」. */
  photoOf: { ja: '写真', en: 'Photo' }
} satisfies Record<string, Required<L>>;

export const DIFF: Record<Diff, Required<L>> = {
  easy: { ja: '初級', en: 'Easy' },
  moderate: { ja: '中級', en: 'Moderate' },
  hard: { ja: '上級', en: 'Hard' },
  veryhard: { ja: '最上級', en: 'Very hard' }
};
/** The level's sticker (theme.css .sticker): 初級 sky, 中級 leaf, 上級 yuzu, 最上級 coral (the list's and the pin's card). */
export const DIFF_TONE: Record<Diff, string> = { easy: 'sky', moderate: 'leaf', hard: '', veryhard: 'hot' };
export const ROUTE: Record<Route, Required<L>> = { out: { ja: '往復', en: 'Out & back' }, loop: { ja: '周回', en: 'Loop' }, p2p: { ja: '縦走', en: 'Point to point' } };
export const DOGS: Record<Dogs, Required<L>> = { leashed: { ja: 'リード必須', en: 'Leashed' }, no: { ja: '不可', en: 'Not allowed' } };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Apr – Nov' → '4月〜11月' (ja); as written in English. */
export function fmtSeason(s: string, l: Locale): string {
  if (l !== 'ja') return s;
  return s.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (m) => `${MON.indexOf(m) + 1}月`).replace(/\s*[–-]\s*/g, '〜');
}

/** A trail's time, one precision on every card: a single time is an estimate to 5 min (約): '3 h 17 min' → '約3時間15分'
 *  (ja), '~3h 15m' (en); '6 h 1 min' → '約6時間'; a range as written: '10 – 13 h' → '10〜13時間' / '10–13h'. */
export function fmtTime(s: string, l: Locale): string {
  const one = s.match(/^~?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*min)?$/);
  if (one && (one[1] || one[2])) {
    const all = Math.round(((+(one[1] ?? 0)) * 60 + +(one[2] ?? 0)) / 5) * 5, h = Math.floor(all / 60), m = all % 60;
    return l === 'ja' ? `約${h ? `${h}時間` : ''}${m ? `${m}分` : ''}` : `~${[h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ')}`;
  }
  if (l !== 'ja') return s.replace(/\s*–\s*/g, '–').replace(/\s*h\b/g, 'h').replace(/\s*min\b/g, 'm');
  return s.replace(/~/g, '約').replace(/(\d+)\s*min/g, '$1分').replace(/(\d+)\s*h/g, '$1時間').replace(/\s*[–-]\s*/g, '〜').replace(/ /g, '');
}

/** Minutes → '2時間' / '39分' (ja), '2 h' / '39 min' (en). */
export function fmtDur(min: number, l: Locale): string {
  const h = Math.floor(min / 60), m = min % 60;
  if (l === 'ja') return (h ? `${h}時間` : '') + (m ? `${m}分` : '') || '0分';
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

/** Minutes from a to b ('h:mm'), wrapping past midnight. */
export const span = (a: string, b: string): number => (toMin(b) - toMin(a) + 1440) % 1440;

/** A party's size with its unit: '7人', '7 hikers'. */
export const fmtParty = (n: string, l: Locale): string => (l === 'ja' ? `${n}人` : `${n} hikers`);
