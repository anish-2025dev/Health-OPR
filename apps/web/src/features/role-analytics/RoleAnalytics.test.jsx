import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';
import { keyLabel, trimHours } from './format';

// Role analytics dashboards. Every figure is a fixture; no real data.
const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});

const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const BOTH = [
  { product: 'SUNTEK_OPS', visible: true, writable: true },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const HR_ONLY = [
  { product: 'SUNTEK_OPS', visible: false, writable: false, reason: 'no_subscription' },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const EMPLOYEE = {
  id: 'e1',
  employeeNumber: 'EMP-0001',
  fullName: 'Test Staff',
  branchId: 'b1',
  status: 'active',
  isManager: false,
};
const me = (role, permissions, { products = BOTH, employee = null } = {}) => ({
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
  employee,
  products,
  entitlementMode: 'enforce',
});

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const DAYS = Array.from({ length: 14 }, (_, i) => `2026-11-${String(24 + i).padStart(2, '0')}`).map(
  (d) => (d > '2026-11-30' ? `2026-12-0${Number(d.slice(8)) - 30}` : d),
);
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const keysOf = (range) => (range === 'today' ? HOURS : range === '6m' ? MONTHS : DAYS);
const head = (range) => ({
  generatedAt: '2026-12-07T06:00:00Z',
  range: { range, bucket: 'day', from: '2026-11-24', to: '2026-12-07', keys: keysOf(range) },
  branch: null,
});
const series = (range, make) => keysOf(range).map((key, i) => ({ key, ...make(i) }));

const queueOf = (range, seen = 3) => ({
  totals: {
    bookings: 60,
    seen: 42,
    noShows: 4,
    walkIns: 20,
    appointments: 40,
    noShowRate: 8.7,
    averageWaitMinutes: 14,
    averageConsultationMinutes: 9,
  },
  series: series(range, (i) => ({
    bookings: 4,
    seen: i % 2 ? seen : 0,
    noShows: i % 5 === 0 ? 1 : 0,
    walkIns: 1,
    appointments: 3,
    noShowRate: 10,
    averageWaitMinutes: 12,
    averageConsultationMinutes: 8,
  })),
});
const CLINIC = (range) => ({
  ...head(range),
  sections: ['queue', 'ipd', 'billing', 'lab'],
  queue: {
    ...queueOf(range),
    doctors: [
      { doctor: 'Dr. One', seen: 30, noShows: 2, consultHours: 6.5 },
      { doctor: 'Dr. Two', seen: 12, noShows: 2, consultHours: 2 },
    ],
  },
  ipd: {
    bedsInService: 20,
    occupiedNow: 9,
    occupancyPercent: 45,
    inpatients: 9,
    series: series(range, () => ({
      occupied: 9,
      occupancyPercent: 45,
      admissions: 1,
      discharges: 1,
    })),
  },
  billing: {
    collectedPaise: '12345650',
    payments: 31,
    series: series(range, () => ({ collectedPaise: '100000', payments: 2 })),
  },
  lab: {
    released: 17,
    medianTurnaroundHours: 3.5,
    series: series(range, () => ({ released: 1, medianTurnaroundHours: 3 })),
  },
});
const EMPTY_CLINIC = (range) => ({
  ...head(range),
  sections: ['queue'],
  queue: {
    totals: {
      bookings: 0,
      seen: 0,
      noShows: 0,
      walkIns: 0,
      appointments: 0,
      noShowRate: null,
      averageWaitMinutes: null,
      averageConsultationMinutes: null,
    },
    series: series(range, () => ({
      bookings: 0,
      seen: 0,
      noShows: 0,
      walkIns: 0,
      appointments: 0,
      noShowRate: null,
      averageWaitMinutes: null,
      averageConsultationMinutes: null,
    })),
    doctors: [],
  },
});
const DOCTOR = (range) => ({
  ...head(range),
  doctor: { id: 'd1', name: 'Dr. Test' },
  queue: queueOf(range),
  notes: { signed: 7, drafts: 2, series: series(range, () => ({ signed: 1 })) },
  today: { total: 9, completed: 4, waiting: 3, inConsultation: 1, noShows: 1 },
  labOrders: {
    ordered: 1,
    sample_collected: 1,
    in_progress: 2,
    resulted: 1,
    released: 5,
    cancelled: 0,
  },
});
const RECEPTION = (range) => ({
  ...head(range),
  today: {
    total: 22,
    completed: 3,
    waiting: 15,
    inConsultation: 3,
    noShows: 1,
    arrivalsByHour: HOURS.map((key, i) => ({ key, arrivals: i >= 9 && i <= 12 ? 4 : 0 })),
  },
  queue: queueOf(range),
  collectionsToday: {
    totalPaise: '500000',
    byMethod: [
      { method: 'cash', payments: 3, amountPaise: '200000' },
      { method: 'card', payments: 1, amountPaise: '100000' },
      { method: 'upi', payments: 2, amountPaise: '200000' },
      { method: 'other', payments: 0, amountPaise: '0' },
    ],
  },
});
const NURSING = (range) => ({
  ...head(range),
  inpatients: 10,
  readings: 30,
  readingsOutOfRange: 5,
  byShift: { morning: 16, evening: 0, night: 14 },
  series: series(range, () => ({ readings: 2, outOfRange: 1, admissions: 1, discharges: 0 })),
});
const PHARMACY = (range) => ({
  ...head(range),
  dispenses: 15,
  units: 195,
  valuePaise: '118750',
  series: series(range, () => ({ dispenses: 1, units: 10, valuePaise: '5000' })),
  topMedicines: [
    { name: 'Test Tablet', strength: '500 mg', units: 30, dispenses: 3 },
    { name: 'Test Syrup', strength: '100 ml', units: 5, dispenses: 5 },
  ],
  stockValue: {
    totalPaise: '3816885',
    batchesWithoutCost: 1,
    byForm: [{ form: 'tablet', units: 334, valuePaise: '3816885' }],
  },
  lowStock: [{ id: 'i1', name: 'Test Gel', strength: '1 %', usable: 0, reorderLevel: 10 }],
  expiryWindowDays: 60,
  expiring: [
    {
      itemId: 'i2',
      name: 'Test Drops',
      strength: '10 ml',
      batchNo: 'B-1',
      expiryDate: '2026-11-25',
      quantity: 9,
      expired: true,
    },
  ],
});
const LAB = (range) => ({
  ...head(range),
  byStatus: {
    ordered: 4,
    sample_collected: 1,
    in_progress: 3,
    resulted: 3,
    released: 9,
    cancelled: 1,
  },
  open: 11,
  urgentOpen: 3,
  releasedToday: 9,
  released: 9,
  medianTurnaroundHours: 2.3,
  series: series(range, () => ({ ordered: 2, urgent: 0, released: 1, medianTurnaroundHours: 2 })),
  byTest: [{ test: 'Test panel', kind: 'lab', orders: 4, open: 1 }],
  urgentWaiting: [{ id: 'l1', test: 'Test scan', status: 'in_progress', waitingMinutes: 273 }],
});
const HR = {
  ...head('6m'),
  today: { date: '2026-12-07', headcount: 16, checkedIn: 10, late: 2, onLeave: 1 },
  headcount: {
    byStatus: { active: 15, on_notice: 1 },
    working: 16,
    byDepartment: [{ department: 'Nursing', employees: 6 }],
  },
  months: MONTHS.map((month, i) => ({
    month,
    worked: 400,
    absent: i,
    incomplete: 0,
    onLeave: 2,
    late: 10 + i,
    attendanceRate: 99 - i,
  })),
  leaveByType: [{ type: 'Casual Leave', days: 10, requests: 6 }],
  pending: {
    leaveRequests: 2,
    corrections: 1,
    loans: 1,
    advances: 0,
    claims: 0,
    awaitingPayout: 0,
  },
  payroll: MONTHS.map((month, i) => ({
    month,
    netPaise: i < 5 ? '250000000' : '0',
    grossPaise: i < 5 ? '300000000' : '0',
    awaitingApprovalNetPaise: i < 5 ? '0' : '260000000',
    employees: 16,
  })),
};
const SELF = {
  generatedAt: '2026-12-07T06:00:00Z',
  today: '2026-12-07',
  thisMonth: {
    month: '2026-12',
    worked: 5,
    absent: 0,
    incomplete: 0,
    onLeave: 0,
    late: 1,
    attendanceRate: 100,
    expected: 6,
  },
  months: MONTHS.map((month) => ({
    month,
    worked: 24,
    absent: 0,
    incomplete: 0,
    onLeave: 1,
    late: 2,
    attendanceRate: 100,
  })),
  leave: { year: 2026, balances: [{ type: 'Casual Leave', available: 11, used: 1, pending: 0 }] },
  payslips: MONTHS.slice(0, 5).map((month) => ({ month, netPaise: '3220938' })),
};

const VIEW_DATA = {
  clinic: CLINIC,
  doctor: DOCTOR,
  reception: RECEPTION,
  nursing: NURSING,
  pharmacy: PHARMACY,
  lab: LAB,
};

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /analytics/role/hr': () => json(200, HR),
    'GET /me/analytics': () => json(200, SELF),
    ...extra,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const u = String(url).replace(/^.*\/api\/v1/, '');
    const key = `${init.method ?? 'GET'} ${u.split('?')[0]}`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, who);
    calls.push({ key, url: u, body: init.body });
    if (routes[key]) return routes[key](u);
    const role = key.match(/^GET \/analytics\/role\/(\w+)$/)?.[1];
    if (role && VIEW_DATA[role]) {
      const range = new URLSearchParams(u.split('?')[1] ?? '').get('range') ?? '14d';
      return json(200, VIEW_DATA[role](range));
    }
    return json(200, { data: [] });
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

// Reduced motion: every count-up shows its final value at once, so values can be asserted.
beforeEach(() => {
  document.documentElement.dataset.motion = 'reduced';
});
afterEach(() => {
  delete document.documentElement.dataset.motion;
  vi.restoreAllMocks();
});

const MANAGER = me('clinic_manager', [
  'appointments.read',
  'intelligence.read',
  'ipd.read',
  'billing.read',
  'lab.read',
]);
const DOCTOR_ME = me('doctor', [
  'appointments.read',
  'clinical.read',
  'clinical.write',
  'lab.read',
]);
const RECEPTION_ME = me('receptionist', [
  'appointments.read',
  'appointments.manage',
  'queue.manage',
  'billing.read',
]);
const NURSE_ME = me('nurse', ['ipd.read', 'nursing.read', 'nursing.record'], {
  employee: EMPLOYEE,
});
const PHARMACIST = me('pharmacist', ['pharmacy.read', 'pharmacy.dispense']);
const LAB_ME = me('lab_technician', ['lab.read', 'lab.process']);
const HR_ME = me('hr_manager', [
  'employees.read',
  'attendance.read',
  'payroll.read',
  'claims.read',
]);
const EMPLOYEE_ME = me('employee', ['holidays.read'], { employee: EMPLOYEE });

describe('format helpers', () => {
  it('labels bucket keys and trims the hours of today to the working day', () => {
    expect(keyLabel('09')).toBe('9:00');
    expect(keyLabel('2026-12-07')).toBe('7 Dec');
    expect(keyLabel('2026-12')).toBe('Dec 26');
    const today = HOURS.map((key) => ({ key, n: key === '06' || key === '22' ? 1 : 0 }));
    const trimmed = trimHours(today, (s) => s.n > 0);
    expect(trimmed[0].key).toBe('06');
    expect(trimmed.at(-1).key).toBe('22');
    expect(
      trimHours(
        today.map((s) => ({ ...s, n: 0 })),
        (s) => s.n > 0,
      ).map((s) => s.key)[0],
    ).toBe('08');
    const days = DAYS.map((key) => ({ key }));
    expect(trimHours(days, () => false)).toBe(days);
  });
});

describe('my analytics: one dashboard per role', () => {
  it('clinic manager: final values at once under reduced motion, charts with text tables', async () => {
    const calls = renderAt('/insights', MANAGER);
    expect(await screen.findByRole('heading', { name: 'My analytics' })).toBeVisible();
    expect(await screen.findByText('42')).toBeInTheDocument(); // patients seen, not counting
    expect(screen.getByText('₹1,23,456.50')).toBeInTheDocument();
    for (const title of [
      'Patients seen',
      'No-show rate',
      'Average wait',
      'Doctor utilisation',
      'Bed occupancy',
      'Collections',
      'Lab turnaround',
    ])
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    // Every chart is an image with a label, and its numbers are in a hidden table.
    expect(
      screen.getByRole('img', { name: /Patients seen, 14 days: 42 in all/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Patients seen' })).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/analytics/role/clinic?range=14d')).toBe(true);
  });

  it('changing the range fetches that range and says so', async () => {
    const calls = renderAt('/insights', MANAGER);
    await screen.findByText('42');
    const group = screen.getByRole('group', { name: 'Date range' });
    await userEvent.click(within(group).getByRole('button', { name: '6 months' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/analytics/role/clinic?range=6m')).toBe(true),
    );
    expect(within(group).getByRole('button', { name: '6 months' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByRole('img', { name: /Patients seen, 6 months/ })).toBeInTheDocument();
  });

  it('shows empty states instead of flat charts', async () => {
    renderAt('/insights', MANAGER, {
      'GET /analytics/role/clinic': (u) =>
        json(200, EMPTY_CLINIC(new URLSearchParams(u.split('?')[1]).get('range'))),
    });
    expect(await screen.findByRole('heading', { name: 'Patients seen' })).toBeInTheDocument();
    expect(screen.getAllByText('Nothing recorded in this period yet.').length).toBeGreaterThan(1);
    expect(screen.queryByRole('heading', { name: 'Bed occupancy' })).not.toBeInTheDocument();
  });

  it('doctor: own numbers, queue ring and lab orders; no profile shows a message', async () => {
    renderAt('/insights', DOCTOR_ME);
    expect(await screen.findByRole('heading', { name: "Today's queue" })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /4 of 9/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Signed notes and drafts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My lab orders' })).toBeInTheDocument();
  });

  it('doctor without a linked profile', async () => {
    renderAt('/insights', DOCTOR_ME, {
      'GET /analytics/role/doctor': () => json(200, { ...head('14d'), doctor: null }),
    });
    expect(await screen.findByText(/not linked to a doctor profile/)).toBeInTheDocument();
  });

  it('front desk: arrivals by hour and payments by method in words', async () => {
    renderAt('/insights', RECEPTION_ME);
    expect(
      await screen.findByRole('heading', { name: "Today's arrivals by hour" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Collected today by method' })).toBeInTheDocument();
    expect(screen.getAllByText('UPI').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Booked and walk-ins' })).toBeInTheDocument();
  });

  it('nurse: ward counts only, and their own figures as a second tab', async () => {
    renderAt('/insights', NURSE_ME);
    expect(await screen.findByRole('heading', { name: 'Readings per shift' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Out-of-range readings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admissions and discharges' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Dashboards' });
    await userEvent.click(within(tabs).getByRole('button', { name: 'Me' }));
    expect(await screen.findByRole('heading', { name: 'My attendance this month' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Date range' })).not.toBeInTheDocument();
  });

  it('pharmacist: dispensing, stock value, low stock and expiry', async () => {
    renderAt('/insights', PHARMACIST);
    expect(await screen.findByRole('heading', { name: 'Top 10 medicines' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stock value by form' })).toBeInTheDocument();
    expect(screen.getAllByText(/Test Gel/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Test Drops/).length).toBeGreaterThan(0);
  });

  it('lab: orders by status, turnaround, workload and urgent tests', async () => {
    renderAt('/insights', LAB_ME);
    expect(await screen.findByRole('heading', { name: 'Orders by status' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Workload per test' })).toBeInTheDocument();
    expect(screen.getAllByText(/Test scan/).length).toBeGreaterThan(0);
  });

  it('HR: six months of attendance, leave and payroll', async () => {
    renderAt('/insights', HR_ME);
    expect(await screen.findByRole('heading', { name: 'Attendance rate' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Late arrivals' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Leave by type' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payroll' })).toBeInTheDocument();
    expect(screen.getByText('10 / 16')).toBeInTheDocument();
  });

  it('employee: own attendance, late days, leave balance and payslips; linked from My attendance', async () => {
    renderAt('/insights', EMPLOYEE_ME);
    expect(await screen.findByRole('heading', { name: 'My attendance this month' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Leave balance' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My payslips' })).toBeInTheDocument();
    // A plain employee's short menu stays unfolded: no menu item, a link from My attendance.
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('My analytics')).not.toBeInTheDocument();
  });

  it('employee with no payslips yet sees an empty state', async () => {
    renderAt('/insights', EMPLOYEE_ME, {
      'GET /me/analytics': () => json(200, { ...SELF, payslips: [] }),
    });
    expect(await screen.findByText('No payslip has been released yet.')).toBeInTheDocument();
  });

  it('is in the menu for role dashboards and says when there is nothing to show', async () => {
    renderAt('/insights', me('auditor', ['audit.read']));
    expect(await screen.findByText('There are no figures for your role yet.')).toBeInTheDocument();
  });
});

describe('owner board', () => {
  const OWNER = (products = BOTH) =>
    me(
      'organization_owner',
      [
        'owner.dashboard',
        'organization.manage',
        'employees.read',
        'attendance.read',
        'attendance.manage',
        'leave.manage',
        'payroll.read',
        'appointments.read',
        'billing.read',
        'intelligence.read',
      ],
      { products },
    );
  const LEAVE = {
    data: [
      {
        id: 'lr1',
        employee: { fullName: 'Asha Example' },
        leaveType: { name: 'Casual Leave' },
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        days: 2,
        reason: 'Family function',
        canDecide: true,
        approvalLevel: 1,
        approvalLevels: 1,
      },
    ],
  };

  it('shows KPI tiles, the patients chart, staff ring, payroll and collections', async () => {
    renderAt('/owner', OWNER(), { 'GET /leave/requests': () => json(200, LEAVE) });
    expect(await screen.findByRole('heading', { name: 'Owner dashboard' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Staff in today' })).toBeInTheDocument();
    const tiles = screen.getByRole('region', { name: 'Owner key numbers' });
    expect(await within(tiles).findByText('42')).toBeInTheDocument();
    expect(within(tiles).getByText('10 / 16')).toBeInTheDocument();
    expect(within(tiles).getByText('₹25,00,000')).toBeInTheDocument(); // last approved net pay
    expect(
      screen.getByRole('img', { name: '10 of 16 staff checked in today' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payroll' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Collections' })).toBeInTheDocument();
    // The existing month sections stay below the board.
    expect(screen.getByText(/Month in detail/)).toBeInTheDocument();
  });

  it('approves leave inline with a tick and a toast, and offers no Undo', async () => {
    const calls = renderAt('/owner', OWNER(), {
      'GET /leave/requests': () => json(200, LEAVE),
      'POST /leave/requests/lr1/approve': () => json(200, { id: 'lr1', status: 'approved' }),
    });
    const table = (await screen.findByRole('heading', { name: 'Waiting for you' })).closest(
      'section',
    );
    expect(await within(table).findByText('Asha Example')).toBeInTheDocument();
    await userEvent.click(
      within(table).getByRole('button', { name: 'Approve leave for Asha Example' }),
    );
    expect(await within(table).findByText('Approved')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /leave/requests/lr1/approve')).toBe(true);
    const toast = await screen.findByText(/Approved: leave for Asha Example/);
    expect(toast).toHaveTextContent('cancel the leave');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('shows the reason, when it was asked, the step and the balance on each row (owner request 2026-12-14)', async () => {
    const who = OWNER();
    who.permissions = [...who.permissions, 'leave.read'];
    renderAt('/owner', who, {
      'GET /leave/requests': () =>
        json(200, {
          data: [
            {
              ...LEAVE.data[0],
              employee: { id: 'e7', fullName: 'Asha Example' },
              leaveType: { id: 'lt1', name: 'Casual Leave' },
              approvalLevel: 1,
              approvalLevels: 2,
              createdAt: '2026-12-05T04:30:00Z',
            },
          ],
        }),
      'GET /leave/balances': () =>
        json(200, {
          data: [
            {
              employee: { id: 'e7', fullName: 'Asha Example' },
              balances: [{ type: { id: 'lt1' }, available: 6 }],
            },
          ],
        }),
      'GET /attendance/regularizations': () =>
        json(200, {
          data: [
            {
              id: 'rg1',
              employee: { id: 'e8', fullName: 'Ravi Example' },
              date: '2026-11-28',
              checkIn: null,
              checkOut: '17:30',
              status: null,
              reason: 'Forgot to check out',
              createdAt: '2026-11-29T05:00:00Z',
            },
          ],
        }),
    });
    const table = (await screen.findByRole('heading', { name: 'Waiting for you' })).closest(
      'section',
    );
    expect(await within(table).findByText('Family function')).toBeInTheDocument();
    expect(
      await within(table).findByText('Asked 5 Dec · Step 1 of 2 · 6 days left after this'),
    ).toBeInTheDocument();
    expect(
      within(table).getByText('Asks to set check-out to 17:30 on 28 Nov; check-in stays as it is'),
    ).toBeInTheDocument();
    expect(within(table).getByText('Forgot to check out')).toBeInTheDocument();
    expect(within(table).getByText('Asked 29 Nov')).toBeInTheDocument();
  });

  it('shows 3 requests and counts the rest by type (review 2026-12-15)', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({
      ...LEAVE.data[0],
      id: `lr${i}`,
      employee: { id: `e${i}`, fullName: `Person ${i}` },
    }));
    renderAt('/owner', OWNER(), { 'GET /leave/requests': () => json(200, { data: six }) });
    const table = (await screen.findByRole('heading', { name: 'Waiting for you' })).closest(
      'section',
    );
    expect(
      await within(table).findAllByRole('button', { name: /^Approve leave for/ }),
    ).toHaveLength(3);
    expect(within(table).getByText(/3 more waiting:/)).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Leave (3)' })).toHaveAttribute(
      'href',
      '/approvals',
    );
  });

  it('rejects from the details drawer only with a comment', async () => {
    const calls = renderAt('/owner', OWNER(), {
      'GET /leave/requests': () => json(200, LEAVE),
      'POST /leave/requests/lr1/reject': () => json(200, { id: 'lr1', status: 'rejected' }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Details of Asha Example' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Family function')).toBeInTheDocument();
    const reject = within(dialog).getByRole('button', { name: 'Reject' });
    expect(reject).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Comment'), 'Clinic is short-staffed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /leave/requests/lr1/reject')?.body).toBe(
        JSON.stringify({ comment: 'Clinic is short-staffed' }),
      ),
    );
    expect(await screen.findByText('Rejected')).toBeInTheDocument();
  });

  it('HR-only organization: no clinic calls, no range control, HR parts still work', async () => {
    const calls = renderAt('/owner', OWNER(HR_ONLY));
    expect(await screen.findByRole('heading', { name: 'Staff in today' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Date range' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Patients seen' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /analytics/role/clinic')).toBe(false);
    expect(calls.some((c) => c.key.startsWith('GET /analytics/clinic'))).toBe(false);
  });
});
