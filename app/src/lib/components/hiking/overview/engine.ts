// トレイル's overview map, the MapLibre side (docs/hiking.md "Screens" › 地図): the lazy chunk TrailsMap.svelte imports
// only when it draws (never under mapStub()), on the maps' CSP-safe path (map/gl.ts makeMap: the worker our own file,
// OpenFreeMap's tiles through the page so the service worker keeps them). The pins (overview/style.ts) drawn as soon as
// the style is in, not after the basemap's first tile (offline: the pins alone on the land's colour); a tap on one
// through the map's one tap router (map/gl.ts tapRouter: the nearest within a fingertip), on empty map `miss`. The
// camera moves only for the 日本 · アメリカ switch's tap (`frame`); the centre told on each moveend (the switch's pressed
// one). Rotation and pitch off. destroy() lets go of it all (map/gl.ts removeMap).
import type { Locale } from '#lib/i18n/index.ts';
import type { Box, Pin } from '#lib/hiking/overview.ts';
import { relabel } from '../../map/basemap.ts';
import { fontFaces } from '../../map/fonts.ts';
import { attribOf, fitBox, makeMap, removeMap, setData, settledOf, styleLife, tapRouter, watchMode, type EngineMode } from '../../map/gl.ts';
import { fc, pt } from '../../map/geojson.ts';
import { tagOf } from '../../map/places/layer.ts';
import { buildStyle, PIN_LAYER, RING_LAYER, SRC } from './style.ts';

export interface Sel { slug: string; name: string }

export interface Engine {
  setPins(pins: readonly Pin[]): void;
  setSelected(s: Sel | null): void;
  /** The map eased to `box` (the switch's tap), between the pads. */
  frame(box: Box): void;
  /** The px the 日本 · アメリカ switch covers at the top. */
  setTop(top: number): void;
  /** The basemap's labels in `locale` (the friends' viewer's language switch while the map is shown). */
  setLocale(locale: Locale): void;
  /** The specs' view: the pins drawn, the chosen one's ring, a pin's place on screen (px in the map), the labels' locale. */
  state(): { pins: number; ring: number; xy: Record<string, [number, number]>; settled: boolean; attrib: string; labels: Locale };
  destroy(): void;
}

const PAD = 16, PAD_X = 32, MAX_Z = 12;

export function createEngine(
  el: HTMLElement,
  i: { locale: Locale; box: Box; top: number },
  on: { mode(m: EngineMode): void; tile(): void; select(slug: string): void; miss(): void; center(lon: number, lat: number): void }
): Engine {
  let top = i.top;
  /** The fit's pads: clear of the switch at the top, the map's edges round. */
  const pad = () => ({ top: top + PAD, bottom: PAD, left: PAD_X, right: PAD_X });
  const map = makeMap(el, { style: buildStyle(i.locale, fontFaces()), via: true, view: { bounds: i.box, padding: pad(), maxZoom: MAX_Z } });
  let loaded = false, labelled = i.locale, locale = i.locale;
  /** The basemap's labels brought to `locale` (once the style is in: styleLife calls it again). */
  const label = () => {
    if (!loaded || labelled === locale) return;
    relabel(map, SRC.base, locale);
    labelled = locale;
  };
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
    label();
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
      fitBox(map, box, { pad: pad(), maxZoom: MAX_Z, duration: 700 });
    },
    setTop(px) {
      top = px;
    },
    setLocale(l) {
      locale = l;
      label();
    },
    state() {
      const xy: Record<string, [number, number]> = {};
      for (const p of pins) ((q) => (xy[p.slug] = [Math.round(q.x), Math.round(q.y)]))(map.project([p.lon, p.lat]));
      const q = (layer: string) => (loaded ? map.queryRenderedFeatures({ layers: [layer] }).length : 0);
      return { pins: q(PIN_LAYER), ring: q(RING_LAYER), xy, settled: settledOf(map, loaded), attrib: attribOf(el), labels: labelled };
    },
    destroy() {
      removeMap(map);
    }
  };
}
