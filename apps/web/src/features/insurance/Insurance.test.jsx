import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { json, mockApi, renderStaff } from '@/test/harness';

afterEach(() => vi.restoreAllMocks());

const CLINIC_ME = {
  user: { id: 'u1', email: 'clinic@sunrise.test', fullName: 'Clinic Manager' },
  organization: { id: 'o1', name: 'Sunrise Hospital', slug: 'sunrise' },
  roles: [{ role: 'clinic_manager', branchId: null, label: 'Clinic manager' }],
  permissions: ['insurance.read', 'insurance.manage', 'insurance.settle', 'patients.read'],
  branchIds: null,
  employee: null,
  products: [{ product: 'SUNTEK_OPS', status: 'active', visible: true, writable: true }],
  modules: { nursing: true, clinical: true },
  entitlementMode: 'enforce',
};

describe('TPA & insurance screen', () => {
  it('renders KPI summary tiles and claims worklist', async () => {
    mockApi({
      'GET /auth/me': () => json(200, CLINIC_ME),
      'GET /insurance/claims': () =>
        json(200, {
          summary: {
            totalClaims: 2,
            pendingClaims: 1,
            pendingPaise: '5000000',
            approvedPaise: '4500000',
            paidPaise: '0',
          },
          data: [
            {
              id: 'c1',
              claimNumber: 'CLM-000001',
              stage: 'preauthorization',
              patient: { id: 'p1', fullName: 'Asha Rao', patientNumber: 'P-000001' },
              branch: { id: 'b1', name: 'Main Branch' },
              bill: null,
              insurerName: 'Star Health TPA',
              policyNumber: 'POL-123',
              claimedAmount: '50000.00',
              approvedAmount: '0.00',
              paidAmount: '0.00',
              createdAt: '2026-12-26T10:00:00Z',
            },
          ],
        }),
    });
    renderStaff('/insurance');
    expect(await screen.findByRole('heading', { level: 1, name: 'TPA & insurance' })).toBeVisible();
    expect(await screen.findByText('CLM-000001')).toBeVisible();
    expect(screen.getByText('Star Health TPA')).toBeVisible();
    expect(screen.getAllByText('Preauthorization').length).toBeGreaterThanOrEqual(2);
  });
});
