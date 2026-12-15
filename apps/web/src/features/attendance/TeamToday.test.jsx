import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
const LEAD_ME = {
  user: { id: 'u5', email: null, fullName: 'Lata Lead', mustChangePassword: false },
  organization: ORG,
  roles: [{ role: 'employee', label: 'Employee', branchId: null }],
  permissions: ['holidays.read'],
  branchIds: null,
  employee: {
    id: 'e1',
    employeeNumber: 'EMP-1',
    fullName: 'Lata Lead',
    branchId: 'b1',
    status: 'active',
    isManager: true,
  },
};
const WORKER_ME = {
  ...LEAD_ME,
  user: { id: 'u9', email: null, fullName: 'Ravi', mustChangePassword: false },
  employee: { ...LEAD_ME.employee, id: 'e2', fullName: 'Ravi', isManager: false },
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

const member = (id, fullName, status, isLate = false) => ({
  employee: { id, fullName, employeeNumber: id },
  summary: {},
  month: '2026-12',
  today: { status, checkIn: null, isLate },
});

describe('my team today (review 2026-12-15)', () => {
  it('a manager sees where the team is today, and who is not in yet', async () => {
    renderAt('/approvals', LEAD_ME, {
      'GET /attendance/team': () =>
        json(200, {
          data: [
            member('e2', 'Ravi', 'checked_in', true),
            member('e3', 'Sita', 'present'),
            member('e4', 'Kiran', 'leave'),
            member('e5', 'Meena', 'not_checked_in'),
          ],
        }),
    });
    const card = (await screen.findByRole('heading', { name: 'My team today' })).closest('section');
    await waitFor(() => expect(card.textContent).toContain('Not in yet: Meena'));
    const figure = (label) => within(card).getByText(label).nextSibling.textContent;
    expect([figure('In'), figure('Late'), figure('On leave'), figure('Off today')]).toEqual([
      '2',
      '1',
      '1',
      '0',
    ]);
    expect(within(card).getByRole('link', { name: 'See the month' })).toHaveAttribute(
      'href',
      '/attendance/team',
    );
  });

  it('someone who manages nobody sees no team card', async () => {
    renderAt('/approvals', WORKER_ME, {});
    await screen.findByRole('heading', { name: 'Waiting for me' });
    expect(screen.queryByText('My team today')).toBeNull();
  });
});
