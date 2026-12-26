import { describe, expect, it, vi } from 'vitest';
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

const EMPLOYEE_ME = {
  user: { id: 'u9', email: null, fullName: 'Wendy Worker', mustChangePassword: false },
  organization: { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' },
  roles: [{ role: 'employee', label: 'Employee', branchId: null }],
  permissions: ['holidays.read'],
  branchIds: null,
  employee: {
    id: 'e2',
    employeeNumber: 'EMP-0002',
    fullName: 'Wendy Worker',
    branchId: 'b1',
    status: 'active',
    isManager: false,
  },
};
const OWNER_ME = {
  ...EMPLOYEE_ME,
  user: {
    id: 'u1',
    email: 'owner@example.test',
    fullName: 'Olga Owner',
    mustChangePassword: false,
  },
  roles: [{ role: 'organization_owner', label: 'Organization owner', branchId: null }],
  permissions: [
    'organization.manage',
    'owner.dashboard',
    'claims.read',
    'claims.manage',
    'tasks.read',
    'tasks.manage',
    'audit.read',
    'employees.read',
  ],
  employee: null,
};

const HR_ME = {
  ...OWNER_ME,
  user: { id: 'u5', email: 'hr@example.test', fullName: 'Hari HR', mustChangePassword: false },
  roles: [{ role: 'hr_manager', label: 'HR manager', branchId: null }],
  permissions: ['claims.read', 'claims.manage', 'employees.read'],
};
const LOAN_SETTINGS = {
  loans: { enabled: true, hrLimit: '4500000' },
  advances: { enabled: true, hrLimit: '500000' },
  canChange: false,
};

const TASK = {
  id: 'tk1',
  title: 'Restock ward B',
  description: 'Gloves and masks',
  priority: 'high',
  status: 'pending',
  startDate: null,
  deadline: '2020-01-02',
  isOverdue: true,
  completedAt: null,
  completionNotes: null,
  assignedTo: { id: 'e2', fullName: 'Wendy Worker', employeeNumber: 'EMP-0002' },
  assignedBy: { id: 'u3', fullName: 'Tara Lead' },
  department: null,
  branchId: 'b1',
  createdAt: '2026-11-01T05:00:00Z',
  updatedAt: '2026-11-01T05:00:00Z',
};

/** Renders the app at `path` with `routes` as mocked API responses ("METHOD /path" -> fn). */
function renderAt(path, me, routes) {
  const requests = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, me);
    requests.push({ key, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
    const handler = routes[key];
    return handler ? handler(init) : json(404, { error: { code: 'NOT_MOCKED', message: key } });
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
  return requests;
}

const SUMMARY = { pending: 1, inProgress: 0, onHold: 0, completed: 0, cancelled: 0, overdue: 1 };

describe('employee self-service pages', () => {
  it('shows the new menu items and blocks HR-only pages for employees', async () => {
    renderAt('/claims', EMPLOYEE_ME, {});
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('My tasks');
    expect(nav).toHaveTextContent('Loans & advances');
    expect(nav).toHaveTextContent('My messages');
    // Owner decision 2026-12-14: the profile is in the Profile menu, not the side menu.
    expect(nav).not.toHaveTextContent('My profile & shifts');
    expect(nav).not.toHaveTextContent('Owner dashboard');
    expect(nav).not.toHaveTextContent('Change requests');
  });

  it('the Profile button says what it is and leads to the employee profile', async () => {
    renderAt('/my-tasks', EMPLOYEE_ME, {});
    const button = await screen.findByRole('button', { name: /^Profile .*account menu$/ });
    expect(button).toHaveTextContent('Profile');
    await userEvent.setup().click(button);
    expect(screen.getByRole('link', { name: 'My profile & shifts' })).toHaveAttribute(
      'href',
      '/my-requests',
    );
    expect(screen.queryByRole('link', { name: 'My profile' })).toBeNull();
  });

  it('lists my tasks, highlights overdue ones and marks one completed with notes', async () => {
    const requests = renderAt('/my-tasks', EMPLOYEE_ME, {
      'GET /me/tasks': () => json(200, { summary: { total: 1, ...SUMMARY }, data: [TASK] }),
      'PATCH /me/tasks/tk1/status': () => json(200, { ...TASK, status: 'completed' }),
    });
    expect(await screen.findByText('Restock ward B')).toBeInTheDocument();
    expect(screen.getByText(/overdue by/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Mark completed' }));
    await user.type(screen.getByLabelText('Completion notes (optional)'), 'Done by noon');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(requests.find((r) => r.key === 'PATCH /me/tasks/tk1/status')?.body).toEqual({
        status: 'completed',
        completionNotes: 'Done by noon',
      }),
    );
  });

  it('sends a salary advance request in paise with an idempotency key', async () => {
    const requests = renderAt('/my-claims', EMPLOYEE_ME, {
      'GET /me/claims': () => json(200, { data: [] }),
      'GET /me/claims/options': () => json(200, { loansEnabled: true, advancesEnabled: true }),
      'POST /me/claims': () => json(201, { id: 'c1' }),
    });
    const user = userEvent.setup();
    // Review M4: the page title is the menu label.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Loans & advances' }),
    ).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'New request' }));
    await user.type(screen.getByLabelText('Amount (₹)'), '25000.50');
    await user.type(screen.getByLabelText('Duration (months)'), '5');
    await user.type(screen.getByLabelText('Purpose'), 'School fees');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requests.some((r) => r.key === 'POST /me/claims')).toBe(true));
    const body = requests.find((r) => r.key === 'POST /me/claims').body;
    expect(body).toMatchObject({
      claimType: 'salary_advance',
      requestedAmount: '2500050',
      durationMonths: 5,
      purpose: 'School fees',
    });
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('loans and advances switched off by the owner', () => {
  it('are not offered in the request form', async () => {
    renderAt('/my-claims', EMPLOYEE_ME, {
      'GET /me/claims': () => json(200, { data: [] }),
      'GET /me/claims/options': () => json(200, { loansEnabled: false, advancesEnabled: true }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const type = screen.getByLabelText('Type');
    await waitFor(() =>
      expect(within(type).queryByRole('option', { name: 'Employee loan' })).toBeNull(),
    );
    expect(within(type).getByRole('option', { name: 'Salary advance' })).toBeInTheDocument();
    expect(
      screen.getByText('Your organization does not offer employee loans at the moment.'),
    ).toBeInTheDocument();
  });
  it('hides file picker and shows upload-unavailable hint when uploads are off', async () => {
    renderAt('/my-claims', EMPLOYEE_ME, {
      'GET /me/claims': () => json(200, { data: [] }),
      'GET /me/claims/options': () =>
        json(200, { loansEnabled: true, advancesEnabled: true, uploadsAvailable: false }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New request' }));
    await waitFor(() =>
      expect(
        screen.getByText(
          'A shared link to a bill or letter. File upload is not available on this server yet.',
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByLabelText('Bills or letters (optional)')).toBeNull();
  });
});

describe('owner pages', () => {
  it('shows the owner dashboard with amounts formatted from paise', async () => {
    renderAt('/owner', OWNER_ME, {
      'GET /analytics/owner': () =>
        json(200, {
          month: '2026-11',
          employeeStats: {
            total: 12,
            active: 11,
            inactive: 1,
            newRegistrationsMonth: 2,
            exitsMonth: 0,
            departmentDistribution: { Nursing: 7, Front: 5 },
          },
          attendanceAnalytics: { presentDays: 200, absentDays: 4, lateDays: 9, overtimeHours: 6.5 },
          taskAnalytics: { total: 10, completed: 6, pending: 4, overdue: 2 },
          leaveAnalytics: { total: 8, approved: 5, rejected: 1, pending: 2 },
          financialAnalytics: {
            totalClaims: 3,
            pendingClaims: 1,
            approvedLoansCount: 1,
            totalApprovedLoanAmount: '5000000',
            totalOutstandingLoanAmount: '3000000',
          },
          payrollAnalytics: {
            runsCount: 1,
            approvedRunsCount: 1,
            totalGrossPaise: '123456700',
            totalNetPaise: '110000000',
            totalDeductionsPaise: '13456700',
            byDepartment: [
              { department: 'Nursing', employees: 7, grossPaise: '70000000', netPaise: '63000050' },
            ],
          },
          trends: [
            {
              month: '2026-10',
              headcount: 11,
              joined: 1,
              exited: 0,
              presentDays: 210,
              lateDays: 7,
              leaveDays: 4.5,
              tasksCompleted: 9,
              netPayPaise: '104500000',
            },
          ],
        }),
    });
    // Each month section is a short summary that opens in place (owner request 2026-12-14).
    expect(
      await screen.findByText('12 employees · 2 joined, 0 left this month'),
    ).toBeInTheDocument();
    expect(screen.getByText('6 of 10 done · 2 overdue')).toBeInTheDocument();
    expect(screen.getByText('Last six months')).toBeInTheDocument();
    expect(screen.queryByText('₹6,30,000.50')).not.toBeInTheDocument();
    expect(screen.queryByText('₹10,45,000')).not.toBeInTheDocument();
    const user = userEvent.setup();
    const showPayroll = screen.getByRole('button', { name: 'Show details of Payroll this month' });
    expect(showPayroll).toHaveAttribute('aria-expanded', 'false');
    await user.click(showPayroll);
    expect(showPayroll).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('₹6,30,000.50')).toBeInTheDocument(); // Nursing net pay
    expect(screen.getByText('₹12,34,567')).toBeInTheDocument();
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show details of Last six months' }));
    expect(screen.getByText('₹10,45,000')).toBeInTheDocument(); // October net pay
    await user.click(
      screen.getByRole('button', { name: 'Show details of Financial requests (all time)' }),
    );
    expect(screen.getByText('₹30,000')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'open the audit log' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Owner dashboard');
    expect(nav).toHaveTextContent('Money'); // folded group: loans, payouts, payroll
  });

  it('lets HR approve a pending loan with an adjusted amount', async () => {
    const claim = {
      id: 'c1',
      claimType: 'loan',
      claimTypeLabel: null,
      requestedAmount: '5000000',
      purpose: 'House repair',
      requestedDate: null,
      durationMonths: 10,
      repaymentNotes: null,
      supportingDocumentUrl: null,
      additionalComments: null,
      status: 'pending',
      approvedAmount: null,
      repaidAmount: '0',
      outstandingAmount: '0',
      repaymentComplete: false,
      employee: {
        id: 'e2',
        fullName: 'Wendy Worker',
        employeeNumber: 'EMP-0002',
        department: 'Nursing',
        branchId: 'b1',
      },
      decidedBy: null,
      decidedAt: null,
      decisionComment: null,
      createdAt: '2026-11-01T05:00:00Z',
      updatedAt: '2026-11-01T05:00:00Z',
    };
    const routes = {
      'GET /hr/claims': () => json(200, { total: 1, data: [claim] }),
      'GET /hr/claims/loan-settings': () => json(200, LOAN_SETTINGS),
      'GET /hr/claims/analytics': () =>
        json(200, {
          totals: {
            totalCount: 1,
            pendingCount: 1,
            approvedCount: 0,
            rejectedCount: 0,
            totalRequestedAmount: '5000000',
            totalApprovedAmount: '0',
            totalRepaidAmount: '0',
            totalOutstandingAmount: '0',
          },
          byType: {},
          byHr: [],
          byDepartment: [],
        }),
      'POST /hr/claims/c1/decide': () => json(200, { ...claim, status: 'approved' }),
    };
    const requests = renderAt('/claims', HR_ME, routes);
    const user = userEvent.setup();
    // Review M4: the page title is the menu label.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Loans, advances & claims' }),
    ).toBeVisible();
    await user.click(await screen.findByRole('button', { name: /Wendy Worker/ }));
    const amount = screen.getByLabelText('Approved amount (₹)');
    expect(amount).toHaveValue('50000.00');
    const row = screen.getByRole('button', { name: /Wendy Worker/ }).closest('li');
    // ₹50,000 is above the ₹45,000 HR may approve.
    expect(await within(row).findByText(/More than the ₹45,000 HR may approve/)).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Approve' })).toBeDisabled();
    await user.clear(amount);
    await user.type(amount, '40000');
    expect(within(row).getByText('₹4,000 a month from salary')).toBeTruthy();
    await user.click(within(row).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(requests.find((r) => r.key === 'POST /hr/claims/c1/decide')?.body).toEqual({
        status: 'approved',
        approvedAmount: '4000000',
        approvedMonths: 10,
      }),
    );
  });

  it('shows "Needed by" only when the employee chose a date', async () => {
    const base = {
      claimType: 'loan',
      requestedAmount: '100000',
      purpose: 'Bike',
      durationMonths: 2,
      status: 'pending',
      repaidAmount: '0',
      outstandingAmount: '0',
      createdAt: '2026-11-01T05:00:00Z', // 1 Nov in India
    };
    renderAt('/claims', OWNER_ME, {
      'GET /hr/claims': () =>
        json(200, {
          total: 2,
          data: [
            // left empty: the API stores the day it was sent
            {
              ...base,
              id: 'c3',
              requestedDate: '2026-11-01',
              employee: { id: 'e2', fullName: 'Asha Empty', employeeNumber: 'EMP-0002' },
            },
            {
              ...base,
              id: 'c4',
              requestedDate: '2026-11-20',
              employee: { id: 'e3', fullName: 'Binu Chose', employeeNumber: 'EMP-0003' },
            },
          ],
        }),
      'GET /hr/claims/loan-settings': () => json(200, { ...LOAN_SETTINGS, canChange: true }),
      'GET /hr/claims/analytics': () => json(200, { byType: {}, byHr: [], byDepartment: [] }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Asha Empty/ }));
    await user.click(screen.getByRole('button', { name: /Binu Chose/ }));
    const empty = screen.getByRole('button', { name: /Asha Empty/ }).closest('li');
    const chose = screen.getByRole('button', { name: /Binu Chose/ }).closest('li');
    expect(within(empty).queryByText('Needed by:')).toBeNull();
    expect(within(chose).getByText('Needed by:')).toBeTruthy();
  });

  it('owners can approve loans (any amount, above the HR limit too)', async () => {
    const claim = {
      id: 'c2',
      claimType: 'loan',
      requestedAmount: '100000',
      purpose: 'Bike',
      durationMonths: 2,
      status: 'pending',
      repaidAmount: '0',
      outstandingAmount: '0',
      employee: { id: 'e2', fullName: 'Wendy Worker', employeeNumber: 'EMP-0002' },
      createdAt: '2026-11-01T05:00:00Z',
    };
    renderAt('/claims', OWNER_ME, {
      'GET /hr/claims': () => json(200, { total: 1, data: [claim] }),
      'GET /hr/claims/loan-settings': () => json(200, { ...LOAN_SETTINGS, canChange: true }),
      'GET /hr/claims/analytics': () => json(200, { byType: {}, byHr: [], byDepartment: [] }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Wendy Worker/ }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByText(/as the owner you can approve any amount/)).toBeTruthy();
    // The owner can change the loan settings, in their own tab (owner request 2026-12-14).
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    const tabs = screen.getByRole('tablist', { name: 'Financial request sections' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Requests', 'Reports', 'Loan settings']);
    await user.click(within(tabs).getByRole('tab', { name: 'Loan settings' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('shows only https document links as clickable (S-1)', async () => {
    const base = {
      claimType: 'insurance',
      claimTypeLabel: null,
      requestedAmount: '100000',
      requestedDate: null,
      durationMonths: null,
      repaymentNotes: null,
      additionalComments: null,
      status: 'pending',
      approvedAmount: null,
      repaidAmount: '0',
      outstandingAmount: '0',
      repaymentComplete: false,
      decidedBy: null,
      decidedAt: null,
      decisionComment: null,
      createdAt: '2026-11-01T05:00:00Z',
      updatedAt: '2026-11-01T05:00:00Z',
    };
    const person = (n) => ({
      id: `e${n}`,
      fullName: `Person ${n}`,
      employeeNumber: `EMP-000${n}`,
      department: null,
      branchId: 'b1',
    });
    const claims = [
      {
        ...base,
        id: 'c1',
        purpose: 'Unsafe link',
        employee: person(1),
        supportingDocumentUrl: 'javascript:alert(1)',
      },
      {
        ...base,
        id: 'c2',
        purpose: 'Safe link',
        employee: person(2),
        supportingDocumentUrl: 'https://files.example.test/bill.pdf',
      },
    ];
    renderAt('/claims', OWNER_ME, {
      'GET /hr/claims': () => json(200, { total: 2, data: claims }),
      'GET /hr/claims/analytics': () =>
        json(200, {
          totals: {
            totalCount: 2,
            pendingCount: 2,
            approvedCount: 0,
            rejectedCount: 0,
            totalRequestedAmount: '200000',
            totalApprovedAmount: '0',
            totalRepaidAmount: '0',
            totalOutstandingAmount: '0',
          },
          byType: {},
          byHr: [],
          byDepartment: [],
        }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Unsafe link/ }));
    await user.click(screen.getByRole('button', { name: /Safe link/ }));
    const links = screen.getAllByRole('link', { name: 'open link' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://files.example.test/bill.pdf');
    expect(screen.getByText(/javascript:alert\(1\) \(not a safe link\)/)).toBeInTheDocument();
  });
});
