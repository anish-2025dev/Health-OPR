/**
 * Permissions every product relies on (plan M2b, P5). Each product's own permissions and roles are
 * in `src/products/<key>/permissions.js`; `src/products/roles.js` combines them.
 */
export const SHARED_PERMISSIONS = Object.freeze({
  ORGANIZATION_MANAGE: 'organization.manage',
  BRANCHES_READ: 'branches.read',
  BRANCHES_MANAGE: 'branches.manage',
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  AUDIT_READ: 'audit.read',
  // Holidays are the organization's calendar: every staff role reads them (clinic roles plan
  // around them too). They are maintained with the HRS organization structure.
  HOLIDAYS_READ: 'holidays.read',
  // Owner only (owner decision 2026-11-24): the money overview, product agreements.
  OWNER_DASHBOARD: 'owner.dashboard',
  AGREEMENTS_MANAGE: 'agreements.manage',
});

/** Shared powers only an organization owner has (an admin has every other permission). */
export const SHARED_OWNER_ONLY = Object.freeze([
  SHARED_PERMISSIONS.OWNER_DASHBOARD,
  SHARED_PERMISSIONS.AGREEMENTS_MANAGE,
]);
