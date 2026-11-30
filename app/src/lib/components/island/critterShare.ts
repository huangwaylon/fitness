// The critters in the shared world (critters.svelte.ts; docs/design.md "Shared world"): a catch claimed on the relay
// (first wins), whose a critter is, and how the partner's catch reads on its line. Plain functions over the world store.
import { world as shared } from '#lib/store/world.svelte.ts';
import { caught } from '#lib/sync/world-day.ts';
import { findArt } from '#lib/world/beach.ts';
import { critterArt } from '#lib/world/critterBits.ts';
import type { Catch } from '#lib/world/critters.ts';
import type { How } from '#lib/contract/live-protocol.ts';

/** Claim a shared critter as mine (`how`: caught by, or `flee`: it got away): false when the partner has it already
 *  (first wins). A critter without a shared id (a dev hook's) is always mine. */
export function claim(cid: string | undefined, what: string, x: number, z: number, how: How): boolean {
  if (!cid) return true;
  return shared.share({ kind: 'catch', what, id: cid, at: [Math.round(x), Math.round(z)], how }).fresh;
}
/** Still mine when its moment comes: the partner's claim may have reached the relay first. */
export const stillMine = (cid?: string) => !cid || (caught(shared.day, cid)?.who ?? shared.me) === shared.me;
/** The partner has it (caught, or it got away from them). */
export const theirs = (cid?: string) => !!cid && !stillMine(cid);

/** What a shared catch's line names (`sea`: the sea creatures' table, once loaded). */
export const nameOf = (what: string, how: How | undefined, sea: object | null) =>
  what === 'pearl' ? 'beach.name.pearl' : how === 'dive' || (sea && what in sea) ? `sea.name.${what}` : `critter.name.${what}`;
/** And shows. */
export const artOf = (what: string) => (what === 'pearl' ? findArt('pearl') : critterArt(what as Catch));
export const verbOf = (how?: How) => (how === 'rod' ? 'fished' : how === 'dive' ? 'dived' : how === 'dig' ? 'dug' : 'caught') as 'fished' | 'dived' | 'dug' | 'caught';
