#!/usr/bin/env node
/**
 * QA Q8: OWASP ZAP scans, only ever against throwaway systems.
 *
 *   node scripts/qa/zap.js api       # active scan of the API, signed in as a fictional E2E owner
 *                                    # (run `node e2e/seed.js` first; npm run qa:zap-api does both)
 *   node scripts/qa/zap.js baseline  # passive scan of the deploy/oracle stack already running on
 *                                    # https://app.localhost and https://patient.localhost (CI starts it)
 *
 * ZAP comes from the pinned Docker image; set ZAP_BIN to a local zap.sh instead. Reports go to
 * qa/zap/report (<scan>.json and <scan>.html); scripts/qa/zap-summary.js then applies the gate.
 */
import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { BASE, e2eToken, root, run, startApi } from './e2e-api.js';

// zaproxy/zap-stable 2.17.0, pinned by digest like the other QA images.
const IMAGE =
  'zaproxy/zap-stable:2.17.0@sha256:9624669db72f54d86c4b46a7064518bd9bf79d8c61a4c31befa9923489f328af';

const scan = process.argv[2];
if (!['api', 'baseline'].includes(scan)) {
  console.error('usage: node scripts/qa/zap.js api|baseline');
  process.exit(2);
}
const plan = scan === 'api' ? 'api-scan.yaml' : 'baseline.yaml';

async function zap(env) {
  const reportDir = path.join(root, 'qa/zap/report');
  mkdirSync(reportDir, { recursive: true });
  // The image runs as its own `zap` user; it only needs to write the reports.
  chmodSync(reportDir, 0o777);
  if (process.env.ZAP_BIN) {
    return run(process.env.ZAP_BIN, ['-cmd', '-autorun', path.join(root, 'qa/zap', plan)], {
      env: { ...process.env, ...env, ZAP_WRK: root },
    });
  }
  // Passed by name (`-e NAME`), so the token never appears in the process list.
  const containerEnv = { ...env, ZAP_WRK: '/zap/wrk' };
  const envArgs = Object.keys(containerEnv).flatMap((k) => ['-e', k]);
  return run(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'host',
      '--add-host',
      'app.localhost:127.0.0.1',
      '--add-host',
      'patient.localhost:127.0.0.1',
      '-v',
      `${root}:/zap/wrk:ro`,
      '-v',
      `${reportDir}:/zap/wrk/qa/zap/report`,
      ...envArgs,
      IMAGE,
      'zap.sh',
      '-cmd',
      '-autorun',
      `/zap/wrk/qa/zap/${plan}`,
    ],
    { env: { ...process.env, ...containerEnv } },
  );
}

let stop = () => {};
try {
  let env = {};
  if (scan === 'api') {
    stop = await startApi();
    env = { ZAP_TARGET: BASE, ZAP_AUTH_HEADER_VALUE: `Bearer ${await e2eToken()}` };
  }
  const code = await zap(env);
  stop();
  process.exit(code);
} catch (err) {
  console.error(`zap: ${err.message}`);
  stop();
  process.exit(1);
}
