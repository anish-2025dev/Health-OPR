#!/usr/bin/env node
/**
 * DEMO2 ONLY: checks a demo server started exactly as on Render (CI job "Demo deploy rehearsal").
 *
 *   REHEARSAL_URL=http://localhost:10000 DEMO_PASSWORD=... node scripts/demo-rehearsal-check.js
 *
 * 1. waits for /api/v1/health, then until API calls stop answering 503 DEMO_REFRESHING (the first
 *    start loads the demo data; up to 10 minutes);
 * 2. the staff app (/), the patient website (/patient/) and the platform console (/platform) load;
 * 3. the demo owner and the platform console login sign in, as the web apps do.
 * Exits non-zero on the first failure. Never prints passwords or tokens.
 */
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: process.env.REHEARSAL_URL ?? 'http://localhost:10000' },
    slug: { type: 'string', default: 'sunrise' },
    'timeout-minutes': { type: 'string', default: '10' },
  },
});
const base = values.url.replace(/\/$/, '');
const password = process.env.DEMO_PASSWORD;
if (!password) {
  console.error('Set DEMO_PASSWORD (the password of the demo logins).');
  process.exit(1);
}
const deadline = Date.now() + Number(values['timeout-minutes']) * 60_000;
const WEB = { 'x-requested-with': 'healthos-web' };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (msg) => console.log(`[rehearsal] ${msg}`);

function fail(msg) {
  console.error(`[rehearsal] FAILED: ${msg}`);
  process.exit(1);
}

async function get(path, headers = {}) {
  try {
    return await fetch(`${base}${path}`, { headers, redirect: 'manual' });
  } catch {
    return null; // not listening yet
  }
}

async function waitFor(label, ready) {
  while (Date.now() < deadline) {
    if (await ready()) return log(`${label}: ok`);
    await sleep(3000);
  }
  return fail(`${label}: not ready after ${values['timeout-minutes']} minutes`);
}

// 1. The server is up, and the first data load has finished.
await waitFor('health check', async () => (await get('/api/v1/health'))?.status === 200);
await waitFor('demo data loaded (no 503 DEMO_REFRESHING)', async () => {
  const res = await get('/api/v1/auth/me', WEB);
  if (!res) return false;
  if (res.status !== 503) return true;
  const body = await res.json().catch(() => null);
  if (body?.error?.code !== 'DEMO_REFRESHING') fail(`unexpected 503 ${body?.error?.code ?? ''}`);
  return false;
});

// 2. The three websites are served by this one service.
for (const path of ['/', '/patient/', '/platform']) {
  const res = await get(path);
  const type = res?.headers.get('content-type') ?? '';
  const html = res ? await res.text() : '';
  if (res?.status !== 200 || !type.includes('text/html') || !/<div id="root">/.test(html))
    fail(`GET ${path} answered ${res?.status ?? 'nothing'} (${type || 'no content type'})`);
  log(`GET ${path}: 200 html`);
}

// 3. The published demo logins work.
async function signIn(path, email) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...WEB },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => null);
  if (res.status !== 200 || !body?.accessToken)
    fail(`sign-in ${email} answered ${res.status} ${body?.error?.code ?? ''}`);
  log(`sign-in ${email}: ok`);
}
await signIn('/auth/login', `owner@${values.slug}.test`);
await signIn('/platform/auth/login', `platform@${values.slug}.test`);
log('all checks passed');
