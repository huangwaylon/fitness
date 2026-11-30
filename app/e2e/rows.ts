// The sheets' two row looks (docs/design.md "Rows"): an information row (.card.dense > .row) and a control row (.prow).
// What a spec checks of the rows it shows: each at least the 44px hit tall and inside the screen's width, none over the
// next (a row's bottom at or above the next one's top), and every control row drawn alike (its fill and edge: one that
// can't act too, never the sunk tier), a chosen one (aria-checked) apart.
import { expect, type Locator } from './fixtures.ts';

export async function rowsLaidOut(rows: Locator) {
  await rows.first().waitFor();
  const got = await rows.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      const control = el.classList.contains('prow') && el.getAttribute('aria-checked') !== 'true';
      return { name: `${el.className} ${(el.textContent ?? '').trim().slice(0, 12)}`, top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, look: control ? `${s.backgroundColor} | ${s.boxShadow} | ${s.transform}` : null };
    }));
  expect(got.length).toBeGreaterThan(0);
  const width = await rows.first().evaluate(() => innerWidth);
  const sorted = [...got].sort((a, b) => a.top - b.top);
  sorted.forEach((r, i) => {
    expect(r.h, `${r.name}: tall enough`).toBeGreaterThanOrEqual(44);
    expect(r.left >= 0 && r.right <= width, `${r.name}: inside the screen`).toBe(true);
    if (i) expect(sorted[i - 1].bottom, `${sorted[i - 1].name} over ${r.name}`).toBeLessThanOrEqual(r.top + 0.5);
  });
  const looks = new Set(got.flatMap((r) => (r.look ? [r.look] : [])));
  expect([...looks], 'one control look').toHaveLength(Math.min(1, looks.size));
}
