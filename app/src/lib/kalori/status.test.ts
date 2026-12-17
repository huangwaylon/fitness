// The Kalori scraper's status as ボット › Jobs' Chain menus row reads it (status.ts): the file checked (unknown fields and
// codes tolerated), every verdict's words (English only, as the Jobs page: i18n/kalori.ts; the page pins English for the
// shared parts, the dates and durations, as these tests do), late by the phone's clock, the dot, the facts, the alert
// card, Last 8 weeks' cells and the latest update's bar.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { REASONS, alertLines, changeParts, edges, factRows, fetchStatus, menuLinks, parseStatus, reasonText, verdictOf, verdictView, weekStrip, type KaloriStatus } from './status.ts';
import { loadEnglish, setLocale } from '#lib/i18n/index.ts';

const at = (s: string) => Date.parse(`${s}+09:00`);
const DAY = 86_400_000, WEEK = 7 * DAY;
const NOW = at('2026-11-14T12:03:00');
/** Wednesday's run, last week's and next. */
const LAST = at('2026-11-11T02:41:00'), NEXT = at('2026-11-18T02:41:00');

function sample(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1, at: NOW, verdict: 'healthy', reasons: [],
    run: { id: 123456, url: 'https://github.com/waymu/fitness/actions/runs/123456', event: 'schedule', round: 2, result: 'published', startedAt: LAST, endedAt: LAST + (4 * 60 + 12) * 60_000, shardsDone: 20, shardsTotal: 20 },
    next: NEXT,
    dataset: { tag: 'kalori-2026-11-11', date: '2026-11-11', url: 'https://github.com/waymu/fitness/releases/tag/kalori-2026-11-11', items: 54269, shops: 448, ended: 1200 },
    diff: { added: 12, gone: 0, renamed: 1, valuesChanged: 38, estChanged: 4, endedChanged: 3, itemsDelta: 12, shares: { added: 0.0002, gone: 0, valuesChanged: 0.0007, estChanged: 0.0001 }, limits: { added: 0.02, gone: 0.015, valuesChanged: 0.05, estChanged: 0.05 } },
    coverage: { complete: true, fetched: 54269, discovered: 54269, shopsTracked: 448, noNutrition: 30, failed: 0 },
    merge: { sha: 'abc1234', deploy: 'ok', pr: null },
    alert: null,
    history: Array.from({ length: 8 }, (_, i) => ({ t: LAST - (7 - i) * WEEK + 60_000, result: 'merged', tag: 'kalori-x', added: 12, gone: 0, valuesChanged: 38, endedChanged: 3, ms: (4 * 60 + 12) * 60_000, runUrl: 'u' })),
    ...over
  };
}
const status = (over: Record<string, unknown> = {}): KaloriStatus => parseStatus(sample(over), NOW)!;

beforeAll(async () => {
  setLocale('en');
  await loadEnglish();
});
afterAll(() => setLocale('ja'));

describe('parseStatus', () => {
  it('reads the file, tolerating unknown fields and codes, and a part missing', () => {
    const s = parseStatus({ ...sample({ reasons: ['drift', 'new_code', 'drift'], extra: { x: 1 } }), dataset: undefined, merge: 'odd' })!;
    expect(s.reasons).toEqual(['drift']);
    expect([s.dataset, s.merge]).toEqual([null, null]);
    expect(s.run?.round).toBe(2);
    expect(s.history).toHaveLength(8);
  });
  it('needs v 1, at and a known verdict', () => {
    expect(parseStatus(sample({ v: 2 }))).toBeNull();
    expect(parseStatus(sample({ at: 'x' }))).toBeNull();
    expect(parseStatus(sample({ verdict: 'great' }))).toBeNull();
    expect(parseStatus('<html>')).toBeNull();
  });
  it('reads the alert without an issue (none is made), its links optional', () => {
    expect(status({ alert: { text: 'x', since: NOW, issueUrl: null } }).alert).toEqual({ text: 'x', since: NOW, runUrl: null, prUrl: null });
    expect(status({ alert: { text: '', since: NOW } }).alert).toBeNull();
  });
  it('keeps the newest 12 weeks', () => {
    const history = Array.from({ length: 15 }, (_, i) => ({ t: LAST + i, result: 'merged' }));
    expect(status({ history }).history.map((w) => w.t - LAST)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });
});

describe('parseStatus: what the file can’t make the page do', () => {
  it('rejects times out of range: a 1e300 or negative `next` is none (the strip still placed, at once)', () => {
    for (const next of [1e300, -1e300, -5, 0]) {
      const s = status({ next });
      expect(s.next).toBeNull();
      // (placed on now's grid by arithmetic, the last week holding now; a loop walking to 1e300 never returns, so the
      // test's timeout fails it, not a clock: a bound in ms flaked on a loaded push)
      const { cells } = weekStrip(s, NOW);
      expect(cells).toHaveLength(8);
      expect(cells.at(-1)!.start <= NOW && NOW < cells.at(-1)!.end).toBe(true);
    }
    // the strip's arithmetic on a 1e300 the parse let through: eight cells all the same
    for (const next of [1e300, -1e300]) expect(weekStrip({ ...status(), next }, NOW).cells).toHaveLength(8);
    expect(parseStatus(sample({ at: 1e300 }), NOW)).toBeNull();
    expect(parseStatus(sample({ at: Date.UTC(2019, 0, 1) }), NOW)).toBeNull();
    expect(status({ run: { ...(sample().run as object), startedAt: NOW + 500 * DAY } }).run).toBeNull();
    expect(status({ run: { ...(sample().run as object), endedAt: -1 } }).run?.endedAt).toBeNull();
    expect(status({ history: [{ t: 1e300, result: 'merged' }, { t: LAST, result: 'held' }] }).history.map((w) => w.result)).toEqual(['held']);
    expect(status({ alert: { text: 'x', since: NOW + 401 * DAY } }).alert?.since).toBeNull();
    expect(status({ next: NOW + 399 * DAY }).next).toBe(NOW + 399 * DAY);
  });
  it('reads a link from before the account’s rename as the new name’s', () => {
    const s = status({ run: { ...(sample().run as object), url: 'https://github.com/huangwaylon/fitness/actions/runs/9' }, merge: { pr: 'https://github.com/huangwaylon/fitness/pull/9' } });
    expect([s.run?.url, s.merge?.pr]).toEqual(['https://github.com/waymu/fitness/actions/runs/9', 'https://github.com/waymu/fitness/pull/9']);
    expect(status({ merge: { pr: 'https://github.com/huangwaylon/fitness/x"onclick=1' } }).merge?.pr).toBeNull();
    expect(status({ merge: { pr: 'https://github.com/huangwaylon/other/pull/1' } }).merge?.pr).toBeNull();
  });
  it('keeps only the repo’s links (no javascript:, no other host, nothing over-long) and caps texts', () => {
    const bad = ['javascript:alert(1)', 'https://evil.example/waymu/fitness/', 'https://github.com/someone/fitness/pull/1', `https://github.com/waymu/fitness/${'a'.repeat(400)}`, 'https://github.com/waymu/fitness/x"onclick=1', 'https://github.com/waymu/fitness/../../evil/repo', 'https://github.com/huangwaylon/fitness/%2e%2e/%2E%2E/evil', 'https://github.com/waymu/fitnessX/pull/1'];
    for (const u of bad) {
      const s = status({ run: { ...(sample().run as object), url: u }, merge: { pr: u }, alert: { text: 'x', since: NOW, runUrl: u, prUrl: u }, dataset: { ...(sample().dataset as object), url: u }, history: [{ t: LAST, result: 'merged', runUrl: u }] });
      expect([s.run?.url, s.merge?.pr, s.alert?.runUrl, s.alert?.prUrl, s.dataset?.url, s.history[0].runUrl], u).toEqual([null, null, null, null, null, null]);
      expect(factRows(s, NOW).filter((f) => f.href)).toEqual([]);
      expect(menuLinks({ ...s, verdict: 'held' }, NOW).map((l) => l.id)).toEqual(['workflow']);
    }
    expect(status({ dataset: { tag: 'k'.repeat(81) } }).dataset).toBeNull();
    expect(status({ alert: { text: 'x'.repeat(301), since: NOW } }).alert).toBeNull();
    expect(status({ dataset: { tag: 'kalori-x', date: '<b>' } }).dataset?.date).toBeNull();
  });
});

describe('verdictView', () => {
  it('gives each verdict its tone, word and sentence', () => {
    const v = (over: Record<string, unknown>) => { const x = verdictView(status(over), NOW); return [x.tone, x.word, x.sentence]; };
    expect(v({})).toEqual(['good', 'Healthy', '']); // the word says it
    expect(v({ verdict: 'running', run: { ...(sample().run as object), result: 'running', round: 3, shardsDone: 7, endedAt: null, startedAt: NOW - 3600_000 } }))
      .toEqual(['busy', 'Fetching', 'Round 3 · 7 of 20 shards done']);
    expect(v({ verdict: 'held', reasons: ['band_gone'], diff: { ...(sample().diff as object), tripped: [{ code: 'band_gone', key: 'gone', share: 0.021, limit: 0.015 }] } }))
      .toEqual(['warn', 'Held', "Too many changes, not applied (Removed 2.1%, limit 1.5%). The app keeps 11/11 (Wed)'s data."]);
    // only the gates that tripped, never a band within its limit; a file from before `tripped`: the words alone
    expect(v({ verdict: 'held', reasons: ['band_values'], diff: { ...(sample().diff as object), tripped: [{ code: 'band_values', key: 'renamed', share: 0.012, limit: 0.01 }] } })[2])
      .toBe("Too many changes, not applied (Renamed 1.2%, limit 1.0%). The app keeps 11/11 (Wed)'s data.");
    expect(v({ verdict: 'held', reasons: ['band_gone'] })[2]).toBe("Too many changes, not applied (Removed). The app keeps 11/11 (Wed)'s data.");
    expect(v({ verdict: 'held', reasons: ['band_gone'], diff: { ...(sample().diff as object), tripped: [{ code: 'band_gone', key: 'gone', share: null, limit: 0.015 }] } })[2])
      .toBe("Too many changes, not applied (Removed). The app keeps 11/11 (Wed)'s data.");
    expect(v({ verdict: 'held', reasons: ['tests'] })[2]).toBe('Tests failed.');
    expect(v({ verdict: 'held', reasons: ['band_items'] })[2]).toBe("Unusual changes, not applied (Item count). The app keeps 11/11 (Wed)'s data.");
    expect(v({ verdict: 'held', reasons: ['main_moved'] })).toEqual(['warn', 'Held', 'Held: something else changed at the same time.']);
    expect(v({ verdict: 'late' })).toEqual(['warn', 'Late', "The 11/11 (Wed) 2:41 run hasn't started yet."]); // the missed run, not `next`
    expect(v({ verdict: 'failing', reasons: ['limits'] })).toEqual(['bad', 'Failing', 'Still rate-limited after 2 rounds.']);
    expect(v({ verdict: 'failing', reasons: ['drift'] })[2]).toBe("The site changed; pages don't parse.");
    expect(v({ verdict: 'none', run: null, dataset: null, history: [] })).toEqual(['idle', 'No data yet', '']); // the strip's first update line
  });
});

describe('every reason in words', () => {
  it('has a sentence (or a band’s line), English only', () => {
    const s = status();
    const all = REASONS.map((r) => reasonText(s, r, NOW));
    expect(all.filter((x) => x.startsWith('kalori.') || /[ぁ-んァ-ン一-龥]/.test(x))).toEqual([]);
    expect(reasonText(s, 'reverted', NOW)).toBe('Tests failed, so it was reverted.');
    expect(reasonText(s, 'band_values', NOW)).toBe('Values changed');
    expect(reasonText(status({ diff: { ...(sample().diff as object), tripped: [{ code: 'band_values', key: 'values', share: 0.02, limit: 0.01 }] } }), 'band_values', NOW)).toBe('Values changed 2.0%, limit 1.0%');
    expect(reasonText(s, 'band_shops', NOW)).toBe('Shop count');
    expect(reasonText(s, 'nonut', NOW)).toBe('Items without nutrition jumped.');
  });
});

describe('遅れ by the phone’s clock', () => {
  it('a day past the scheduled run with no newer one, even when the file says 順調', () => {
    const s = status({ next: LAST, run: { ...(sample().run as object), startedAt: LAST - WEEK, endedAt: LAST - WEEK + 3600_000 } });
    expect(verdictOf(s, LAST + DAY - 1)).toBe('healthy');
    expect(verdictOf(s, LAST + DAY + 1)).toBe('late');
    expect(verdictView(s, LAST + DAY + 1).sentence).toBe("The 11/11 (Wed) 2:41 run hasn't started yet.");
  });
  it('the file’s 遅れ names the missed run, not the coming one the workflows wrote as `next`', () => {
    // the watch's 遅れ: no refresh since 11/04, the file written 11/13 with next = 11/18
    const run = { ...(sample().run as object), startedAt: LAST - WEEK, endedAt: LAST - WEEK + 3600_000 };
    const s = status({ verdict: 'late', reasons: ['late'], run });
    expect(verdictView(s, NOW).sentence).toBe("The 11/11 (Wed) 2:41 run hasn't started yet.");
    expect(reasonText(s, 'late', NOW)).toBe("The 11/11 (Wed) 2:41 run hasn't started yet.");
    // a week on, still none: the last one due
    expect(verdictView(status({ verdict: 'late', next: NEXT + WEEK, run }), NEXT + DAY).sentence).toBe("The 11/18 (Wed) 2:41 run hasn't started yet.");
    // 遅れ by the phone's clock: `next` itself is the missed one
    expect(verdictView(status({ next: LAST, run }), LAST + DAY + 1).sentence).toBe("The 11/11 (Wed) 2:41 run hasn't started yet.");
  });
  it('not once a run started since, nor over 保留 or 不調', () => {
    const late = NEXT + 2 * DAY;
    expect(verdictOf(status({ run: { ...(sample().run as object), startedAt: NEXT + 60_000 } }), late)).toBe('healthy');
    expect(verdictOf(status({ verdict: 'failing' }), late)).toBe('failing');
    expect(verdictOf(status({ verdict: 'held' }), late)).toBe('held');
    expect(verdictOf(status({ verdict: 'none', run: null }), late)).toBe('late');
  });
});

describe('edges and factRows', () => {
  it('次回 the run’s day · 品目 the accepted data’s; 不調: 最後の成功 (the newest merged run)', () => {
    expect(edges(status(), NOW)).toEqual({ next: '11/18', outcome: '54,269 items · 448 shops' });
    expect(edges(status({ next: null, dataset: null }), NOW)).toEqual({ next: null, outcome: null });
    const h = sample().history as Record<string, unknown>[];
    expect(edges(status({ verdict: 'failing', history: [...h.slice(0, -1), { ...h.at(-1), result: 'failed' }] }), NOW).outcome).toBe('Last success 11/4 (Wed) 2:42');
  });
  it('くわしく: データ, 網羅, 実行 (unless ⋯ opens it), 所要時間, ラウンド, 変更率 and PR (unless 保留 says them), デプロイ', () => {
    const f = factRows(status({ merge: { sha: null, deploy: 'pending', pr: 'https://github.com/waymu/fitness/pull/812' } }), NOW);
    expect(f.map((r) => [r.id, r.value])).toEqual([
      ['data', 'kalori-2026-11-11'],
      ['coverage', 'Complete'],
      ['run', '#123456'],
      ['took', '4 h 12 min'],
      ['rounds', '2'],
      ['rate', 'Added 0.0%, limit 2.0%, Removed 0.0%, limit 1.5%, Values changed 0.1%, limit 5.0%, Estimates changed 0.0%, limit 5.0%'],
      ['pr', '#812'],
      ['deploy', 'Pending']
    ]);
    expect(f.find((r) => r.id === 'data')?.href).toContain('/releases/tag/kalori-2026-11-11');
    expect(f.find((r) => r.id === 'run')?.href).toContain('/actions/runs/123456');
    const held = factRows(status({ verdict: 'held', merge: { sha: null, deploy: 'held', pr: 'https://github.com/waymu/fitness/pull/812' } }), NOW).map((r) => r.id);
    expect(held).toEqual(['data', 'coverage', 'took', 'rounds', 'deploy']);
  });
  it('coverage in counts while incomplete; only what the file has', () => {
    const f = factRows(status({ coverage: { complete: false, fetched: 30000, discovered: 54000, failed: 12 }, run: null, dataset: null, diff: null, merge: null }), NOW);
    expect(f.map((r) => [r.id, r.value])).toEqual([['coverage', '30,000 of 54,000 items · 12 failed']]);
  });
});

describe('alertLines and menuLinks', () => {
  it('確認が必要: only what the sentence leaves out (保留’s PR to merge by hand, the other reasons, an alert no reason words)', () => {
    const pr = 'https://github.com/waymu/fitness/pull/9';
    expect(alertLines(status({ verdict: 'failing', reasons: ['crash', 'publish'], merge: { pr } }), NOW)).toEqual(['Publishing failed.']);
    expect(alertLines(status({ verdict: 'failing', reasons: ['crash'] }), NOW)).toEqual([]);
    const merge = 'Check the PR and merge it by hand if it looks right.';
    expect(alertLines(status({ verdict: 'held', reasons: ['band_gone'], merge: { pr } }), NOW)).toEqual([merge]);
    expect(alertLines(status({ verdict: 'held', reasons: ['band_gone', 'tests'], merge: { pr } }), NOW)).toEqual([merge, 'Tests failed.']);
    expect(alertLines(status({ verdict: 'held', reasons: ['band_gone'] }), NOW)).toEqual([]);
    expect(alertLines(status({ alert: { text: 'ひと言', since: NOW } }), NOW)).toEqual(['ひと言']);
    expect([alertLines(status(), NOW), alertLines(status({ verdict: 'running' }), NOW)]).toEqual([[], []]);
  });
  it('⋯: 実行を開く while a run is worth a look, PRを開く while 保留, ワークフローを開く always', () => {
    const ids = (over: Record<string, unknown>) => menuLinks(status(over), NOW).map((l) => l.id);
    const pr = 'https://github.com/waymu/fitness/pull/9';
    expect(ids({})).toEqual(['workflow']);
    expect(ids({ verdict: 'running' })).toEqual(['run', 'workflow']);
    expect(ids({ verdict: 'failing' })).toEqual(['run', 'workflow']);
    expect(ids({ verdict: 'held', merge: { pr } })).toEqual(['run', 'pr', 'workflow']);
    expect(menuLinks(status({ verdict: 'held', merge: { pr } }), NOW).map((l) => l.href)).toEqual([
      'https://github.com/waymu/fitness/actions/runs/123456', pr, 'https://github.com/waymu/fitness/actions/workflows/kalori-scrape.yml'
    ]);
  });
});

describe('weekStrip (直近8週)', () => {
  it('a cell a week, the newest holding now; 公開 · 保留 · 失敗 · none', () => {
    const h = sample().history as Record<string, unknown>[];
    h[5] = { ...h[5], result: 'held' };
    h[6] = { ...h[6], result: 'failed' };
    h.splice(2, 1);
    const { cells, ticks, summary, last, empty } = weekStrip(status({ history: h }), NOW);
    expect(cells.map((c) => c.state)).toEqual(['ok', 'ok', 'none', 'ok', 'ok', 'warn', 'fail', 'ok']);
    expect(cells.at(-1)!.start).toBeLessThanOrEqual(NOW);
    expect(cells.at(-1)!.end).toBeGreaterThan(NOW);
    expect(cells.at(-1)!.label).toBe('11/11 (Wed) · published · +12 · 38 changed · 3 ended · 4 h 12 min');
    expect(cells[2].label).toBe('10/7 (Wed) · no run');
    expect(ticks.map((t) => t.i)).toEqual([1, 3, 5, 7]);
    expect(ticks.at(-1)!.label).toBe('11/11');
    expect(summary).toBe('Last 8 weeks: 5 published, 1 held, 1 failed');
    expect([last, empty]).toEqual([{ i: 7, label: '11/11' }, null]);
    // never a run: 最初の更新 in its place
    expect(weekStrip(status({ verdict: 'none', history: [] }), NOW)).toMatchObject({ last: null, empty: { text: 'First update around 11/18' } });
  });
  it('the newest run of a week decides it (a failure then a retry merged)', () => {
    const h = [{ t: LAST, result: 'failed' }, { t: LAST + 3 * 3600_000, result: 'merged' }];
    expect(weekStrip(status({ history: h }), NOW).cells.at(-1)!.state).toBe('ok');
  });
  it('steps past a missed run: the week holding now is empty', () => {
    const { cells } = weekStrip(status(), NEXT + 2 * DAY);
    expect(cells.at(-1)!.state).toBe('none');
    expect(cells.at(-2)!.state).toBe('ok');
  });
});

describe('the bar', () => {
  it('追加 · 値の変更 · 終了 · 削除, one line', () => {
    const { parts, summary } = changeParts(status().diff!);
    expect(parts.map((p) => [p.id, p.tone, p.n])).toEqual([['added', 'leaf', 12], ['valuesChanged', 'yuzu', 38], ['endedChanged', 'hatch', 3], ['gone', 'sunk', 0]]);
    expect(summary).toBe('Last changes: Added 12, Values changed 38, Ended 3, Removed 0');
  });
});

describe('fetchStatus', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads the file past the cache; a failure is offline, http or json', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(sample()), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const r = await fetchStatus(undefined, 'https://x/status.json');
    expect(r.ok && r.status.verdict).toBe('healthy');
    expect(fetch).toHaveBeenCalledWith('https://x/status.json', expect.objectContaining({ cache: 'no-cache' }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    expect(await fetchStatus()).toEqual({ ok: false, err: 'http', http: 404 });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"v":2}', { status: 200 })));
    expect(await fetchStatus()).toEqual({ ok: false, err: 'json', http: 200 });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    expect(await fetchStatus()).toEqual({ ok: false, err: 'offline', http: null });
  });
});
