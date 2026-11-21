import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});
const product = (code, name, extra) => ({
  product: code,
  name,
  status: 'active',
  effectiveStatus: 'active',
  expiresAt: null,
  writable: true,
  readOnly: false,
  visible: true,
  reason: null,
  ...extra,
});
const OWNER = (products) => ({
  user: {
    id: 'u1',
    email: 'owner@example.test',
    fullName: 'Olga Owner',
    mustChangePassword: false,
  },
  organization: { id: 'o1', name: 'Sunrise', slug: 'sunrise', timezone: 'Asia/Kolkata' },
  roles: [{ role: 'organization_owner', label: 'Organization owner', branchId: null }],
  permissions: [
    'organization.manage',
    'patients.read',
    'appointments.read',
    'employees.read',
    'attendance.read',
    'branches.read',
  ],
  branchIds: null,
  employee: null,
  products,
  entitlementMode: 'enforce',
});

function renderWith(me) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = String(url)
      .replace(/^.*\/api\/v1/, '')
      .split('?')[0];
    if (path === '/auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (path === '/auth/me') return json(200, me);
    return json(200, { data: [] });
  });
  tokenStore.clear();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/branches']}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('products in the staff app', () => {
  it('an HRMS-only organization sees no hospital menus', async () => {
    renderWith(
      OWNER([
        product('SUNTEK_MGT', 'Suntek-Mgt'),
        product('SUNTEK_OPS', 'Suntek-ops', {
          status: 'none',
          visible: false,
          writable: false,
          readOnly: true,
          reason: 'no_subscription',
        }),
      ]),
    );
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Employees');
    expect(nav).not.toHaveTextContent('Patients');
    expect(nav).not.toHaveTextContent('Clinic today');
    // A product never subscribed is hidden, not announced as read-only.
    expect(screen.queryByText(/Suntek-ops is read-only/)).toBeNull();
  });

  it('a suspended product shows a read-only notice with what to do', async () => {
    renderWith(
      OWNER([
        product('SUNTEK_MGT', 'Suntek-Mgt', {
          status: 'suspended',
          effectiveStatus: 'suspended',
          writable: false,
          readOnly: true,
          reason: 'suspended',
        }),
        product('SUNTEK_OPS', 'Suntek-ops', {
          reason: 'agreement_pending',
          writable: false,
          readOnly: true,
        }),
      ]),
    );
    expect(await screen.findByText(/Suntek-Mgt is read-only/)).toBeInTheDocument();
    expect(screen.getByText(/Contact Suntek to restore access/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review the agreement' })).toHaveAttribute(
      'href',
      '/agreements',
    );
  });

  it('warns owners in-app when a subscription ends within 3 days', async () => {
    renderWith(
      OWNER([
        product('SUNTEK_MGT', 'Suntek-Mgt', {
          expiresAt: '2026-12-01T10:00:00.000Z',
          expiresSoon: true,
        }),
      ]),
    );
    expect(await screen.findByText(/subscription ends on/)).toBeInTheDocument();
    expect(screen.getByText(/Contact Suntek to renew/)).toBeInTheDocument();
  });
});
