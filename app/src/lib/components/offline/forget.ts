// An offline area's trash (SaveButton on a trail's map, travel/OfflineMaps in 旅行 › 設定): gone at once, 取り消す on
// the banner (lib/offline/areas.svelte.ts removeHeld: the tiles kept till it ends); a gone area's only forgotten
// (nothing kept, nothing to undo).
import type { L } from '#lib/travel/types.ts';
import { i18n, t } from '#lib/i18n/index.ts';
import '#lib/i18n/sheets.ts';
import { areas } from '#lib/offline/areas.svelte.ts';
import { UNDO_MS, undoBanner } from '#lib/ui-state/toast.svelte.ts';
import { pick } from '../travel/text.ts';

export function forgetArea(id: string, name: L): void {
  if (areas.state(id).k === 'gone') return void areas.remove(id);
  undoBanner(t('offline.deleted', { name: pick(name, i18n.locale) }), areas.removeHeld(id, UNDO_MS));
}
