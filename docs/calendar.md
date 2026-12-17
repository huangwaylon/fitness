# 予定調整カレンダー

A scheduling calendar we share with friends: chosen months (≤ 6) and names we set (≤ 30). Friends open the link and
mark days ○ · △ · ✕ as one of the names (pick only; the link is the capability). Record and `POST /share/mark`:
[sharing](sharing.md); the model `contract/calendar.ts` (rows packed a char a day; ≤ 62 cells a write, last writer
wins).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`. Results are home, input a task:
名前を選んで入力 (a pick enters), or name ▾ and one slot, 入力する / 入力を変更 → 完了 (sends now, 「n日を入力しました」;
other exits lose nothing). The month: 58 px rows, in view at 375×667; a line under its name only offline or failed.
A cell: its day (today ringed) and the ○ count or ◎, tinted (results; no ○ a soft 0, nobody blank; past days faint),
or my mark (`Mark.svelte`). Under it: holidays, then the hint and この月をまとめて's chips (input) or 候補日 (from
today; all once past) and 入力状況 (results). Input taps cycle ○ → △ → ✕ → blank; results taps open `DayDetail`; the
app's link row hides while marking; `FullTitle` shows a cut title whole.

## Saving

Pending cells go 1.2 s after the last tap (62 a request, one in flight); unconfirmed cells lie over the reply. Hidden
or disposed: a keepalive of the cells not in flight or kept (taken after the close, its cells still leave the
store: never resent over a newer mark). Offline retries 5 / 15 / 60 s, then on online, focus or
a tap; busy (or a reply not ours) shows もう一度, retried once at 60 s; no timer runs hidden. Stale reads once; bad
drops; gone: the link's card. Reads on visible or focus (≥ 15 s apart) and every 60 s while touched in the last
3 min, never while writing.

## The viewer

`pub/calendar/CalendarShare.svelte`: the title bar (日本 | EN) over the board, opening on results; `markWrite.ts`
writes; the name and unsent cells in localStorage `cal:<FNV-1a of the token>` (`storage.ts` `VIEWER`), never the
token.
