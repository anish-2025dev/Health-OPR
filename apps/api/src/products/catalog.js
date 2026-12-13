import hrs from './hrs/product.js';
import opr from './opr/product.js';
import * as hrsAccess from './hrs/permissions.js';
import * as oprAccess from './opr/permissions.js';

/**
 * The products this API knows (plan M2a, M8): the only list of products. Each entry is data only
 * (no routers, no services), so configuration can read it without loading any product code:
 *
 * - `product`: the product's data (`src/products/<key>/product.js`);
 * - `access`: its permissions and roles (`src/products/<key>/permissions.js`), read by `roles.js`.
 *
 * No code is imported here (not even lazily): build tools read this file through
 * `scripts/products.js`, and the web image's build has only this data, not the API's code and
 * packages. The registry (`registry.js`, `LOADERS`) imports each product's code. An entry may give
 * its own `load()` only when its code lives elsewhere (the test-only proof product).
 *
 * A new product adds one entry here and one loader line in `registry.js`; everything else that
 * knows products reads this list.
 */
export const CATALOG_ENTRIES = Object.freeze([
  { product: hrs, access: hrsAccess },
  { product: opr, access: oprAccess },
]);

/**
 * What the rest of the code reads from a list of entries. Exported so a test can build the same
 * views of a list with one more product (the proof product, plan M8).
 */
export function catalogOf(entries) {
  const products = Object.freeze(entries.map((e) => e.product));
  return {
    CATALOG_ENTRIES: Object.freeze([...entries]),
    PRODUCTS: products,
    /**
     * `PRODUCT_MODE` values: `all` serves every product and the platform console; each product's
     * `mode` serves that product alone; `platform` serves only the platform console. Shared routes
     * (sign-in, users, branches, subscriptions, agreements, audit log) are served in every mode.
     */
    PRODUCT_MODES: Object.freeze(['all', ...products.map((p) => p.mode), 'platform']),
    productByCode: (code) => products.find((p) => p.code === code) ?? null,
  };
}

export const { PRODUCTS, PRODUCT_MODES, productByCode } = catalogOf(CATALOG_ENTRIES);
