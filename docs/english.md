# English Study

The menu's 英語 opens **English Study**: one real TV clip a day, ~15 min: watch, answer 6–8 questions with replays of
the exact segment, read short Japanese notes. Solo; the guest has its own progress. Code `app/src/lib/english/`
(strings `i18n.ts`). Copy casual (〜よう, 〜だよ, never です/ます) with sheet kanji; never red, ×, a sound, a score or a
percentage; nothing locked ([decisions](decisions.md#english-and-food-data)).

## Content
A clip (`types.ts` Clip, one file each in `clips/`) is an official YouTube video plus our lesson: segments, English
questions, Japanese notes (言っていること / 意味 / 迷いやすい点 / 使えるフレーズ), a `cue` for a second listen. A question
quotes one short line at most (*key words* starred); no audio ships. A question's `id` is never reused; `retired`
takes it out (never deleted).
- **The draw** (`draw.ts`, seeded by player, clip and play): 6–8 items, an easy B1 opening, one gist, ≤ 1 C1 and ≤ 1
  each of dictation, humor, predict, pragma; C2 only with ⚙ 難しめの質問を増やす (numbers in `draw.test.ts`).
- **The plan** (`plan.ts`, kept in `plan-order.ts`, `npm run english:plan`): one clip order on every phone, a slow ramp
  by ease, `// A2 LATE:` banks last, varied by show; new clips go after it.
- **Rules** (`clips.test.ts`; markers `// SKIP`, `// EXCLUDE`, `// SWEAR-OK`, `// CRUDE-OK`): written for an A2
  learner, B1 the bulk; 3 parallel choices, the key never the longest; distractors don't trap by echo (`// A2 RAMP`,
  the plan's first 30 banks: ≤ 1 distractor alone echoing the line). Notes never say 不正解, 間違い or 残念.
- **Checks**: `npm run english:checks [clip…]` (segments, starred words and gaps against the json3 word times in
  `english-captions/`; no crude or drug word played); `english:blind` (an LLM answers with no transcript; an item it
  gets right confidently is rewritten so listening decides; `blind.json`); `english:wpm`, `english:segs`.

## Data
vite.config.ts `english-data` builds from `clips/` **the index** (`catalog.ts` ClipMeta in plan order, `v` =
`clipHash`; nothing else imports `clips/`) and **a bank a clip** (`english/c/<id>.<v>.json`, scenes and transcript
added), fetched when its lesson opens; home prefetches today's, next, part-way and review banks. Cache
`island-english-v1`, never precached; the sheet's chunk ≤ 80 KB gzipped (`app/scripts/load-budget.ts`).

## The page
Tabs **ホーム · フレーズ · すごろく** ([sugoroku.md](sugoroku.md)), kept for the session; library, lesson, これまでの記録
and each tab's ⚙ (with the [speech test](speech-test.md) and 報告した内容) push over them
([design](design.md#navigation)); a lesson stays mounted and paused under what opens over it. /sugoroku and /speech
are pages whose 「‹ 英語」 goes back (`ui-state/leave.ts`).
- **The pill's dot** (`due.ts englishDue`): while today has no まとめ and the week is under 3 days; no push.
- **Home**: 今日の動画 (`dailyOf`; 別の動画にする skips it 14 days), 今週, これまでの記録, ライブラリ; もう一度, a finished
  clip with new questions at most weekly (`reviewOf`). A member sees the partner's line.
- **The library**: すべて, 短い動画 (≤ 2:30), by show; 場面で選ぶ (`collections.ts`).
- **Lesson**: the player pinned on top; 質問へ, ‹ 前へ / 次へ ›; 訳を見る records nothing; ツール (`StudySheet.svelte`):
  字幕, size, speed, あらすじ, セリフ, phrases, ⚑.
- **A miss**: the segment again, the `cue`, 答えを見る; a second miss shows 「答えはこれ」. ◎ first try, ○ second.
- **まとめ** writes the row ([Progress](#progress)) and lists scenes to hear again; ふりかえり replays them, records nothing.

## Catch the line
聞き取りチャレンジ (`catch.ts`, `CatchRound.svelte` over まとめ): ≤ 2 of the clip's lines not on the shelf yet, played
with no text; tap its tiles in the order heard. A tile out of order hops back, the next is placed and the line replays
at 0.75×; complete, it plays at full speed with its tiles lit in time, then its Japanese. The lines (`catch-build.ts`):
a question's `line`, one speaker's 3–10 words, timed from `english-captions/<video>.en.json3`. **Tiles are chunks**:
a weak word (a, the, to, of…) goes with the next, ≤ 6 tiles, so no tile is a sound an A2 ear can't hear alone. 1–2
distractors: a near pair (can/can't, him/them, is/was), never a homophone (to/too), else a word of another line.

## 聞けたセリフ
`shelf.ts`, per player on the phone (`island.english.caught`, never on the relay): each caught line as caught (it plays
offline, never shifts under a content edit) and how (the day, ×0.75, hints). It comes back 3, 7, then 21 days after
last met, ≤ 3 a day, first on home (`ShelfReturn`): full speed, no text, rebuilt from tiles. **聞けた only when caught
first try at full speed with no tile given** on a return (replays allowed; the lesson's own catch never counts): its
step moves on and the count grows; any other return comes back in 3 days, nothing said. The page (`Shelf.svelte`):
the count, then each line, its Japanese, how it was caught then and now, ▶ its segment.

## フレーズ
**The deck** (`catalog.ts deckOf`): a live B1 question's `use`, segment ≤ 15 s, one card per phrase, in `SHARDS` (12)
files ≤ 32 KB gzipped. The page (`deck.ts`): 5 a set, seeded, skipping today's and the next 2 plan clips.

## The player
youtube-nocookie over postMessage (no `iframe_api` script: CSP); a segment pauses 0.4 s past its end;
`referrerpolicy="strict-origin-when-cross-origin"` (`no-referrer` gets error 153); `playsinline`, our `Controls.svelte`.
**字幕** cycles オフ → 英語 → 日本語 (YouTube's tracks; we never render dialogue). Failures: `npm run logs -- --event
english.fail`.

## Scene summaries
場面のあらすじ: our own Japanese outline, a sentence every 10–20 s, never a line's words
(`lib/english/scenes/<video id>.json`, `scenes.test.ts`); one line at the playhead, never on a question card.

## Transcripts
セリフ: the full English text plus our Japanese (`lib/english/transcripts/<id>.en.json` / `.ja.json`, from the local
whisper pass `npm run english:transcripts`); text ships, audio never.

## Progress
A `listen` row (`gm` 'tv', `u` clip; `contract/listen.ts`) at まとめ (`f: 1`) or when left part-way after a minute;
`ms` is active time (≤ 90 s a question). Others see `{d, g, ms, gm, f?}`.
- A Tokyo day counts at a まとめ; **今週** three dots; never 0日, 途切れた, リセット, 残念.
- **The weeks' run** (`progress.ts runOf`): a 3+ day week adds one, a thin or one empty week holds, two empty end it
  silently. **これまで N本**: distinct clips. The partner sees today's done and the dots only.
- **これまでの記録** (`History.svelte`): my plays by month, answers and notes, never the pick.

## Flags
⚑ 報告 on a clip or question: a kind and a note (≤ 200) as an `eflag` event (`contract/eflag.ts`), anyone's. Review in
`relay/`: `npm run flags`, then `npm run flags -- done <id> fixed|kept "note"` (shown in 報告した内容).
