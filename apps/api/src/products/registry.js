import { withProductGate } from '../shared/subscriptions/gate.js';
import { CATALOG_ENTRIES, PRODUCTS, PRODUCT_MODES } from './catalog.js';

/**
 * The API product registry (multi-product plan M2a, ADR 0012): each product of the catalog
 * (`catalog.js`) with its code, loaded from `src/products/<key>/index.js` (plan M8). A new
 * product adds its catalog entry and one line in `LOADERS` below.
 *
 * Each entry exports, under fixed names: `product` (data), `createServices(deps)`,
 * `createRouter(deps)` and `jobs`; optionally `authContext(trx, { organizationId, userId })` and
 * `usage` (named counters, plan M2c). The registry, not the product, applies the subscription check
 * of the staff route class (plan decision 22), so a product cannot forget it.
 */
/**
 * Each product's code, by product key. Imported here, not in the catalog, so the catalog stays data
 * that build tools can read without the API's code (plan M8). A new product adds one line.
 */
const LOADERS = Object.freeze({
  hrs: () => import('./hrs/index.js'),
  opr: () => import('./opr/index.js'),
});

function loaderOf({ product, load }) {
  const loader = load ?? LOADERS[product.key];
  if (!loader) throw new Error(`No code for product "${product.key}" in registry.js LOADERS`);
  return loader;
}

export const REGISTRY = Object.freeze(await Promise.all(CATALOG_ENTRIES.map((e) => loaderOf(e)())));

const SHAPE = {
  product: 'object',
  createServices: 'function',
  createRouter: 'function',
  jobs: 'object',
};

/** Throws when an entry lacks a required export or its data is incomplete. */
export function checkEntry(entry) {
  const problems = [];
  for (const [name, type] of Object.entries(SHAPE)) {
    if (typeof entry?.[name] !== type) problems.push(`${name} must be a ${type}`);
  }
  const p = entry?.product ?? {};
  for (const field of ['code', 'key', 'label', 'slug', 'mode', 'aliasPath']) {
    if (typeof p[field] !== 'string' || !p[field]) problems.push(`product.${field} is missing`);
  }
  if (typeof p.legacyRootMount !== 'boolean') problems.push('product.legacyRootMount is missing');
  for (const job of Array.isArray(entry?.jobs) ? entry.jobs : []) {
    if (!job.name || typeof job.run !== 'function' || !(job.intervalMs > 0)) {
      problems.push(`job ${job.name ?? '(unnamed)'} needs a name, a run function and an interval`);
    }
  }
  if (entry?.jobs && !Array.isArray(entry.jobs)) problems.push('jobs must be a list');
  if (entry?.authContext !== undefined && typeof entry.authContext !== 'function') {
    problems.push('authContext must be a function');
  }
  if (entry?.usage !== undefined) {
    for (const [name, fn] of Object.entries(entry.usage ?? {})) {
      if (typeof fn !== 'function') problems.push(`usage.${name} must be a function`);
    }
  }
  if (problems.length) {
    throw new Error(`Product registry entry ${p.key ?? '(unknown)'}: ${problems.join('; ')}`);
  }
}

/** Checks the whole registry: every entry's shape, and that it matches the catalog. */
export function checkRegistry(registry = REGISTRY, catalog = PRODUCTS) {
  registry.forEach(checkEntry);
  const keys = registry.map((e) => e.product.key);
  for (const field of ['code', 'key', 'mode', 'aliasPath']) {
    const values = registry.map((e) => e.product[field]);
    if (new Set(values).size !== values.length) throw new Error(`Duplicate product ${field}`);
  }
  const counters = registry.flatMap((e) => Object.keys(e.usage ?? {}));
  if (new Set(counters).size !== counters.length) throw new Error('Duplicate usage counter name');
  const catalogKeys = catalog.map((p) => p.key);
  if (keys.join() !== catalogKeys.join()) {
    throw new Error(`The registry (${keys}) and the catalog (${catalogKeys}) differ`);
  }
}
checkRegistry();

/** The registry entries a process serves in `mode`. An unknown mode is refused. */
export function entriesForMode(mode, registry = REGISTRY) {
  if (!PRODUCT_MODES.includes(mode)) {
    throw new Error(`Unknown PRODUCT_MODE "${mode}"; use one of ${PRODUCT_MODES.join(', ')}`);
  }
  if (mode === 'all') return [...registry];
  return registry.filter((e) => e.product.mode === mode);
}

/**
 * Builds what a process serves: for each product of `mode`, its services, its router (with the
 * product's subscription check applied to the staff sign-in) and its enabled jobs.
 * Nothing of a product outside `mode` is built.
 */
export function buildProducts({ mode, deps, registry = REGISTRY }) {
  return entriesForMode(mode, registry).map((entry) => {
    const { product } = entry;
    const services = entry.createServices(deps);
    const authenticate = withProductGate(deps.authenticate, {
      db: deps.db,
      config: deps.config,
      logger: deps.logger,
      productCode: product.code,
      label: product.slug,
    });
    const router = entry.createRouter({ ...deps, ...services, authenticate });
    const context = { ...deps, services };
    const jobs = entry.jobs
      .filter((job) => !job.enabled || job.enabled(context))
      .map((job) => ({ name: job.name, intervalMs: job.intervalMs, run: () => job.run(context) }));
    return { product, services, router, jobs };
  });
}

/**
 * The hooks shared code calls for every product in the registry, whatever the process serves
 * (plan M2c): the signed-in context parts (C2) and the platform console's usage counters (C6).
 */
export function productHooks(registry = REGISTRY) {
  return {
    authContext: registry.filter((e) => e.authContext).map((e) => e.authContext),
    usage: Object.assign({}, ...registry.map((e) => e.usage ?? {})),
  };
}
