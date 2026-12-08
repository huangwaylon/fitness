<script lang="ts">
  // ずかん (docs/design.md "Zukan") as 設定's levels (panel/SettingsSheet.svelte): `kind` null, one row per kind with how
  // many either of us has found (ZukanCard; a row opens that kind: `onopen`), else that kind's page (Zukan.svelte) or the
  // cast's (Cast). Its own chunk, loaded as 図鑑's row is touched. The guest's phone has it too (a shared museum, the
  // guest's finds under its name).
  import ZukanCard from './ZukanCard.svelte';
  import Zukan from './Zukan.svelte';
  import Cast from './Cast.svelte';
  import type { ZukanKind } from './zukan.ts';
  import type { PersonId, Who } from '#lib/types.ts';
  import { findsView } from '#lib/model/finds.ts';
  import { zukanTotals } from '#lib/model/tally.ts';
  import { week } from '#lib/store/week.svelte.ts';

  let { kind, onopen }: { kind: ZukanKind | 'cast' | null; onopen: (k: ZukanKind | 'cast') => void } = $props();

  const m = $derived(week.model);
  const view = $derived(week.view);
  const me = $derived<PersonId>(view?.me ?? 'A');
  const partner = $derived<PersonId>(view?.partner ?? 'B');
  // the three (each entry credited to who found it: the guest's under its own name): the guest's phone itself first,
  // a member's lists the guest once it has found or caught anything
  const guestFound = $derived(!!m && (m.state.finds.some((f) => f.person === 'G') || m.state.tallies.some((r) => r.person === 'G') || (m.state.ledgers?.G?.z?.v as unknown[] | undefined)?.length));
  const order = $derived<Who[]>(view?.viewer === 'G' ? ['G', 'A', 'B'] : guestFound ? [me, partner, 'G'] : [me, partner]);
  const names = $derived<Record<Who, string>>({ A: view?.people.A.villagerName ?? 'A', B: view?.people.B.villagerName ?? 'B', G: view?.guest.villagerName ?? 'G' });
  const villagers = $derived<Record<Who, string | null>>({ A: view?.people.A.villager ?? null, B: view?.people.B.villager ?? null, G: view?.guest.villager ?? null });
  const finds = $derived(m ? findsView(m.state) : null);
</script>

<div class="zl" class:fill={kind !== null && kind !== 'cast'} data-zukan-sheet data-zukan-level={kind ?? 'kinds'}>
  {#if m && finds}
    {#if kind === 'cast'}
      <Cast />
    {:else if kind}
      <Zukan {kind} {finds} counts={zukanTotals(m.state)} {order} {names} {villagers} />
    {:else}
      <ZukanCard {finds} onopen={(k) => onopen(k)} oncast={() => onopen('cast')} />
    {/if}
  {/if}
</div>

<style>
  .zl { display: grid; gap: 12px; }
  /* a kind's page pins its head and scrolls its own grid (to the bottom edge) */
  .zl.fill { flex: 1; min-height: 0; display: flex; flex-direction: column; }
</style>
