import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTS } from '../../src/products/catalog.js';

/**
 * The path-to-product map (plan M8, decision 25), generated from the route snapshot
 * (`snapshots/routes.txt`): for each method and path, the `PRODUCT_MODE` processes that serve it.
 * A product's routes (root paths and alias) are served by the processes of its mode; the platform
 * console by the `platform` process; every other shared route (sign-in, users, branches, health …)
 * by every process. `all` serves everything. The future Caddy file is built from this map.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = path.join(here, 'snapshots/routes.txt');

/** Every route in the snapshot: method, path, class and product (`hrs`, `opr`, `shared`, `hrs+opr`). */
export function snapshotRoutes() {
  const lines = fs.readFileSync(SNAPSHOT, 'utf8').trim().split('\n');
  const mounts = new Map();
  for (const line of lines) {
    const key = line.split(' ').slice(0, 2).join(' ');
    mounts.set(key, (mounts.get(key) ?? 0) + 1);
  }
  return lines.map((line) => {
    const [method, routePath, ...fields] = line.split(' ');
    const meta = Object.fromEntries(fields.map((f) => f.split('=')));
    return {
      method,
      path: routePath,
      class: meta.class,
      product: meta.product,
      mounts: mounts.get(`${method} ${routePath}`),
    };
  });
}

const modeOf = (key) => {
  const product = PRODUCTS.find((p) => p.key === key);
  if (!product) throw new Error(`The route snapshot names an unknown product "${key}"`);
  return product.mode;
};

/** The single-product and platform processes that serve a route. */
export function servingModes(route) {
  const owners = route.product === 'shared' ? [] : route.product.split('+');
  // A root path mounted once per owning product is theirs alone. One more mount means the shared
  // router serves it too (for example `/branches`, mounted in every mode and by HRS and OPR).
  const alsoShared = owners.length > 0 && (route.mounts ?? owners.length) > owners.length;
  if (owners.length && !alsoShared) return owners.map(modeOf);
  if (route.class === 'platform') return ['platform'];
  return [...PRODUCTS.map((p) => p.mode), 'platform'];
}

/** The map itself, one line per route: `METHOD /path -> mode, mode`. */
export const routeMap = () =>
  snapshotRoutes().map((r) => `${r.method} ${r.path} -> ${servingModes(r).join(', ')}`);
