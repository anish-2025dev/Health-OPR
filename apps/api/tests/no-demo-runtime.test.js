import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The client-demo runtime (nightly database wipe, shared-login protection, every sign-in code on
// screen, single-service Render hosting, demo login panel) lives on the demo branches only and must
// never reach `main` (release plan, 2026-12-07). If one of these names appears in the product code
// again, this test fails.
const root = fileURLToPath(new URL('../../..', import.meta.url));
const FORBIDDEN = [
  'DEMO_RESET_DAILY',
  'DEMO_ALL_CODES',
  'DEMO_SERVE_WEB',
  'DEMO_DATABASE_NAME',
  'DEMO_REFRESHING',
  'VITE_DEMO_MODE',
  'allCodesOnScreen',
  'withDemoSingleService',
  'DemoPanel',
  "'@/lib/demo'",
  'demo/daily-reset',
  'demo/protection',
  'demo/websites',
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(m?js|jsx)$/.test(name) ? [path] : [];
  });
}

describe('no demo runtime in the product', () => {
  it('product code names none of the demo-only switches or modules', () => {
    const found = [];
    for (const dir of ['apps/api/src', 'apps/api/scripts', 'apps/web/src']) {
      for (const file of files(join(root, dir))) {
        const text = readFileSync(file, 'utf8');
        for (const name of FORBIDDEN)
          if (text.includes(name)) found.push(`${relative(root, file)}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });
});
