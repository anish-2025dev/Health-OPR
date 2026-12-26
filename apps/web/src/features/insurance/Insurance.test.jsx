import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { json, mockApi, renderStaff } from '@/test/harness';

afterEach(() => vi.restoreAllMocks());

const CLINIC_ME = {
  user: { id: 'u1', email: 'clinic@sunrise.test', fullName: 'Clinic Manager' },
  organization: { id: 'o1', name: 'Sunrise Hospital', slug: 'sunrise' },
  roles: [{ role: 'clinic_manager', branchId: null, label: 'Clinic manager' }],
  permissions: [
    'insurance.read',
    'insurance.manage',
    'insurance.settle',
    'patients.read',
    'branches.read',
    'billing.read',
  ],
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

  it('offers branch and eligible bill selection when creating a claim', async () => {
    const calls = [];
    mockApi({
      'GET /auth/me': () => json(200, CLINIC_ME),
      'GET /insurance/claims': () =>
        json(200, {
          summary: {
            totalClaims: 0,
            pendingClaims: 0,
            pendingPaise: '0',
            approvedPaise: '0',
            paidPaise: '0',
          },
          data: [],
        }),
      'GET /branches': () =>
        json(200, {
          data: [
            { id: 'b1', name: 'Main Branch' },
            { id: 'b2', name: 'East Branch' },
          ],
        }),
      'GET /patients': () =>
        json(200, {
          data: [{ id: 'p1', fullName: 'Asha Rao', patientNumber: 'P-000001' }],
        }),
      'GET /billing/bills': () =>
        json(200, {
          data: [
            {
              id: 'bill1',
              billNumber: 'INV-000010',
              status: 'finalized',
              balanceAmount: '1000.00',
              branch: { id: 'b2', name: 'East Branch' },
            },
            {
              id: 'bill-draft',
              billNumber: 'INV-DRAFT',
              status: 'draft',
              balanceAmount: '500.00',
              branch: { id: 'b2', name: 'East Branch' },
            },
          ],
        }),
      'POST /insurance/claims': ({ body }) => {
        calls.push(body);
        return json(201, { id: 'c2' });
      },
    });
    const user = userEvent.setup();
    renderStaff('/insurance');
    await user.click(await screen.findByRole('button', { name: 'New claim' }));
    await user.type(screen.getByLabelText('Find patient'), 'Asha');
    await user.selectOptions(await screen.findByLabelText('Patient'), 'p1');
    await user.selectOptions(await screen.findByLabelText('Branch'), 'b2');
    expect(await screen.findByRole('option', { name: /INV-000010/ })).toBeVisible();
    expect(screen.queryByRole('option', { name: /INV-DRAFT/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText(/Eligible bill/), 'bill1');
    await user.type(screen.getByLabelText('Insurance / TPA name'), 'Star Health');
    await user.type(screen.getByLabelText('Claim amount (₹)'), '100.00');
    await user.click(screen.getByRole('button', { name: 'Create claim' }));
    await waitFor(() =>
      expect(calls[0]).toMatchObject({
        patientId: 'p1',
        branchId: 'b2',
        billId: 'bill1',
        insurerName: 'Star Health',
        claimedAmount: '100.00',
      }),
    );
  });

  it('blocks marking an unlinked approved claim paid until a bill is linked', async () => {
    mockApi({
      'GET /auth/me': () => json(200, CLINIC_ME),
      'GET /insurance/claims/c1': () =>
        json(200, {
          id: 'c1',
          claimNumber: 'CLM-000001',
          stage: 'approved',
          patient: { id: 'p1', fullName: 'Asha Rao', patientNumber: 'P-000001' },
          branch: { id: 'b1', name: 'Main Branch' },
          bill: null,
          insurerName: 'Star Health TPA',
          policyNumber: 'POL-123',
          claimedAmount: '100.00',
          approvedAmount: '100.00',
          paidAmount: '0.00',
          events: [],
        }),
      'GET /billing/bills': () =>
        json(200, {
          data: [
            {
              id: 'bill1',
              billNumber: 'INV-000010',
              status: 'finalized',
              balanceAmount: '1000.00',
              branch: { id: 'b1', name: 'Main Branch' },
            },
          ],
        }),
    });
    const user = userEvent.setup();
    renderStaff('/insurance/claims/c1');
    expect(await screen.findByText('Link eligible bill')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Next stage'), 'paid');
    expect(
      screen.getByText('Link a finalized or partially paid bill before marking this claim paid.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save update' })).toBeDisabled();
  });
});
