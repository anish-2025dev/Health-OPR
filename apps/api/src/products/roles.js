import {
  SHARED_OWNER_ONLY,
  SHARED_PERMISSIONS,
} from '../modules/staff-access/shared-permissions.js';
import hrsProduct from './hrs/product.js';
import oprProduct from './opr/product.js';
import * as hrs from './hrs/permissions.js';
import * as opr from './opr/permissions.js';

/**
 * The combined permission and role catalog (plan M2b, P5): shared permissions plus each product's
 * own file. Like `catalog.js` and `registry.js`, the only code that reads every product's roles.
 * `staff-access/permissions.js` builds the owner and admin roles from it and decides access.
 */
const PRODUCT_ACCESS = [
  { product: hrsProduct, ...hrs },
  { product: oprProduct, ...opr },
];

/** Every permission, by constant name. A name or value defined twice stops the process. */
export function combinePermissions(parts) {
  const out = {};
  const values = new Set();
  for (const part of parts) {
    for (const [name, value] of Object.entries(part)) {
      if (name in out || values.has(value))
        throw new Error(`Permission ${name} (${value}) is defined twice`);
      out[name] = value;
      values.add(value);
    }
  }
  return Object.freeze(out);
}

export const ALL_PERMISSIONS = combinePermissions([
  SHARED_PERMISSIONS,
  ...PRODUCT_ACCESS.map((a) => a.permissions),
]);

/** Each product's roles. A role key defined by two products stops the process. */
export const PRODUCT_ROLES = (() => {
  const out = {};
  for (const { roles } of PRODUCT_ACCESS) {
    for (const [key, role] of Object.entries(roles)) {
      if (key in out) throw new Error(`Role ${key} is defined twice`);
      out[key] = role;
    }
  }
  return Object.freeze(out);
})();

/** The product each product role belongs to (by product code). */
export const ROLE_PRODUCT_CODES = Object.freeze(
  Object.fromEntries(
    PRODUCT_ACCESS.flatMap(({ product, roles }) =>
      Object.keys(roles).map((k) => [k, product.code]),
    ),
  ),
);

/** The permissions of each product (by product code), for the isolation test. */
export const PRODUCT_PERMISSIONS = Object.freeze(
  Object.fromEntries(
    PRODUCT_ACCESS.map(({ product, permissions }) => [product.code, Object.values(permissions)]),
  ),
);

export const OWNER_ONLY_PERMISSIONS = Object.freeze([
  ...SHARED_OWNER_ONLY,
  ...PRODUCT_ACCESS.flatMap((a) => a.ownerOnly ?? []),
]);
export const CLINICIAN_ONLY_PERMISSIONS = Object.freeze(
  PRODUCT_ACCESS.flatMap((a) => a.clinicianOnly ?? []),
);
export const BRANCH_ONLY_ROLE_KEYS = Object.freeze(
  PRODUCT_ACCESS.flatMap((a) => a.branchOnlyRoles ?? []),
);
