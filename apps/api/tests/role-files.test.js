import { describe, expect, it } from 'vitest';
import { SHARED_PERMISSIONS } from '../src/modules/staff-access/shared-permissions.js';
import {
  BRANCH_ONLY_ROLES,
  CLINICIAN_ONLY,
  PERMISSIONS,
  ROLES,
  ROLE_PRODUCTS,
  SHARED_ROLES,
} from '../src/modules/staff-access/permissions.js';
import { PRODUCT_PERMISSIONS, combinePermissions } from '../src/products/roles.js';

// Role files split per product (plan M2b, P5). The combined catalog must be what it was before the
// split (the role-permission snapshot checks every role's permissions); these tests check the split.
const shared = new Set(Object.values(SHARED_PERMISSIONS));

describe('role files per product', () => {
  it("each product's roles hold only shared permissions and that product's own", () => {
    for (const [role, code] of Object.entries(ROLE_PRODUCTS)) {
      const own = new Set(PRODUCT_PERMISSIONS[code]);
      const foreign = ROLES[role].permissions.filter((p) => !shared.has(p) && !own.has(p));
      expect({ role, foreign }).toEqual({ role, foreign: [] });
    }
  });

  it('every permission belongs to exactly one place: shared or one product', () => {
    const places = [shared, ...Object.values(PRODUCT_PERMISSIONS).map((l) => new Set(l))];
    for (const p of Object.values(PERMISSIONS)) {
      expect(places.filter((s) => s.has(p)).length, p).toBe(1);
    }
  });

  it('a permission defined twice is refused', () => {
    expect(() => combinePermissions([{ A: 'x.read' }, { A: 'y.read' }])).toThrow(/defined twice/);
    expect(() => combinePermissions([{ A: 'x.read' }, { B: 'x.read' }])).toThrow(/defined twice/);
  });

  it('roles are placed as before the split', () => {
    expect(ROLE_PRODUCTS).toEqual({
      hr_manager: 'SUNTEK_MGT',
      payroll_manager: 'SUNTEK_MGT',
      department_manager: 'SUNTEK_MGT',
      team_leader: 'SUNTEK_MGT',
      finance_manager: 'SUNTEK_MGT',
      employee: 'SUNTEK_MGT',
      clinic_manager: 'SUNTEK_OPS',
      receptionist: 'SUNTEK_OPS',
      doctor: 'SUNTEK_OPS',
      nurse: 'SUNTEK_OPS',
      pharmacist: 'SUNTEK_OPS',
      lab_technician: 'SUNTEK_OPS',
    });
    expect(Object.keys(ROLES).sort()).toEqual(
      [...SHARED_ROLES, ...Object.keys(ROLE_PRODUCTS)].sort(),
    );
    expect(BRANCH_ONLY_ROLES).toEqual(['payroll_manager']);
    expect([...CLINICIAN_ONLY].sort()).toEqual(['clinical.sign', 'clinical.write']);
  });

  it('the owner holds everything except clinical authorship; the admin also lacks owner powers', () => {
    const all = Object.values(PERMISSIONS);
    expect(ROLES.organization_owner.permissions.length).toBe(all.length - 2);
    expect(all.filter((p) => !ROLES.organization_admin.permissions.includes(p)).sort()).toEqual([
      'agreements.manage',
      'clinical.sign',
      'clinical.write',
      'owner.dashboard',
      'payroll.approve',
    ]);
  });
});
