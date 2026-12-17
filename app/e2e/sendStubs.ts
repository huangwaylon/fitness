// A phone's way of passing a link on, stubbed (tests only): navigator.share and the clipboard record what they were given
// (window.__shared, __copied), and a friend's read of a link (`POST /share {t}`, the viewer's body) answered by the
// routed relay. 共有's and カレンダー's specs.
import { expect, type BrowserContext, type Page } from './fixtures.ts';
import { RELAY_ORIGIN } from './relay.ts';

type Sent = { __shared: { url: string; title: string }[]; __copied: string[] };

/** navigator.share and the clipboard on this context's pages: what they're given kept, never the system's. */
export const stubSend = async (context: BrowserContext): Promise<void> =>
  void (await context.addInitScript(() => {
    const w = window as unknown as Sent;
    w.__shared = [];
    w.__copied = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: { url: string; title: string }) => void w.__shared.push(d) });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void w.__copied.push(s) } });
  }));

/** What the page shared and copied so far. */
export const sentOf = (page: Page): Promise<{ shared: Sent['__shared']; copied: string[] }> =>
  page.evaluate(() => {
    const w = window as unknown as Sent;
    return { shared: w.__shared, copied: w.__copied };
  });

/** What the page shared and copied once `want` of each are in: a send is async (its handler awaits before it hands the
 *  link over), so a read just after the tap found nothing shared yet (share.spec's 1年 link, the gate, 12-10). */
export async function sentAfter(page: Page, want: { copied?: number; shared?: number }): ReturnType<typeof sentOf> {
  await expect.poll(async () => ((s) => s.copied.length >= (want.copied ?? 0) && s.shared.length >= (want.shared ?? 0))(await sentOf(page)), { message: `${JSON.stringify(want)} sent` }).toBe(true);
  return sentOf(page);
}

/** A friend's read of `link`'s token (the link, or just its `#…` part): the relay's reply. */
export const friendRead = (page: Page, link: string): Promise<Record<string, any>> =>
  page.evaluate(async ([url, t]) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ t }) })).json(), [`${RELAY_ORIGIN}/share`, link.split('#')[1]] as const);
