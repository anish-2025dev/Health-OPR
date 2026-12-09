import hrs from './hrs/product.js';
import opr from './opr/product.js';

/**
 * The products this API knows, as data only (no routers, no services), so configuration can read
 * it without loading any product code. `registry.js` adds each product's functions.
 */
export const PRODUCTS = Object.freeze([hrs, opr]);

/**
 * `PRODUCT_MODE` values: `all` serves every product and the platform console; each product's
 * `mode` serves that product alone; `platform` serves only the platform console. Shared routes
 * (sign-in, users, branches, subscriptions, agreements, audit log) are served in every mode.
 */
export const PRODUCT_MODES = Object.freeze(['all', ...PRODUCTS.map((p) => p.mode), 'platform']);

export const productByCode = (code) => PRODUCTS.find((p) => p.code === code) ?? null;
