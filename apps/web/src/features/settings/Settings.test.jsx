import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { json, mockApi, renderStaff } from '@/test/harness';

afterEach(() => vi.restoreAllMocks());

const OWNER_ME = {
  user: { id: 'u1', email: 'owner@sunrise.test', fullName: 'Owner' },
  organization: { id: 'o1', name: 'Sunrise Hospital', slug: 'sunrise' },
  roles: [{ role: 'organization_owner', branchId: null, label: 'Organization owner' }],
  permissions: ['organization.manage', 'patients.manage', 'billing.read', 'insurance.read'],
  branchIds: null,
  employee: null,
  products: [{ product: 'SUNTEK_OPS', status: 'active', visible: true, writable: true }],
  modules: { nursing: true, clinical: true },
  entitlementMode: 'enforce',
};

describe('Hospital settings and roadmap pages', () => {
  it('renders hospital profile fields and readiness checklist', async () => {
    mockApi({
      'GET /auth/me': () => json(200, OWNER_ME),
      'GET /organizations/current': () =>
        json(200, {
          id: 'o1',
          name: 'Sunrise Hospital',
          legalName: 'Sunrise Healthcare LLP',
          slug: 'sunrise',
          timezone: 'Asia/Kolkata',
        }),
    });
    renderStaff('/settings/hospital');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Hospital settings' }),
    ).toBeVisible();
    expect(await screen.findByDisplayValue('Sunrise Hospital')).toBeVisible();
    expect(screen.getByDisplayValue('INR (₹)')).toBeDisabled();
    expect(screen.getByText('Production readiness checklist')).toBeVisible();
  });

  it('renders in-app features & roadmap with patient journey steps', async () => {
    mockApi({ 'GET /auth/me': () => json(200, OWNER_ME) });
    renderStaff('/roadmap');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Features & roadmap' }),
    ).toBeVisible();
    expect(screen.getByText('Core workflows')).toBeVisible();
    expect(screen.getByText('Hospital deployment & reviews')).toBeVisible();
    expect(screen.getByText('Extended platform')).toBeVisible();
    expect(screen.getByText('TPA & Claims')).toBeVisible();
  });
});
