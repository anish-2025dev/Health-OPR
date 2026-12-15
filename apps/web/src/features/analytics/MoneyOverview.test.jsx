import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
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
afterEach(() => vi.restoreAllMocks());
const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const FINANCE_ME = {
  user: {
    id: 'u8',
    email: 'fin@example.test',
    fullName: 'Farah Finance',
    mustChangePassword: false,
  },
  organization: ORG,
  roles: [{ role: 'finance_manager', label: 'Finance', branchId: null }],
  permissions: ['claims.disburse', 'finance.totals'],
  branchIds: null,
  employee: null,
};

function renderAt(path, me, routes) {
  const calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, me);
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    return routes[key] ? routes[key]() : json(200, { data: [], total: 0 });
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

const HOSPITAL = {
  period: { from: '2026-11-16', to: '2026-12-15', days: 30 },
  collected: { todayPaise: '150050', monthToDatePaise: '9876500', periodPaise: '12345600' },
  outstandingPaise: '241200',
  outstandingBills: 3,
};
const PAYROLL = {
  months: [
    {
      month: '2026-11',
      netPaise: '50000000',
      grossPaise: '60000000',
      awaitingApprovalNetPaise: '0',
      employees: 20,
    },
    {
      month: '2026-12',
      netPaise: '0',
      grossPaise: '0',
      awaitingApprovalNetPaise: '51000000',
      employees: 21,
    },
  ],
};

describe('money overview (owner decision D2, 2026-12-15)', () => {
  it('Finance sees collections, outstanding bills and payroll totals, newest month first', async () => {
    renderAt('/money', FINANCE_ME, {
      'GET /analytics/money/hospital': () => json(200, HOSPITAL),
      'GET /analytics/money/payroll': () => json(200, PAYROLL),
    });
    expect(await screen.findByRole('heading', { name: 'Money overview' })).toBeVisible();
    expect(await screen.findByText('₹1,500.50')).toBeInTheDocument();
    expect(screen.getByText('₹2,412')).toBeInTheDocument();
    expect(screen.getByText('3 bills')).toBeInTheDocument();
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows[0]).toHaveTextContent('December 2026');
    expect(rows[0]).toHaveTextContent('₹5,10,000');
    expect(rows[1]).toHaveTextContent('₹5,00,000');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Money overview' })).toBeInTheDocument();
  });
});
