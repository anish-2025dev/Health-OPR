import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { callsTo, fixture, freezeClock, json, mockApi, renderStaff } from '@/test/harness';

// Workforce screens with responses recorded from the real API: Esha Employee's shift change,
// profile change and attendance correction requests (fictional E2E data).

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}

describe('change requests', () => {
  it('approves a shift change with a comment and rejects a profile change', async () => {
    const { fx, calls, user } = await open('requests');
    const shift = fx.routes['GET /shift-requests'].data[0];
    const profile = fx.routes['GET /hr/profile-requests'].data[0];
    // One queue at a time, in tabs (owner request 2026-12-14).
    const tabs = await screen.findByRole('tablist', { name: 'Change request sections' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Shift changes', 'Profile changes']);
    const shiftItem = (await screen.findByRole('button', { name: 'Approve' })).closest('li');
    await user.type(within(shiftItem).getByLabelText('Comment'), 'Covered by Mohan');
    await user.click(within(shiftItem).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /shift-requests/${shift.id}/decide`)[0]?.body).toEqual({
        status: 'approved',
        decisionComment: 'Covered by Mohan',
      }),
    );
    await user.click(within(tabs).getByRole('tab', { name: 'Profile changes' }));
    const profileItem = (await screen.findByRole('button', { name: 'Approve' })).closest('li');
    await user.click(within(profileItem).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /hr/profile-requests/${profile.id}/decide`)[0]?.body).toEqual({
        status: 'rejected',
      }),
    );
  });

  it('an empty queue says what is empty (review: no "Nothing here.")', async () => {
    await open('requests', {
      'GET /shift-requests': { data: [] },
      'GET /hr/profile-requests': { data: [] },
    });
    expect(await screen.findByText('No pending shift change requests.')).toBeVisible();
  });

  it('the reporting manager sees the team member’s shift request', async () => {
    await open('manager-requests');
    expect(await screen.findByText(/Evening class this week/)).toBeVisible();
  });

  it('an employee asks for a temporary shift change', async () => {
    const shifts = (await fixture('company-setup')).routes['GET /shifts'];
    const evening = shifts.data.find((s) => s.name === 'Evening');
    const { calls, user } = await open('my-requests', {
      'GET /me/shift-requests/options': { shifts: shifts.data, colleagues: [] },
    });
    await user.click((await screen.findAllByRole('button', { name: 'Request a change' }))[0]);
    await user.selectOptions(screen.getByLabelText('Type'), 'temporary');
    const requested = screen.getByLabelText('Requested shift');
    await user.selectOptions(requested, within(requested).getByRole('option', { name: /Evening/ }));
    await user.type(screen.getAllByLabelText('Reason')[0], 'Evening class next week');
    // A temporary change needs a start date: the form stays disabled without it.
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(callsTo(calls, 'POST /me/shift-requests')).toHaveLength(1));
    expect(callsTo(calls, 'POST /me/shift-requests')[0].body).toMatchObject({
      requestType: 'temporary',
      reason: 'Evening class next week',
      requestedShiftId: evening.id,
      effectiveFrom: '2026-12-01',
    });
  });
});

describe('attendance administration', () => {
  it('approves a correction request, or rejects it with a reason', async () => {
    const { fx, calls, user } = await open('attendance-requests');
    const r = fx.routes['GET /attendance/regularizations'].data[0];
    expect(await screen.findByText(`“${r.reason}”`)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await user.type(screen.getByLabelText('Reason for rejecting'), 'No proof of arrival');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(callsTo(calls, `POST /attendance/regularizations/${r.id}/reject`)).toHaveLength(1),
    );
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /attendance/regularizations/${r.id}/approve`)).toHaveLength(1),
    );
  });

  it('saves the attendance rules in minutes', async () => {
    const { calls, user } = await open('attendance-settings');
    const grace = await screen.findByLabelText('Grace period (minutes)');
    await user.clear(grace);
    await user.type(grace, '15');
    const full = screen.getByLabelText('Full day (hours)');
    await user.clear(full);
    await user.type(full, '8.5');
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() =>
      expect(callsTo(calls, 'PUT /attendance/policy')[0]?.body).toMatchObject({
        fullDayMinutes: 510,
        lateGraceMinutes: 15,
      }),
    );
  });

  it("moves through an employee's months", async () => {
    const { calls, user } = await open('attendance-employee');
    expect(await screen.findByRole('heading', { name: 'Esha Employee' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    const months = calls
      .filter((c) => c.key.endsWith('/month'))
      .map((c) => c.url.split('month=')[1]);
    expect(new Set(months).size).toBeGreaterThanOrEqual(2);
  });

  it("downloads one employee's month as CSV", async () => {
    const { fx, calls, user } = await open('attendance-employee');
    await screen.findByRole('heading', { name: 'Esha Employee' });
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const id = Object.keys(fx.routes)
      .find((k) => k.endsWith('/month'))
      .split('/')[3];
    await waitFor(() => {
      const get = calls.find((c) => c.key === 'GET /attendance/export');
      expect(get?.url).toMatch(new RegExp(`month=\\d{4}-\\d{2}&employeeId=${id}$`));
    });
  });

  it('the dashboard and the register show the recorded day', async () => {
    await open('attendance');
    expect(await screen.findByRole('heading', { name: 'Late arrivals' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  });

  it('the employee checks in: location, then the code', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        getCurrentPosition: (ok) =>
          ok({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 8 } }),
      },
    });
    const { calls, user } = await open('my-attendance', {
      'POST /me/attendance/start': () =>
        json(200, { challengeId: 'c1', demoCode: '654321', channel: 'demo', punchType: 'in' }),
      'POST /me/attendance/confirm': () =>
        json(200, { punchType: 'in', day: { checkIn: '09:01', checkOut: null } }),
    });
    await user.click(await screen.findByRole('button', { name: /^Check (in|out)$/ }));
    await waitFor(() => expect(callsTo(calls, 'POST /me/attendance/start')).toHaveLength(1));
    expect(callsTo(calls, 'POST /me/attendance/start')[0].body).toMatchObject({
      latitude: 12.9716,
      longitude: 77.5946,
    });
    await user.type(await screen.findByLabelText('6-digit code'), '654321');
    await user.click(screen.getByRole('button', { name: /^Confirm check/ }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /me/attendance/confirm')[0]?.body).toEqual({
        challengeId: 'c1',
        code: '654321',
      }),
    );
    vi.unstubAllGlobals();
  });
});
