import { describe, expect, it } from 'vitest';
import {
  activeAssignments,
  payrollScope,
  scopeAllowed,
} from '../src/shared/staff-access/permissions.js';

// Owner decisions of 2026-12-09: owner and admin cover the whole organization; a payroll manager
// is limited to branches, and other roles never widen the payroll scope.
const BOTH = new Set(['SUNTEK_MGT', 'SUNTEK_OPS']);
const a = (role_key, branch_id = null) => ({ role_key, branch_id });

describe('role scope', () => {
  it('owner and admin only for the whole organization, payroll manager only with a branch', () => {
    expect(scopeAllowed('organization_owner', null)).toBe(true);
    expect(scopeAllowed('organization_admin', 'b1')).toBe(false);
    expect(scopeAllowed('payroll_manager', null)).toBe(false);
    expect(scopeAllowed('payroll_manager', 'b1')).toBe(true);
    expect(scopeAllowed('receptionist', null)).toBe(true);
    expect(scopeAllowed('receptionist', 'b1')).toBe(true);
  });

  it('a stored assignment with the wrong scope is dropped', () => {
    const kept = activeAssignments(
      [
        a('organization_admin', 'b1'),
        a('payroll_manager'),
        a('hr_manager'),
        a('payroll_manager', 'b2'),
      ],
      BOTH,
    );
    expect(kept).toEqual([a('hr_manager'), a('payroll_manager', 'b2')]);
  });

  it('payroll scope: null for owner/admin, else the payroll (or HR) branches', () => {
    expect(payrollScope([a('organization_admin'), a('payroll_manager', 'b1')])).toBeNull();
    expect(
      payrollScope([a('hr_manager'), a('payroll_manager', 'b1'), a('payroll_manager', 'b2')]),
    ).toEqual(['b1', 'b2']);
    // Owner decision D1 (2026-12-15): HR reads the payroll of their own HR branches; organization
    // -wide HR reads every branch (before: none). A payroll manager's HR role never widens it.
    expect(payrollScope([a('hr_manager'), a('receptionist')])).toBeNull();
    expect(payrollScope([a('hr_manager', 'b1'), a('hr_manager', 'b2')])).toEqual(['b1', 'b2']);
    expect(payrollScope([a('hr_manager', 'b1'), a('payroll_manager', 'b2')])).toEqual(['b2']);
    expect(payrollScope([a('receptionist')])).toEqual([]);
  });
});
