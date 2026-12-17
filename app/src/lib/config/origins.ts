// The Workers' production origins, one place each (the app's clients, its CSP in vite.config.ts and scripts/headers.ts,
// the e2e's routes); a VITE_*_URL override is the client's own (sync/liveUrl.ts, gym/status.ts, its/client.ts). The
// workflows name them in their own env (.github/workflows: health.yml, relay.yml, pages.yml).
const RELAY_HOST = 'island-fund-relay.island-fund-relay.workers.dev';
/** The relay (the record, pictures at /img and /himg); its socket's (the room at /room). */
export const RELAY_ORIGIN = `https://${RELAY_HOST}` as const;
export const RELAY_SOCKET = `wss://${RELAY_HOST}` as const;
/** gym-bot (/status, /gym/config, /gym/act). */
export const GYM_ORIGIN = 'https://gym-bot.island-fund-relay.workers.dev';
/** its-bot (the ITS booker's Worker). */
export const ITS_ORIGIN = 'https://its-bot.island-fund-relay.workers.dev';
