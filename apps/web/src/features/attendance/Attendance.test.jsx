import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';
import { earlyCheckInQuestion } from './format';

const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});

const EMPLOYEE_ME = {
  user: { id: 'u9', email: null, fullName: 'Wasim Worker', mustChangePassword: false },
  organization: { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' },
  roles: [{ role: 'employee', label: 'Employee', branchId: null }],
  permissions: ['holidays.read'],
  branchIds: null,
  employee: {
    id: 'e2',
    employeeNumber: 'EMP-0002',
    fullName: 'Wasim Worker',
    branchId: 'b1',
    status: 'active',
    isManager: false,
  },
};

const TODAY = {
  employee: { id: 'e2', employeeNumber: 'EMP-0002', fullName: 'Wasim Worker' },
  branch: { name: 'Main', locationConfigured: true, radiusM: 10 },
  shift: { name: 'General', start: '09:00', end: '18:00', breakMinutes: 60 },
  nextAction: 'check_in',
  workDate: '2026-11-10',
  today: null,
  smsAvailable: true,
};

const MONTH = {
  month: '2026-11',
  employee: {
    id: 'e2',
    employeeNumber: 'EMP-0002',
    fullName: 'Wasim Worker',
    branch: { id: 'b1', name: 'Main' },
    shift: null,
  },
  days: [
    {
      date: '2026-11-09',
      status: 'present',
      statusSource: 'computed',
      checkIn: '09:30',
      checkOut: '18:40',
      workedMinutes: 550,
      lateMinutes: 30,
      isLate: true,
      overtimeMinutes: 0,
      isHoliday: false,
      isWeekOff: false,
      dayOfWeek: 1,
      holidayName: null,
      pendingRegularization: false,
    },
  ],
  summary: {
    present: 1,
    halfDay: 0,
    reducedHours: 0,
    absent: 0,
    incomplete: 0,
    leave: 0,
    weekOff: 0,
    holiday: 0,
    late: 1,
    workedMinutes: 550,
    overtimeMinutes: 0,
  },
  lateEntries: [{ date: '2026-11-09', checkIn: '09:30', lateMinutes: 30 }],
  latePenalty: {
    lateCount: 1,
    freeAllowed: 0,
    penalizedLates: 1,
    mode: 'fixed_amount',
    amount: '50.00',
  },
  holidays: [],
  policy: { lateGraceMinutes: 15, lateFreePerMonth: 0 },
};

function mockApi(routes) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const path = String(url)
      .replace(/^.*\/api\/v1/, '')
      .split('?')[0];
    const handler = routes[`${init.method ?? 'GET'} ${path}`];
    if (!handler) return json(404, { error: { code: 'NOT_MOCKED', message: path } });
    return typeof handler === 'function' ? handler(init) : handler;
  });
}

function mockGeolocation(coords) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords }) },
  });
}

function renderAt(path) {
  tokenStore.clear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  delete navigator.geolocation;
});

describe('employee sign-in', () => {
  it('signs in with company code, mobile and OTP, then lands on My attendance', async () => {
    let signedIn = false;
    const calls = [];
    mockApi({
      'POST /auth/refresh': () => json(401, { error: { code: 'INVALID_SESSION', message: 'no' } }),
      'POST /auth/employee/request-otp': (init) => {
        calls.push(JSON.parse(init.body));
        return json(202, {
          message:
            'If this mobile number is registered with this company, a 6-digit code has been sent on WhatsApp or by SMS.',
        });
      },
      'POST /auth/employee/verify-otp': (init) => {
        calls.push(JSON.parse(init.body));
        signedIn = true;
        return json(200, { accessToken: 'emp-token', expiresIn: 900 });
      },
      'GET /auth/me': () =>
        signedIn ? json(200, EMPLOYEE_ME) : json(401, { error: { code: 'X', message: 'x' } }),
      'GET /me/attendance/today': json(200, TODAY),
      'GET /me/attendance': json(200, MONTH),
      'GET /me/attendance/regularizations': json(200, { data: [] }),
    });
    renderAt('/employee-login?company=sunrise');
    const user = userEvent.setup();
    expect(await screen.findByLabelText('Company code')).toHaveValue('sunrise');
    await user.type(screen.getByLabelText('Mobile number'), '9100000002');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'My attendance' })).toBeInTheDocument();
    expect(calls).toEqual([
      { company: 'sunrise', mobile: '9100000002' },
      {
        company: 'sunrise',
        mobile: '9100000002',
        code: '123456',
        // Single-device restriction (SRS §3.2): a stable per-browser ID and a readable label.
        deviceFingerprint: expect.stringMatching(/^[0-9a-f-]{36}$/),
        deviceLabel: expect.any(String),
      },
    ]);
    expect(calls[1].deviceFingerprint).toBe(localStorage.getItem('healthos.deviceId'));
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('My attendance');
    expect(nav).not.toHaveTextContent('Dashboard');
    expect(await screen.findByText(/₹50.00 late penalty/)).toBeInTheDocument();
  });

  it('sends a staff member to the email sign-in instead of leaving a code that cannot work', async () => {
    mockApi({
      'POST /auth/refresh': () => json(401, { error: { code: 'INVALID_SESSION', message: 'no' } }),
      'POST /auth/employee/request-otp': () =>
        json(202, { message: 'A 6-digit code has been sent.', demoCode: '123456' }),
      'POST /auth/employee/verify-otp': () =>
        json(403, {
          error: {
            code: 'USE_PASSWORD_LOGIN',
            message: 'This person has a staff login. Please sign in with email and password.',
          },
        }),
      'GET /auth/me': () => json(401, { error: { code: 'X', message: 'x' } }),
    });
    renderAt('/employee-login?company=sunrise');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mobile number'), '9100000005');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(/has a staff login/)).toBeInTheDocument();
    expect(screen.queryByText('A 6-digit code has been sent.')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('6-digit code')).not.toBeInTheDocument();
    expect(screen.queryByText(/123456/)).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Sign in with email' })
        .map((a) => a.getAttribute('href')),
    ).toContain('/login');
    await user.click(screen.getByRole('button', { name: 'Use another number' }));
    expect(await screen.findByLabelText('Mobile number')).toBeInTheDocument();
  });
});

describe('mark attendance', () => {
  const signedInRoutes = (extra) => ({
    'POST /auth/refresh': json(200, { accessToken: 't', expiresIn: 900 }),
    'GET /auth/me': json(200, EMPLOYEE_ME),
    'GET /me/attendance/today': json(200, TODAY),
    'GET /me/attendance': json(200, MONTH),
    'GET /me/attendance/regularizations': json(200, { data: [] }),
    ...extra,
  });

  it('sends the location, then confirms with the OTP', async () => {
    mockGeolocation({ latitude: 12.97163, longitude: 77.5946, accuracy: 6 });
    const bodies = {};
    mockApi(
      signedInRoutes({
        'POST /me/attendance/start': (init) => {
          bodies.start = JSON.parse(init.body);
          return json(201, {
            challengeId: 'c1',
            expiresInSeconds: 300,
            sentTo: '+91 ••••••0002',
            action: 'check_in',
            distanceM: 3.2,
          });
        },
        'POST /me/attendance/confirm': (init) => {
          bodies.confirm = JSON.parse(init.body);
          return json(201, {
            punchType: 'in',
            day: { status: 'checked_in', checkIn: '09:02', checkOut: null },
          });
        },
      }),
    );
    renderAt('/my-attendance');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    expect(
      await screen.findByText(/Location verified \(3 m from the branch\)/),
    ).toBeInTheDocument();
    expect(bodies.start).toEqual({ latitude: 12.97163, longitude: 77.5946, accuracy: 6 });

    await user.type(screen.getByLabelText('6-digit code'), '424242');
    await user.click(screen.getByRole('button', { name: 'Confirm check in' }));
    expect(await screen.findByText('Checked in at 09:02.')).toBeInTheDocument();
    expect(bodies.confirm).toEqual({ challengeId: 'c1', code: '424242' });
  });

  it('asks before checking in more than 2 hours before the shift (owner decision 2026-12-14)', async () => {
    mockGeolocation({ latitude: 12.97163, longitude: 77.5946, accuracy: 6 });
    const starts = [];
    mockApi(
      signedInRoutes({
        'GET /me/attendance/today': json(200, {
          ...TODAY,
          branch: { ...TODAY.branch, timeZone: 'Asia/Kolkata' },
          shift: { name: 'Night', start: '22:00', end: '06:00', breakMinutes: 0 },
        }),
        'POST /me/attendance/start': () => {
          starts.push(1);
          return json(201, { challengeId: 'c1', sentTo: '+91 ••••••0002', distanceM: 3 });
        },
      }),
    );
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-10T08:18:00Z') }); // 13:48 IST
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/my-attendance');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    expect(confirm).toHaveBeenCalledWith(
      'Your shift starts at 22:00. Check in anyway? HR will see it as outside your shift.',
    );
    expect(starts).toHaveLength(0);

    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(starts).toHaveLength(1));
    vi.useRealTimers();
  });

  it('a day checked in far before the shift shows "outside shift"', async () => {
    mockApi(
      signedInRoutes({
        'GET /me/attendance': json(200, {
          ...MONTH,
          days: [{ ...MONTH.days[0], outsideShift: true, earlyMinutes: 492 }],
        }),
      }),
    );
    renderAt('/my-attendance');
    expect(await screen.findByText('outside shift · 8h 12m early')).toBeInTheDocument();
  });

  it('shows the month and the correction requests in tabs (owner request 2026-12-14)', async () => {
    mockApi(
      signedInRoutes({
        'GET /me/attendance/regularizations': json(200, {
          data: [
            {
              id: 'r1',
              date: '2026-11-03',
              checkIn: null,
              checkOut: '17:30',
              status: null,
              reason: 'Forgot to check out',
              state: 'pending',
            },
          ],
        }),
      }),
    );
    renderAt('/my-attendance');
    const user = userEvent.setup();
    expect(await screen.findByText('Daily log')).toBeInTheDocument();
    expect(screen.queryByText(/Forgot to check out/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'My correction requests' }));
    expect(await screen.findByText(/Forgot to check out/)).toBeInTheDocument();
    expect(screen.queryByText('Daily log')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('the daily log stops at today; corrections stay on week offs, since staff may work them (review 2026-12-15)', async () => {
    const day = (date, status, extra = {}) => ({ ...MONTH.days[0], date, status, ...extra });
    mockApi(
      signedInRoutes({
        'GET /me/attendance': json(200, {
          ...MONTH,
          today: '2026-11-10',
          days: [
            day('2026-11-08', 'week_off', { checkIn: null, checkOut: null }),
            day('2026-11-09', 'present'),
            day('2026-11-10', 'not_checked_in', { checkIn: null, checkOut: null }),
            day('2026-11-11', 'upcoming', { checkIn: null, checkOut: null }),
          ],
        }),
      }),
    );
    renderAt('/my-attendance');
    const log = (await screen.findByRole('heading', { name: 'Daily log' })).closest('section');
    const rows = within(log).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.cells[0].textContent.slice(0, 10))).toEqual(
      ['Sun 8 Nov', 'Mon 9 Nov', 'Tue 10 Nov'].map((d) => expect.stringContaining(d)),
    );
    expect(within(rows[0]).getByRole('button', { name: 'Request correction' })).toBeTruthy();
    expect(screen.queryByText(/Wed 11 Nov/)).toBeNull();
  });

  it('says a long late arrival in hours and minutes (review M6)', async () => {
    mockApi(
      signedInRoutes({
        'GET /me/attendance': json(200, {
          ...MONTH,
          lateEntries: [{ date: '2026-11-09', checkIn: '12:30', lateMinutes: 210 }],
        }),
      }),
    );
    renderAt('/my-attendance');
    expect(await screen.findByText('12:30 · 3h 30m late')).toBeInTheDocument();
  });

  it('the phone menu button says what its number counts (review M8)', async () => {
    mockApi(signedInRoutes({ 'GET /me/messages': json(200, { unread: 3, data: [] }) }));
    renderAt('/my-attendance');
    expect(
      await screen.findByRole(
        'button',
        { name: 'Menu 3 waiting for you: 3 unread messages' },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });

  it('only an early check-in is questioned', () => {
    const today = {
      ...TODAY,
      branch: { ...TODAY.branch, timeZone: 'Asia/Kolkata' },
      shift: { name: 'Night', start: '22:00', end: '06:00' },
    };
    const at = (iso) => earlyCheckInQuestion(today, new Date(iso));
    expect(at('2026-11-10T08:18:00Z')).toMatch(/^Your shift starts at 22:00/); // 13:48
    expect(at('2026-11-10T15:00:00Z')).toBeNull(); // 20:30, 90 minutes early
    expect(at('2026-11-10T20:30:00Z')).toBeNull(); // 02:00, during the night shift
    expect(earlyCheckInQuestion({ ...today, nextAction: 'check_out' }, new Date())).toBeNull();
    expect(earlyCheckInQuestion(TODAY, new Date('2026-11-10T00:30:00Z'))).toBeNull(); // no zone
  });

  it('explains a geofence rejection with the distance and does not ask for a code', async () => {
    mockGeolocation({ latitude: 12.9736, longitude: 77.5946, accuracy: 8 });
    mockApi(
      signedInRoutes({
        'POST /me/attendance/start': json(422, {
          error: {
            code: 'OUTSIDE_GEOFENCE',
            message: 'You are not at your branch. Attendance can only be marked at the clinic.',
            details: { distanceM: 222.4, accuracyM: 8, radiusM: 10 },
          },
        }),
      }),
    );
    renderAt('/my-attendance');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    expect(
      await screen.findByText(/You are not at your branch.*about 222 m away; allowed 10 m/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('6-digit code')).not.toBeInTheDocument();
  });

  it('tells the employee how to fix a blocked location permission', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (_ok, fail) => fail({ code: 1 }) },
    });
    const start = vi.fn();
    mockApi(signedInRoutes({ 'POST /me/attendance/start': start }));
    renderAt('/my-attendance');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    await waitFor(() =>
      expect(screen.getByText(/Location permission is blocked/)).toBeInTheDocument(),
    );
    expect(start).not.toHaveBeenCalled();
  });
});
