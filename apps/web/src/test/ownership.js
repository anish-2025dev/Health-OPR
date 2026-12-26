/**
 * Who owns which part of the web app (multi-product plan, test rule 1; ADR 0012).
 *
 * Owners: `shared`, `hrs` (Suntek-HRS) and `opr` (Suntek-OPR). Features that mix both products
 * today (`analytics`, `dashboard`, `integrations`, `role-analytics`) are `shared` until M6 splits
 * them; their product imports are listed as dated exceptions in the boundary test.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FEATURES = {
  shared: [
    'agreements',
    'analytics',
    'audit',
    'auth',
    'branches',
    'dashboard',
    'integrations',
    'role-analytics',
    'system-status',
    'users',
  ],
  hrs: [
    'approvals',
    'attendance',
    'claims',
    'employees',
    'leave',
    'messages',
    'org-structure',
    'payroll',
    'requests',
    'tasks',
  ],
  opr: [
    'billing',
    'clinic',
    'clinical',
    'insurance',
    'intelligence',
    'ipd',
    'lab',
    'nursing',
    'patients',
    'pharmacy',
    'settings',
  ],
};

/** Top-level folders of src, by owner (everything not listed is shared). */
const FOLDERS = { patient: 'opr' };

/**
 * Files that may import every product: the shared page list (`products/routes.js`, M6e, which
 * holds the shared approvals inbox), and the staff app and menu that compose the products. The
 * product list itself is generated from the catalog (`virtual:web-products`, M6f).
 */
export const COMPOSITION_ROOTS = [
  'app/App.jsx',
  'app/Root.jsx',
  'app/navigation.js',
  'app/access.js',
  'products/routes.js',
];

export function featureOwners() {
  const map = new Map();
  for (const [owner, list] of Object.entries(FEATURES)) for (const f of list) map.set(f, owner);
  return map;
}

/** Owner of a file path relative to src (forward slashes), or null for an unknown feature. */
export function ownerOf(rel) {
  const parts = rel.split('/');
  if (parts[0] === 'features') return featureOwners().get(parts[1]) ?? null;
  // A product's manifest folder, `products/<owner>/...` (plan M6c).
  if (parts[0] === 'products' && parts.length > 2) return parts[1];
  return FOLDERS[parts[0]] ?? 'shared';
}

export function unownedFeatures() {
  const owners = featureOwners();
  return fs
    .readdirSync(path.join(WEB_SRC, 'features'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !owners.has(e.name))
    .map((e) => e.name);
}

export function walk(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : /\.(jsx?|mjs)$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
}

export const rel = (abs) => path.relative(WEB_SRC, abs).split(path.sep).join('/');

const SPECIFIER = /(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)['"]([^'"]+)['"]/g;

/** Imports of a file inside src (relative and `@/` alias), as src-relative paths. */
export function importsOf(abs) {
  const src = fs
    .readFileSync(abs, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const out = new Set();
  for (const m of src.matchAll(SPECIFIER)) {
    const spec = m[1];
    if (spec.startsWith('@/')) out.add(spec.slice(2));
    else if (spec.startsWith('.')) out.add(rel(path.resolve(path.dirname(abs), spec)));
  }
  return [...out];
}
