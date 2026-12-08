// 英語すごろく's invitation (docs/sugoroku.md "Online"): the banner's state, always loaded (ToastHost shows it on every
// screen, components/InviteBanner.svelte); online.svelte.ts decides it (online.ts invited). 参加 or ✕ answers it, by
// game id on this phone (DEVICE.sugorokuAnswered): never asked again.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import type { Who } from '#lib/types.ts';
import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
import { closeSheets } from '#lib/ui-state/lazySheet.svelte.ts';
import { routeOf } from '#lib/ui-state/paths.ts';
import { i18n } from '#lib/i18n/index.ts';

/** The game asking (its id), who started it, and the banner's words. */
export interface Invitation { g: string; who: Who; text: string; join: string }

/** The banner's words: here, not in the game's string table (i18n.ts), which then stays out of every launch. */
const WORDS = { text: { ja: '{name}が英語すごろくを始めたよ', en: '{name} started English Sugoroku' }, join: { ja: '参加', en: 'Join' } } as const;
export function inviteWords(name: string): Pick<Invitation, 'text' | 'join'> {
  const l = i18n.locale === 'en' ? 'en' : 'ja';
  return { text: WORDS.text[l].replace('{name}', name), join: WORDS.join[l] };
}

export const invite = $state<{ cur: Invitation | null; answered: string[] }>({ cur: null, answered: [] });

/** The games answered on this phone, as kept. */
export function readAnswered(): string[] {
  const a = readJson<unknown>(localKV(), DEVICE.sugorokuAnswered);
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
}

/** ✕ (and 参加): this game's invitation gone for good on this phone. */
export function answer(g: string): void {
  invite.answered = [...invite.answered.filter((x) => x !== g), g].slice(-20);
  writeJson(localKV(), DEVICE.sugorokuAnswered, invite.answered);
  if (invite.cur?.g === g) invite.cur = null;
}

/** 参加: every sheet closed first (none open again on the way back), then straight into the game's own screen
 *  (/sugoroku?m=online, the page's query kept: ?demo, the e2e's hooks). From this phone's own game there, in its place
 *  (its 「‹ 英語」 then still one step back to the island: ui-state/leave.ts). */
export function join(): void {
  const g = invite.cur?.g;
  if (!g) return;
  answer(g);
  closeSheets();
  const q = new URLSearchParams(location.search);
  q.set('m', 'online');
  void goto(`${resolve('/sugoroku')}?${q}`, { replace: routeOf(location.pathname) === '/sugoroku' });
}
