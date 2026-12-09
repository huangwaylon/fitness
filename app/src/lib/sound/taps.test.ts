// Every tap has a sound (docs/design.md#taps): each tappable element in components/ and routes/
// names one in data-sfx (taps.ts), and the ones that leave it to their handler (`self`) or stay silent (`none`) say
// why here. A new button without a data-sfx fails this test.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAP_SFX } from './taps.ts';
import { CUES } from './cues.ts';

const SRC = join(import.meta.dirname, '../..');
/** dev/: the reaction gallery, a tool page (its chips fire reactions, which carry their own cues); editor/: the layout
 *  editor, a desktop tool page for the members (a mouse and a keyboard; no game sounds, its disabled buttons plain), but
 *  its phone view's もようがえ (IslandEdit, the tent's tray way); finance/desk/: お金の管理, /money/ on a desktop, the same kind of tool page. */
const SKIP = [/\/dev\//, /\/editor\/(?!IslandEdit\.svelte)/, /\/finance\/desk\//];

/** `self`: the handler (or what it sets off) plays the outcome's own cue. Where that sound comes from. */
const SELF: Record<string, string> = {
  'lib/components/bots/ScanStrip.svelte': 'the strip ticks as the finger lands on a cell or drags onto the next',
  'lib/components/tent/TentEdit.svelte': 'tick to pick, turn or move a piece and for a tab, confirm to place and for a wallpaper, boop when it can\'t, undo to put away, to take back (取り消す) and to clear',
  'lib/components/tent/TentRoom.svelte': 'toggle-on / toggle-off for the room\'s light switch',
  'lib/components/island/VisitorShop.svelte': 'a guest\'s shop, as the shop\'s かう: tick to pick a piece, buy for a buy, boop when it can\'t',
  'lib/components/rooms/EyeToggle.svelte': 'toggle-on / toggle-off for the first-person view',
  'lib/components/rooms/ShotTools.svelte': 'toggle-on / toggle-off for カメラめせん, toggle-on as the buttons hide',
  'lib/components/characters/Bubble.svelte': 'finishing a line is silent (as Ⓐ skips text in NH); then しずえ hops: host-tap',
  'lib/components/calendar/MonthChips.svelte': 'a month\'s chip ticks, a seventh pick boops (nothing taken)',
  'lib/components/ui/NavButton.svelte': 'the panel passes self: its ‹ plays back and its ✕ the panel-close tune (IslandPanel, the sheets)',
  'lib/components/ui/Sheet.svelte': 'backdrop / Esc: back',
  'lib/components/panel/SoundSection.svelte': 'toggle-on / toggle-off (効果音 previews a confirm); the slider ticks on change, not while dragged',
  'lib/components/bots/ItsPage.svelte': 'a facility\'s 探す and 自動で確定 play toggle-on / toggle-off (自動で確定 on asks first: its sheet opens), 取り消す back',
  'lib/components/bots/GymPage.svelte': 'ジム\'s 選択 plays toggle-on (a long press on a day too)',
  'lib/components/todo/TodoNotify.svelte': 'この端末に通知 plays toggle-on once the relay took the subscription (the boop when it couldn\'t), toggle-off at once',
  'lib/components/bots/ItsNotify.svelte': '通知 plays toggle-on once the Worker took the subscription (the boop when it couldn\'t), toggle-off at once',
  'lib/components/sheets/HarvestOverlay.svelte': '受け取る！ → the item-get fanfare (harvest-receive), or the boop if it fails',
  'lib/components/wallet/BuyConfirm.svelte': '買う！ → purchase (the wallet’s buy), or the boop if the wallet fell short',
  'lib/components/island/HudHealth.svelte': 'the dumbbell → jar-tap (R18: both look up at it), then the popup plays panel-open',
  'lib/components/island/FarmPop.svelte': 'ほる → dig (sceneSfx) where the plant was, as a plant\'s tap plays it',
  'lib/components/island/HudMenu.svelte': 'a tile (やること / 英語 / ベル / 旅行 / 地図 / 登山 / 結婚式 / ボット / 設定) → jar-tap (R18: both look up at it), then the panel or its sheet plays panel-open',
  'lib/components/shop/ShopRoom.svelte': 'a piece → tick; the card\'s 買う → purchase, or the boop when it can\'t be had; ‹ 島へ → scene-bench (out of the door)',
  'lib/components/shop/Counter.svelte': 'うる / かう → purchase, or the boop when nothing is picked or it can\'t be had',
  'lib/components/shop/PieceTile.svelte': 'a catch, a start or a piece → tick (its list\'s handler)',
  'lib/components/island/FruitTree.svelte': 'canopy → tree-shake; the fruit row and closing the popup → tick; the popup\'s ごはん button and a goal\'s cell → its sheet plays panel-open; a goal\'s mark → tick (nothing else); a daily check → toggle-on / toggle-off, emote-joy as all three are done',
  'lib/components/editor/IslandEdit.svelte': 'tick to pick, turn or move a thing and for a tab, confirm to put it down, boop when it can\'t, undo to put away (TentEdit\'s)',
  'lib/components/homes/HomePicker.svelte': 'これにする → confirm once the new look goes out (silent while it would not fit, or nothing changed)'
};

/** `none`: deliberately silent. */
const NONE: Record<string, string> = {
  'lib/components/ui/Toast.svelte': 'a banner with 取り消す: a tap only holds it (the button is the sound)',
  'lib/components/travel/whole/AllDaysMap.svelte': 'the logic-tier stub\'s empty-map tap (the drawn map makes no sound either)',
  'lib/components/hiking/TrailMap.svelte': 'the logic-tier stub\'s empty-map tap (the drawn map makes no sound either)',
  'lib/components/hiking/TrailsMap.svelte': 'the logic-tier stub\'s empty-map tap (the drawn map makes no sound either)',
  'lib/components/hiking/ElevCard.svelte': 'the elevation chart: a press-drag (or the keyboard\'s scrub) reads it, no act to sound',
  'lib/components/places/PlacesView.svelte': 'the search field: the system keyboard clicks',
  'lib/components/calboard/NamePick.svelte': 'the name search: the system keyboard clicks',
  'routes/pair/+page.svelte': 'the key field: the system keyboard clicks',
  'routes/speech/+page.svelte': 'the mic button: nothing sounds while the mic is open (sound.svelte.ts micFocus)',
  'lib/components/health/GoalEdit.svelte': 'a goal\'s field (its −/＋ tick): the system keyboard clicks',
  'lib/components/tent/TentEdit.svelte': 'a saved room\'s name field (the system keyboard); 保存, 呼び出す and 削除 sound their own (confirm, or boop when they can\'t)',
  'lib/components/look/LookPage.svelte': 'the name fields (the system keyboard); the choice already made does nothing; a full ＋ ほぞん shows its banner, as a disabled ok does nothing',
  'lib/components/look/ClosetGrid.svelte': 'the item or colour already worn does nothing',
  'lib/components/look/LookPreview.svelte': 'a tap only hops the preview (its own motion, no cue)',
  'lib/components/look/VillagerGrid.svelte': 'the search field (the system keyboard); the villager already worn does nothing',
  'lib/components/panel/SeasonSection.svelte': 'the choice already made does nothing',
  'lib/components/bots/GymDayEditor.svelte': 'the start time opens the system picker',
  'lib/components/travel/PackList.svelte': 'the add and rename fields: the system keyboard clicks',
  'lib/components/todo/TodoSheet.svelte': 'the add and edit fields: the system keyboard clicks',
  'lib/components/calendar/CalendarForm.svelte': 'the title field: the system keyboard clicks',
  'lib/components/calendar/MemberPaste.svelte': 'the names\' box: the system keyboard clicks',
  'lib/components/calendar/MemberRows.svelte': 'a member\'s name field: the system keyboard clicks',
  'lib/components/shares/NewShare.svelte': 'a share\'s name field (a new one\'s): the system keyboard clicks',
  'lib/components/shares/SharesSheet.svelte': 'a share\'s name field (名前を変更\'s): the system keyboard clicks',
  'lib/components/ui/Segmented.svelte': "the group, tab or page already shown does nothing (けんこう, ごはん, the health sheet's page switch)",
  'lib/components/ui/Chip.svelte': 'the chip already picked does nothing',
  'lib/components/places/PlacesFilter.svelte': 'the option already picked does nothing',
  'lib/components/ui/TabBar.svelte': 'the tab already shown does nothing',
  'lib/components/chart/Pick.svelte': 'a dropdown (けんこう, ごはん): its value already shown does nothing; it ticks on change (setWho, setPeriod)',
  'lib/components/panel/LangSection.svelte': 'the 言語 dropdown (iOS\'s own picker, as Pick): its value already shown does nothing',
  'lib/components/food/FoodSearch.svelte': 'the search field: the system keyboard clicks',
  'lib/components/food/FoodScan.svelte': 'the barcode number field: the system keyboard clicks',
  'lib/components/food/FoodAmount.svelte': 'the grams field: the system keyboard clicks; the meal already chosen does nothing',
  'lib/components/food/FoodPortion.svelte': 'the grams field: the system keyboard clicks; the state or portion already chosen does nothing',
  'lib/components/food/FoodRepeat.svelte': 'the weekday preset already chosen does nothing',
  'lib/components/food/FoodRecipe.svelte': 'the recipe\'s name field: the system keyboard clicks',
  'lib/components/food/FoodCustom.svelte': 'the custom food\'s fields (name, serving, weight, kcal, nutrients): the system keyboard clicks',
  'lib/components/food/CustomPhoto.svelte': 'the photo picker (iOS\'s own sheet; its box sounds page) and the crop\'s drag (a slide, no tap)',
  'lib/components/island/SayPicker.svelte': 'the phrase field: the system keyboard clicks',
  'lib/components/board/BoardView.svelte': 'the note field: the system keyboard clicks',
  'lib/components/wedding/Notes.svelte': 'the note field: the system keyboard clicks',
  'lib/components/wedding/Settings.svelte': 'the names, day, venue, time zone and category fields: the system keyboard clicks (the zone a native dropdown)',
  'lib/components/wedding/TaskForm.svelte': 'a task\'s fields (its title, dates, checklist items): the system keyboard and pickers',
  'lib/components/finance/EntryForm.svelte': 'an entry\'s fields (its amount, note, date): the system keyboard and pickers',
  'lib/components/finance/MoneyView.svelte': 'the keyboard\'s primer: never tapped (out of sight, focused by 支出を追加\'s tap, which sounds)',
  'lib/components/finance/SplitField.svelte': 'the split\'s slider (a drag, no tap)',
  'lib/components/finance/TemplateForm.svelte': 'a recurring cost\'s fields (its name, amount, category, day): the system keyboard and pickers',
  'lib/components/finance/MoneyPair.svelte': 'the code field: the system keyboard clicks',
  'lib/components/hiking/HikeForm.svelte': 'a hike\'s fields (the link, the file, the name, dates, figures, notes): the system keyboard, pickers and file sheet',
  'lib/components/hiking/PhotoStrip.svelte': 'the photo picker (iOS\'s own sheet; 写真を追加 sounds page)'
};

/** A real `disabled` swallows the tap (no boop). Only where silence is right; elsewhere use aria-disabled. */
const DISABLED: Record<string, string> = {
  'lib/components/panel/SoundSection.svelte': 'the volume slider while all sound is off (nothing could sound anyway)',
  'routes/pair/+page.svelte': 'つなぐ while the key is being checked (busy, not refused)',
  'lib/components/finance/MoneyPair.svelte': 'つなぐ while the code is being redeemed (busy, not refused)',
  'lib/components/finance/SettingsSheet.svelte': 'コードを発行 while one is being minted (busy, not refused)',
  'lib/components/finance/Header.svelte': '↻ while the record is being read (busy, not refused)',
  'lib/components/finance/MonthNav.svelte': '› on this month (the old app\'s disabled arrow: there is no month after it to go to)',
  'lib/components/finance/EntryList.svelte': 'a saving row\'s trash (保存中…: the old app offers no delete on it until it lands)',
};

function svelteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? svelteFiles(p) : n.endsWith('.svelte') ? [p] : [];
  });
}

/** The opening tag starting at `i` (`<…>`), skipping `>` inside quotes and `{…}`. */
function tagAt(src: string, i: number): string {
  let depth = 0, q: string | null = null;
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j];
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'" || (c === '`' && depth > 0)) q = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return src.slice(i, j + 1);
  }
  return src.slice(i);
}

const TAPPABLE = /^<(button|a|input|select|textarea)\b|\srole="(button|switch|tab|radio|checkbox|link|menuitem|option|slider)"|\sonclick=/;

interface Tap { file: string; line: number; tag: string; sfx: string[] }

function scan(): Tap[] {
  const out: Tap[] = [];
  for (const path of [...svelteFiles(join(SRC, 'lib/components')), ...svelteFiles(join(SRC, 'routes'))]) {
    const file = relative(SRC, path);
    if (SKIP.some((r) => r.test(`/${file}`))) continue;
    const src = readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
    const markup = src.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of markup.matchAll(/<[a-z][\w-]*/g)) {
      const tag = tagAt(markup, m.index);
      if (!TAPPABLE.test(tag) || (/^<a\b/.test(tag) && !/\shref=/.test(tag))) continue;
      const v = /\sdata-sfx=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
      // (ConfirmSheet's verb sounds its caller's `sfx`: counted at each <ConfirmSheet> below)
      if (file === 'lib/components/ui/ConfirmSheet.svelte' && v?.[2]?.trim() === 'sfx') continue;
      // the branches of a ternary; a bare prop (`{sfx}`): its type's literals (`sfx?: 'back' | 'self'`)
      const union = v?.[2] !== undefined && /^\s*\w+\s*$/.test(v[2]) ? new RegExp(`\\s${v[2].trim()}\\??:\\s*('[^;]*)`).exec(src)?.[1] : undefined;
      const sfx = !v ? [] : v[1] !== undefined ? [v[1]] : [...(union ?? v[2]).matchAll(/(?:^|[?:|])\s*'([^']*)'/g)].map((x) => x[1]);
      out.push({ file, line: markup.slice(0, m.index).split('\n').length, tag: tag.split('\n')[0].slice(0, 90), sfx });
    }
    // a ConfirmSheet's verb (it draws the button: its sound is the caller's `sfx`, else confirm)
    for (const m of markup.matchAll(/<ConfirmSheet\b/g)) {
      const tag = tagAt(markup, m.index);
      out.push({ file, line: markup.slice(0, m.index).split('\n').length, tag: '<ConfirmSheet>', sfx: [/\ssfx="([^"]*)"/.exec(tag)?.[1] ?? 'confirm'] });
    }
  }
  return out;
}

const taps = scan();
const VALID = new Set<string>([...TAP_SFX, 'self', 'none']);

describe('every tap has a sound (docs/design.md#taps)', () => {
  it('finds the app\'s tappables', () => {
    expect(taps.length).toBeGreaterThan(40);
  });
  it('every tappable names its sound in data-sfx', () => {
    const missing = taps.filter((t) => !t.sfx.length).map((t) => `${t.file}:${t.line} ${t.tag}`);
    expect(missing).toEqual([]);
  });
  it('every data-sfx value is a tap cue, self or none', () => {
    const bad = taps.flatMap((t) => t.sfx.filter((s) => !VALID.has(s)).map((s) => `${t.file}:${t.line} "${s}"`));
    expect(bad).toEqual([]);
  });
  it('self and none are explained here (where the sound comes from, or why silence)', () => {
    const unexplained = taps.flatMap((t) => [
      ...(t.sfx.includes('self') && !SELF[t.file] ? [`${t.file}:${t.line} self`] : []),
      ...(t.sfx.includes('none') && !NONE[t.file] ? [`${t.file}:${t.line} none`] : [])
    ]);
    expect(unexplained).toEqual([]);
    // and no stale entries
    for (const f of Object.keys(SELF)) expect(taps.some((t) => t.file === f && t.sfx.includes('self')), f).toBe(true);
    for (const f of Object.keys(NONE)) expect(taps.some((t) => t.file === f && t.sfx.includes('none')), f).toBe(true);
  });
  it('a control that "can\'t" uses aria-disabled (it still takes the tap and boops); a real disabled only where listed', () => {
    const off = taps.filter((t) => /\sdisabled=/.test(t.tag) && !DISABLED[t.file]).map((t) => `${t.file}:${t.line}`);
    expect(off).toEqual([]);
  });
  it('tap cues are UI cues: they sound under a sheet too', () => {
    for (const c of TAP_SFX) expect(CUES[c].world, c).toBeFalsy();
    expect(CUES.boop.world).toBeFalsy();
  });
});
