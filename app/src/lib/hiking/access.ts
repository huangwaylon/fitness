// How each guide trail (trails.ts) is reached from central Tokyo: the modes that work, the usual route, a rough
// one-way door time, and the season's catches. The Japan six were checked 2026-12-08 against the operators' and
// prefectures' pages and NAVITIME (sources above each entry; car times are the official "from the IC" figures plus
// the run out of Tokyo), but every entry stays `confirmed: false` until the user checks it.
// The Washington eight are a flight to Seattle (SEA) and a hire car; their note gives the drive from Seattle.
import type { L } from '#lib/travel/types.ts';

/** @public (AccessBadges.svelte) */
export type AccessMode = 'car' | 'shinkansen' | 'train' | 'flight';

export interface Access {
  modes: AccessMode[];
  /** primary mode first */
  route: L;
  /** one-way from central Tokyo, minutes; null for US */
  minutes: number | null;
  note?: L;
  /** false until the user confirms it */
  confirmed: boolean;
}

const us = (drive: string, driveJa: string, note?: L): Access => ({
  modes: ['flight', 'car'],
  route: { en: `Fly Tokyo → Seattle (SEA), then drive ${drive}`, ja: `東京→シアトル（SEA）へ飛行機、そこから車で${driveJa}` },
  minutes: null,
  note,
  confirmed: false
});

export const ACCESS: Record<string, Access> = {
  'lake-22': us('about 1 h 15 min (Mountain Loop Hwy)', '約1時間15分（マウンテンループ・ハイウェイ）', {
    en: 'Northwest Forest Pass for the trailhead lot.',
    ja: '登山口の駐車場はノースウエスト・フォレストパスが必要。'
  }),
  'snow-lake': us('about 1 h (I-90 to Alpental)', '約1時間（I-90でアルペンタルへ）', {
    en: 'Northwest Forest Pass; the lot fills early on weekends.',
    ja: 'ノースウエスト・フォレストパスが必要。週末は駐車場が早く埋まります。'
  }),
  'lake-valhalla': us('about 2 h (US-2 past Stevens Pass, Smithbrook Rd)', '約2時間（US-2でスティーブンスパスの先、スミスブルック林道）', {
    en: 'Smithbrook Rd is unpaved and snowed in through spring.',
    ja: 'スミスブルック林道は未舗装で、春まで雪で閉ざされます。'
  }),
  'talapus-lake': us('about 1 h (I-90 exit 45)', '約1時間（I-90の45番出口）'),
  'mount-pilchuck': us('about 1 h 30 min (Mountain Loop Hwy, Mount Pilchuck Rd)', '約1時間30分（マウンテンループ・ハイウェイ、ピルチャック林道）', {
    en: 'The access road is rough and closed by snow in winter.',
    ja: 'アクセス林道は路面が悪く、冬は雪で通行止め。'
  }),
  'bridal-veil': us('about 1 h (US-2 to Gold Bar)', '約1時間（US-2でゴールドバーへ）'),
  'skyline-loop': us('about 2 h 30 min (to Paradise, Mt. Rainier NP)', '約2時間30分（レーニア山国立公園のパラダイスへ）', {
    en: 'Park entry fee; a timed-entry reservation in summer (recent seasons).',
    ja: '国立公園の入園料が必要。夏は時間指定の入園予約（近年）。'
  }),
  enchantments: us('about 2 h 30 min (to Leavenworth, Stuart Lake trailhead)', '約2時間30分（レブンワースのスチュアートレイク登山口へ）', {
    en: 'Day-use permit (overnight by lottery); a car shuttle between the Stuart Lake and Snow Lakes trailheads.',
    ja: '日帰り許可証が必要（宿泊は抽選）。スチュアートレイクとスノーレイクス両登山口間は車の回送が必要。'
  }),
  // checked 2026-12-08: https://www.fujisan-climb.jp/season/ https://www.fujisan-climb.jp/things-to-know-before-climbing
  // https://www.fujisan-climb.jp/faq https://bus.fujikyu.co.jp/highway/fujisan/shinjuku/
  // https://www.fujikyubus.co.jp/pdf/FujiyoshidaAreaTimetable_1.pdf https://www.navitime.co.jp/transfer/ (新宿→河口湖)
  'fuji-yoshida': {
    modes: ['train', 'car'],
    route: {
      en: 'Shinjuku → Kawaguchiko (Fuji Excursion limited express ≈2 h, or JR Chūō Line to Ōtsuki + Fujikyū Line ≈2 h 35 min) → Fujikyū bus to the Subaru Line 5th Station (≈50 min)',
      ja: '新宿→河口湖（特急富士回遊 約2時間、または中央線で大月→富士急行線 約2時間35分）→富士急バスで富士スバルライン五合目（約50分）'
    },
    minutes: 180,
    note: {
      en: 'Trail open Jul 1 – Sep 10 (2026); book online and pay the ¥4,000 fee; the 5th-Station gate is shut 2 pm – 3 am except to hut guests. Also a direct highway bus Busta Shinjuku → 5th Station (≈2 h 30 min, summer only, reserved seats from a month ahead). By car: Chūō Expwy to Kawaguchiko IC; private cars are barred from the Subaru Line in the climbing season (2026: Jul 3 6 pm – Sep 10 6 pm): park at Fujisan Parking and take the shuttle.',
      ja: '開山は7/1〜9/10（2026年）。事前にネット予約、通行料4,000円。五合目ゲートは山小屋宿泊者を除き14時〜翌3時は閉鎖。バスタ新宿から五合目への直行高速バスもあり（約2時間30分、夏期のみ、座席指定で1か月前から予約）。車は中央道 河口湖ICへ。登山シーズンは富士スバルラインがマイカー規制（2026年は7/3 18時〜9/10 18時）、富士山パーキングからシャトルバス。'
    },
    confirmed: false
  },
  // checked 2026-12-08: https://www.pref.yamanashi.jp/rindoujyouhou/kisei.php?id=61
  // https://www.yamanashishi-kankou.com/nature/kobushi_oodarumi/ https://ja.wikipedia.org/wiki/大弛峠
  // https://www.navitime.co.jp/transfer/ (新宿→塩山)
  'kinpu-odarumi': {
    modes: ['car', 'train'],
    route: {
      en: 'Chūō Expwy to Katsunuma IC (≈1 h 15 min) → Makioka → Kawakami-Makioka forest road to Odarumi Pass (≈1 h 40 min from the IC)',
      ja: '中央道 勝沼IC（約1時間15分）→牧丘→県営林道 川上牧丘線で大弛峠（ICから約1時間40分）'
    },
    minutes: 180,
    note: {
      en: 'The forest road closes for winter: this year from Nov 20 (early, for snow) to about mid-May 2027 (usually early Dec – late May), and after storms; no vehicles of 11 seats or more. The small pass lot fills early on weekends. No car: Shinjuku → Enzan (limited express, ≈1 h 25 min), then Eiwa Kōtsū\'s shared bus / taxi to the pass (≈1 h 30 min): weekends and holidays only, Jun 1 – Labour Thanksgiving Day, reservation needed.',
      ja: '林道は冬期閉鎖：今季は積雪で早まり11/20から2027年5月中旬ごろまで（例年は12月上旬〜5月下旬）。大雨でも通行止めに。11人乗り以上の車は通行不可。峠の駐車場は小さく、週末は早く満車。車なしなら新宿→塩山（特急 約1時間25分）、栄和交通の乗合バス・乗合タクシーで大弛峠へ（約1時間30分、6/1〜勤労感謝の日の土日祝のみ・要予約）。'
    },
    confirmed: false
  },
  // checked 2026-12-08: https://www.utsukushigahara-bus.net/ (run by Alpico Taxi: https://www.alpico.co.jp/taxi/company/)
  // https://ueda-utsukushi-bus.net/ https://visitmatsumoto.com/news/detail_43.html
  // https://www.navitime.co.jp/transfer/ (新宿→松本, 東京→上田)
  utsukushigahara: {
    modes: ['train', 'shinkansen', 'car'],
    route: {
      en: 'Shinjuku → Matsumoto (limited express Azusa, ≈2 h 40 min) → the Utsukushigahara direct bus (Alpico Taxi) from the Alps exit to the Nature Conservation Center (≈1 h 20 min, reserve ahead)',
      ja: '新宿→松本（特急あずさ 約2時間40分）→松本駅アルプス口から信州美ヶ原高原直行バス（アルピコタクシー運行・約1時間20分・予約制）で美ヶ原自然保護センター'
    },
    minutes: 255,
    note: {
      en: 'The bus runs twice a day (Matsumoto 8:15 and 13:15; back 11:15 and 16:00), 2026: weekends and holidays Jun 6 – Oct 12, daily Jul 13 – Aug 31. Book online from a month ahead up to 15 min before; card only. The first train from Tokyo reaches Matsumoto after the 8:15 bus, and the walk (≈6 h) needs the 9:35 – 16:00 window: stay in Matsumoto the night before. Same-day from Tokyo: Hokuriku Shinkansen to Ueda (≈1 h 30 min) and the Ueda bus (8:35 → 10:00, back 16:30; no booking; 2026: weekends and holidays Jul 25 – Sep 23) to the roadside station at the trail\'s other end, walking it from there. By car: Nagano Expwy Matsumoto IC; the plateau roads close in winter (2026–27: Nov 18 – Apr 20).',
      ja: 'バスは1日2往復（松本駅8:15・13:15発、帰り11:15・16:00発）、2026年は6/6〜10/12の土日祝と7/13〜8/31の毎日。乗車1か月前から発車15分前までネット予約、カード決済のみ。東京からの始発でも松本着は8:15発に間に合わず、約6時間のコースには9:35〜16:00の便が必要なので、前夜は松本泊に。日帰りなら北陸新幹線で上田（約1時間30分）、上田駅からの美ヶ原高原観光バス（8:35→10:00、帰り16:30発、予約不要、2026年は7/25〜9/23の土日祝）でコースの反対側の道の駅 美ヶ原高原へ行き、そこから歩く。車なら長野道 松本IC から（高原への道路は冬期閉鎖、2026〜27年は11/18〜4/20）。'
    },
    confirmed: false
  },
  // checked 2026-12-08: https://kan-etsu.net/publics/index/42/ (+ its summer/winter timetable PDFs)
  // https://www.maebashi-cvb.com/feature/akagi-winter https://www.navitime.co.jp/transfer/ (新宿→前橋)
  'akagi-kurobi': {
    modes: ['car', 'shinkansen', 'train'],
    route: {
      en: 'Kan-etsu Expwy to Maebashi IC (or Akagi IC) → Prefectural Rd 4 up to Lake Ōnuma (≈50 min from Maebashi), Onoko parking',
      ja: '関越道 前橋IC（または赤城IC）→県道4号で赤城大沼（前橋から約50分）、おのこ駐車場'
    },
    minutes: 150,
    note: {
      en: 'No car: Jōetsu/Hokuriku Shinkansen to Takasaki, JR Ryōmō Line to Maebashi (≈1 h 35 min from Shinjuku; the Takasaki Line all the way ≈2 h 20 min), then the Kan-etsu Kōtsū bus to Akagi: a direct express on weekends and holidays all year (Maebashi 8:45 → Akagi Hiroba-mae 9:50; back 13:40 and 16:40), other runs change at Fujimi Onsen; ≈3 h in all. Icy roads in winter: snow tyres.',
      ja: '車なしなら上越・北陸新幹線で高崎、両毛線で前橋へ（新宿から約1時間35分、高崎線で直通なら約2時間20分）、関越交通バスで赤城山へ（土日祝は通年で直通の急行便、前橋駅8:45→あかぎ広場前9:50、帰り13:40・16:40発。ほかの便は富士見温泉で乗り換え）、計約3時間。冬は道路が凍結、スタッドレスタイヤを。'
    },
    confirmed: false
  },
  // checked 2026-12-08: https://www.navitime.co.jp/transfer/ (新宿→武蔵五日市, Sat 8:00: 1 h 10 – 1 h 14 min)
  'akigawa-shiroyama': {
    modes: ['train', 'car'],
    route: {
      en: 'Shinjuku → Haijima (JR Chūō / Ōme Line) → JR Itsukaichi Line to Musashi-Itsukaichi; weekends the Holiday Rapid Akigawa runs through',
      ja: '新宿→拝島（JR中央線・青梅線）→JR五日市線で武蔵五日市。土休日はホリデー快速あきがわが直通'
    },
    minutes: 75,
    note: {
      en: 'By car: Ken-Ō Expwy to Akiruno IC, ≈1 h 15 min; park near the station (the walk starts and ends there).',
      ja: '車なら圏央道 あきる野ICで約1時間15分。駅の近くに駐車（駅から歩いて駅へ戻るコース）。'
    },
    confirmed: false
  },
  // checked 2026-12-08: https://www.navitime.co.jp/transfer/ (新宿→谷峨, Sat 8:00–9:00: 1 h 39 – 1 h 47 min via 新松田/松田)
  'ono-yama': {
    modes: ['train', 'car'],
    route: {
      en: 'Shinjuku → Shin-Matsuda (Odakyū express) → walk to JR Matsuda → JR Gotemba Line to Yaga; back from Yamakita',
      ja: '新宿→新松田（小田急線 急行）→徒歩でJR松田駅→JR御殿場線で谷峨。帰りは山北駅から'
    },
    minutes: 105,
    note: {
      en: 'The Gotemba Line runs one or two trains an hour. By car: Tōmei Expwy to Ōi-Matsuda IC (≈1 h 15 min), park at Yamakita and ride one stop up to Yaga.',
      ja: '御殿場線は1時間に1〜2本。車なら東名 大井松田ICまで約1時間15分、山北駅周辺に駐車して谷峨まで1駅電車で。'
    },
    confirmed: false
  }
};

/** A guide trail's way there from Tokyo, if it has one. */
export const accessOf = (slug: string): Access | undefined => ACCESS[slug];
