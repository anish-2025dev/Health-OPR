import { describe, expect, it } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/core/logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function mockDb() {
  const queryBuilder = {
    select: () => queryBuilder,
    where: () => queryBuilder,
    first: () => Promise.resolve(null),
    insert: () => queryBuilder,
    returning: () => Promise.resolve([]),
    update: () => Promise.resolve(0),
    delete: () => Promise.resolve(0),
    transacting: () => queryBuilder,
  };
  const fn = () => queryBuilder;
  fn.raw = () => Promise.resolve({ rows: [] });
  fn.transaction = async (cb) => cb(fn);
  return fn;
}

describe('Health & Liveness Probes', () => {
  const config = loadConfig({ APP_ENV: 'test' });
  const logger = createLogger(config);
  const app = createApp({
    config,
    logger,
    checks: {
      postgres: async () => 'ok',
      redis: async () => 'PONG',
    },
    db: mockDb(),
  });

  it('GET /healthz returns 200 OK for ingress/edge liveness probe', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/health returns 200 OK for standard liveness probe', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/health/live returns 200 OK for k8s/cloud-native probe', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/health/ready returns 200 OK with dependency status', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies).toEqual({ postgres: 'ok', redis: 'ok' });
  });
});

describe('PRODUCT_MODE Route Scoping', () => {
  it('PRODUCT_MODE=mgt mounts Suntek-HRS routes and excludes Suntek-OPR routes', async () => {
    const mgtConfig = loadConfig({ APP_ENV: 'test', PRODUCT_MODE: 'mgt' });
    const logger = createLogger(mgtConfig);
    const app = createApp({
      config: mgtConfig,
      logger,
      checks: { postgres: async () => 'ok' },
      db: mockDb(),
    });

    // Suntek-HRS domain routes mounted
    const mgtRes = await request(app).get('/api/v1/mgt/leave/types');
    expect(mgtRes.status).not.toBe(404);

    const mgtRootRes = await request(app).get('/api/v1/leave/types');
    expect(mgtRootRes.status).not.toBe(404);

    // Suntek-OPR routes NOT mounted
    const opsRes = await request(app).get('/api/v1/ops/appointments');
    expect(opsRes.status).toBe(404);

    // Patient-visit figures belong to Suntek-OPR.
    expect((await request(app).get('/api/v1/analytics/clinic')).status).toBe(404);

    const opsRootRes = await request(app).get('/api/v1/appointments');
    expect(opsRootRes.status).toBe(404);
  });

  it('PRODUCT_MODE=ops mounts Suntek-OPR routes and excludes Suntek-HRS routes', async () => {
    const opsConfig = loadConfig({ APP_ENV: 'test', PRODUCT_MODE: 'ops' });
    const logger = createLogger(opsConfig);
    const app = createApp({
      config: opsConfig,
      logger,
      checks: { postgres: async () => 'ok' },
      db: mockDb(),
    });

    // Suntek-OPR domain routes mounted
    const opsRes = await request(app).get('/api/v1/ops/appointments');
    expect(opsRes.status).not.toBe(404);

    const opsRootRes = await request(app).get('/api/v1/appointments');
    expect(opsRootRes.status).not.toBe(404);

    // Suntek-HRS routes NOT mounted
    const mgtRes = await request(app).get('/api/v1/mgt/leave/types');
    expect(mgtRes.status).toBe(404);

    const mgtRootRes = await request(app).get('/api/v1/leave/types');
    expect(mgtRootRes.status).toBe(404);

    // HR, owner and payroll figures belong to Suntek-HRS: not served by an Ops-only API.
    for (const url of [
      '/api/v1/analytics/workforce',
      '/api/v1/analytics/owner',
      '/api/v1/ops/analytics/workforce',
      '/api/v1/ops/analytics/owner',
    ]) {
      expect((await request(app).get(url)).status).toBe(404);
    }
    expect((await request(app).get('/api/v1/ops/analytics/clinic')).status).not.toBe(404);
  });

  it('PRODUCT_MODE=platform mounts Platform Console routes and excludes domain routes', async () => {
    const platformConfig = loadConfig({ APP_ENV: 'test', PRODUCT_MODE: 'platform' });
    const logger = createLogger(platformConfig);
    const app = createApp({
      config: platformConfig,
      logger,
      checks: { postgres: async () => 'ok' },
      db: mockDb(),
    });

    const pltRes = await request(app).get('/api/v1/platform/invite/test');
    expect(pltRes.status).not.toBe(404);

    const mgtRes = await request(app).get('/api/v1/mgt/leave/types');
    expect(mgtRes.status).toBe(404);

    const opsRes = await request(app).get('/api/v1/ops/appointments');
    expect(opsRes.status).toBe(404);
  });

  it('PRODUCT_MODE=all mounts all domain and root routes concurrently', async () => {
    const allConfig = loadConfig({ APP_ENV: 'test', PRODUCT_MODE: 'all' });
    const logger = createLogger(allConfig);
    const app = createApp({
      config: allConfig,
      logger,
      checks: { postgres: async () => 'ok' },
      db: mockDb(),
    });

    expect((await request(app).get('/api/v1/mgt/leave/types')).status).not.toBe(404);
    expect((await request(app).get('/api/v1/ops/appointments')).status).not.toBe(404);
    expect((await request(app).get('/api/v1/platform/invite/test')).status).not.toBe(404);
  });
});

describe('Multi-Origin CORS Integration', () => {
  const config = loadConfig({
    APP_ENV: 'test',
    FRONTEND_URL: 'http://localhost:5173',
    PATIENT_SITE_URL: 'http://localhost:5174',
    MGT_FRONTEND_URL: 'http://localhost:5175',
    OPS_FRONTEND_URL: 'http://localhost:5176',
    PLATFORM_CONSOLE_URL: 'http://localhost:5177',
  });
  const logger = createLogger(config);
  const app = createApp({
    config,
    logger,
    checks: { postgres: async () => 'ok' },
    db: mockDb(),
  });

  it('allows requests from MGT_FRONTEND_URL', async () => {
    const res = await request(app).get('/healthz').set('Origin', 'http://localhost:5175');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5175');
  });

  it('allows requests from OPS_FRONTEND_URL', async () => {
    const res = await request(app).get('/healthz').set('Origin', 'http://localhost:5176');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5176');
  });

  it('allows requests from PLATFORM_CONSOLE_URL', async () => {
    const res = await request(app).get('/healthz').set('Origin', 'http://localhost:5177');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5177');
  });

  it('rejects CORS headers for unauthorized origins', async () => {
    const res = await request(app).get('/healthz').set('Origin', 'http://malicious-site.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('Production Environment Validation', () => {
  const validProduction = {
    APP_ENV: 'production',
    APP_SECRET_KEY: 'x'.repeat(48),
    DATABASE_URL:
      'postgresql://app:pw@ep-xyz-pooler.ap-southeast-1.aws.neon.tech/healthos?sslmode=require',
    FRONTEND_URL: 'https://healthos-web.onrender.com',
    MGT_FRONTEND_URL: 'https://suntek-mgt-web.onrender.com',
    OPS_FRONTEND_URL: 'https://suntek-ops-web.onrender.com',
    PLATFORM_CONSOLE_URL: 'https://suntek-platform-web.onrender.com',
  };

  it('accepts valid production config with all decoupled frontend URLs', () => {
    const config = loadConfig(validProduction);
    expect(config.PRODUCT_MODE).toBe('all');
    expect(config.MGT_FRONTEND_URL).toBe('https://suntek-mgt-web.onrender.com');
  });

  it('validates PRODUCT_MODE enum', () => {
    expect(() => loadConfig({ ...validProduction, PRODUCT_MODE: 'invalid_mode' })).toThrow(
      /PRODUCT_MODE/,
    );
  });

  it('rejects non-https MGT_FRONTEND_URL in production', () => {
    expect(() =>
      loadConfig({ ...validProduction, MGT_FRONTEND_URL: 'http://insecure-mgt.com' }),
    ).toThrow(/MGT_FRONTEND_URL/);
  });

  it('rejects non-https OPS_FRONTEND_URL in production', () => {
    expect(() =>
      loadConfig({ ...validProduction, OPS_FRONTEND_URL: 'http://insecure-ops.com' }),
    ).toThrow(/OPS_FRONTEND_URL/);
  });

  it('rejects non-https PLATFORM_CONSOLE_URL in production', () => {
    expect(() =>
      loadConfig({ ...validProduction, PLATFORM_CONSOLE_URL: 'http://insecure-plt.com' }),
    ).toThrow(/PLATFORM_CONSOLE_URL/);
  });
});

describe('Blueprint Files Infrastructure as Code Integrity', () => {
  const migratingBuilds = (content) =>
    content.split('\n').filter((l) => /^\s*buildCommand:.*db:migrate/.test(l)).length;

  it('render.yaml (branch demo2) deploys only the free client demo, with keyless providers', () => {
    const content = fs.readFileSync(path.resolve(here, '../../../render.yaml'), 'utf8');

    // One service serves the API and both websites: no /api forwarding to a hardcoded address.
    expect(content).toContain('name: healthos-demo2-api');
    expect(content.match(/^\s+- type: /gm)).toHaveLength(1);
    expect(content).not.toMatch(/type: rewrite|destination: https/);
    expect(content).toMatch(/key: DEMO_SERVE_WEB\n\s+value: 'true'/);
    expect(content).toContain('VITE_BASE_PATH=/patient/ npm run build:patient');
    expect(content).not.toMatch(/key: (FRONTEND_URL|PATIENT_SITE_URL)/);
    // Free plan only, built from the demo2 branch, never the pilot service names.
    expect(content).not.toMatch(/plan: (starter|standard|pro)/);
    expect(content).not.toMatch(/name: healthos-(api|web|patient|redis)$/m);
    expect(content.match(/branch: demo2/g)).toHaveLength(1);
    // No SMS/WhatsApp keys: codes on screen, SMS only logged, WhatsApp switched off.
    expect(content).toMatch(/key: SMS_PROVIDER\n\s+value: console/);
    expect(content).toMatch(/key: WHATSAPP_PROVIDER\n\s+value: ''/);
    expect(content).not.toMatch(/MSG91_AUTH_KEY|WHATSAPP_ACCESS_TOKEN/);
    // Nightly reset is guarded by the database name, which the owner must enter.
    expect(content).toMatch(/key: DEMO_DATABASE_NAME\n\s+sync: false/);
    expect(content).not.toMatch(/name: suntek-/);
    // No Key Value service: one less free resource the Blueprint has to create.
    expect(content).not.toMatch(/type: keyvalue/);
    // The one service runs migrations once, in its (multi-line) build command.
    expect(content.match(/npm run db:migrate/g)).toHaveLength(1);
  });

  it('CI rehearses the demo deploy with every literal value from render.yaml', () => {
    const blueprint = fs.readFileSync(path.resolve(here, '../../../render.yaml'), 'utf8');
    const ci = fs.readFileSync(path.resolve(here, '../../../.github/workflows/ci.yml'), 'utf8');
    const job = ci.match(/^ {2}demo-rehearsal:\n[\s\S]*?(?=^ {2}[a-z][\w-]*:\n)/m)?.[0] ?? '';
    expect(job).toContain('name: Demo deploy rehearsal (as on Render)');
    const literals = [...blueprint.matchAll(/- key: (\w+)\n\s+value: (.*)/g)].map((m) => [
      m[1],
      m[2].trim(),
    ]);
    expect(literals.length).toBeGreaterThan(10);
    // The hospital code is set to the legacy value on purpose (proves demo2 is read as sunrise).
    const legacy = { DEMO_HOSPITAL_CODE: 'demo2', VITE_DEMO_HOSPITAL_CODE: 'demo2' };
    for (const [key, value] of literals) {
      const set = job.match(new RegExp(`^ {6}${key}: (.*)$`, 'm'))?.[1].trim();
      expect(set, `${key} is set by the rehearsal job`).toBe(legacy[key] ?? value);
    }
    // Build and start come from render.yaml itself; the secrets are CI-only stand-ins.
    expect(job).toMatch(/awk '\/buildCommand: >-\//);
    expect(job).toMatch(/startCommand: \/\/p' render\.yaml/);
    for (const key of ['DATABASE_URL', 'DATABASE_MIGRATION_URL']) expect(job).toContain(`${key}=`);
    for (const key of ['DEMO_DATABASE_NAME', 'DEMO_PASSWORD', 'APP_SECRET_KEY', 'PORT'])
      expect(job).toMatch(new RegExp(`^ {6}${key}: `, 'm'));
  });

  it('the Oracle demo (deploy/oracle/demo, branch demo_for_oracle) sets every render.yaml variable', () => {
    const root = path.resolve(here, '../../..');
    const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
    const blueprint = read('render.yaml');
    const compose = read('deploy/oracle/demo/docker-compose.yml');
    const unquote = (v) => v.trim().replace(/^'(.*)'$/, '$1');
    // Render-only settings, with the reason they have no counterpart on the VM.
    const renderOnly = {
      NODE_VERSION: 'the image pins node:22 (api.Dockerfile)',
      DATABASE_MIGRATION_URL: "Neon's direct URL; the VM's database has one direct connection",
    };
    const keys = [...blueprint.matchAll(/- key: (\w+)\n\s+(value|sync|generateValue): (.*)/g)];
    expect(keys.length).toBeGreaterThan(15);
    // The API's runtime variables (x-api-env) and the websites' build arguments (migrate.build.args).
    const runtime = compose.match(/^x-api-env: &api-env\n((?: {2}.*\n|\n)+)/m)?.[1] ?? '';
    const buildArgs = compose.match(/^ {6}args:\n((?: {8}.*\n)+)/m)?.[1] ?? '';
    for (const [, key, kind, raw] of keys) {
      if (renderOnly[key]) {
        expect(compose, `${key} is Render-only`).not.toMatch(new RegExp(`^\\s+${key}:`, 'm'));
        continue;
      }
      const block = key.startsWith('VITE_') ? buildArgs : runtime;
      const set = block.match(new RegExp(`^ +${key}: (.*)$`, 'm'))?.[1];
      expect(set, `${key} is set in deploy/oracle/demo/docker-compose.yml`).toBeDefined();
      if (kind === 'value') expect(unquote(set), key).toBe(unquote(raw));
      // Secrets and per-deployment values come from the VM's .env, never from the file itself.
      else expect(set, `${key} comes from .env`).toMatch(/\$\{[A-Z_]+/);
    }
    // The reset guard names the database the API connects to.
    expect(runtime).toMatch(/DEMO_DATABASE_NAME: \$\{POSTGRES_DB:-healthos_demo\}/);
    expect(runtime).toMatch(
      /DATABASE_URL: .*@db:5432\/\$\{POSTGRES_DB:-healthos_demo\}\?sslmode=verify-full/,
    );
    expect(runtime).toMatch(/FRONTEND_URL: https:\/\/\$\{DEMO_DOMAIN/);

    // The image builds both websites as render.yaml's buildCommand does, with the same VITE_* values.
    const dockerfile = read('deploy/oracle/demo/api.Dockerfile');
    expect(dockerfile).toContain('VITE_BASE_PATH=/patient/ npm run build:patient');
    for (const [, key, , raw] of keys.filter(
      ([, k, kind]) => k.startsWith('VITE_') && kind === 'value',
    ))
      expect(dockerfile, key).toContain(`ARG ${key}=${unquote(raw)}`);

    // One HTTPS address, everything to the API; geolocation allowed for attendance; no second CSP.
    const caddy = read('deploy/oracle/demo/Caddyfile');
    expect(caddy).toMatch(/\{\$DEMO_DOMAIN\} \{[\s\S]*reverse_proxy api:4000/);
    expect(caddy).toContain('geolocation=(self)');
    expect(caddy).toMatch(/^\s+\?Content-Security-Policy /m);

    // Placeholders only: the secrets are generated on the VM by scripts/init-env.sh.
    const example = read('deploy/oracle/demo/.env.example');
    for (const key of [
      'APP_SECRET_KEY',
      'POSTGRES_PASSWORD',
      'POSTGRES_APP_PASSWORD',
      'DEMO_PASSWORD',
    ])
      expect(example).toMatch(new RegExp(`^${key}=$`, 'm'));
    const gitignore = read('.gitignore');
    expect(gitignore).toContain('deploy/oracle/demo/secrets/');

    // CI runs on the branch and starts the stack.
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toMatch(/branches: \[[^\]]*demo_for_oracle/);
    expect(ci).toContain('docker compose -f deploy/oracle/demo/docker-compose.yml config');
  });

  it('render.decoupled.yaml defines standalone decoupled topology', () => {
    const decoupledPath = path.resolve(here, '../../../render.decoupled.yaml');
    expect(fs.existsSync(decoupledPath)).toBe(true);

    const content = fs.readFileSync(decoupledPath, 'utf8');
    expect(content).toContain('name: suntek-mgt-api');
    expect(content).toContain('name: suntek-mgt-web');
    expect(content).toContain('name: suntek-ops-api');
    expect(content).toContain('name: suntek-ops-web');
    expect(content).toContain('name: suntek-patient-web');
    expect(content).toContain('name: suntek-platform-web');
    expect(content).toContain('name: suntek-redis');
    // Both APIs share one database today: only one of them may run migrations.
    expect(migratingBuilds(content)).toBe(1);
  });
});
