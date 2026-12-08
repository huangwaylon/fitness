// トレイル's overview map, the MapLibre side (docs/hiking.md "Screens" › 地図): the lazy chunk TrailsMap.svelte imports
// only when it draws (never under mapStub()), on the maps' CSP-safe path (map/gl.ts makeMap: the worker our own file,
// OpenFreeMap's tiles through the page so the service worker keeps them). The pins (overview/style.ts) drawn as soon as
// the style is in, not after the basemap's first tile (offline: the pins alone on the land's colour); a tap on one
// through the map's one tap router (map/gl.ts tapRouter: the nearest within a fingertip), on empty map `miss`. The
// camera moves only for the 日本 · アメリカ switch's tap (`frame`); the centre told on each moveend (the switch's pressed
// one). Rotation and pitch off. destroy() lets go of it all (map/gl.ts removeMap).
import type { Locale } from '#lib/i18n/index.ts';
import type { Pin } from '#lib/hiking/overview.ts';
import { fontFaces } from '../../map/fonts.ts';
import { attribOf, fitBox, makeMap, removeMap, setData, settledOf, styleLife, tapRouter, watchMode, type EngineMode } from '../../map/gl.ts';
import { fc, pt } from '../../map/geojson.ts';
import { tagOf } from '../../map/places/layer.ts';
import { buildStyle, PIN_LAYER, SRC } from './style.ts';

type Box = [[number, number], [number, number]];
export interface Sel { slug: string; name: string }

export interface Engine {
  setPins(pins: readonly Pin[]): void;
  setSelected(s: Sel | null): void;
  /** The map eased to `box` (the switch's tap), between the pads. */
  frame(box: Box): void;
  /** The px the controls cover at the top and the card at the bottom. */
  setPad(top: number, bottom: number): void;
  /** The specs' view: the pins drawn, the chosen one's ring, a pin's place on screen (px in the map), the centre. */
  state(): { pins: number; ring: number; xy: Record<string, [number, number]>; center: [number, number]; z: number; settled: boolean; attrib: string };
  destroy(): void;
}

const PAD_X = 32;

export function createEngine(
  el: HTMLElement,
  i: { locale: Locale; box: Box; top: number; bottom: number },
  on: { mode(m: EngineMode): void; tile(): void; select(slug: string): void; miss(): void; center(lon: number, lat: number): void }
): Engine {
  let pad = { top: i.top, bottom: i.bottom, left: PAD_X, right: PAD_X };
  const map = makeMap(el, { style: buildStyle(i.locale, fontFaces()), via: true, view: { bounds: i.box, padding: 40, maxZoom: 12 } });
  let loaded = false;
  let pins: readonly Pin[] = [], sel: Sel | null = null;
  const loadedNow = watchMode(map, SRC.base, 'trails', on.mode, on.tile);

  const drawPins = () => loaded && setData(map, SRC.pins, fc(pins.map((p) => pt(p.lon, p.lat, { slug: p.slug, status: p.status }))));
  const drawSel = () => {
    if (!loaded) return;
    const p = sel && pins.find((x) => x.slug === sel!.slug);
    setData(map, SRC.sel, fc(p ? [pt(p.lon, p.lat, { status: p.status, name: tagOf(sel!.name) })] : []));
  };

  const taps = tapRouter(map);
  taps.add([PIN_LAYER], (f) => typeof f.properties.slug === 'string' && on.select(f.properties.slug), () => loaded);
  taps.miss(() => on.miss());
  map.on('moveend', () => ((c) => on.center(c.lng, c.lat))(map.getCenter()));

  styleLife(map, () => {
    loaded = true;
    drawPins();
    drawSel();
    loadedNow();
  }, () => (loaded = false));

  return {
    setPins(p) {
      pins = p;
      drawPins();
      drawSel();
    },
    setSelected(s) {
      sel = s;
      drawSel();
    },
    frame(box) {
      fitBox(map, box, { pad: { top: pad.top + 16, bottom: pad.bottom + 16, left: pad.left, right: pad.right }, maxZoom: 12, duration: 700 });
    },
    setPad(top, bottom) {
      pad = { ...pad, top, bottom };
    },
    state() {
      const xy: Record<string, [number, number]> = {};
      for (const p of pins) ((q) => (xy[p.slug] = [Math.round(q.x), Math.round(q.y)]))(map.project([p.lon, p.lat]));
      const q = (layer: string) => (loaded ? map.queryRenderedFeatures({ layers: [layer] }).length : 0);
      const c = map.getCenter();
      return { pins: q(PIN_LAYER), ring: q('pin-ring'), xy, center: [c.lng, c.lat], z: Math.round(map.getZoom() * 10) / 10, settled: settledOf(map, loaded), attrib: attribOf(el) };
    },
    destroy() {
      removeMap(map);
    }
  };
}
