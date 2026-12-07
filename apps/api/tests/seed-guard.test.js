import { describe, expect, it } from 'vitest';
import { sampleSeedRefusal } from '../scripts/seed-guard.js';

// Owner decision D5 (2026-12-07): the fictional sample hospital is for development, test and
// staging only, never production.
describe('sample hospital seed guard', () => {
  it('runs freely in development and test', () => {
    expect(sampleSeedRefusal('development', false)).toBeNull();
    expect(sampleSeedRefusal('test', false)).toBeNull();
  });

  it('runs on staging only when asked explicitly', () => {
    expect(sampleSeedRefusal('staging', false)).toMatch(/--allow-deployed/);
    expect(sampleSeedRefusal('staging', true)).toBeNull();
  });

  it('always refuses production, even with --allow-deployed', () => {
    expect(sampleSeedRefusal('production', true)).toMatch(/never created in production/);
    expect(sampleSeedRefusal('production', false)).toMatch(/never created in production/);
  });

  it('refuses an unknown environment', () => {
    expect(sampleSeedRefusal('', true)).not.toBeNull();
  });
});
