// The iOS Simulator's Safari over WebDriver (docs/ops/testing.md "The iOS Simulator check"), for ios-sim-check.ts and
// ios-sim-indoor.ts: an iPhone simulator of the newest installed iOS booted, Safari's Remote Automation turned on in
// it, safaridriver on a port of its own, one session; the page's scripts run and its screenshots taken through it.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
/** `--name value` from the command line, else the default. */
export const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
export const flag = (name: string) => args.includes(name);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Now, for a folder's name. */
export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

type Dev = { udid: string; name: string; state: string };

/** The simulator by `--device` (default: the first "iPhone N…" of the newest iOS), booted and ready for WebDriver;
 *  `out` the folder its screenshots go to. Safari's session starts with start(); end() closes it and shuts the
 *  simulator down unless it was booted already or `--keep`. */
export function simulator(out: string, port: number) {
  const list = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })) as { devices: Record<string, Dev[]> };
  const v = (r: string) => (r.match(/iOS-(\d+)-(\d+)/) ?? []).slice(1).map(Number);
  const runtimes = Object.keys(list.devices).filter((r) => r.includes('iOS')).sort((a, b) => v(b)[0] - v(a)[0] || v(b)[1] - v(a)[1]);
  const want = opt('--device', '');
  let dev: Dev | undefined, runtime = '';
  for (const r of runtimes) {
    dev = list.devices[r].find((d) => (want ? d.name === want : /^iPhone \d/.test(d.name)));
    if (dev) {
      runtime = r;
      break;
    }
  }
  if (!dev) throw new Error('no iPhone simulator available (Xcode → Settings → Platforms)');
  const ios = runtime.replace(/.*iOS-/, '').replace('-', '.');
  console.log(`simulator: ${dev.name}, iOS ${ios}`);
  const booted = dev.state === 'Booted';
  if (!booted) execFileSync('xcrun', ['simctl', 'boot', dev.udid]);
  execFileSync('xcrun', ['simctl', 'bootstatus', dev.udid, '-b'], { stdio: 'ignore' });
  execFileSync('xcrun', ['simctl', 'spawn', dev.udid, 'defaults', 'write', 'com.apple.mobilesafari', 'WebDriverEnabled', '-bool', 'YES']);

  const driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' });
  let sid = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = (await r.json()) as { value: unknown };
    if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j.value).slice(0, 300)}`);
    return j.value;
  };
  /** A WebDriver command on the session (`path` after /session/<id>, '' the session itself). */
  const wd = (method: string, path: string, body?: unknown) => call(method, `/session/${sid}${path}`, body);
  const run = async <T,>(script: string, ...a: unknown[]): Promise<T> => (await wd('POST', '/execute/sync', { script, args: a })) as T;
  const runAsync = async <T,>(script: string, ...a: unknown[]): Promise<T> => (await wd('POST', '/execute/async', { script, args: a })) as T;
  const shot = async (name: string) => writeFileSync(join(out, `${name}.png`), Buffer.from((await wd('GET', '/screenshot')) as string, 'base64'));
  /** Safari's session (safaridriver takes a while to listen: tried for 20 s). */
  const start = async () => {
    for (let i = 0; i < 20 && !sid; i++) {
      try {
        sid = ((await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': dev.udid } } })) as { sessionId: string }).sessionId;
      } catch (e) {
        if (i === 19) throw e;
        await sleep(1000);
      }
    }
  };
  const end = async () => {
    if (sid) await wd('DELETE', '').catch(() => {});
    driver.kill();
    if (!booted && !flag('--keep')) execFileSync('xcrun', ['simctl', 'shutdown', dev.udid]);
  };
  return { dev, ios, wd, run, runAsync, shot, start, end };
}
