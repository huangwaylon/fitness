// お金's own app's service worker (docs/finance.md), registered by the /money/ page alone: the same service-worker.js
// as `?entry=money` (service-worker/money.ts: お金's files only, its own cache), its scope /money/, so the home-screen
// app's container fetches お金's few files, never the island's precache, and the island's registration (scope /,
// swLate.ts) is never this one. After the window's load and a moment more: the first paint's requests first.
import { resolve } from '$app/paths';
/** After the window's load, then this (as swLate.ts's IDLE_MS off the island; not imported: its module is the island's). */
const IDLE_MS = 2000;

/** The worker's script URL and scope (the site's root may be a base path). */
export const moneySwUrl = (): string => `${resolve('/')}service-worker.js?entry=money`;
export const moneySwScope = (): string => `${resolve('/')}money/`;

/** Registers it once the page has loaded (no worker API: nothing). The registration's promise (null: none). */
export function registerMoneySw(sw: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker): Promise<ServiceWorkerRegistration | null> {
  if (!sw) return Promise.resolve(null);
  return new Promise<void>((done) => {
    const later = () => setTimeout(done, IDLE_MS);
    if (document.readyState === 'complete') later();
    else addEventListener('load', later, { once: true });
  }).then(() => sw.register(moneySwUrl(), { scope: moneySwScope(), type: 'module' })).catch(() => null);
}
