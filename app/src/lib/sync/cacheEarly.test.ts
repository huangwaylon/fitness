// The relay's connection begun at the app's start (sync/cacheEarly.ts preconnect): one anonymous preconnect to the
// record's origin, never under automation, never to the page's own origin, once.
import { describe, expect, it } from 'vitest';
import { preconnect } from './cacheEarly.ts';

function fakeDoc() {
  const links: Record<string, string>[] = [];
  const head = {
    append: (l: Record<string, string>) => void links.push({ rel: l.rel, href: l.href, crossOrigin: l.crossOrigin }),
    querySelector: (q: string) => links.find((l) => q === `link[rel=preconnect][href="${l.href}"]`) ?? null
  };
  return { links, doc: { head, createElement: () => ({}) } as unknown as Document };
}
const human = { webdriver: false } as Navigator;

describe('preconnect', () => {
  it('the record’s origin, anonymous (its requests carry no credentials), once', () => {
    const { links, doc } = fakeDoc();
    preconnect('https://relay.example.dev', doc, human);
    preconnect('https://relay.example.dev', doc, human);
    expect(links).toEqual([{ rel: 'preconnect', href: 'https://relay.example.dev', crossOrigin: 'anonymous' }]);
  });

  it('none under automation (a test never opens a socket to the relay), with no relay, or a bad URL', () => {
    const { links, doc } = fakeDoc();
    preconnect('https://relay.example.dev', doc, { webdriver: true } as Navigator);
    preconnect('', doc, human);
    preconnect('not a url', doc, human);
    expect(links).toEqual([]);
  });
});
