// The e2e stay hermetic and wait on state (docs/ops/testing.md "Hermetic"): a lint over app/e2e/*.ts.
// - Playwright comes from e2e/fixtures.ts (the pinned scene clock, the network guard), never '@playwright/test';
// - fixed waits, wall-clock sampling, long tests: ratcheted in e2e-budgets.test.ts;
// - no randomness and no real time in what a spec asks for: `Math.random` (seed it), a `?date=` built from the real
//   clock (`Date.now()` / `new Date()` beside `date=`);
// - no URL off the local preview but a relay the spec routes itself (ROUTED);
// - a spec that lets the service worker run is Chromium's only (@chromium): WebKit's Playwright doesn't route a worker's
//   fetches, so the worker of a build that knows the real relay would reach it (review 5: unauthorized requests from
//   fake keys in the production log); but a spec whose browser has the e2e's own proxy (PROXIED: every host refused
//   but a stand-in relay answered in the test).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const E2E = join(import.meta.dirname, '../../e2e');
const files = readdirSync(E2E).filter((f) => f.endsWith('.ts')).sort();
const src = (f: string) => readFileSync(join(E2E, f), 'utf8');

// a relay URL that every spec naming it routes (page.route / context.route: fulfilled in the test, never fetched), or
// the real relay's harness (RELAY_E2E=1, its own opt-in)
const PROXIED: Record<string, string> = {
  'launch-timeline.spec.ts': "its browser's proxy (launch.ts relayProxy) answers the relay from record.ts and refuses every other host"
};
const ROUTED: Record<string, string> = {
  'board.spec.ts': 'the record routed (pairedWithPost)',
  'bots.spec.ts': "the its-bot and gym-bot Workers and the Kalori status.json routed (page.route), never fetched; its links' hrefs only read",
  'csp.spec.ts': 'raw.githubusercontent.com answered by page.route (the Kalori connect-src check), never fetched',
  'food-scan.spec.ts': "Open Food Facts' product API routed (page.route: answered, 404 or aborted), never fetched",
  'food-kalori.spec.ts': "Kalori's pictures (assets.kalori.jp) answered or aborted by context.route, never fetched; a product link's href asserted, never opened",
  'gymbot.spec.ts': "the gym bot's /status routed (page.route), never fetched",
  'gymbot.ts': "the gym bot's /status, /gym/config and /gym/act, which gymbot.spec and gymbot-settings.spec route (page.route), never fetched",
  'its.spec.ts': "the its-bot Worker routed (page.route), never fetched; the run link is only read",
  'its-push.spec.ts': "the its-bot Worker routed (page.route), never fetched; a push subscription's endpoint string, never fetched",
  'its.ts': 'the its-bot Worker\'s origin its.spec, its-push.spec, no-notify.spec and bots.spec route',
  'liveRoom.ts': 'the record and the room routed in-process',
  'log.spec.ts': 'the record and /log routed (LIVE=1 forwards to the test relay on purpose)',
  'record.ts': 'the record routed in-process',
  'relay.ts': 'the address record.ts, liveRoom.ts, board.spec and log.spec route',
  'sync-harness.spec.ts': 'RELAY_E2E=1 only: the test relay',
  'no-notify.spec.ts': "the its-bot Worker routed (page.route), never fetched; a push subscription's endpoint string, never fetched",
  'todo-due.spec.ts': "a push subscription's endpoint string (the stubbed PushManager's), never fetched",
  'trips.ts': 'OpenFreeMap answered from e2e/fixtures/travel by page.route (fixtureTiles), never fetched',
  'mapTiles.ts': 'every map tile host answered on every context (fixtures.ts), never fetched',
  'travel-map.spec.ts': 'OpenFreeMap aborted by page.route (the offline case), never fetched',
  'travel-offline.spec.ts': 'OpenFreeMap held (page.route) or answered from e2e/fixtures/travel by context.route, aborted offline, never fetched',
  'offline.spec.ts': 'OpenFreeMap answered from e2e/fixtures/travel by context.route (the worker and the page), aborted offline, never fetched',
  'wedding-board.spec.ts': "a checklist link's href asserted, never fetched",
  'english-lesson.spec.ts': 'the YouTube embed answered by e2e/youtube.ts (page.route), its URLs asserted, never fetched',
  'english-player.spec.ts': 'the YouTube embed answered by e2e/youtube.ts (page.route), its URLs asserted, never fetched',
  'english-phrases.spec.ts': 'the YouTube embed answered by e2e/youtube.ts (page.route), its URLs asserted, never fetched',
  'youtube.ts': "YouTube's embed stood in for by page.route, never fetched",
  'food-photo.spec.ts': "the relay's /img/<id> answered by page.route (pictures drawn in the page), never fetched",
  'food-photo-edit.spec.ts': "the relay's POST /img answered by page.route, never sent",
  'hiking-photos.spec.ts': "the relay's POST /himg and GET /himg/<id> answered by page.route (pictures drawn in the page), never fetched",
  'places.spec.ts': "Google Maps' directions and place links asserted as hrefs, never fetched; a photo's lh3 URL asserted as its src (answered by places.ts)",
  'places.ts': "Google's lh3 photos answered by page.route (a fixture webp), never fetched; まぼろし寺's website an invented example.jp, never opened",
  'hiking-places.spec.ts': "Google Maps' directions link asserted as an href, never fetched",
  'jobs.spec.ts': "GitHub's issue, run and workflow links asserted as hrefs, never opened; the relay's GET /jobs answered by page.route",
  'hiking-user.spec.ts': "the relay's POST /hiking answered by context.route (an invented activity); the YAMAP links only typed into a field, never fetched"
};

describe('the e2e are hermetic', () => {
  it("import Playwright from e2e/fixtures.ts, not '@playwright/test'", () => {
    const bad = files.filter((f) => f !== 'fixtures.ts' && /from\s+'@playwright\/test'/.test(src(f)));
    expect(bad, 'import { test, expect, type Page } from "./fixtures.ts"').toEqual([]);
  });

  it('no Math.random, no ?date= from the real clock', () => {
    const bad: string[] = [];
    for (const f of files)
      src(f).split('\n').forEach((l, i) => {
        if (/Math\.random\(/.test(l) && !/\/\/ hold:|ids? only/.test(l)) bad.push(`${f}:${i + 1} Math.random (seed it: ?seed=, a counter)`);
        if (/date=/.test(l) && /Date\.now\(\)|new Date\(\)/.test(l)) bad.push(`${f}:${i + 1} a ?date= from the real clock`);
      });
    expect(bad).toEqual([]);
  });

  it('no URL off the local preview but a routed relay', () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f in ROUTED || f === 'fixtures.ts') continue;
      src(f).split('\n').forEach((l, i) => {
        if (/^\s*(\/\/|\*)/.test(l)) return;
        if (/['"`]wss?:\/\/|['"`]https?:\/\/(?!127\.0\.0\.1|localhost)/.test(l)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it("a spec that lets the service worker run tags each of its tests @chromium", () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f in PROXIED) continue;
      const lines = src(f).split('\n');
      lines.forEach((l, i) => {
        if (!/serviceWorkers:\s*'allow'/.test(l) || /^\s*(\/\/|\*)/.test(l)) return;
        // its scope: the file (a top-level test.use), else its describe block (to the describe's closing line)
        const indent = /^\s*/.exec(l)![0].length;
        let from = 0, to = lines.length;
        if (indent > 0) {
          for (from = i; from > 0 && !(/^\s*test\.describe\(/.test(lines[from]) && /^\s*/.exec(lines[from])![0].length < indent); from--);
          const outer = /^\s*/.exec(lines[from])![0];
          for (to = i; to < lines.length && !lines[to].startsWith(`${outer}});`); to++);
        }
        for (let k = from; k < to; k++) if (/^\s*test\(/.test(lines[k]) && !lines[k].includes('@chromium')) bad.push(`${f}:${k + 1}`);
      });
    }
    expect(bad, "add { tag: '@chromium' } (or block the worker)").toEqual([]);
  });
});

// the helpers once copied into many specs (review 11-20: cues ×13, tapTent, openRoom, dragTile, openFood, the tent's
// still), declared once in their e2e/*.ts: a spec imports them, so a renamed hook is fixed in one place
const SHARED = ['cues', 'tentStill', 'tapTent', 'openRoom', 'dragTile', 'openFood', 'openFoodSheet'];

describe('the e2e share their helpers', () => {
  it('a spec declares none of the shared helpers itself', () => {
    const exported = files.filter((f) => !f.endsWith('.spec.ts')).flatMap((f) => [...src(f).matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]));
    expect(SHARED.filter((n) => !exported.includes(n)), 'each shared name is exported by an e2e helper').toEqual([]);
    const bad: string[] = [];
    for (const f of files.filter((f) => f.endsWith('.spec.ts')))
      src(f).split('\n').forEach((l, i) => {
        const m = /^(?:async )?(?:function|const|let) (\w+)/.exec(l);
        if (m && SHARED.includes(m[1])) bad.push(`${f}:${i + 1} ${m[1]}`);
      });
    expect(bad, 'import it from its e2e/*.ts helper (cues.ts, rooms.ts, editor.ts, hud.ts)').toEqual([]);
  });
});
