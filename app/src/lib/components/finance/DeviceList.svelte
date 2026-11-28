<script lang="ts">
  // つないだ端末 (docs/finance.md "Paired devices"): the devices paired by a code (the /money app, the desk), each with
  // whose it is, its label, when it paired and the day it was last used; 外す (asked once more, inline) removes it: the
  // relay refuses its token from its next request, and that app goes back to pairing. Members only (the guest has no
  // お金). In ホームに追加 (the island's お金 sheet) and the desk's 設定. `key`: the key to ask with (the desk's own).
  import '#lib/i18n/money.ts';
  import { onMount } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { PEOPLE } from '#lib/config/people.ts';
  import { localDateAt } from '#lib/contract/tokyo.ts';
  import { listDevices, monthDay, revokeDevice, type PairedDevice } from './devices.ts';
  import { t } from '#lib/i18n/index.ts';

  let { key }: { key?: string } = $props();
  let devices = $state.raw<PairedDevice[] | null>(null);
  let self = $state<string | null>(null);
  let failed = $state(false);
  /** The row asked to confirm its 外す, and the one being removed. */
  let asking = $state<string | null>(null);
  let busy = $state<string | null>(null);

  async function load(): Promise<void> {
    const r = await listDevices(key);
    failed = !r;
    if (r) (devices = r.devices), (self = r.self);
  }
  async function revoke(id: string): Promise<void> {
    busy = id;
    const ok = await revokeDevice(id, key);
    busy = null;
    asking = null;
    if (ok) devices = (devices ?? []).filter((d) => d.id !== id);
    else failed = true;
  }
  onMount(() => void load());
</script>

<section class="devs" data-fin-devices={devices ? devices.length : ''}>
  <h3 class="h">{t('fin.dev.title')}</h3>
  {#if failed}<p class="soft" role="alert" data-fin-devices-fail><Phrases text={t('fin.dev.fail')} /></p>{/if}
  {#if devices && !devices.length}<p class="soft"><Phrases text={t('fin.dev.none')} /></p>{/if}
  {#if devices?.length}
    <ul class="list">
      {#each devices as d (d.id)}
        <li class="dev" data-fin-device={d.id}>
          <span class="txt">
            <b>{d.label}{#if d.id === self}<small class="me">{t('fin.dev.self')}</small>{/if}</b>
            <small>{t('fin.dev.meta', { who: PEOPLE[d.who].villager, made: monthDay(localDateAt(d.made)), seen: monthDay(d.seen) })}</small>
          </span>
          {#if asking === d.id}
            <button type="button" class="chip s no" data-fin-device-no data-sfx="tick" onclick={() => (asking = null)}>{t('fin.dev.no')}</button>
            <button type="button" class="chip s danger" data-fin-device-yes aria-disabled={busy === d.id} data-sfx="confirm" onclick={() => busy !== d.id && void revoke(d.id)}>{t('fin.dev.yes')}</button>
          {:else}
            <button type="button" class="chip s" data-fin-device-revoke data-sfx="tick" onclick={() => (asking = d.id)}>{t('fin.dev.revoke')}</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .devs { display: grid; gap: 8px; }
  .h { margin: 0; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .soft { margin: 0; color: var(--text-soft); font: 700 var(--fs-s)/1.4 var(--font-ui); }
  .list { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
  .dev { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  .txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .txt b { font: 700 var(--fs-body)/1.3 var(--font-ui); overflow-wrap: anywhere; }
  .txt small { font: 600 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .me { margin-left: 6px; color: var(--leaf-text); }
  .danger { color: var(--coral-text); }
</style>
