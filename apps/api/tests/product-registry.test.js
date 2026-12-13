import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { PRODUCTS, PRODUCT_MODES, productByCode } from '../src/products/catalog.js';
import {
  REGISTRY,
  buildProducts,
  checkEntry,
  checkRegistry,
  entriesForMode,
} from '../src/products/registry.js';

// The API product registry (multi-product plan M2a): a process builds only the routes, services
// and jobs of the products its PRODUCT_MODE serves, and an unknown mode refuses to start.
const config = loadConfig({ APP_ENV: 'test' });
const mockDb = vi.fn();
const deps = (overrides = {}) => ({
  db: mockDb,
  config,
  authenticate: (req, res, next) => next(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  smsSender: {},
  whatsappSender: { provider: 'none' },
  otp: {},
  storage: {},
  limiterStore: {},
  ...overrides,
});

/** A registry entry whose functions record that they were called. */
function fakeEntry(key, mode) {
  return {
    product: {
      code: `TEST_${key.toUpperCase()}`,
      key,
      label: `Test ${key}`,
      slug: `test-${key}`,
      mode,
      aliasPath: `/${mode}`,
      legacyRootMount: false,
    },
    createServices: vi.fn(() => ({ [`${key}Service`]: { drain: vi.fn() } })),
    createRouter: vi.fn(() => (req, res, next) => next()),
    jobs: [{ name: `${key}_job`, intervalMs: 1000, run: vi.fn() }],
  };
}

describe('the registry', () => {
  it('lists HRS and OPR with complete data, matching the catalog', () => {
    expect(() => checkRegistry()).not.toThrow();
    expect(REGISTRY.map((e) => e.product.key)).toEqual(['hrs', 'opr']);
    expect(PRODUCTS.map((p) => [p.code, p.mode, p.aliasPath, p.legacyRootMount])).toEqual([
      ['SUNTEK_MGT', 'mgt', '/mgt', true],
      ['SUNTEK_OPS', 'ops', '/ops', true],
    ]);
    expect(productByCode('SUNTEK_OPS').slug).toBe('suntek-ops');
    expect(productByCode('NOPE')).toBeNull();
  });

  it('refuses an entry without a required part', () => {
    const entry = fakeEntry('x', 'x');
    expect(() => checkEntry(entry)).not.toThrow();
    expect(() => checkEntry({ ...entry, createRouter: undefined })).toThrow(/createRouter/);
    expect(() => checkEntry({ ...entry, product: { ...entry.product, code: '' } })).toThrow(
      /product.code/,
    );
    expect(() => checkEntry({ ...entry, jobs: [{ name: 'j' }] })).toThrow(/job j/);
    expect(() => checkRegistry([entry, fakeEntry('y', 'x')], [])).toThrow(/Duplicate/);
    expect(() => checkRegistry([entry], PRODUCTS)).toThrow(/differ/);
  });

  it('checks the optional hooks: authContext is a function, usage counters are functions (M2c)', () => {
    const entry = fakeEntry('x', 'x');
    expect(() =>
      checkEntry({ ...entry, authContext: () => ({}), usage: { n: () => [] } }),
    ).not.toThrow();
    expect(() => checkEntry({ ...entry, authContext: 'no' })).toThrow(/authContext/);
    expect(() => checkEntry({ ...entry, usage: { n: 1 } })).toThrow(/usage.n/);
    const a = { ...entry, usage: { n: () => [] } };
    const b = { ...fakeEntry('y', 'y'), usage: { n: () => [] } };
    expect(() => checkRegistry([a, b], [a.product, b.product])).toThrow(/usage counter/);
  });
});

describe('PRODUCT_MODE', () => {
  it('keeps the values deployments use today', () => {
    expect(PRODUCT_MODES).toEqual(['all', 'mgt', 'ops', 'platform']);
  });

  it('an unknown mode refuses to start', () => {
    expect(() => loadConfig({ APP_ENV: 'test', PRODUCT_MODE: 'hospital' })).toThrow(/PRODUCT_MODE/);
    expect(() => entriesForMode('hospital')).toThrow(/Unknown PRODUCT_MODE/);
  });

  it('each mode builds only its products: other products build no services, routers or jobs', () => {
    for (const [mode, served] of [
      ['mgt', ['a']],
      ['ops', ['b']],
      ['all', ['a', 'b']],
      ['platform', []],
    ]) {
      const registry = [fakeEntry('a', 'mgt'), fakeEntry('b', 'ops')];
      const built = buildProducts({ mode, deps: deps(), registry });
      expect(built.map((p) => p.product.key)).toEqual(served);
      for (const e of registry) {
        const calls = served.includes(e.product.key) ? 1 : 0;
        expect(e.createServices).toHaveBeenCalledTimes(calls);
        expect(e.createRouter).toHaveBeenCalledTimes(calls);
      }
      expect(built.flatMap((p) => p.jobs.map((j) => j.name))).toEqual(
        served.map((k) => `${k}_job`),
      );
    }
  });

  it('the router gets the product services and a sign-in with the product check applied', () => {
    const entry = fakeEntry('a', 'mgt');
    const base = deps();
    const [built] = buildProducts({ mode: 'all', deps: base, registry: [entry] });
    const routerDeps = vi.mocked(entry.createRouter).mock.calls[0][0];
    expect(routerDeps.aService).toBe(built.services.aService);
    expect(routerDeps.authenticate).not.toBe(base.authenticate);
    expect(built.jobs.map((j) => j.name)).toEqual(['a_job']);
  });
});

describe('the real products per mode', () => {
  const names = (mode, overrides) =>
    buildProducts({ mode, deps: deps(overrides) }).map((p) => ({
      key: p.product.key,
      services: Object.keys(p.services).sort(),
      jobs: p.jobs.map((j) => j.name),
    }));

  it('mgt: HRS only, its jobs, no OPR services (J1, P12)', () => {
    expect(names('mgt')).toEqual([
      {
        key: 'hrs',
        // Since M5: sign-in codes and employee sign-in are HRS services (decision 3).
        services: ['employeeLogin', 'otp'],
        jobs: ['claim_attachment_retention', 'task_deadline_reminders'],
      },
    ]);
  });

  it('ops: OPR only, with the WhatsApp sweep only when WhatsApp is on', () => {
    expect(names('ops')).toEqual([
      { key: 'opr', services: ['notifier', 'whatsappProcessor'], jobs: [] },
    ]);
    expect(names('ops', { whatsappSender: { provider: 'meta' } })[0].jobs).toEqual([
      'whatsapp_retry_sweep',
    ]);
  });

  it('all: both products and all their jobs; platform: none', () => {
    expect(names('all', { whatsappSender: { provider: 'meta' } }).map((p) => p.jobs)).toEqual([
      ['claim_attachment_retention', 'task_deadline_reminders'],
      ['whatsapp_retry_sweep'],
    ]);
    expect(names('platform')).toEqual([]);
  });
});

describe('the catalog is data only (plan M8)', () => {
  // Build tools read the catalog through scripts/products.js, and the web image's build has only
  // the catalog's data, not the API's code and packages (a lazy import there broke the image).
  it('imports no product code, not even lazily', () => {
    const source = readFileSync(new URL('../src/products/catalog.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/import\(/);
    for (const [, from] of source.matchAll(/^import .* from '(.+)';$/gm))
      expect(from).toMatch(/^\.\/[a-z]+\/(product|permissions)\.js$/);
  });
});

describe('the proof product (plan M8) stays in the test suite', () => {
  it('is not in the production catalog, registry or role catalog', async () => {
    const { REGISTRY } = await import('../src/products/registry.js');
    const { ROLES } = await import('../src/shared/staff-access/permissions.js');
    expect(PRODUCTS.map((p) => p.key)).not.toContain('proof');
    expect(PRODUCT_MODES).not.toContain('proof');
    expect(productByCode('PROOF_DEMO')).toBeNull();
    expect(REGISTRY.map((e) => e.product.code)).not.toContain('PROOF_DEMO');
    expect(Object.keys(ROLES)).not.toContain('proof_viewer');
    expect(() => loadConfig({ PRODUCT_MODE: 'proof' })).toThrow();
  });

  it('no file under src imports the test suite', async () => {
    const { default: fs } = await import('node:fs');
    const { default: path } = await import('node:path');
    const src = path.resolve(import.meta.dirname, '../src');
    const files = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js'));
    const offenders = files.filter((f) =>
      /from ['"][./]*tests\/|import\(['"][./]*tests\//.test(
        fs.readFileSync(path.join(src, f), 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
