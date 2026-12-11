// The snowball throw's instance while the island has one (snowThrow.svelte.ts sets it, in winter): what the phrase
// picker's ❄ chip asks (SayPicker, the throw's VoiceOver path). Its own small module, so the picker's chunk doesn't
// carry the throw's.

/** Who a throw now would go to (the nearest in reach, its name), and the throw (a word over my villager when none is). */
export type Throw = { target(): { name: string } | null; throwNearest(): void };
export const throwUi = $state<{ api: Throw | null }>({ api: null });
