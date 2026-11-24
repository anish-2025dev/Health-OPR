/**
 * Starts the API on the E2E database (seeded beforehand by `node e2e/seed.js`; fictional data only)
 * for the black-box QA tools (Newman, ZAP), waits until it is ready, and stops it on exit.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E, apiEnv } from '../../e2e/env.js';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const BASE = `http://localhost:${apiEnv.PORT}/api/v1`;

export async function startApi() {
  const api = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root,
    env: { ...process.env, ...apiEnv },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const stop = () => api.exitCode === null && api.kill('SIGTERM');
  process.on('exit', stop);
  for (let i = 0; i < 60; i++) {
    if (api.exitCode !== null) throw new Error(`the API exited with code ${api.exitCode}`);
    try {
      if ((await fetch(`${BASE}/health/ready`)).ok) return stop;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  stop();
  throw new Error('the API was not ready within 60 s');
}

/** An access token for a seeded E2E login (owner by default). */
export async function e2eToken(email = E2E.owner) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'healthos-web' },
    body: JSON.stringify({ email, password: E2E.password }),
  });
  if (!res.ok) throw new Error(`login for ${email} failed with ${res.status}`);
  return (await res.json()).accessToken;
}

/** Runs a command with inherited output; resolves with its exit code. */
export function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: root, stdio: 'inherit', ...options });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
