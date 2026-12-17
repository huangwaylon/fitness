// The full-height sheets up (ui.up: the island hidden and the rooms paused while any is in it, roomScreen.svelte.ts):
// a sheet joins two frames after it shows, and only if it is still open on the page then (review I2UI-01).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ui } from './ui.svelte.ts';

describe('ui.upWhenShown', () => {
  let frames: FrameRequestCallback[] = [];
  const frame = () => {
    const now = frames;
    frames = [];
    for (const f of now) f(0);
  };
  beforeEach(() => {
    ui.up = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  });
  afterEach(() => {
    frames = [];
    vi.unstubAllGlobals();
  });
  const dialog = () => ({ open: true, isConnected: true }) as HTMLDialogElement & { open: boolean; isConnected: boolean };

  it('joins once its first frame is out (two frames on), once', () => {
    const d = dialog();
    ui.upWhenShown(d, 7);
    frame();
    expect(ui.up).toEqual([]);
    frame();
    expect(ui.up).toEqual([7]);
    ui.upWhenShown(d, 7);
    frame();
    frame();
    expect(ui.up).toEqual([7]);
  });

  it('closed within the two frames: never joins', () => {
    const d = dialog();
    ui.upWhenShown(d, 8);
    frame();
    d.open = false;
    frame();
    expect(ui.up).toEqual([]);
  });

  it('its component gone within the two frames (the dialog off the page, still `open`): never joins, so no room stays paused', () => {
    const d = dialog();
    ui.upWhenShown(d, 9);
    frame();
    // the Sheet's destroy: its cleanup leaves ui.up (it wasn't in it yet), its <dialog> removed without a close()
    ui.up = ui.up.filter((x) => x !== 9);
    d.isConnected = false;
    frame();
    expect(ui.up).toEqual([]);
  });
});
