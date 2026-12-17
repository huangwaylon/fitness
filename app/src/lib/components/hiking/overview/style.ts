// トレイル's overview map style (docs/hiking.md "Screens" › 地図), pure: the trip map's basemap (OpenFreeMap on the
// NookPhone palette: map/basemap.ts, map/style.ts BASEMAP) under one pin a trail (lib/hiking/overview.ts pinsOf): a
// dot with a cream rim and the markers' brown edge, its colour its list section's (予定 yuzu, 行きたい leaf, 歩いた the
// paper's brown); the chosen one bigger, ringed in yuzu, its name over it on a cream halo (every map's tag).
import type { ExpressionSpecification, FontFacesSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Locale } from '#lib/i18n/index.ts';
import type { Status } from '#lib/hiking/list.ts';
import { basemapLayers } from '../../map/basemap.ts';
import { BASEMAP, EMPTY, tagText } from '../../map/style.ts';
import { FONT } from '../../map/fonts.ts';
import { C, NOOK } from '../../map/theme.ts';

export const SRC = { base: 'basemap', pins: 'pins', sel: 'pin-sel' } as const;
/** The layer a tap looks in and the chosen one's ring (engine.ts). */
export const PIN_LAYER = 'pin-dot', RING_LAYER = 'pin-ring';

/** A section's fill (tokens.css: --c-yuzu, --c-leaf-edge, the paper placeholder's brown). */
export const PIN_FILL: Record<Status, string> = { planned: C.yuzu, want: C.leaf, walked: C.paperInk };
const fillOf = ['match', ['get', 'status'], 'planned', PIN_FILL.planned, 'walked', PIN_FILL.walked, PIN_FILL.want] as unknown as ExpressionSpecification;

const tag = tagText([FONT]);

function pinLayers(): LayerSpecification[] {
  return [
    { id: 'pin-edge', type: 'circle', source: SRC.pins, paint: { 'circle-radius': 11, 'circle-color': C.edge } },
    { id: PIN_LAYER, type: 'circle', source: SRC.pins, paint: { 'circle-radius': 7, 'circle-color': fillOf, 'circle-stroke-color': C.cream, 'circle-stroke-width': 2.5 } },
    { id: RING_LAYER, type: 'circle', source: SRC.sel, paint: { 'circle-radius': 11, 'circle-color': fillOf, 'circle-stroke-color': C.yuzu, 'circle-stroke-width': 4 } },
    { id: 'pin-tag', type: 'symbol', source: SRC.sel, layout: { ...tag.layout, 'text-allow-overlap': true }, paint: tag.paint }
  ];
}

/** The basemap, its labels, then the pins (over the labels: what the map is for). */
export function buildStyle(locale: Locale, fonts: FontFacesSpecification): StyleSpecification {
  return {
    version: 8,
    name: 'trails',
    'font-faces': fonts,
    sources: { [SRC.base]: { ...BASEMAP }, [SRC.pins]: { ...EMPTY }, [SRC.sel]: { ...EMPTY } },
    layers: [...basemapLayers(SRC.base, NOOK, locale, [FONT]), ...pinLayers()]
  };
}
