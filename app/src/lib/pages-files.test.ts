// Pages' caps after the build (scripts/pages-files.ts): a file over 20 MiB, or the files with the kept chunks past 20,000.
import { describe, expect, it } from 'vitest';
import { pagesOver } from '../../scripts/pages-files.ts';
import { MAX_KEPT, PAGES_FILE_MAX, PAGES_MAX_FILES } from './static-budget.ts';

describe('pagesOver', () => {
  it('names a file over PAGES_FILE_MAX; one at it passes', () => {
    expect(pagesOver([{ path: 'a.glb', size: PAGES_FILE_MAX }, { path: 'b.txt', size: 3 }])).toEqual([]);
    expect(pagesOver([{ path: 'big.ktx2', size: PAGES_FILE_MAX + 1 }])).toEqual(['big.ktx2: 20.0 MiB, over 20 MiB']);
  });

  it('counts the deploy\'s kept chunks against Pages\' file cap', () => {
    const files = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `f${i}`, size: 1 }));
    expect(pagesOver(files(PAGES_MAX_FILES - MAX_KEPT))).toEqual([]);
    expect(pagesOver(files(PAGES_MAX_FILES - MAX_KEPT + 1))).toEqual([`${PAGES_MAX_FILES - MAX_KEPT + 1} files + ${MAX_KEPT} kept, over Pages' ${PAGES_MAX_FILES}`]);
  });
});
