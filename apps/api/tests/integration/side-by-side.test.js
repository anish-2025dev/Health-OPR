import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/products/catalog.js';
import { CSRF } from './helpers.js';
import { routeMap, servingModes, snapshotRoutes } from './route-map.js';
import { testDatabaseUrl } from './test-db.js';

/**
 * Real API processes side by side (plan M8, decision 25): one `node src/server.js` per product
 * mode and one for the platform console, on the same database. For every method and path of the
 * route snapshot (root paths, the `/mgt` and `/ops` aliases, the WhatsApp webhook, shared routes),
 * exactly the processes the path-to-product map names answer it; every other process says
 * "no such route". Requests carry no sign-in, so nothing is changed.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const API_DIR = path.resolve(here, '../..');
const MODES = [...PRODUCTS.map((p) => p.mode), 'platform'];
const ID = '00000000-0000-4000-8000-000000000000';

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function startProcess(mode) {
  const port = await freePort();
  const env = {
    ...process.env,
    APP_ENV: 'test',
    PRODUCT_MODE: mode,
    API_PORT: String(port),
    DATABASE_URL: testDatabaseUrl(),
    APP_SECRET_KEY: 'test-secret-key-that-is-long-enough-123456',
    LOG_LEVEL: 'error',
  };
  delete env.PORT;
  const child = spawn(process.execPath, ['src/server.js'], { cwd: API_DIR, env, stdio: 'pipe' });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`${mode} process exited: ${output}`);
    try {
      if ((await fetch(`${url}/api/v1/health`)).status === 200) return { mode, url, child };
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error(`${mode} process did not start: ${output}`);
}

let processes = [];

beforeAll(async () => {
  processes = await Promise.all(MODES.map(startProcess));
});

afterAll(() => {
  for (const p of processes) p.child.kill();
});

/** Does this process have the route? Anything but 404 ROUTE_NOT_FOUND means it does. */
async function hasRoute(base, route) {
  const url = base + route.path.replace(/:[A-Za-z]+/g, ID);
  const res = await fetch(url, {
    method: route.method,
    headers: { ...CSRF, 'Content-Type': 'application/json' },
    body: ['GET', 'HEAD'].includes(route.method) ? undefined : '{}',
  });
  if (res.status !== 404) return true;
  const body = await res.json().catch(() => ({}));
  return body.error?.code !== 'ROUTE_NOT_FOUND';
}

describe('real processes, one per product, side by side', () => {
  it('the map covers every route in the snapshot and names a process for each', () => {
    const map = routeMap();
    expect(map).toHaveLength(snapshotRoutes().length);
    for (const line of map) expect(line).toMatch(/ -> \w+/);
  });

  it('every route is answered by exactly the processes the map names', async () => {
    const wrong = [];
    for (const route of snapshotRoutes()) {
      const expected = servingModes(route);
      for (const p of processes) {
        const served = await hasRoute(p.url, route);
        if (served !== expected.includes(p.mode)) {
          wrong.push(`${route.method} ${route.path}: ${p.mode} ${served ? 'serves' : 'lacks'} it`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('sign-in works on any process (shared routes in every mode)', async () => {
    for (const p of processes) {
      const res = await fetch(`${p.url}/api/v1/auth/login`, {
        method: 'POST',
        headers: { ...CSRF, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.test', password: 'wrong-password-123' }),
      });
      expect(res.status, p.mode).toBe(401);
    }
  });
});
