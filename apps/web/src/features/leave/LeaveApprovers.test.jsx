import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
const HR_ME = {
  user: { id: 'u1', email: 'hr@example.test', fullName: 'Hari HR', mustChangePassword: false },
  organization: ORG,
  roles: [{ role: 'hr_manager', label: 'HR manager', branchId: null }],
  permissions: ['leave.read', 'leave.manage', 'employees.read'],
  branchIds: null,
  employee: null,
};
const EMP_ME = {
  user: { id: 'u9', email: null, fullName: 'Wendy Worker', mustChangePassword: false },
  organization: ORG,
  roles: [{ role: 'employee', label: 'Employee', branchId: null }],
  permissions: ['holidays.read'],
  branchIds: null,
  employee: {
    id: 'e2',
    employeeNumber: 'EMP-2',
    fullName: 'Wendy Worker',
    branchId: 'b1',
    status: 'active',
    isManager: false,
  },
};
const TYPE = {
  id: 't1',
  name: 'Casual Leave',
  code: 'CL',
  isPaid: true,
  annualQuota: 12,
  accrual: 'yearly_upfront',
  carryForwardMax: 0,
  allowHalfDay: true,
  minNoticeDays: 0,
  maxConsecutiveDays: 3,
  approvalLevels: 1,
  approver: 'manager',
  status: 'active',
};
const REQUEST = {
  id: 'r1',
  employee: { id: 'e2', fullName: 'Wendy Worker', employeeNumber: 'EMP-2' },
  leaveType: { id: 't1', name: 'Casual Leave', code: 'CL', isPaid: true },
  startDate: '2026-12-10',
  endDate: '2026-12-10',
  days: 1,
  reason: 'Family function',
  status: 'pending',
  approvalLevel: 1,
  approvalLevels: 1,
  approver: 'manager',
  info: null,
  canDecide: true,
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

describe('leave approvers and questions', () => {
  it('HR asks the employee for more information', async () => {
    const calls = renderAt('/leave', HR_ME, {
      'GET /leave/requests': () => json(200, { data: [REQUEST] }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
      'POST /leave/requests/r1/request-info': () => json(200, REQUEST),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ask a question' }));
    await user.type(screen.getByLabelText('Question for the employee'), 'Whole day?');
    await user.click(screen.getByRole('button', { name: 'Send question' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /leave/requests/r1/request-info')?.body).toEqual({
        question: 'Whole day?',
      }),
    );
  });

  it('one reply form at a time, each with Cancel (owner decision D6, 2026-12-15)', async () => {
    renderAt('/leave', HR_ME, {
      'GET /leave/requests': () => json(200, { data: [REQUEST] }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(screen.getByLabelText('Reason for rejecting')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ask a question' }));
    expect(screen.queryByLabelText('Reason for rejecting')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Question for the employee')).toBeNull();
  });

  it('approval is disabled while waiting for the answer', async () => {
    renderAt('/leave', HR_ME, {
      'GET /leave/requests': () =>
        json(200, {
          data: [{ ...REQUEST, info: { question: 'Whole day?', waitingForEmployee: true } }],
        }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
    });
    const badge = await screen.findByText('waiting for the employee');
    // Read as one sentence: "Whole day? waiting…", not "Whole day?waiting…".
    expect(badge.parentElement.textContent).toContain('Whole day? waiting for the employee');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('the employee answers the question', async () => {
    const calls = renderAt('/my-leave', EMP_ME, {
      'GET /me/leave/requests': () =>
        json(200, {
          data: [
            {
              ...REQUEST,
              info: { question: 'Whole day?', answer: null, waitingForEmployee: true },
            },
          ],
        }),
      'GET /me/leave/balances': () =>
        json(200, { year: 2026, range: { start: '2026-01-01', end: '2026-12-31' }, balances: [] }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
      'POST /me/leave/requests/r1/answer': () => json(200, REQUEST),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Your answer'), 'Yes, all day');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /me/leave/requests/r1/answer')?.body).toEqual({
        answer: 'Yes, all day',
      }),
    );
  });

  it('a long list says what is waiting and shows 10 requests first (review 2026-12-15)', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...REQUEST,
      id: `r${i}`,
      info: i === 0 ? { question: 'Whole day?', waitingForEmployee: true } : null,
    }));
    renderAt('/leave', HR_ME, {
      'GET /leave/requests': () => json(200, { data: many }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
    });
    expect(
      await screen.findByText('12 requests · 11 ready to decide · 1 waiting for the employee'),
    ).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Reject' })).toHaveLength(10);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show more (2 not shown)' }));
    expect(screen.getAllByRole('button', { name: 'Reject' })).toHaveLength(12);
  });

  it('shows one section at a time, in tabs kept in the address', async () => {
    renderAt('/leave', HR_ME, {
      'GET /leave/requests': () => json(200, { data: [] }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
    });
    const tabs = await screen.findByRole('tablist', { name: 'Leave sections' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Requests', 'Calendar', 'Balances', 'Settings']);
    expect(screen.getByRole('heading', { name: 'Leave requests' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Leave types' })).toBeNull();
    await userEvent.setup().click(within(tabs).getByRole('tab', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Leave types' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Leave requests' })).toBeNull();
  });

  it('HR chooses who approves a leave type', async () => {
    const calls = renderAt('/leave?tab=settings', HR_ME, {
      'GET /leave/requests': () => json(200, { data: [] }),
      'GET /leave/types': () => json(200, { data: [TYPE] }),
      'PATCH /leave/types/t1': () => json(200, { ...TYPE, approver: 'owner' }),
    });
    const user = userEvent.setup();
    const row = (await screen.findByText('Casual Leave (CL)')).closest('li');
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    await user.selectOptions(screen.getByLabelText('Who approves'), 'owner');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /leave/types/t1')?.body).toMatchObject({
        approver: 'owner',
      }),
    );
    expect(await screen.findByText(`${TYPE.name}: changes saved.`)).toBeVisible();
  });
});
