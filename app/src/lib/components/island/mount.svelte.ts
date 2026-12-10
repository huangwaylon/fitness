// onMount for the island's hooks (critters, care, finds), whose effects live in an `$effect.root` of their own rather
// than a component: `fn` once, untracked, its cleanup going with the root.
import { untrack } from 'svelte';

export const mount = (fn: () => void | (() => void)): void => {
  $effect(() => untrack(fn));
};
