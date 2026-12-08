// How each guide trail (trails.ts) is reached from central Tokyo: the modes that work, the usual route, a rough
// one-way door time, and the season's catches. Researched 2026-12-08 (Wikipedia JA and general knowledge; the
// operators' own pages were not reachable), so every entry stays `confirmed: false` until the user checks it.
// The Washington eight are a flight to Seattle (SEA) and a hire car; their note gives the drive from Seattle.
import type { L } from '#lib/travel/types.ts';

/** @public (the trail sheet) */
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
  'fuji-yoshida': {
    modes: ['train', 'car'],
    route: {
      en: 'Shinjuku → Kawaguchiko (Fuji Excursion limited express, or JR Chūō Line to Ōtsuki + Fujikyū Line) → Fujikyū bus to the Subaru Line 5th Station',
      ja: '新宿→河口湖（特急富士回遊、または中央線で大月→富士急行線）→富士急バスで富士スバルライン五合目'
    },
    minutes: 180,
    note: {
      en: 'Also a direct highway bus Busta Shinjuku → 5th Station (≈2 h 35 min, climbing season). By car: Chūō Expwy to Kawaguchiko IC; private cars are barred from the Subaru Line in the climbing season (2024: Jul 10 – Sep 10): park at Fujisan Parking and take the shuttle.',
      ja: 'バスタ新宿から五合目への直行高速バスもあり（約2時間35分、登山シーズン）。車は中央道 河口湖ICへ。登山シーズンは富士スバルラインがマイカー規制（2024年は7/10〜9/10）、富士山パーキングからシャトルバス。'
    },
    confirmed: false
  },
  'kinpu-odarumi': {
    modes: ['car', 'train'],
    route: {
      en: 'Chūō Expwy to Katsunuma IC → Makioka → Kawakami-Makioka forest road to Odarumi Pass',
      ja: '中央道 勝沼IC→牧丘→県営林道 川上牧丘線で大弛峠'
    },
    minutes: 210,
    note: {
      en: 'The forest road closes for winter (Yamanashi side about early Dec – late May) and after storms; the pass lot fills on weekends. No car: Shinjuku → Enzan (limited express Kaiji, ≈1 h 30 min), then Eiwa Kōtsū bus to the pass: weekends and holidays only, Jun 1 – Labour Thanksgiving Day, reservation needed.',
      ja: '林道は冬期閉鎖（山梨側はおおむね12月上旬〜5月下旬）、大雨でも通行止めに。週末は峠の駐車場が早く満車。車なしなら新宿→塩山（特急かいじ約1時間30分）、栄和交通バスで大弛峠へ（6/1〜勤労感謝の日の土日祝のみ・要予約）。'
    },
    confirmed: false
  },
  utsukushigahara: {
    modes: ['car', 'train', 'shinkansen'],
    route: {
      en: 'Chūō Expwy / Nagano Expwy to Matsumoto IC → Utsukushigahara Onsen → Takeishi Pass road to the Nature Conservation Center',
      ja: '中央道・長野道 松本IC→美ヶ原温泉→武石峠経由で美ヶ原自然保護センター'
    },
    minutes: 225,
    note: {
      en: 'The plateau roads close in winter (about mid-Nov – late Apr). No car: Shinjuku → Matsumoto (limited express Azusa, ≈2 h 40 min), then the Alpico bus to the Nature Conservation Center (reservation; weekends Jun – Sep, daily mid-Jul – late Aug), ≈4 h 30 min in all. Or Hokuriku Shinkansen to Ueda and the seasonal sightseeing bus to the roadside station at the trail\'s other end.',
      ja: '高原への道路は冬期閉鎖（おおむね11月中旬〜4月下旬）。車なしなら新宿→松本（特急あずさ約2時間40分）、アルピコの美ヶ原自然保護センター行きバス（予約制、6〜9月の土日祝・7月中旬〜8月下旬は毎日）で計約4時間30分。北陸新幹線で上田へ出て、コースの反対側の道の駅 美ヶ原高原へ行く季節運行の観光バスも。'
    },
    confirmed: false
  },
  'akagi-kurobi': {
    modes: ['car', 'shinkansen', 'train'],
    route: {
      en: 'Kan-etsu Expwy to Maebashi IC (or Akagi IC) → Prefectural Rd 4 up to Lake Ōnuma, Onoko parking',
      ja: '関越道 前橋IC（または赤城IC）→県道4号で赤城大沼、おのこ駐車場'
    },
    minutes: 150,
    note: {
      en: 'No car: Jōetsu/Hokuriku Shinkansen to Takasaki, JR Ryōmō Line to Maebashi (or the Takasaki Line all the way, ≈2 h), then the Kan-etsu bus to Akagi (direct Jun – Oct, else change at Fujimi Onsen), ≈3 h in all. Icy roads in winter: snow tyres.',
      ja: '車なしなら上越・北陸新幹線で高崎、両毛線で前橋へ（高崎線で直通なら約2時間）、関越交通バスで赤城山へ（6〜10月は直通、それ以外は富士見温泉で乗り換え）、計約3時間。冬は道路が凍結、スタッドレスタイヤを。'
    },
    confirmed: false
  },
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
  'ono-yama': {
    modes: ['train', 'car'],
    route: {
      en: 'Shinjuku → Shin-Matsuda (Odakyū express) → walk to JR Matsuda → JR Gotemba Line to Yaga; back from Yamakita',
      ja: '新宿→新松田（小田急線 急行）→徒歩でJR松田駅→JR御殿場線で谷峨。帰りは山北駅から'
    },
    minutes: 120,
    note: {
      en: 'The Gotemba Line runs one or two trains an hour. By car: Tōmei Expwy to Ōi-Matsuda IC (≈1 h 15 min), park at Yamakita and ride one stop up to Yaga.',
      ja: '御殿場線は1時間に1〜2本。車なら東名 大井松田ICまで約1時間15分、山北駅周辺に駐車して谷峨まで1駅電車で。'
    },
    confirmed: false
  }
};

/** A guide trail's way there from Tokyo, if it has one. */
export const accessOf = (slug: string): Access | undefined => ACCESS[slug];
