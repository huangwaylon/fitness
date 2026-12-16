// The e2e suite: the built app (`npm run build` first; each CI shard builds the commit itself) served like Cloudflare
// Pages (scripts/serve-build.ts), in Playwright's WebKit as an iPhone 15 — the users' phones are an iPhone 15 and an iPhone 16 on
// Safari, and Playwright's two profiles have the same 393×659 viewport, so one project covers both — and in Chromium.
// `npm run e2e -- --project=webkit`.
// Rules for stable specs: docs/ops/testing.md. Specs import `test` from e2e/fixtures.ts: the scene clock pinned, no network
// outside the local preview (docs/ops/testing.md "Hermetic").
import { availableParallelism } from 'node:os';
import { defineConfig, devices, type Project } from '@playwright/test';
import { checkoutPort } from './scripts/port.ts';
import { awakeWhileTesting } from './scripts/e2e-awake.ts';

awakeWhileTesting();

// Locally the preview is reused (reuseExistingServer), so each checkout gets its own port from its path: two worktrees on
// one port tested each other's build. E2E_PORT overrides; CI keeps 4173.
const PORT = Number(process.env.E2E_PORT ?? (process.env.CI ? 4173 : checkoutPort(import.meta.dirname, 4700, 800, 7)));
const BASE = process.env.BASE_PATH ?? '';
// Each test's phone starts with these in localStorage:
// `e2e`: a test's phone (the window hooks up in every tier, drawn too: src/lib/ui-state/testMode.ts testHooks).
// E2E_RENDER=none: the logic mode, the 3D engines run every frame but draw nothing (testMode.ts, docs/ops/testing.md):
// CI's software GL then costs nothing.
const local = [
  { name: 'e2e', value: '1' },
  ...(process.env.E2E_RENDER === 'none' ? [{ name: 'e2e.render', value: 'none' }] : [])
];
const ISLAND = { storageState: { cookies: [], origins: [{ origin: `http://127.0.0.1:${PORT}`, localStorage: local }] } };

// E2E_X3 (the gate: the specs a push changed, scripts/e2e-changed.ts): their tests run in projects of their own,
// chromium-x3 (chromium-x3-solo: SHARED), each 3× and never retried: one failure in three is a flake the push brought, red
const specsOf = (v?: string) => (v ?? '').split(/\s+/).filter(Boolean).map((f) => f.replace(/^e2e\//, ''));
const X3 = specsOf(process.env.E2E_X3);
// E2E_WK2 (the gate's WebKit lane: the changed specs within its budget, scripts/e2e-changed.ts --budget): webkit-x2
// (-solo), each test 2× in WebKit, never retried; the webkit project itself keeps them (the WebKit tier runs it whole)
const WK2 = specsOf(process.env.E2E_WK2);
const file = (f: string) => new RegExp(`(^|/)${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
/** The specs that change the server for everyone (serve-build.ts `/__e2e/deploy`: the worker's bytes): their three copies
 *  one at a time (chromium-x3-solo), as each runs its own tests in order; at once, one's deploy aborted another's
 *  navigation (sw-update's raceShell test, gate runs 43596052195). */
/** (money-sw: `/__e2e/deploy-money`, お金's worker and shell.) */
const SHARED = /(^|\/)(sw-update|money-sw)\.spec\.ts$/;
const repeated = (p: Project, files: string[], n: number): Project[] => {
  const of = (fs: string[], name: string, more: Partial<Project> = {}): Project[] =>
    fs.length ? [{ ...p, name, testMatch: fs.map(file), testIgnore: [], repeatEach: n, retries: 0, ...more }] : [];
  return [...of(files.filter((f) => !SHARED.test(f)), `${p.name}-x${n}`), ...of(files.filter((f) => SHARED.test(f)), `${p.name}-x${n}-solo`, { workers: 1 })];
};
const x3 = (p: Project, files: string[]): Project[] => {
  p.testIgnore = [...[p.testIgnore ?? []].flat(), ...files.map(file)];
  return repeated(p, files, 3);
};
// Chromium: the whole suite, gating the deploy until WebKit is green across the board (pages.yml); and what WebKit
// can't stage, tagged @chromium: stale.spec's deploy (its reload re-requests the very chunk URLs that just failed,
// which WebKit's modulepreload never fetches again; a real new build has new URLs).
// the users' browser (the flake hunt: on macOS, Safari's own WebKit; the WebKit tier and the gate's lane: Linux's)
const webkit: Project = { name: 'webkit', use: { ...devices['iPhone 15'] }, grepInvert: /@chromium/ };
const chromium: Project = {
  name: 'chromium',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    // (Playwright's own Chromium here as on CI, never the Mac's installed Chrome: Chrome 158 failed ambient-sync.spec
    // every run, here and on mbp3, while CI's Chromium passed it, so pre-push verify was skipped, 12-10)
    // the tent's room is WebGL: headless Chromium draws it in software (SwiftShader) on CI's Linux, which has no GPU;
    // on a Mac it draws on the Mac's GPU (ANGLE on Metal, as scripts/perf-start.ts): Playwright's headless Chromium
    // picks SwiftShader there too unless told, and all of a browser's tabs share its one GPU process, so under software
    // GL a phone's warm-up (its programs' compiles and uploads) held the other phone's main thread too, 2-12 s at a
    // time for ~15 s after two islands opened (each phone has its own GPU): the two-phone specs' 2-5 s polls ran out
    // (E2E_SWIFTSHADER=1: software GL on a Mac too, as CI's Linux runners draw: a slow GPU's timing; e2e:ci-like sets it)
    // --mute-audio: never a sound out loud from a test (the music, K.K., the effects play on a dev's Mac too);
    // --disable-audio-output: a fake output's clock, never the machine's device (CI's Linux has none, so it has
    // always been this there): on a Mac the real one stalled a page's audio clock (running, its time frozen: the
    // music decks never moved, or each tab's apart, kk-sync red locally);
    // --host-resolver-rules: no host but the local preview resolves (docs/ops/testing.md "Hermetic"; e2e/fixtures.ts
    // fails a test that tried, in every browser), but for the real relay's harness (RELAY_E2E=1)
    launchOptions: {
      args: [
        '--enable-unsafe-swiftshader',
        '--mute-audio',
        '--disable-audio-output',
        ...(process.env.RELAY_E2E ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']),
        ...(process.env.E2E_SWIFTSHADER ? ['--use-angle=swiftshader', '--use-gl=angle'] : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [])
      ]
    }
  }
};

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  // an expect waits up to 10 s on CI (5 here): a page load there now and then takes over 5 s, several shards at once (the
  // runners starting their browsers), and a spec's first wait after goto (the ribbon) ran out: a wait budget, no assertion looser
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  // CI retries a failed test once: failing again is red; passing then, it's green but flaky, and e2e/reporters/flaky.ts
  // names it (summary, annotation) and writes it to the flaky ledger (docs/ops/testing.md "Flakes")
  retries: process.env.CI ? 1 : 0,
  fullyParallel: true,
  // (CI: 3 on GitHub's 4-core runners (4 made the short waits flaky); 2 on fewer cores: the private repo's runners have 2,
  // where 3 timed tests out across the gate from 11-10)
  workers: process.env.CI ? (availableParallelism() >= 4 ? 3 : 2) : undefined,
  reporter: process.env.CI ? [['./e2e/reporters/flaky.ts'], ['list'], ['json', { outputFile: 'playwright-results.json' }]] : 'list',
  projects: [
    webkit,
    chromium,
    ...x3(chromium, X3),
    ...repeated(webkit, WK2, 2)
  ],
  use: {
    baseURL: `http://127.0.0.1:${PORT}${BASE}/`,
    serviceWorkers: 'block', // every test starts from the network build, not a cached shell
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    ...ISLAND
  },
  webServer: {
    command: `node scripts/serve-build.ts ${PORT} ${BASE}`,
    url: `http://127.0.0.1:${PORT}${BASE}/`,
    reuseExistingServer: !process.env.CI
  }
});
