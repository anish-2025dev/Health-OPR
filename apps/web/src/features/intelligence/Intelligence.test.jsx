import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// HMS P8: hospital intelligence. Figures are fixtures; no real data.
const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});
afterEach(() => vi.restoreAllMocks());

const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const BOTH = [
  { product: 'SUNTEK_OPS', visible: true, writable: true },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const HR_ONLY = [
  { product: 'SUNTEK_OPS', visible: false, writable: false, reason: 'no_subscription' },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const me = (role, permissions, products = BOTH) => ({
  user: {
    id: 'u1',
    email: `${role}@example.test`,
    fullName: 'Test Staff',
    mustChangePassword: false,
  },
  organization: ORG,
  roles: [{ role, label: role, branchId: null }],
  permissions,
  branchIds: null,
  employee: null,
  products,
  entitlementMode: 'enforce',
});
const MODULE_READS = [
  'ipd.read',
  'lab.read',
  'billing.read',
  'pharmacy.read',
  'nursing.read',
  'clinical.read',
];
const MANAGER = me('clinic_manager', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'appointments.manage',
  'doctors.manage',
  ...MODULE_READS,
  'intelligence.read',
]);
const OWNER = (products) =>
  me(
    'organization_owner',
    [
      'organization.manage',
      'owner.dashboard',
      'employees.read',
      'appointments.read',
      ...MODULE_READS,
      'intelligence.read',
    ],
    products,
  );
const NURSE = me('nurse', ['patients.read', 'appointments.read', 'ipd.read', 'nursing.read']);

const FULL = {
  generatedAt: '2026-12-06T06:00:00Z',
  period: { from: '2026-11-07', to: '2026-12-06', days: 30 },
  branch: null,
  sections: ['ipd', 'diagnostics', 'billing', 'pharmacy', 'nursing', 'clinical'],
  ipd: {
    beds: { total: 12, occupied: 3, available: 8, maintenance: 1, occupancyPercent: 27.3 },
    inpatients: 3,
    admissionsToday: 1,
    dischargesToday: 2,
    admissionsInPeriod: 9,
    dischargesInPeriod: 6,
    averageLengthOfStayDays: 2.5,
  },
  diagnostics: {
    pending: 4,
    pendingUrgent: 1,
    orderedToday: 2,
    byStatus: {
      ordered: 2,
      sample_collected: 1,
      in_progress: 0,
      resulted: 1,
      released: 7,
      cancelled: 0,
    },
    releasedInPeriod: 7,
    medianTurnaroundHours: 5.5,
  },
  billing: {
    today: { billedPaise: '61200', collectedPaise: '20000' },
    monthToDate: { billedPaise: '12345650', collectedPaise: '9876500' },
    period: { billedPaise: '15000000', collectedPaise: '12000000' },
    outstandingPaise: '241200',
    outstandingBills: 2,
    openDraftBills: 1,
    byCategory: [
      { category: 'consultation', lines: 4, billedPaise: '200000' },
      { category: 'pharmacy', lines: 3, billedPaise: '11200' },
    ],
  },
  pharmacy: {
    lowStockItems: 2,
    outOfStockItems: 1,
    expiryWindowDays: 60,
    batchesExpiringSoon: 3,
    expiredBatchesOnShelf: 1,
    expiredUnitsOnShelf: 20,
    dispensesToday: 1,
    dispensesInPeriod: 5,
  },
  nursing: { windowHours: 24, readings: 14, readingsOutOfRange: 2, patientsOutOfRange: 2 },
  clinical: { signedToday: 3, signedInPeriod: 40, draftsPending: 1 },
};
const BILLING_ONLY = {
  ...FULL,
  sections: ['billing'],
  ipd: undefined,
  diagnostics: undefined,
  pharmacy: undefined,
  nursing: undefined,
  clinical: undefined,
};

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /analytics/intelligence': () => json(200, FULL),
    'GET /branches': () =>
      json(200, {
        data: [
          { id: 'b1', name: 'Main' },
          { id: 'b2', name: 'North' },
        ],
      }),
    'GET /queue/summary': () => json(200, { data: [] }),
    'GET /analytics/clinic': () =>
      json(200, { totals: {}, daily: [], bySource: {}, byDoctor: [], newPatients: {} }),
    ...extra,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, who);
    calls.push({ key, url: String(url) });
    return routes[key] ? routes[key]() : json(200, { data: [] });
  });
  tokenStore.clear();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('hospital intelligence page', () => {
  it('shows the headline cards, every section and money from paise', async () => {
    renderAt('/intelligence', MANAGER);
    expect(await screen.findByRole('heading', { name: 'Hospital intelligence' })).toBeVisible();
    expect(await screen.findByText('3 / 12')).toBeInTheDocument();
    expect(screen.getByText('27.3% occupancy')).toBeInTheDocument();
    expect(screen.getByText('Pending diagnostics')).toBeInTheDocument();
    expect(screen.getAllByText('₹98,765').length).toBe(2); // tile and table: collected this month
    expect(screen.getAllByText('₹2,412').length).toBeGreaterThan(0); // outstanding
    expect(screen.getAllByText('Low stock items').length).toBe(2); // tile and pharmacy card
    expect(screen.getByText('Out-of-range vitals')).toBeInTheDocument();
    for (const title of [
      'Beds and admissions',
      'Lab and radiology',
      'Billing and collections',
      'Pharmacy',
      'Nursing station',
      'Consultations',
    ])
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByText('5.5 h')).toBeInTheDocument();
    expect(screen.getByText('2.5 days')).toBeInTheDocument();
    expect(screen.getByText('₹1,23,456.50')).toBeInTheDocument();
    // Owner decision D3 (2026-12-15): whoever opens Reports finds these figures as its Hospital
    // tab, so the menu has one "Reports" item instead of a separate "Hospital intelligence".
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('Hospital intelligence')).not.toBeInTheDocument();
  });

  it('is the first tab of Reports, kept in the address (D3, 2026-12-15)', async () => {
    renderAt('/analytics', MANAGER, {
      'GET /analytics/clinic': () => json(503, { error: { code: 'X', message: 'Not now' } }),
    });
    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Reports' })).toBeInTheDocument();
    const hospital = screen.getByRole('tab', { name: 'Hospital' });
    expect(hospital).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('3 / 12')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Clinic' }));
    expect(screen.getByRole('tab', { name: 'Clinic' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('3 / 12')).not.toBeInTheDocument();
  });

  it('filters by branch and dates', async () => {
    const calls = renderAt('/intelligence', MANAGER);
    await screen.findByText('3 / 12');
    await userEvent.selectOptions(screen.getByLabelText('Branch'), 'b2');
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('/analytics/intelligence?branchId=b2'))).toBe(true),
    );
  });

  it('shows only the sections the API returned', async () => {
    renderAt('/intelligence', MANAGER, {
      'GET /analytics/intelligence': () => json(200, BILLING_ONLY),
    });
    expect(await screen.findByRole('heading', { name: 'Billing and collections' })).toBeVisible();
    expect(screen.queryByText('Occupied beds')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Nursing station' })).not.toBeInTheDocument();
    expect(screen.queryByText('Out-of-range vitals')).not.toBeInTheDocument();
  });

  it('is not offered to roles without intelligence.read', async () => {
    const calls = renderAt('/intelligence', NURSE);
    expect(await screen.findByText('No access')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('Hospital intelligence')).not.toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /analytics/intelligence')).toBe(false);
  });
});

describe('dashboard cards', () => {
  const OWNER_DATA = {
    month: '2026-12',
    employeeStats: {
      total: 12,
      active: 11,
      inactive: 1,
      newRegistrationsMonth: 0,
      exitsMonth: 0,
      departmentDistribution: {},
    },
    attendanceAnalytics: { presentDays: 1, absentDays: 0, lateDays: 0, overtimeHours: 0 },
    taskAnalytics: { total: 0, completed: 0, pending: 0, overdue: 0 },
    leaveAnalytics: { total: 0, approved: 0, rejected: 0, pending: 0 },
    financialAnalytics: {
      totalClaims: 0,
      pendingClaims: 0,
      approvedLoansCount: 0,
      totalApprovedLoanAmount: '0',
      totalOutstandingLoanAmount: '0',
    },
    payrollAnalytics: {
      runsCount: 0,
      approvedRunsCount: 0,
      totalGrossPaise: '0',
      totalNetPaise: '0',
      totalDeductionsPaise: '0',
    },
    trends: [],
  };

  it('the owner dashboard shows hospital figures when the hospital product is used', async () => {
    renderAt('/owner', OWNER(BOTH), { 'GET /analytics/owner': () => json(200, OWNER_DATA) });
    expect(await screen.findByRole('heading', { name: 'Hospital intelligence' })).toBeVisible();
    expect(await screen.findByText('3 / 12')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Details/ })).toHaveAttribute('href', '/intelligence');
    expect(await screen.findByRole('heading', { name: 'Employees' })).toBeInTheDocument();
  });

  it('an HR-only owner dashboard works without any hospital call', async () => {
    const calls = renderAt('/owner', OWNER(HR_ONLY), {
      'GET /analytics/owner': () => json(200, OWNER_DATA),
    });
    expect(await screen.findByRole('heading', { name: 'Employees' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Hospital intelligence' }),
    ).not.toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /analytics/intelligence')).toBe(false);
    expect(calls.some((c) => c.key === 'GET /analytics/clinic')).toBe(false);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('Hospital intelligence')).not.toBeInTheDocument();
  });

  it('the clinic dashboard shows the hospital card to a clinic manager', async () => {
    renderAt('/clinic', MANAGER);
    expect(await screen.findByRole('heading', { name: 'Clinic today' })).toBeVisible();
    expect(await screen.findByText('3 / 12')).toBeInTheDocument();
  });

  it('the clinic dashboard shows no zero counts before the numbers arrive', async () => {
    renderAt('/clinic', me('receptionist', ['appointments.read', 'appointments.manage']), {
      'GET /queue/summary': () => json(500, { error: { code: 'X', message: 'Server error' } }),
    });
    expect(await screen.findByText('Server error')).toBeInTheDocument();
    const tile = screen.getByText('Patients today').parentElement;
    expect(within(tile).getByText('—')).toBeInTheDocument();
    expect(within(tile).queryByText('0')).not.toBeInTheDocument();
  });

  it('the clinic dashboard has no hospital card without intelligence.read', async () => {
    const calls = renderAt(
      '/clinic',
      me('receptionist', ['appointments.read', 'appointments.manage']),
    );
    expect(await screen.findByRole('heading', { name: 'Clinic today' })).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Hospital intelligence' }),
    ).not.toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /analytics/intelligence')).toBe(false);
  });
});

describe('owner setup checklist (owner decision 2026-12-14)', () => {
  const SETUP_OWNER = me('organization_owner', [
    'organization.manage',
    'owner.dashboard',
    'branches.read',
    'org_structure.manage',
    'leave.read',
    'employees.read',
    'appointments.read',
  ]);
  const NEW_ORG = {
    'GET /branches': () =>
      json(200, {
        data: [
          {
            id: 'b1',
            name: 'Indiranagar',
            status: 'active',
            location: { latitude: 1, longitude: 2 },
          },
          { id: 'b2', name: 'Koramangala', status: 'active', location: null },
        ],
      }),
    'GET /departments': () => json(200, { data: [] }),
    'GET /shifts': () => json(200, { data: [{ id: 's1', name: 'General', status: 'active' }] }),
    'GET /leave/types': () => json(200, { data: [] }),
    'GET /hr/employees': () => json(200, { data: [], total: 0 }),
    'GET /doctors': () => json(200, { data: [] }),
  };

  it('lists what is left and warns about a branch without an attendance location', async () => {
    renderAt('/owner', SETUP_OWNER, NEW_ORG);
    const card = (await screen.findByRole('heading', { name: 'Finish setting up' })).closest(
      'section',
    );
    expect(
      await within(card).findByText(/Koramangala has no attendance location/),
    ).toBeInTheDocument();
    expect(await within(card).findByText(/^5 steps left/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Add departments' })).toHaveAttribute(
      'href',
      '/company-setup',
    );
    expect(within(card).getByRole('link', { name: 'Add doctors and their hours' })).toHaveAttribute(
      'href',
      '/doctors',
    );
    expect(within(card).getByText('Add shifts')).toBeInTheDocument(); // done: not a link
    expect(within(card).queryByRole('link', { name: 'Add shifts' })).toBeNull();
  });

  it('is hidden once everything is set up', async () => {
    const item = { id: 'x', name: 'X', status: 'active' };
    const calls = renderAt('/owner', SETUP_OWNER, {
      ...NEW_ORG,
      'GET /branches': () =>
        json(200, { data: [{ ...item, location: { latitude: 1, longitude: 2 } }] }),
      'GET /departments': () => json(200, { data: [item] }),
      'GET /leave/types': () => json(200, { data: [item] }),
      'GET /hr/employees': () => json(200, { data: [item], total: 1 }),
      'GET /doctors': () => json(200, { data: [item] }),
    });
    expect(await screen.findByRole('heading', { name: 'Owner dashboard' })).toBeVisible();
    const lists = [
      '/branches',
      '/departments',
      '/shifts',
      '/leave/types',
      '/hr/employees',
      '/doctors',
    ];
    await waitFor(() =>
      expect(lists.every((l) => calls.some((c) => c.key === `GET ${l}`))).toBe(true),
    );
    await act(() => new Promise((r) => setTimeout(r, 50))); // let the answers render
    expect(screen.queryByRole('heading', { name: 'Finish setting up' })).toBeNull();
  });
});
