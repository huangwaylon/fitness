// The desk's DOM helpers (DeskApp.svelte, EntriesTab.svelte): the control last pressed (WebKit focuses no clicked
// button, so the focused element alone can't say where a dialog opened from), the focus a closed dialog gives back,
// the desk's menus closed, a file downloaded.

let pressed: HTMLElement | null = null;

/** A press anywhere on the desk: its control kept as the last pressed. */
export function press(target: EventTarget | null): void {
  pressed = target instanceof Element ? target.closest<HTMLElement>('button, summary, input, select, [tabindex]') : null;
}
/** The control last pressed. */
export const lastPressed = (): HTMLElement | null => pressed;

/** The control a dialog opens from: the focused one, else the one just pressed. */
export function opener(): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && a !== document.body ? a : pressed;
}

/** The focus back on `el` once a dialog has gone (`el` gone or disabled: the first of `fallback` there is). */
export function refocus(el: HTMLElement | null, fallback: string): void {
  requestAnimationFrame(() => {
    const ok = el?.isConnected && !(el as HTMLButtonElement).disabled;
    (ok ? el : document.querySelector<HTMLElement>(fallback))?.focus();
  });
}

/** The table's cursor cell, else Add. */
export const CURSOR = '[data-desk-table] [data-c][tabindex="0"]';
export const BACK = `${CURSOR}, [data-desk-add]`;

/** The desk's menus (Export, Key on this computer: `<details data-desk-menu>`). */
const MENUS = 'details[data-desk-menu][open]';

/** The open menu closed; `focus`: its button focused (Esc). False when none was open. */
export function closeMenus(focus = false): boolean {
  const open = document.querySelector<HTMLDetailsElement>(MENUS);
  if (!open) return false;
  open.removeAttribute('open');
  if (focus) open.querySelector('summary')?.focus();
  return true;
}
/** A press outside the open menu closes it. */
export function closeMenusOutside(target: EventTarget | null): void {
  const open = document.querySelector<HTMLDetailsElement>(MENUS);
  if (open && !(target instanceof Node && open.contains(target))) closeMenus();
}

/** A file saved by the browser (an export, the history's CSV). */
export function download(name: string, blob: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
