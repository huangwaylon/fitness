// A Mac's display kept awake while Playwright runs here (not in CI): with the display asleep, macOS WebKit (the phones'
// engine) takes no input, so every click waits for "stable" and times out (12-12, after mbp3's reboot: pair, hiking,
// live-sync and others red locally in WebKit, green on the CI's macOS tier; a bare page's click too). `caffeinate -d -u`
// tied to this run's process (`-w`): it ends with the run, nothing left behind.
import { spawn } from 'node:child_process';

/** Once, from Playwright's own process (its workers load the config too). */
export function awakeWhileTesting(env: NodeJS.ProcessEnv = process.env, platform = process.platform): boolean {
  if (platform !== 'darwin' || env.CI || env.TEST_WORKER_INDEX !== undefined) return false;
  try {
    spawn('caffeinate', ['-d', '-u', '-w', String(process.pid)], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    return true;
  } catch {
    return false;
  }
}
