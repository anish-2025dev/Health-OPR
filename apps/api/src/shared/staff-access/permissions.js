import { forbidden, unauthorized } from '../../core/errors.js';
import {
  ALL_PERMISSIONS,
  BRANCH_ONLY_ROLE_KEYS,
  CLINICIAN_ONLY_PERMISSIONS,
  OWNER_ONLY_PERMISSIONS,
  PRODUCT_ROLES,
  ROLE_PRODUCT_CODES,
} from '../../products/roles.js';

/**
 * Permission catalog: shared permissions (`shared-permissions.js`) plus each product's own
 * (`src/products/<key>/permissions.js`, plan M2b). The backend is the only place authorization is
 * decided.
 */
export const PERMISSIONS = ALL_PERMISSIONS;

/**
 * Powers only an organization owner has. An admin runs the organization (users, branches, setup and
 * every module) but cannot see the owner dashboard, approve payroll or accept agreements.
 */
const OWNER_ONLY = OWNER_ONLY_PERMISSIONS;

/**
 * Clinical authorship (HMS P7, decided 2026-12-06): writing and signing a consultation note is a
 * doctor's act. An owner or admin reads notes but never writes or signs them, even though they
 * otherwise hold every permission.
 */
export const CLINICIAN_ONLY = CLINICIAN_ONLY_PERMISSIONS;

const ALL = Object.values(PERMISSIONS);

/**
 * System roles from the project spec: the shared owner and admin roles, then each product's roles
 * from its own file. HR/payroll roles get no patient permissions, and clinic roles get no salary
 * permissions (a test checks each product's roles hold only shared and own permissions).
 */
export const ROLES = Object.freeze({
  organization_owner: {
    label: 'Organization owner',
    permissions: ALL.filter((p) => !CLINICIAN_ONLY.includes(p)),
  },
  organization_admin: {
    label: 'Organization admin',
    permissions: ALL.filter((p) => !OWNER_ONLY.includes(p) && !CLINICIAN_ONLY.includes(p)),
  },
  ...PRODUCT_ROLES,
});

export const ROLE_KEYS = Object.freeze(Object.keys(ROLES));

/** Roles only an organization owner may grant or revoke (an admin cannot create owners or admins). */
export const OWNER_ONLY_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/** Roles every organization can use, whatever it subscribes to (plan section 5). */
export const SHARED_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/** The product each other role belongs to (plan section 5), from the product role files. */
export const ROLE_PRODUCTS = ROLE_PRODUCT_CODES;

/** Is `roleKey` usable by an organization that uses `usedProducts` (a Set of product codes)? */
export const roleInUse = (roleKey, usedProducts) =>
  SHARED_ROLES.includes(roleKey) ||
  (roleKey in ROLE_PRODUCTS && usedProducts.has(ROLE_PRODUCTS[roleKey]));

/**
 * Roles that always cover the whole organization: they cannot be limited to a branch (owner
 * decision 2026-12-09, industry practice: an owner or admin is organization-wide).
 */
export const ORG_WIDE_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/** Roles that must be limited to one or more branches (from the product role files). */
export const BRANCH_ONLY_ROLES = BRANCH_ONLY_ROLE_KEYS;

/** May `roleKey` be assigned with this branch (null = the whole organization)? */
export const scopeAllowed = (roleKey, branchId) => {
  if (ORG_WIDE_ROLES.includes(roleKey)) return branchId == null;
  if (BRANCH_ONLY_ROLES.includes(roleKey)) return branchId != null;
  return true;
};

/**
 * The assignments that count right now: shared roles and roles whose product the organization uses
 * (finding R1, decision 12), each with a scope its role allows. Others stay stored and grant
 * nothing (an organization-wide payroll manager or a branch-limited admin, until an admin fixes
 * the assignment; a role of an unused product, until re-subscription). Permissions, roles shown,
 * branch scope, payroll scope and department scope all derive from this list.
 */
export const activeAssignments = (assignments, usedProducts) =>
  assignments.filter(
    (a) => roleInUse(a.role_key, usedProducts) && scopeAllowed(a.role_key, a.branch_id),
  );

/**
 * Branches whose payroll the user may see (and, with payroll.manage, change): null for the whole
 * organization, otherwise a list of branches. Owner and admin: the whole organization. Payroll
 * managers: their branches.
 *
 * Owner decision D1 (2026-12-15) replaces the 2026-12-09 rule for reading: an HR manager sees the
 * payroll of the same branches as their HR role (organization-wide HR: every branch). HR holds
 * payroll.read only, so this never lets HR change payroll. Someone who is also a payroll manager
 * keeps their payroll manager branches only, so an HR role never widens what they may change.
 */
export const payrollScope = (assignments) => {
  if (assignments.some((a) => ORG_WIDE_ROLES.includes(a.role_key))) return null;
  const payroll = assignments.filter((a) => a.role_key === 'payroll_manager');
  const hr = assignments.filter((a) => a.role_key === 'hr_manager');
  if (payroll.length === 0 && hr.some((a) => a.branch_id == null)) return null;
  return [...new Set((payroll.length ? payroll : hr).map((a) => a.branch_id))];
};

export function permissionsFor(roleKeys) {
  const set = new Set();
  for (const key of roleKeys) for (const p of ROLES[key]?.permissions ?? []) set.add(p);
  return set;
}

export function canAssignRole(actorRoleKeys, roleKey) {
  if (!ROLES[roleKey]) return false;
  if (OWNER_ONLY_ROLES.includes(roleKey)) return actorRoleKeys.includes('organization_owner');
  return true;
}

/** Express middleware: requires an authenticated user holding `permission`. */
export function requirePermission(permission) {
  const guard = (req, res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!req.auth.permissions.has(permission)) return next(forbidden());
    next();
  };
  // Lets the route-authorization test (S-6) see which permission guards each route.
  guard.permission = permission;
  return guard;
}

/** Express middleware: requires ANY of the given permissions. */
export function requireAnyPermission(...permissions) {
  const guard = (req, res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!permissions.some((p) => req.auth.permissions.has(p))) return next(forbidden());
    next();
  };
  guard.anyOf = permissions;
  return guard;
}
