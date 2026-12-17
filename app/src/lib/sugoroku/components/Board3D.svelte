<script lang="ts">
  // 英語すごろく's 3D board on its own screen (docs/sugoroku.md "The 3D board"): the engine (board3d/, its
  // own chunk with three) on a canvas under the whole screen (full-bleed, never resized by a phase: `top` and `bottom`
  // are what the overlays cover, the camera framing the part between; `fork` a fork's choice), the players as their own characters (store/look.ts
  // lookOf, their villager pref). It follows the game: a stone of `shown` reached → a hop to it; whose `turn` → the
  // camera to them; `roll` (a new key) → the die tumbling onto its face; `cheer` (a new key) → their joy. No WebGL
  // (refused twice), or a context lost and not back in LOST_MS: `fallback` (the 2D board) in its place, logged once
  // (gl.lost, where sugoroku: the engine logs a loss and its restore itself). At its leave, how it ran (perf.sg).
  import { onMount, untrack, type Snippet } from 'svelte';
  import type { Player } from '../game.ts';
  import type { Board } from '../board.ts';
  import type { Board3D, Celebration } from '#lib/sugoroku/board3d/engine.ts';
  import { madeGL } from '#lib/components/rooms/madeGL.ts';
  import { lookOf } from '#lib/store/look.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { log } from '#lib/sync/log.ts';

  interface Props {
    /** The game's board (a new one: the engine made again, its {#key}). */
    board: Board;
    players: readonly Player[];
    shown: readonly number[];
    turn: number;
    roll: { n: number; key: number } | null;
    cheer: { k: number; kind: Celebration; key: number } | null;
    /** What the overlays cover (CSS px): the top bar and chips, the turn's sheet. */
    top: number;
    bottom: number;
    fork: boolean;
    /** The みんなで！ stones played (their tops a ことば's from then). */
    played: readonly number[];
    fallback: Snippet;
  }
  let { board: plan, players, shown, turn, roll, cheer, top, bottom, fork, played, fallback }: Props = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  /** The canvas's generation ({#key}): a new one for the engine's second ask (rooms/madeGL.ts). */
  let canvasGen = $state(0);
  let board: Board3D | null = $state.raw(null);
  let failed = $state(false);
  let alive = true;
  /** A lost context's wait for its restore before the 2D board (ms). */
  const LOST_MS = 3000;
  let lostT: ReturnType<typeof setTimeout> | undefined;
  /** To the 2D board, the 3D one let go of (its GPU memory back). */
  function fallBack(why: 'refused' | 'lost') {
    if (failed) return;
    failed = true;
    if (why === 'refused') log('gl.lost', { where: 'sugoroku', restored: false }, 2);
    board?.dispose();
    board = null;
  }
  const villagerOf = (w: Player['who']) => (w === 'G' ? week.view?.guest?.villager : week.view?.people[w].villager) ?? null;

  onMount(() => {
    if (!canvas) return;
    // (the canvas listened to: the one the board was made on, a second ask's new one)
    let el: HTMLCanvasElement | undefined;
    const onLost = () => (clearTimeout(lostT), (lostT = setTimeout(() => fallBack('lost'), LOST_MS)));
    const onBack = () => clearTimeout(lostT);
    // (the window's size: a phase never resizes the canvas, only its insets)
    const ro = new ResizeObserver(() => board?.resize());
    import('#lib/sugoroku/board3d/engine.ts')
      .then((m) => madeGL((c) => ((el = c), m.createBoard3D(c, untrack(() => plan))), { now: () => canvas, renew: () => void (canvasGen += 1) }, () => alive))
      .then((b) => {
        if (!alive) return b.dispose();
        board = b;
        el!.addEventListener('webglcontextlost', onLost);
        el!.addEventListener('webglcontextrestored', onBack);
        ro.observe(el!);
        b.resize();
        b.setInsets(untrack(() => top), untrack(() => bottom));
        b.setPlayers(untrack(() => players.map((p) => ({ who: p.who, look: lookOf(p.who), villager: villagerOf(p.who) }))));
        untrack(() => shown.forEach((s, k) => b.place(k, s)));
        b.focus(untrack(() => turn));
      })
      .catch(() => fallBack('refused'));
    return () => {
      alive = false;
      clearTimeout(lostT);
      el?.removeEventListener('webglcontextlost', onLost);
      el?.removeEventListener('webglcontextrestored', onBack);
      ro.disconnect();
      if (board) log('perf.sg', { ...board.stats() }, 1);
      board?.dispose();
      board = null;
    };
  });

  // a stone reached: a hop to it (the sheet walks `shown` a stone at a time)
  let last: number[] = [];
  $effect(() => {
    const b = board, now = [...shown];
    if (!b) return;
    untrack(() => {
      now.forEach((s, k) => {
        if (last[k] === undefined || last[k] === s) return;
        void b.walk(k, [s]);
      });
      last = now;
    });
  });
  $effect(() => void board?.focus(turn));
  $effect(() => void board?.setInsets(top, bottom));
  $effect(() => void board?.setFork(fork));
  const playedKey = $derived(played.join());
  $effect(() => {
    void playedKey;
    if (board) untrack(() => board!.setPlayed(played));
  });
  let rollKey = 0;
  $effect(() => {
    const r = roll, b = board;
    if (b && r && r.key !== rollKey) (rollKey = r.key), void b.roll(r.n);
  });
  let cheerKey = 0;
  $effect(() => {
    const c = cheer, b = board;
    if (b && c && c.key !== cheerKey) (cheerKey = c.key), b.celebrate(c.k, c.kind);
  });
</script>

{#if failed}
  {@render fallback()}
{:else}
  <div class="b3" data-sg-board3d>{#key canvasGen}<canvas bind:this={canvas}></canvas>{/key}</div>
{/if}

<style>
  .b3 { position: absolute; inset: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
</style>
