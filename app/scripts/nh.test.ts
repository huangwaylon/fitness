import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { copyFolder, F, sha8, sha8File, within } from './nh.ts';

const tmp = mkdtempSync(join(tmpdir(), 'nh-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('nh.ts', () => {
  it('sha8: the first 8 hex of the SHA-256 (the files are versioned by it)', () => {
    expect(sha8('abc')).toBe('ba7816bf');
    writeFileSync(join(tmp, 'abc'), 'abc');
    expect(sha8File(join(tmp, 'abc'))).toBe('ba7816bf');
  });

  it('within: a path inside its root, never out of it', () => {
    expect(within('/a/b', 'c/d.js')).toBe('/a/b/c/d.js');
    expect(within('/a/b', '../c')).toBeNull();
    expect(within('/a/b', '../b2/x')).toBeNull();
  });

  it("copyFolder: a model's plain .dae and .png, numbered ones and normal maps by option, once", () => {
    const root = join(tmp, 'export'), src = join(root, F('Model'));
    mkdirSync(join(src, 'sub'), { recursive: true });
    for (const n of ['Model.dae', 'mBody_Alb.png', 'mBody_Nrm.png', 'mEye_Alb.0.png', 'notes.txt', 'bad name.png']) writeFileSync(join(src, n), n);
    const files = (o?: Parameters<typeof copyFolder>[3]) => {
      const scratch = mkdtempSync(join(tmp, 'scratch-'));
      return readdirSync(copyFolder(root, scratch, 'Model', o)).sort();
    };
    expect(files()).toEqual(['Model.dae', 'mBody_Alb.png', 'mBody_Nrm.png']);
    expect(files({ variants: true, normals: false })).toEqual(['Model.dae', 'mBody_Alb.png', 'mEye_Alb.0.png']);
    expect(() => copyFolder(root, tmp, '../Model')).toThrow('bad model name');
    // a second copy into the same scratch leaves the first
    const scratch = mkdtempSync(join(tmp, 'again-'));
    copyFolder(root, scratch, 'Model');
    writeFileSync(join(src, 'mNew_Alb.png'), 'x');
    expect(readdirSync(copyFolder(root, scratch, 'Model'))).not.toContain('mNew_Alb.png');
  });
});
