// The Worker's bindings (wrangler.toml) and secrets (`npx wrangler secret put <NAME>`, README "Secrets").
import type { GymBot } from './bot.ts';

export interface Env {
  /** 'bot' (this Worker is the bot) or 'off' (the stop switch: LINE's events ignored, no checks). */
  MODE: 'off' | 'bot';
  BOT: DurableObjectNamespace<GymBot>;
  /** The Worker's own address, for /status's check of LINE's webhook URL (`${URL}/line/webhook`). */
  URL: string;
  LINE_CHANNEL_TOKEN: string;
  LINE_CHANNEL_SECRET: string;
  /** The one group answered and alerted; events from other groups only log their ID (how it's found at setup). */
  LINE_GROUP_ID: string;
  /** The key for the state's import/export (/gym/state). */
  GYM_TOKEN: string;
  /** The person keys, the relay's: the members' (KEY_A, KEY_B) read /gym/config and send /gym/act; the guest's
   *  (KEY_C; unset: no guest) only reads /gym/config. */
  KEY_A?: string;
  KEY_B?: string;
  KEY_C?: string;
  /** The members' names in the app's list of its changes (/gym/config); unset: メンバーA / B.
   *  Secrets, so the names stay out of this public repo. */
  NAME_A?: string;
  NAME_B?: string;
  /** The gym page's link key (`openssl rand -hex 32`): the menu card's 📱 button opens `${APP_URL}/gym#<LINK_KEY>`,
   *  and /gym/config and /gym/act take it as member A's (it reaches the gym's settings only, as LINE's taps do; never
   *  the relay's record). Unset: no button, the key refused. */
  LINK_KEY?: string;
  /** The app's address (wrangler.toml), the 📱 button's page. */
  APP_URL?: string;
  /** The app's page origins allowed to read /gym/config (exact, comma-separated; localhost always). */
  ALLOWED_ORIGINS?: string;
  /** The deployed commit (relay/scripts/deploy.sh), shown by /health. */
  COMMIT?: string;
}
