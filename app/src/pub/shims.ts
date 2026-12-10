// The viewer's stand-ins (vite.pub.config.ts) for SvelteKit's `$app/env` and `$app/paths` and for the app's log
// (lib/sync/log.ts): no deploys to reload for, its base the build's (BASE_URL: `/`, the umeway root), and a friend's phone logs nothing (no relay).
export const version = 'pub';
export const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export const asset = (p: string): string => `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`;

const nop = (): void => {};
export const log = nop, count = nop, logError = nop, routeError = nop, persistLog = nop, restoreLog = nop, chunkSheet = nop, leaving = nop, setDrawnFps = nop;
export const sheetShown = (): (() => void) => nop;
export const beforeLeaving = (): (() => void) => nop;
export const flushLog = async (): Promise<boolean> => true;
export const logOn = (): boolean => false;
export const API_OK_SAMPLE = 0;
