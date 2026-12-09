// scripts/deploy.sh refuses a dirty tree for the files scripts/bundled.ts finds: each Worker's entry's imports, followed
// out of its folder (relay.yml's checkout takes gym/src and its/worker/src for this).
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundled } from '../scripts/bundled.ts';

const REPO = resolve(import.meta.dirname, '../..');
const rel = (fs: string[]) => fs.map((f) => f.slice(REPO.length + 1));

describe('bundled: what a Worker deploys of the repo', () => {
  it('the relay: its src, the shared contract and its-bot push code', () => {
    const fs = rel(bundled(resolve(REPO, 'relay/src/index.ts')));
    expect(fs.length).toBeGreaterThan(20);
    for (const f of ['relay/src/index.ts', 'relay/src/auth.ts', 'app/src/lib/types.ts']) expect(fs).toContain(f);
    expect(fs.some((f) => f.startsWith('app/src/lib/contract/'))).toBe(true);
    expect(fs.some((f) => f.startsWith('its/worker/src/'))).toBe(true);
  });

  it("its-bot: the relay's key check and body cap too", () => {
    const fs = rel(bundled(resolve(REPO, 'its/worker/src/index.ts')));
    for (const f of ['relay/src/auth.ts', 'relay/src/body.ts']) expect(fs).toContain(f);
    expect(fs.some((f) => f.startsWith('app/src/lib/its/'))).toBe(true);
  });

  it("gym-bot: the relay's key check and body cap, the gym contract", () => {
    const fs = rel(bundled(resolve(REPO, 'gym/src/index.ts')));
    for (const f of ['relay/src/auth.ts', 'relay/src/body.ts', 'app/src/lib/gym/contract.ts', 'app/src/lib/types.ts']) expect(fs).toContain(f);
  });
});
