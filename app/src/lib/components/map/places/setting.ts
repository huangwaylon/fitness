// The 保存した場所 layer's one switch on this phone (docs/places.md "Map"): every non-places map's (the trail's, the
// trip's), on by default. Pure but for the store handed in.
import { DEVICE, readJson, writeJson, type KV } from '#lib/sync/storage.ts';

export const placesOn = (kv: KV | null): boolean => readJson<boolean>(kv, DEVICE.mapPlaces) ?? true;

export const setPlacesOn = (kv: KV | null, on: boolean): boolean => writeJson(kv, DEVICE.mapPlaces, on);
