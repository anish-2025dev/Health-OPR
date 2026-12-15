import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { callsTo, fixture, freezeClock, json, mockApi, renderStaff } from '@/test/harness';

// Organization set-up screens (owner) with responses recorded from the real API: branches, users,
// holidays, departments/designations/shifts, WhatsApp settings and analytics.

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}

describe('branches', () => {
  it('adds a branch', async () => {
    const { calls, user } = await open('branches');
    await user.click(await screen.findByRole('button', { name: 'Add branch' }));
    await user.type(screen.getByLabelText('Branch name'), 'East Wing');
    await user.type(screen.getByLabelText('Code'), 'EAST');
    await user.click(screen.getAllByRole('button', { name: 'Add branch' }).at(-1));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /branches')[0]?.body).toMatchObject({
        name: 'East Wing',
        code: 'EAST',
      }),
    );
  });

  it('sets the attendance location and radius', async () => {
    const { fx, calls, user } = await open('branches');
    const branch = fx.routes['GET /branches'].data[0];
    await user.click(await screen.findByRole('button', { name: 'Location' }));
    const radius = screen.getByLabelText('Radius (metres)');
    await user.clear(radius);
    await user.type(radius, '50');
    await user.click(screen.getByRole('button', { name: 'Save location' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /branches/${branch.id}`)[0]?.body).toMatchObject({
        geofenceRadiusM: 50,
      }),
    );
  });

  it('"Use my current location" fills the point, and a blocked permission says how to allow it (owner report 2026-12-15)', async () => {
    let answer = (ok) => ok({ coords: { latitude: 28.6139, longitude: 77.209, accuracy: 12 } });
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: { getCurrentPosition: (ok, fail) => answer(ok, fail) },
    });
    const { user } = await open('branches');
    await user.click(await screen.findByRole('button', { name: 'Location' }));
    await user.click(screen.getByRole('button', { name: 'Use my current location' }));
    expect(screen.getByLabelText('Latitude')).toHaveValue('28.613900');
    expect(screen.getByLabelText('Longitude')).toHaveValue('77.209000');
    expect(screen.getByText(/accuracy of about ±12 m/)).toBeVisible();
    answer = (ok, fail) => fail({ code: 1 });
    await user.click(screen.getByRole('button', { name: 'Use my current location' }));
    expect(
      await screen.findByText(/Allow location for this site in your browser settings/),
    ).toBeVisible();
    vi.unstubAllGlobals();
  });

  it('warns about an active branch without an attendance location (owner decision 2026-12-14)', async () => {
    const fx = await fixture('branches');
    const [main] = fx.routes['GET /branches'].data;
    await open('branches', {
      'GET /branches': {
        data: [main, { ...main, id: 'b-new', name: 'East Wing', code: 'EAST', location: null }],
      },
    });
    expect(
      await screen.findByText(
        "East Wing has no attendance location, so its staff can't check in. Use Location in its row to set it.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/^Main has no attendance location/)).toBeNull();
  });

  it('deactivates a branch', async () => {
    const { fx, calls, user } = await open('branches');
    const branch = fx.routes['GET /branches'].data[0];
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /branches/${branch.id}`)[0]?.body).toEqual({
        status: 'inactive',
      }),
    );
  });
});

describe('users', () => {
  it('shows a temporary password after a reset and disables a user', async () => {
    const fx = await fixture('users');
    const doctor = fx.routes['GET /users'].data.find((u) => u.email === 'doctor@e2e.test');
    const { calls, user } = await open('users', {
      [`POST /users/${doctor.id}/reset-password`]: () =>
        json(200, { temporaryPassword: 'Temp-Pass-For-Test-1' }),
    });
    const row = (await screen.findByText('doctor@e2e.test')).closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Reset password' }));
    const secret = await screen.findByText('Temp-Pass-For-Test-1');
    expect(secret.parentElement.parentElement.textContent).toMatch(/shown only once/);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Temp-Pass-For-Test-1')).toBeNull();

    await user.click(within(row).getByRole('button', { name: 'Disable' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /users/${doctor.id}`)[0]?.body).toEqual({ status: 'disabled' }),
    );
  });

  it('validates the new-user form before calling the API', async () => {
    const { calls, user } = await open('users');
    await user.click(await screen.findByRole('button', { name: 'Add user' }));
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    expect(callsTo(calls, 'POST /users')).toHaveLength(0);
    await user.type(screen.getByLabelText('Full name'), 'Nalini Nurse');
    await user.type(screen.getByLabelText('Work email'), 'nurse@example.test');
    await user.selectOptions(screen.getByLabelText('Role'), 'nurse');
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /users')[0]?.body).toMatchObject({
        fullName: 'Nalini Nurse',
        email: 'nurse@example.test',
      }),
    );
  });

  it('accepts a 10-digit mobile and asks for a branch when the role needs one', async () => {
    // The recording predates branchScope; the API now marks payroll manager as branch-only.
    const recorded = (await fixture('users')).routes['GET /users/roles'];
    const roles = recorded.data.map((r) =>
      r.key === 'payroll_manager' ? { ...r, branchScope: 'branches' } : r,
    );
    const { calls, user } = await open('users', { 'GET /users/roles': { data: roles } });
    const branchOnly = roles.find((r) => r.branchScope === 'branches');
    await user.click(await screen.findByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('Full name'), 'Pari Payroll');
    await user.type(screen.getByLabelText('Work email'), 'pari@example.test');
    await user.type(screen.getByLabelText('Mobile (optional)'), '98765 43210');
    await user.selectOptions(screen.getByLabelText('Role'), branchOnly.key);
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    expect(await screen.findByText('This role works in one branch: choose it')).toBeVisible();
    expect(callsTo(calls, 'POST /users')).toHaveLength(0);
    const branch = within(screen.getByLabelText('Branch access')).getAllByRole('option')[1];
    await user.selectOptions(screen.getByLabelText('Branch access'), branch.value);
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /users')[0]?.body).toMatchObject({
        phone: '+919876543210',
        roles: [{ role: branchOnly.key, branchId: branch.value }],
      }),
    );
  });
});

describe('holidays and company structure', () => {
  it('adds a holiday for all branches', async () => {
    const { calls, user } = await open('holidays');
    fireEvent.change(await screen.findByLabelText('Date'), { target: { value: '2026-12-25' } });
    await user.type(screen.getByLabelText('Name'), 'Christmas');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /holidays')[0]?.body).toMatchObject({
        date: '2026-12-25',
        name: 'Christmas',
      }),
    );
  });

  it('adds a department, a designation and a shift', async () => {
    const { calls, user } = await open('company-setup');
    await user.type(await screen.findByLabelText('New departments name'), 'Pharmacy');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(callsTo(calls, 'POST /departments')[0]?.body).toEqual({ name: 'Pharmacy' }),
    );
    await user.type(screen.getByLabelText('New designations name'), 'Pharmacist');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(callsTo(calls, 'POST /designations')[0]?.body).toEqual({ name: 'Pharmacist' }),
    );
    const shiftForm = screen.getByRole('button', { name: 'Add shift' }).closest('form');
    await user.type(within(shiftForm).getAllByRole('textbox')[0], 'Night');
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '06:00' } });
    await user.click(screen.getByRole('button', { name: 'Add shift' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /shifts')[0]?.body).toMatchObject({
        name: 'Night',
        startTime: '22:00',
        endTime: '06:00',
      }),
    );
  });
});

describe('integrations and analytics', () => {
  it('saves the hospital WhatsApp number', async () => {
    const { calls, user } = await open('messaging');
    await user.type(await screen.findByLabelText('Phone number ID'), '100000000000001');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(callsTo(calls, 'PUT /integrations/whatsapp')[0]?.body).toMatchObject({
        phoneNumberId: '100000000000001',
      }),
    );
  });

  it('switches between clinic and workforce analytics', async () => {
    const { calls, user } = await open('analytics');
    expect(await screen.findByRole('heading', { name: 'Patients seen per day' })).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Workforce' }));
    await waitFor(() => expect(callsTo(calls, 'GET /analytics/workforce')).not.toHaveLength(0));
    await user.click(screen.getByRole('tab', { name: 'Clinic' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-01' } });
    await waitFor(() =>
      expect(
        callsTo(calls, 'GET /analytics/clinic').some((c) => c.url.includes('2026-10-01')),
      ).toBe(true),
    );
  });
});
