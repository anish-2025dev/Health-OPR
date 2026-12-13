import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  decide,
  demoMaintenance,
  demoRebuilding,
  lastResetBoundary,
} from '../src/demo/daily-reset.js';
import { allCodesOnScreen, stagingCodeAllowed } from '../src/core/staging-codes.js';

const config = {
  DEMO_RESET_DAILY: true,
  DEMO_HOSPITAL_CODE: 'demo2',
  DEMO_DATABASE_NAME: 'healthos_demo',
};
const now = new Date('2026-11-22T10:00:00Z'); // 15:30 IST, after today's 03:00 IST (21:30Z on the 21st)
const org = (slug, createdAt) => ({ slug, created_at: createdAt });

describe('demo2 nightly reset: when it runs', () => {
  it('finds the last 03:00 IST', () => {
    expect(lastResetBoundary(now).toISOString()).toBe('2026-11-21T21:30:00.000Z');
    // 02:00 IST: still yesterday's boundary
    expect(lastResetBoundary(new Date('2026-11-21T20:30:00Z')).toISOString()).toBe(
      '2026-11-20T21:30:00.000Z',
    );
  });

  it('seeds an empty database', () => {
    expect(decide({ config, databaseName: 'healthos_demo', organizations: [], now }).action).toBe(
      'seed',
    );
  });

  it('resets once a day, after 03:00 IST', () => {
    const stale = [org('demo2', '2026-11-21T08:00:00Z'), org('visitor', '2026-11-21T09:00:00Z')];
    expect(
      decide({ config, databaseName: 'healthos_demo', organizations: stale, now }).action,
    ).toBe('reset');
    const fresh = [org('demo2', '2026-11-21T22:00:00Z')];
    expect(
      decide({ config, databaseName: 'healthos_demo', organizations: fresh, now }).action,
    ).toBe('none');
  });

  it('does nothing when switched off', () => {
    expect(
      decide({
        config: { ...config, DEMO_RESET_DAILY: false },
        databaseName: 'healthos_demo',
        organizations: [],
        now,
      }).action,
    ).toBe('none');
  });
});

describe('demo2 nightly reset: safety (never wipes real data)', () => {
  it('refuses when the database name does not match', () => {
    expect(decide({ config, databaseName: 'healthos', organizations: [], now }).action).toBe(
      'refuse',
    );
    expect(
      decide({
        config: { ...config, DEMO_DATABASE_NAME: '' },
        databaseName: 'healthos_demo',
        organizations: [],
        now,
      }).action,
    ).toBe('refuse');
  });

  it('refuses a database with organizations but no demo hospital', () => {
    const real = [org('city-hospital', '2026-01-01T00:00:00Z')];
    expect(decide({ config, databaseName: 'healthos_demo', organizations: real, now }).action).toBe(
      'refuse',
    );
  });

  it('refuses when any organization is older than the demo hospital', () => {
    const mixed = [
      org('city-hospital', '2026-01-01T00:00:00Z'),
      org('demo2', '2026-11-20T00:00:00Z'),
    ];
    expect(
      decide({ config, databaseName: 'healthos_demo', organizations: mixed, now }).action,
    ).toBe('refuse');
  });

  it('reloads a demo hospital the seed created under an earlier code', () => {
    const renamed = [
      org('old-code', '2026-11-21T22:00:00Z'),
      org('visitor', '2026-11-21T23:00:00Z'),
    ];
    expect(
      decide({
        config,
        databaseName: 'healthos_demo',
        organizations: renamed,
        seededCodes: ['old-code'],
        now,
      }).action,
    ).toBe('reset');
    // Without the seed's completion record it is treated as real data.
    expect(
      decide({ config, databaseName: 'healthos_demo', organizations: renamed, now }).action,
    ).toBe('refuse');
    // A real organization older than the earlier demo hospital still blocks the reset.
    expect(
      decide({
        config,
        databaseName: 'healthos_demo',
        organizations: [org('city-hospital', '2026-01-01T00:00:00Z'), ...renamed],
        seededCodes: ['old-code'],
        now,
      }).action,
    ).toBe('refuse');
  });

  it('refuses without a demo hospital code', () => {
    expect(
      decide({
        config: { ...config, DEMO_HOSPITAL_CODE: '' },
        databaseName: 'healthos_demo',
        organizations: [],
        now,
      }).action,
    ).toBe('refuse');
  });
});

describe('demo2 sign-in codes on screen', () => {
  const base = { SMS_DEMO_CODES: true, DEMO_HOSPITAL_CODE: 'demo2', DEMO_ALL_CODES: true };

  it('shows every code only with the console SMS provider', () => {
    expect(allCodesOnScreen({ ...base, SMS_PROVIDER: 'console' })).toBe(true);
    expect(
      stagingCodeAllowed({ ...base, SMS_PROVIDER: 'console' }, 'visitor-org', '+919876543210'),
    ).toBe(true);
    expect(allCodesOnScreen({ ...base, SMS_PROVIDER: 'msg91' })).toBe(false);
    expect(
      stagingCodeAllowed({ ...base, SMS_PROVIDER: 'msg91' }, 'visitor-org', '+919876543210'),
    ).toBe(false);
  });

  it('keeps the old rule when DEMO_ALL_CODES is off', () => {
    const cfg = { ...base, DEMO_ALL_CODES: false, SMS_PROVIDER: 'console' };
    expect(stagingCodeAllowed(cfg, 'demo2', '+919000000102')).toBe(true);
    expect(stagingCodeAllowed(cfg, 'demo2', '+919876543210')).toBe(false);
  });
});

describe('demo2 nightly reset: unfinished seed', () => {
  const fresh = [org('demo2', '2026-11-21T22:00:00Z')];
  it('re-seeds the same day when the last seed stopped part-way', () => {
    const r = decide({
      config,
      databaseName: 'healthos_demo',
      organizations: fresh,
      seedComplete: false,
      now,
    });
    expect(r.action).toBe('reset');
  });

  it('still refuses real data, even with an unfinished seed', () => {
    const real = [org('real-hospital', '2026-01-01T00:00:00Z'), ...fresh];
    expect(
      decide({
        config,
        databaseName: 'healthos_demo',
        organizations: real,
        seedComplete: false,
        now,
      }).action,
    ).toBe('refuse');
    expect(
      decide({
        config,
        databaseName: 'other_db',
        organizations: fresh,
        seedComplete: false,
        now,
      }).action,
    ).toBe('refuse');
  });
});

describe('demo2 single service: its own address', () => {
  it('uses Render’s address for the staff app and /patient for the patient site', async () => {
    const { withDemoSingleService } = await import('../src/config/env.js');
    const out = withDemoSingleService({
      DEMO_SERVE_WEB: 'true',
      RENDER_EXTERNAL_URL: 'https://healthos-demo2-api-abcd.onrender.com/',
      FRONTEND_URL: 'https://old-address.onrender.com',
    });
    expect(out.FRONTEND_URL).toBe('https://healthos-demo2-api-abcd.onrender.com');
    expect(out.PATIENT_SITE_URL).toBe('https://healthos-demo2-api-abcd.onrender.com/patient');
  });

  it('changes nothing unless DEMO_SERVE_WEB is on', async () => {
    const { withDemoSingleService } = await import('../src/config/env.js');
    const src = { RENDER_EXTERNAL_URL: 'https://x.onrender.com', FRONTEND_URL: 'https://a.test' };
    expect(withDemoSingleService(src)).toBe(src);
  });
});

describe('demo2 reset: maintenance responses', () => {
  it('passes requests through when no reset is running', () => {
    const handler = vi.fn();
    const wrapped = demoMaintenance(handler);
    const req = { url: '/api/v1/auth/login' };
    wrapped(req, {});
    expect(handler).toHaveBeenCalledWith(req, {});
    expect(demoRebuilding()).toBe(false);
  });
});

describe('automatic demo deploy (demo_for_oracle)', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

  it('deploys only pushes to demo_for_oracle, after every CI job, exactly the checked commit', () => {
    const ci = read('.github/workflows/ci.yml');
    const job = ci.slice(ci.indexOf('  deploy-demo:'), ci.indexOf('  # QA Q9: the QA jobs'));
    expect(job).toContain("github.event_name == 'push'");
    expect(job).toContain("github.ref == 'refs/heads/demo_for_oracle'");
    const needs = job.slice(0, job.indexOf('runs-on'));
    for (const name of [
      'lint-and-format',
      'test-all',
      'services',
      'secrets',
      'security',
      'e2e',
      'demo-seed',
      'demo-oracle',
    ]) {
      expect(needs).toContain(name);
    }
    expect(job).toContain('remote-update.sh "$GITHUB_SHA"');
  });

  it('the remote deploy pins the host key and runs only update.sh with a checked commit', () => {
    const remote = read('deploy/oracle/demo/scripts/remote-update.sh');
    expect(remote).toContain('StrictHostKeyChecking=yes');
    expect(remote).not.toContain('StrictHostKeyChecking=no');
    expect(remote).toContain('^[0-9a-f]{40}$');
    expect(remote).toContain('deploy/oracle/demo/scripts/update.sh" --ref "$commit"');
    const update = read('deploy/oracle/demo/scripts/update.sh');
    expect(update).toContain('merge-base --is-ancestor "$ref" FETCH_HEAD');
  });
});
