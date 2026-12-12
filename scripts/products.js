#!/usr/bin/env node
/**
 * Products for builds, test lists and CI (multi-product plan M6f, P9). The one list is the API
 * product catalog (`apps/api/src/products/catalog.js`, data only); each product's `mode` (`mgt`,
 * `ops`) names its API process, its web build and its unit-test domain.
 *
 *   node scripts/products.js matrix          CI matrices as JSON: {"domain":[...],"surface":[...]}
 *   node scripts/products.js build <surface> build one web surface into apps/web/dist-<surface>
 *   node scripts/products.js build-all       build every web surface except the default one
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTS } from '../apps/api/src/products/catalog.js';

/** Each product: its key (web folder `apps/web/src/products/<key>`), code and mode. */
export const CATALOG = PRODUCTS.map(({ code, key, label, mode }) => ({ code, key, label, mode }));

/** Unit-test domains: one per product, and the shared platform code. */
export const TEST_DOMAINS = [...CATALOG.map((p) => p.mode), 'platform'];

/**
 * Web surfaces: `staff` (the combined app that is deployed, `apps/web/dist`), one per product,
 * the patient site and the platform console.
 */
export const WEB_SURFACES = ['staff', ...CATALOG.map((p) => p.mode), 'patient', 'platform'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function build(surface) {
  if (!WEB_SURFACES.includes(surface) || surface === 'staff') {
    throw new Error(`Unknown web surface "${surface}"; use one of ${WEB_SURFACES.slice(1)}`);
  }
  execFileSync('npx', ['vite', 'build', '--mode', surface, '--outDir', `dist-${surface}`], {
    cwd: path.join(root, 'apps/web'),
    stdio: 'inherit',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, arg] = process.argv.slice(2);
  if (command === 'matrix') {
    console.log(JSON.stringify({ domain: TEST_DOMAINS, surface: WEB_SURFACES }));
  } else if (command === 'build') {
    build(arg);
  } else if (command === 'build-all') {
    for (const surface of WEB_SURFACES.slice(1)) build(surface);
  } else {
    console.error('Usage: node scripts/products.js matrix | build <surface> | build-all');
    process.exit(1);
  }
}
