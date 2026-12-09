# 予定調整カレンダー

Chosen months (≤ 6) and names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of them
(pick only; the link is the capability). Record and `POST /share/mark`: [sharing](sharing.md); the
model `contract/calendar.ts` (rows packed a char a day; ≤ 62 cells a write, last writer wins).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`, viewer's and app's: the who row
(名前を選んで入力, or name ▾ and 入力 | 結果); the month (Monday first, 58 px rows: all in view at 375×667), a line
under its name only when offline or failed. A cell: its day (today ringed) and one thing: the ○ count or ◎, tinted
(results; answered with no ○ a soft 0, nobody blank; a past day a faint cell, its count soft, no tint), or my mark
(`Mark.svelte`, input). Under it: holidays, then the hint and まとめて入力 (input) or 候補日 (from today; every
day once all are past) and 入力状況's row (results). Input taps cycle ○ → △ → ✕ → blank; results taps open
`DayDetail`; the bar's title cut short is shown whole under it (`FullTitle`).

## Saving

Pending cells go 1.2 s after the last tap (62 a request, one in flight); unconfirmed cells lie over the reply.
Hidden or disposed: a keepalive of the cells not in flight or kept. Offline retries 5 / 15 / 60 s, then on
online, focus or a tap; busy (or a reply not ours) shows もう一度, retried once at 60 s; no timer runs hidden.
Stale reads once; bad drops; gone: the link's card. Reads on visible or focus (≥ 15 s apart) every 60 s
while touched in 3 min, never while writing.

## The viewer

`pub/calendar/CalendarShare.svelte`: the title bar (日本 | EN) over the board; `markWrite.ts` writes;
name and unsent cells in localStorage `cal:<FNV-1a of the token>` (storage.ts VIEWER), never the token. Opens on 結果
for a name with marks or none, else 入力.
