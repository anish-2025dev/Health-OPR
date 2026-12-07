import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { MyRequestsPage } from './RequestsPages';
import { tokenStore } from '@/lib/api-client';

// Fictional data only.
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const wrap = (ui) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
afterEach(() => vi.restoreAllMocks());
function mockApi(routes) {
  tokenStore.set('t');
  const calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    return routes[key] ? routes[key]() : json(404, { error: { code: 'NOT_MOCKED', message: key } });
  });
  return calls;
}

const PROFILE = {
  id: 'e1',
  employeeNumber: 'EMP-0007',
  fullName: 'Pooja Profile',
  mobile: '+919611000002',
  email: 'pooja@example.test',
  emergencyContactName: 'Ravi Profile',
  emergencyContactPhone: '+919611000099',
  branch: { id: 'b1', name: 'Main' },
  department: { id: 'd1', name: 'Front Office' },
  designation: null,
  shift: { id: 's1', name: 'Morning', startTime: '08:00:00', endTime: '16:00:00' },
  reportingManager: { name: 'Mala Manager' },
  weeklyOffDays: [0],
  employmentType: 'full_time',
  employmentStatus: 'active',
  joiningDate: '2025-02-03',
  exitDate: null,
};

const routes = (extra = {}) => ({
  'GET /me/profile': () => json(200, PROFILE),
  'GET /me/profile-requests': () =>
    json(200, {
      data: [
        {
          id: 'r1',
          changes: { email: 'old@example.test' },
          reason: 'Typo',
          status: 'pending',
          decidedBy: null,
        },
      ],
    }),
  'GET /me/shift-requests/current': () =>
    json(200, { currentShift: PROFILE.shift, weeklyOffDays: [0] }),
  'GET /me/shift-requests': () => json(200, { data: [] }),
  'GET /me/device': () => json(200, { registeredDevice: null }),
  ...extra,
});

describe('My profile (roadmap 8b)', () => {
  it('shows personal and work details, and pending requests', async () => {
    mockApi(routes());
    wrap(<MyRequestsPage />);
    expect(await screen.findByText('Pooja Profile')).toBeTruthy();
    expect(screen.getByText('+919611000002')).toBeTruthy();
    expect(screen.getByText('EMP-0007')).toBeTruthy();
    expect(screen.getByText('Mala Manager')).toBeTruthy();
    expect(screen.getAllByText('Morning · 08:00–16:00').length).toBeGreaterThan(0);
    expect(screen.getByText('Full time')).toBeTruthy();
    expect(screen.getByText(/HR manages work and employment details/)).toBeTruthy();
    expect(screen.getByText('pending')).toBeTruthy();
  });

  it('pre-fills the change form and sends only the fields that changed', async () => {
    const calls = mockApi(
      routes({ 'POST /me/profile-requests': () => json(201, { id: 'r2', status: 'pending' }) }),
    );
    wrap(<MyRequestsPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Request change' }));
    expect(screen.getByLabelText('Full name').value).toBe('Pooja Profile');
    expect(screen.getByLabelText('Email address').value).toBe('pooja@example.test');
    expect(screen.getByLabelText('Emergency contact phone').value).toBe('+919611000099');
    const send = screen.getByRole('button', { name: 'Send request' });
    await user.type(screen.getByLabelText('Reason'), 'Moved house');
    // Nothing changed yet: nothing to send.
    expect(send.disabled).toBe(true);

    const email = screen.getByLabelText('Email address');
    await user.clear(email);
    await user.type(email, 'pooja.p@example.test');
    await user.type(
      screen.getByLabelText(/Anything else/),
      'New address: 12 Lake Road, Fictional Nagar',
    );
    await user.click(send);
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /me/profile-requests')?.body).toEqual({
        changes: {
          email: 'pooja.p@example.test',
          other: 'New address: 12 Lake Road, Fictional Nagar',
        },
        reason: 'Moved house',
      }),
    );
    // The profile and the request list are fetched again after sending.
    await waitFor(() =>
      expect(calls.filter((c) => c.key === 'GET /me/profile').length).toBeGreaterThan(1),
    );
    expect(calls.filter((c) => c.key === 'GET /me/profile-requests').length).toBeGreaterThan(1);
  });
});
