import { describe, expect, it } from 'vitest';
import { KEEP_MS, plan } from './deploy-keep.ts';

describe('the deploy keeps older builds\' hashed files (scripts/deploy-keep.ts)', () => {
  const now = 100 * KEEP_MS;
  it('this build\'s files at now; older ones within KEEP_MS copied, the latest first, MAX at most; never outside _app/immutable', () => {
    const own = ['_app/immutable/chunks/a.1.js', '_app/immutable/chunks/b.2.js'];
    const live = {
      '_app/immutable/chunks/a.1.js': now - 10,
      '_app/immutable/chunks/a.0.js': now - 1000,
      '_app/immutable/chunks/c.0.js': now - 500,
      '_app/immutable/chunks/old.js': now - KEEP_MS - 1,
      'index.html': now,
      '_app/immutable/../../x.js': now
    };
    const { kept, copy } = plan(own, live, now);
    expect(copy).toEqual(['_app/immutable/chunks/c.0.js', '_app/immutable/chunks/a.0.js']);
    expect(kept).toEqual({ '_app/immutable/chunks/a.1.js': now, '_app/immutable/chunks/b.2.js': now, '_app/immutable/chunks/c.0.js': now - 500, '_app/immutable/chunks/a.0.js': now - 1000 });
    expect(plan(own, live, now, KEEP_MS, 1).copy).toEqual(['_app/immutable/chunks/c.0.js']);
    expect(plan(own, {}, now).copy, 'no kept.json live (the first deploy with it)').toEqual([]);
  });
});
