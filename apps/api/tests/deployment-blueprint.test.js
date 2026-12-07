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
    FRONTEND_URL: 'https://app.example-hospital.in',
    MGT_FRONTEND_URL: 'https://hrs.example-hospital.in',
    OPS_FRONTEND_URL: 'https://opr.example-hospital.in',
    PLATFORM_CONSOLE_URL: 'https://console.example-hospital.in',
  };

  it('accepts valid production config with all decoupled frontend URLs', () => {
    const config = loadConfig(validProduction);
    expect(config.PRODUCT_MODE).toBe('all');
    expect(config.MGT_FRONTEND_URL).toBe('https://hrs.example-hospital.in');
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

describe('Deployment target: Oracle Cloud only (owner, 2026-11-24)', () => {
  const root = path.resolve(here, '../../..');

  it('the repository holds no Render deployment files; the Oracle kit is the deployment', () => {
    for (const file of ['render.yaml', 'render.decoupled.yaml', 'docs/deployment/render-neon.md']) {
      expect(fs.existsSync(path.join(root, file)), file).toBe(false);
    }
    expect(fs.existsSync(path.join(root, 'deploy/oracle/docker-compose.yml'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'docs/deployment/oracle-cloud.md'))).toBe(true);
  });

  it('exactly one service of the Oracle stack runs migrations, and the API waits for it', () => {
    const compose = fs.readFileSync(path.join(root, 'deploy/oracle/docker-compose.yml'), 'utf8');
    expect(compose.match(/migrate:latest/g)).toHaveLength(1);
    expect(compose).toMatch(/migrate:\n\s+condition: service_completed_successfully/);
  });

  // QA Q5 durability: a committed booking, payroll approval or repayment survives a crash or power
  // loss only while PostgreSQL's write-ahead-log safety settings keep their defaults.
  it('the production database keeps crash safety on and its data on a persistent volume', () => {
    const files = [
      'deploy/oracle/docker-compose.yml',
      ...fs
        .readdirSync(path.join(root, 'deploy/oracle/postgres-init'))
        .map((f) => `deploy/oracle/postgres-init/${f}`),
    ];
    for (const file of files) {
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      expect(text, file).not.toMatch(
        /\b(fsync|synchronous_commit|full_page_writes)\s*=\s*(off|false|0|local)\b/i,
      );
    }
    const compose = fs.readFileSync(path.join(root, 'deploy/oracle/docker-compose.yml'), 'utf8');
    expect(compose).toMatch(/- db_data:\/var\/lib\/postgresql\/data/);
    expect(compose).toMatch(/^volumes:\n(?:\s+.*\n)*?\s+db_data:/m);
  });
});
