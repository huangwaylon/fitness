// A key stored for its person (sync/pairing.ts setKey's part without the island's snapshot cache, which /money
// never loads up front).
import type { Who } from '#lib/types.ts';
import { LIVE, getStoredMe, localKV, remove, storeMe, writeRaw } from './storage.ts';
import { clearQueue } from './queue.ts';
import { clearLog } from './logLite.ts';

/** The key for `me`. A different person than before drops that person's unsent queue, log and outbox. */
export function storeKey(key: string, me: Who): void {
  if (getStoredMe() !== me) {
    clearQueue();
    clearLog();
    remove(localKV(), LIVE.outbox);
  }
  writeRaw(localKV(), LIVE.key, key);
  storeMe(me);
}
