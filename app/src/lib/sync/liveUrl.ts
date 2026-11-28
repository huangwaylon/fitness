// The relay's socket URL; VITE_LIVE_URL overrides it (empty = live off). A module of its own: the record's transport
// (transport.ts) derives its URL from it without the live socket's code (live.ts), so a bare page (/money) that posts
// to the record never loads the socket.
export const LIVE_URL: string = (import.meta.env?.VITE_LIVE_URL as string | undefined) ?? 'wss://island-fund-relay.island-fund-relay.workers.dev/room';
