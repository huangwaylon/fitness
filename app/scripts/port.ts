// A checkout's own local port, from its path: two worktrees serving at once never test each other's build
// (playwright.config.ts, playwright.pub.config.ts). Never 5060/5061, SIP's, which browsers refuse (ERR_UNSAFE_PORT
// failed every test).
export function checkoutPort(dir: string, from: number, span: number, seed: number): number {
  const p = from + [...dir].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, seed) % span;
  return p === 5060 || p === 5061 ? p + 2 : p;
}
