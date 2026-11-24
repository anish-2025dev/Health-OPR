#!/usr/bin/env node
/**
 * QA Q6: black-box API checks. Starts the API on the E2E database (seeded first by `node e2e/seed.js`,
 * fictional data only), waits until it is ready, runs the Postman collection in qa/newman with
 * Newman, then stops the API. Exit code is Newman's.
 *
 *   npm run qa:newman                      # seed + run (Newman from the pinned Docker image)
 *   NEWMAN_BIN=/path/to/newman npm run qa:newman   # a local Newman instead of Docker
 *
 * Reports: qa/newman/report/junit.xml and the CLI summary.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { apiEnv } from '../../e2e/env.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// postman/newman 6.1.3 (alpine), pinned by digest like the other QA images.
const IMAGE =
  'postman/newman:6.1.3-alpine@sha256:d9b5e780ead0026bbb37f3759cd7b10fc8a88cd4030c8266a7c5e343d75a5198';
const BASE = `http://localhost:${apiEnv.PORT}/api/v1`;

const api = spawn(process.execPath, ['apps/api/src/server.js'], {
  cwd: root,
  env: { ...process.env, ...apiEnv },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const stop = () => api.exitCode === null && api.kill('SIGTERM');
process.on('exit', stop);

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    if (api.exitCode !== null) throw new Error(`the API exited with code ${api.exitCode}`);
    try {
      if ((await fetch(`${BASE}/health/ready`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('the API was not ready within 60 s');
}

function run(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

try {
  await waitReady();
  mkdirSync(path.join(root, 'qa/newman/report'), { recursive: true });
  const newmanArgs = (dir) => [
    'run',
    `${dir}/healthos.postman_collection.json`,
    '--environment',
    `${dir}/e2e.postman_environment.json`,
    '--reporters',
    'cli,junit',
    '--reporter-junit-export',
    `${dir}/report/junit.xml`,
    '--color',
    'off',
  ];
  const code = process.env.NEWMAN_BIN
    ? await run(process.env.NEWMAN_BIN, newmanArgs('qa/newman'))
    : await run('docker', [
        'run',
        '--rm',
        '--network',
        'host',
        '-v',
        `${path.join(root, 'qa/newman')}:/etc/newman`,
        IMAGE,
        ...newmanArgs('/etc/newman'),
      ]);
  stop();
  process.exit(code);
} catch (err) {
  console.error(`newman: ${err.message}`);
  stop();
  process.exit(1);
}
