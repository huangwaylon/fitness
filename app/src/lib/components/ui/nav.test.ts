// One navigation model (docs/design.md "Navigation"): ‹ top-left only with a level below, ✕ top-right always, never the
// same thing, one size of both; every other way out (Esc, the backdrop, a swipe down, the system's back) one of the two.
// The rules under "the navigation v2 rules" each start with the files that still break them (the area packages' to
// empty: a file fixed leaves its list, and the list may only shrink — a new offender fails).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../../..');
function walk(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}
const svelteFiles = (dir: string) => walk(dir, /\.svelte$/);
const read = (fs: string[]) => fs.filter((f) => !f.includes('/dev/')).map((f) => ({ f: relative(SRC, f), src: readFileSync(f, 'utf8') }));
const files = read([...svelteFiles(join(SRC, 'lib/components')), ...svelteFiles(join(SRC, 'routes'))]);
/** Every component and module of the app and the viewer (the v2 rules'). */
const app = read([...walk(join(SRC, 'lib'), /\.(svelte|ts)$/), ...walk(join(SRC, 'routes'), /\.(svelte|ts)$/), ...walk(join(SRC, 'pub'), /\.(svelte|ts)$/)]);
/** (the kit's own two, whose comments show their tags) */
const svelte = app.filter((x) => x.f.endsWith('.svelte') && !/ui\/Nav(Bar|Button)\.svelte$/.test(x.f));
const uses = (src: string, name: string) => new RegExp(`import ${name} from '[^']*/${name}\\.svelte'`).test(src);
/** A component's tags (`<NavBar …>`), braces and all. */
const tags = (src: string, name: string) => [...src.matchAll(new RegExp(`<${name}\\b(?:[^>{]|\\{[^}]*\\})*>`, 'g'))].map((m) => m[0]);
/** The offenders still listed: none fixed but left on the list (it only shrinks), none new. */
const only = (found: string[], listed: string[]) => expect([...new Set(found)].sort()).toEqual([...listed].sort());

describe('navigation', () => {
  it('every modal <dialog> carries the shared close (NavBar or NavButton); banners are not modals', () => {
    const closes = (src: string) => uses(src, 'NavBar') || uses(src, 'NavButton');
    const bad = files.filter((x) => /<dialog\b/.test(x.src) && !/Toast/.test(x.f) && !closes(x.src)).map((x) => x.f);
    expect(bad).toEqual([]);
  });
  it('a paper sheet always renders the title bar with ✕, but a confirm (キャンセル + the verb in its footer: Sheet\'s own, or the caller\'s)', () => {
    const sheet = files.find((x) => x.f.endsWith('ui/Sheet.svelte'))!.src;
    expect(sheet).toMatch(/<NavBar\b[^>]*onclose=\{confirm \? null : /);
    const confirms = files.filter((x) => /<Sheet\b[^>]*\bconfirm\b/.test(x.src));
    expect(confirms.length).toBeGreaterThan(0);
    // (a caller's own footer has キャンセル; confirm={{ … }}: Sheet draws it)
    for (const x of confirms) expect(x.src, x.f).toMatch(/common\.cancel|\sconfirm=\{\{/);
    expect(sheet).toMatch(/ask\.cancel \?\? t\('common\.cancel'\)/);
  });
  it('every top panel renders its own title bar with ✕ and ‹ back', () => {
    const phones = files.filter((x) => /<Sheet\b[^>]*variant="top"/.test(x.src));
    expect(phones.length).toBeGreaterThan(0);
    for (const x of phones) expect(x.src, x.f).toMatch(/<NavBar\b[^>]*onback=[^>]*onclose=/);
  });
  it('every sheet names its usage counter (Sheet / ActionSheet `name` or `timed`: unnamed, all counted as sheet:other)', () => {
    const tags = files.filter((x) => !x.f.endsWith('ui/ActionSheet.svelte')).flatMap((x) => [...x.src.matchAll(/<(?:Action)?Sheet\b(?:[^>{]|\{[^}]*\})*>/g)].map((m) => ({ f: x.f, tag: m[0] })));
    expect(tags.length).toBeGreaterThan(20);
    expect(tags.filter((x) => !/\b(name|timed)=/.test(x.tag)).map((x) => x.f)).toEqual([]);
  });
  // (お金's half-height sheets alone opt in, the user's review of 2026-12-08: ui/Sheet `swipe` draws the grabber)
  it('nothing draws a grabber (swipe-down is never advertised) but ui/Sheet’s opt-in `swipe`, and only お金’s sheets opt in', () => {
    expect(files.filter((x) => /grabber/.test(x.src)).map((x) => x.f)).toEqual(['lib/components/ui/Sheet.svelte']);
    expect(files.filter((x) => /<Sheet\b[^>]*\sswipe\b/.test(x.src)).map((x) => x.f)).toEqual(['lib/components/finance/FinSheet.svelte']);
  });
  it('back and close buttons are the shared NavButton (no ad-hoc ones): no ✕ / × typed into a button, no hand-drawn ✕ path, no button named 閉じる / 戻る but it', () => {
    const glyph = /<button\b[^>]*>\s*[✕×✖]\s*<\/button>/;
    const drawn = /d="M6 6l12 12M18 6L6 18"|d="M6 6 L18 18|d="M18 6 6 18"/;
    const named = /<button\b[^>]*aria-label=\{t\('common\.(close|back)'\)\}/;
    const adhoc = files.filter((x) => !/ui\/(NavButton|Icon)\.svelte$/.test(x.f) && (glyph.test(x.src) || drawn.test(x.src) || named.test(x.src))).map((x) => x.f);
    expect(adhoc).toEqual([]);
  });
  it('one size: NavBar and NavButton take no size (the 32px disc in the 44px hit everywhere)', () => {
    const sized = files.filter((x) => /<Nav(Bar|Button)\b[^>]*\bsize=/.test(x.src)).map((x) => x.f);
    expect(sized).toEqual([]);
  });
  it('one look: ‹ ✕ ⚙ are the game disc everywhere, over a photo or a map too (no smoked "photo" variant, no look prop)', () => {
    const btn = files.find((x) => x.f.endsWith('ui/NavButton.svelte'))!.src;
    expect(btn).not.toMatch(/\blook\??:|\.photo\b|backdrop-filter/);
    expect(files.filter((x) => /<Nav(Bar|Button)\b[^>]*\blook=/.test(x.src)).map((x) => x.f)).toEqual([]);
  });
  it('the title bar\'s lead / trailing slots hold compact controls only (a NavButton tool, a pill), never a chip of words like キャンセル', () => {
    const snippets = files.flatMap((x) => [...x.src.matchAll(/\b(?:lead|trailing)=\{(?:[^}]*?\?\s*)?(\w+)\s*(?::\s*null\s*)?\}/g)].map((m) => ({ f: x.f, name: m[1], src: x.src })));
    expect(snippets.length).toBeGreaterThan(0);
    const bad = snippets.filter(({ name, src }) => {
      const body = src.match(new RegExp(`\\{#snippet ${name}\\(\\)\\}([\\s\\S]*?)\\{/snippet\\}`))?.[1] ?? '';
      return /common\.(cancel|save|done)/.test(body);
    }).map((x) => `${x.f}: ${x.name}`);
    expect(bad).toEqual([]);
  });
  it('a confirm answers with its verb, never はい / いいえ', () => {
    const read = (f: string) => JSON.parse(readFileSync(join(SRC, 'lib/i18n', f), 'utf8')) as Record<string, string>;
    const ja = { ...read('ja.json'), ...read('island.ja.json') };
    expect(Object.entries(ja).filter(([, v]) => v === 'はい' || v === 'いいえ').map(([k]) => k)).toEqual([]);
  });
});

describe('the navigation v2 rules (docs/design.md "Navigation")', () => {
  it('‹ and ✕ never do the same thing: no title bar with one handler for both', () => {
    const same = svelte.filter((x) => tags(x.src, 'NavBar').some((t) => {
      const back = t.match(/\sonback=\{([^}]*)\}/)?.[1].trim(), close = t.match(/\sonclose=\{([^}]*)\}/)?.[1].trim();
      return !!back && back === close;
    })).map((x) => x.f);
    only(same, ['lib/components/look/DressSheet.svelte', 'lib/sugoroku/components/SugorokuPlay.svelte']);
  });

  it('✕ comes from a title bar’s end slot (NavBar onclose), or a floating map disc or map card (NavButton float / the cards)', () => {
    const CARDS = ['lib/components/places/PlaceFloat.svelte', 'lib/components/hiking/TrailFloat.svelte'];
    const loose = svelte.filter((x) => !CARDS.includes(x.f) && tags(x.src, 'NavButton').some((t) => /\skind="close"/.test(t) && !/\sfloat\b/.test(t))).map((x) => x.f);
    only(loose, [
      'lib/components/board/BoardView.svelte', 'lib/components/editor/Editor.svelte', 'lib/components/food/FoodPhoto.svelte',
      'lib/components/food/FoodSearch.svelte', 'lib/components/island/FarmPicker.svelte', 'lib/components/island/FruitTree.svelte', 'lib/components/island/SayPicker.svelte', 'lib/components/museum/MuseumCard.svelte',
      'lib/components/sheets/HarvestOverlay.svelte', 'lib/components/shop/Counter.svelte', 'lib/components/shop/ShopRoom.svelte', 'lib/components/tent/HhaLetter.svelte',
      'lib/components/tent/StereoPicker.svelte', 'lib/components/ui/PhotoPager.svelte'
    ]);
    // never in ‹'s place
    const leads = svelte.flatMap((x) => [...x.src.matchAll(/\blead=\{(?:[^}]*?\?\s*)?(\w+)/g)].map((m) => ({ f: x.f, body: x.src.match(new RegExp(`\\{#snippet ${m[1]}\\(\\)\\}([\\s\\S]*?)\\{/snippet\\}`))?.[1] ?? '' })));
    expect(leads.filter((l) => /kind="close"/.test(l.body)).map((l) => l.f)).toEqual([]);
    // お金's sheets frame themselves with the one title bar too
    only(['lib/components/finance/FinSheet.svelte'].filter((f) => !uses(app.find((x) => x.f === f)!.src, 'NavBar')), ['lib/components/finance/FinSheet.svelte']);
  });

  it('every <Sheet with a text field says what a close does to its draft: dirty=, guardForm( or navNoDraft (none to lose)', () => {
    const field = /<textarea\b|<select\b|<input\b(?![^>]*\stype="(?:checkbox|radio|range|file|button|submit|color)")/;
    const bare = svelte.filter((x) => /<Sheet\b/.test(x.src) && field.test(x.src) && !/\sdirty=|guardForm\(|navNoDraft/.test(x.src)).map((x) => x.f);
    only(bare, [
      'lib/components/bots/GymDayEditor.svelte', 'lib/components/editor/Editor.svelte', 'lib/components/editor/ResetConfirm.svelte', 'lib/components/finance/desk/BankImport.svelte',
      'lib/components/finance/desk/BulkPreview.svelte', 'lib/components/finance/desk/EntryDialog.svelte', 'lib/components/finance/desk/GridPreview.svelte', 'lib/components/look/LookPage.svelte',
      'lib/components/places/PlacesFilter.svelte', 'lib/components/shares/SharesSheet.svelte', 'lib/components/tent/TentEdit.svelte', 'lib/components/todo/TodoSheet.svelte',
      'lib/components/travel/PackList.svelte', 'lib/english/components/FlagSheet.svelte'
    ]);
  });

  it('a confirm has one キャンセル (its own); an ActionSheet none (✕ is it); no native confirm( but the desk’s', () => {
    const twice = svelte.filter((x) => tags(x.src, 'Sheet').some((t) => /\sconfirm=\{\{/.test(t)) && /t\('common\.cancel'\)/.test(x.src)).map((x) => x.f);
    only(twice, ['lib/components/tent/TentEdit.svelte']);
    const rows = svelte.filter((x) => uses(x.src, 'ActionSheet') && /label:\s*t\('common\.cancel'\)|id:\s*'cancel'/.test(x.src)).map((x) => x.f);
    only(rows, []);
    const native = app.filter((x) => !x.f.startsWith('lib/components/finance/desk/') && (/\bwindow\.confirm\(/.test(x.src) || (/(?<![\w.$])confirm\(/.test(x.src) && !/(?:const|let|function)\s+confirm\b/.test(x.src)))).map((x) => x.f);
    only(native, []);
  });

  it('a route’s or a room’s way back is the labelled pill (NavButton kind="back" text=), never a title bar’s ‹ or ✕', () => {
    const ROUTES = svelte.filter((x) => /^routes\/.+\+page\.svelte$/.test(x.f) || ['lib/components/rooms/RoomShell.svelte', 'lib/components/board/BoardView.svelte', 'lib/components/editor/EditorPage.svelte'].includes(x.f));
    expect(ROUTES.length).toBeGreaterThan(8);
    const bad = ROUTES.filter((x) => tags(x.src, 'NavBar').some((t) => /\son(back|close)\b|\{on(back|close)\}/.test(t)) || tags(x.src, 'NavButton').some((t) => /\skind="back"/.test(t) && !/\stext=/.test(t))).map((x) => x.f);
    only(bad, ['routes/speech/+page.svelte']);
  });

  it('a room or a route leaves through ui-state/leave.ts (no goto(resolve(\'/\'))); Kit’s shallow history only there', () => {
    const LEAVE = 'lib/ui-state/leave.ts';
    const home = app.filter((x) => x.f !== LEAVE && /goto\(\s*(?:`\$\{)?resolve\('\/'\)/.test(x.src)).map((x) => x.f);
    only(home, ['lib/components/rooms/roomLife.ts', 'routes/pair/+page.svelte', 'routes/speech/+page.svelte', 'routes/sugoroku/+page.svelte']);
    const shallow = app.filter((x) => x.f !== LEAVE && (/import\s*\{[^}]*\b(pushState|replaceState)\b[^}]*\}\s*from\s*'\$app\/navigation'/.test(x.src) || /\b(shallow|replaceState):\s*true/.test(x.src))).map((x) => x.f);
    only(shallow, ['lib/components/island/Hud.svelte', 'lib/store/live.ts', 'routes/pair/+page.svelte']);
  });

  it('a sheet’s close leaves its banner alone (an undo outlives it: ToastHost re-hosts it)', () => {
    expect(app.find((x) => x.f === 'lib/components/ui/Sheet.svelte')!.src).not.toMatch(/toasts\.dismiss\(\)/);
  });
});
