// The gate's e2e selection (scripts/e2e-impact.ts) and e2e/impact.json's rules.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { context, fill, mapFile, oldCopy, reOf, select, type Ctx } from './e2e-impact.ts';

const ctx: Ctx = {
  specs: ['boot.spec.ts', 'tent.spec.ts', 'tent-hold.spec.ts', 'bots-call.spec.ts', 'bots-mic-role.spec.ts', 'fishing3d.spec.ts', 'offline.spec.ts', 'big.spec.ts'],
  importers: new Map([['island.ts', Array.from({ length: 11 }, (_, i) => `s${i}.spec.ts`)], ['trips.ts', ['tent-hold.spec.ts']]]),
  rules: [
    ['static/sounds/**', ['offline']],
    ['src/lib/components/bots/*/**', ['bots-$1*', 'bots-mic-$1*']],
    ['src/lib/components/tent/**', ['tent*']],
    ['src/lib/nowhere/**', ['missing']],
    ['src/lib/huge/**', ['big']]
  ],
  gate: ['boot.spec.ts'],
  cost: (s) => (s === 'big.spec.ts' ? 2_000_000 : 10_000)
};

describe('e2e impact', () => {
  it('maps a path by the first rule whose specs exist, $1 its first *, else the file name', () => {
    expect(mapFile('src/lib/components/bots/call/Call.svelte', ctx)).toEqual(['bots-call.spec.ts']);
    expect(mapFile('src/lib/components/bots/role/x.ts', ctx)).toEqual(['bots-mic-role.spec.ts']);
    expect(mapFile('src/lib/components/tent/engine.ts', ctx)).toEqual(['tent-hold.spec.ts', 'tent.spec.ts']);
    expect(mapFile('static/sounds/a.m4a', ctx)).toEqual(['offline.spec.ts']);
    expect(mapFile('src/lib/components/world3d/fishing3d.ts', ctx)).toEqual(['fishing3d.spec.ts']);
    expect(mapFile('src/lib/nowhere/x.ts', ctx)).toEqual([]);
    expect(mapFile('static/x.webp', ctx)).toEqual([]);
  });

  it('changed specs 3×, a helper its importers, an unmapped file the gate set only', () => {
    const s = select(['e2e/tent.spec.ts', 'e2e/trips.ts', 'src/lib/store/actions.ts', 'src/lib/x.test.ts', 'static/sounds/b.m4a'], ctx);
    expect(s.gate).toEqual(['boot.spec.ts']);
    expect(s.x3).toEqual(['tent.spec.ts']);
    expect([...s.reached.keys()].sort()).toEqual(['offline.spec.ts', 'tent-hold.spec.ts']);
    expect(s.gateOnly).toEqual(['src/lib/store/actions.ts']);
    expect(s.ms).toBe(10_000 + 30_000 + 20_000);
  });

  it('a helper most specs import adds nothing', () => {
    expect(select(['e2e/island.ts'], ctx).reached.size).toBe(0);
  });

  it('over the budget the reached specs drop out first, then the changed run once: never none', () => {
    const fits = select(['e2e/tent.spec.ts', 'src/lib/huge/a.ts'], ctx);
    expect([fits.x3, fits.once, fits.reached.size]).toEqual([['tent.spec.ts'], [], 0]);
    expect(fits.notes).toHaveLength(1);
    const over = select(['e2e/big.spec.ts', 'src/lib/components/tent/a.ts'], ctx);
    expect([over.x3, over.once, over.reached.size]).toEqual([[], ['big.spec.ts'], 0]);
    expect(over.ms).toBe(10_000 + 2_000_000);
    expect(over.notes).toHaveLength(2);
  });

  it('a sweep (over 8 changed specs) runs each once', () => {
    const many = Array.from({ length: 9 }, (_, i) => `m${i}.spec.ts`);
    const s = select(many.map((f) => `e2e/${f}`), { ...ctx, specs: [...ctx.specs, ...many] });
    expect([s.x3, s.once]).toEqual([[], many]);
  });

  it('a sweep over the budget runs the cheapest changed specs up to it, the rest left to the full tier', () => {
    const many = Array.from({ length: 9 }, (_, i) => `m${i}.spec.ts`);
    const s = select([...many, 'big.spec.ts', 'boot.spec.ts'].map((f) => `e2e/${f}`), { ...ctx, specs: [...ctx.specs, ...many] });
    expect([s.x3, s.once]).toEqual([[], many]);
    expect(s.ms).toBe(10 * 10_000);
    expect(s.notes[0]).toMatch(/11 specs changed.*1 left to the full logic tier/);
  });

  it("a catalog's changed or dropped strings reach the specs that spell them (edff9222: もういちど → もう一度)", () => {
    const before = { retry: 'もういちど', same: 'そのまま', n: '{n} こ のこり', gone: 'けした', ok: 'OK', off: 'Offline' };
    const after = { retry: 'もう一度', same: 'そのまま', n: '{n} 個 残り', ok: 'Okay', off: 'Offline!' };
    expect(oldCopy(before, after)).toEqual(['もういちど', 'こ のこり', 'けした', 'Offline']);
    const source = (s: string) => (s === 'tent.spec.ts' ? "getByRole('button', { name: 'もういちど' })" : s === 'offline.spec.ts' ? 'けした' : '');
    const s = select(['src/lib/i18n/ja.json'], { ...ctx, source }, new Map([['src/lib/i18n/ja.json', oldCopy(before, after)]]));
    expect([...s.reached]).toEqual([['tent.spec.ts', 'src/lib/i18n/ja.json: 「もういちど」'], ['offline.spec.ts', 'src/lib/i18n/ja.json: 「けした」']]);
    expect(s.gateOnly).toEqual([]);
    expect(select(['src/lib/i18n/ja.json'], { ...ctx, source }).gateOnly).toEqual(['src/lib/i18n/ja.json']);
  });

  it('no base: the gate set, then the cheapest specs up to the budget', () => {
    const s = fill(ctx);
    expect(s.gate).toEqual(['boot.spec.ts']);
    expect([...s.reached.keys()]).toEqual(ctx.specs.filter((f) => f !== 'boot.spec.ts' && f !== 'big.spec.ts').sort());
    expect(s.ms).toBe(70_000);
  });
});

describe('e2e/impact.json', () => {
  const app = join(import.meta.dirname, '..');
  const impact = JSON.parse(readFileSync(join(app, 'e2e', 'impact.json'), 'utf8')) as { rules: Ctx['rules']; unmapped: Record<string, string>; exact: Record<string, string> };
  const specs = readdirSync(join(app, 'e2e')).filter((f) => f.endsWith('.spec.ts'));
  const walk = (d: string): string[] => readdirSync(join(app, d)).flatMap((f) => (statSync(join(app, d, f)).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
  const dirs = new Map<string, string[]>();
  for (const f of walk('src').filter((f) => !f.endsWith('.test.ts'))) {
    const d = f.slice(0, f.lastIndexOf('/'));
    dirs.set(d, [...(dirs.get(d) ?? []), f]);
  }
  const unmapped = [...dirs].filter(([, files]) => !files.some((f) => mapFile(f, { rules: impact.rules, specs }).length)).map(([d]) => d);

  it('maps every source directory to a spec, or lists it in `unmapped` with why', () => {
    expect(unmapped.filter((d) => !impact.unmapped[d]), 'add an impact.json rule (or an `unmapped` entry with why)').toEqual([]);
  });

  it('lists in `unmapped` only directories there are, that no rule maps', () => {
    expect(Object.keys(impact.unmapped).filter((d) => !unmapped.includes(d))).toEqual([]);
  });

  // c5d8f757 broke /editor/?view=phone&edit (decor, gym red in the full tier) and the gate, with no rule to them, passed
  const repo = context(app);
  const phone = specs.filter((f) => /openEditor\(|view=phone/.test(readFileSync(join(app, 'e2e', f), 'utf8'))).sort();
  it("runs every spec that opens the phone editor for an editor or layoutEdit change, within the budget (c5d8f757's slip)", () => {
    expect(phone).toEqual(expect.arrayContaining(['decor.spec.ts', 'gym.spec.ts']));
    const slipped = ['src/lib/components/editor/Preview3D.svelte', 'src/lib/components/editor/previewCam.ts', 'src/lib/components/layoutEdit/IslandEdit.svelte', 'src/lib/components/layoutEdit/PlanStage.svelte', 'src/lib/components/world3d/engine.ts', 'src/lib/components/world3d/islandCam.ts'];
    const s = select(slipped, repo);
    const ran = new Set([...s.gate, ...s.x3, ...s.once, ...s.reached.keys()]);
    expect(phone.filter((f) => !ran.has(f)), 'specs opening /editor/?view=phone left out').toEqual([]);
    for (const f of ['src/lib/components/layoutEdit/PlanStage.svelte', 'src/lib/components/editor/Preview3D.svelte', 'src/routes/editor/+page.svelte'])
      expect(phone.filter((p) => !repo.gate.includes(p) && !mapFile(f, repo).includes(p)), f).toEqual([]);
  });

  it('each rule matches a file there is (the lib/world move left 14 on the old island paths)', () => {
    const all = [...dirs.values()].flat();
    expect(impact.rules.filter(([glob]) => !all.some((f) => reOf(glob).test(f))).map(([glob]) => glob)).toEqual([]);
  });

  // src/lib/sugoroku/** named `sugoroku` alone: sugoroku-watch, -speak and -invite ran only after the deploy
  const named = (p: string, s: string) => new RegExp(`^${p.replace(/[.-]/g, '\\$&').replace(/\*/g, '.*')}\\.spec\\.ts$`).test(s);
  const left = impact.rules.flatMap(([glob, pats]) =>
    pats.filter((p) => !/[*$]/.test(p)).flatMap((p) => {
      const out = specs.filter((s) => s.startsWith(`${p}-`) && !repo.gate.includes(s) && !pats.some((q) => named(q, s)));
      return out.length ? [[p, `${glob}: ${p} without ${out.join(', ')}`]] : [];
    }));
  it("a rule naming an exact spec lists its siblings outside the gate set (or `x*`), or the spec is in `exact` with why", () => {
    expect(left.filter(([p]) => !impact.exact[p]).map(([, why]) => why)).toEqual([]);
  });

  it('lists in `exact` only specs some rule leaves siblings out for', () => {
    expect(Object.keys(impact.exact).filter((p) => !left.some(([q]) => q === p))).toEqual([]);
  });

  it('names only specs there are', () => {
    const none = impact.rules.flatMap(([glob, pats]) => pats.filter((p) => !p.includes('$1') && !specs.some((s) => named(p, s))).map((p) => `${glob}: ${p}`));
    expect(none).toEqual([]);
  });
});
