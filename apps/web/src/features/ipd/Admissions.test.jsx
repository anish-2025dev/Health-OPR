import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional data only.
const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});
afterEach(() => vi.restoreAllMocks());

const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const PRODUCTS = [
  { product: 'SUNTEK_OPS', visible: true, writable: true },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const me = (role, permissions) => ({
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
  products: PRODUCTS,
  entitlementMode: 'enforce',
});
const RECEPTION = me('receptionist', [
  'branches.read',
  'patients.read',
  'patients.manage',
  'appointments.read',
  'appointments.manage',
  'queue.manage',
  'ipd.read',
  'ipd.manage',
]);
const NURSE = me('nurse', ['patients.read', 'appointments.read', 'ipd.read', 'ipd.notes']);
const MANAGER = me('clinic_manager', [
  'branches.read',
  'patients.read',
  'doctors.manage',
  'appointments.read',
  'ipd.read',
  'ipd.manage',
  'ipd.notes',
]);

const WARD = {
  id: 'w1',
  name: 'General Ward',
  wardType: 'general',
  status: 'active',
  branch: { id: 'b1', name: 'Main' },
  beds: { total: 3, available: 1, occupied: 1, maintenance: 1 },
};
const ward = { id: 'w1', name: 'General Ward', wardType: 'general' };
const BEDS = [
  { id: 'bed1', bedCode: 'B01', status: 'available', branchId: 'b1', ward, admission: null },
  {
    id: 'bed2',
    bedCode: 'B02',
    status: 'occupied',
    branchId: 'b1',
    ward,
    admission: {
      id: 'adm1',
      admittedAt: '2026-12-05T05:00:00Z',
      patient: { id: 'p1', fullName: 'Asha Inpatient', patientNumber: 'SR-0001' },
    },
  },
  { id: 'bed3', bedCode: 'B03', status: 'maintenance', branchId: 'b1', ward, admission: null },
];
const ADMISSION = {
  id: 'adm1',
  status: 'admitted',
  patient: { id: 'p1', fullName: 'Asha Inpatient', patientNumber: 'SR-0001' },
  branch: { id: 'b1', name: 'Main' },
  ward,
  bed: { id: 'bed2', bedCode: 'B02' },
  attendingDoctor: { id: 'd1', displayName: 'Dr. Kavya Test' },
  admittedAt: '2026-12-05T05:00:00Z',
  dischargedAt: null,
};

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /ipd/wards': () => json(200, { data: [WARD] }),
    'GET /ipd/beds': () => json(200, { data: BEDS }),
    'GET /ipd/admissions': () => json(200, { data: [ADMISSION] }),
    'GET /doctors': () =>
      json(200, {
        data: [{ id: 'd1', displayName: 'Dr. Kavya Test', branch: { id: 'b1', name: 'Main' } }],
      }),
    'GET /branches': () => json(200, { data: [{ id: 'b1', name: 'Main' }] }),
    'GET /patients': () =>
      json(200, {
        data: [{ id: 'p9', fullName: 'Ravi Newcomer', patientNumber: 'SR-0009' }],
        total: 1,
      }),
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
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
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

describe('Admissions & beds (HMS P2)', () => {
  it('reception sees the bed board in words and admits a patient to a free bed', async () => {
    const calls = renderAt('/admissions', RECEPTION, {
      'POST /ipd/admissions': () => json(201, { ...ADMISSION, id: 'adm2' }),
    });
    const user = userEvent.setup();
    const free = await screen.findByRole('button', { name: 'Bed B01: Free' });
    expect(screen.getByRole('button', { name: 'Bed B02: Occupied, Asha Inpatient' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bed B03: Maintenance' })).toBeTruthy();
    // No ward setup for the front desk.
    expect(screen.queryByText('Ward and bed setup')).toBeNull();

    await user.click(free);
    expect(await screen.findByText('Admit to bed B01')).toBeTruthy();
    // Clinical notes are not offered to the front desk.
    expect(screen.queryByLabelText(/Admission notes/)).toBeNull();
    await user.type(screen.getByPlaceholderText('Name or patient number'), 'Ravi');
    await user.click(await screen.findByRole('button', { name: /Ravi Newcomer/ }));
    await user.click(screen.getByRole('button', { name: 'Admit' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /ipd/admissions');
      expect(post.body).toEqual({ patientId: 'p9', bedId: 'bed1', attendingDoctorId: null });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
  });

  it('reception moves and discharges an admitted patient', async () => {
    const calls = renderAt('/admissions', RECEPTION, {
      'POST /ipd/admissions/adm1/discharge': () =>
        json(200, { ...ADMISSION, status: 'discharged' }),
    });
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Bed B02: Occupied, Asha Inpatient' }),
    );
    const move = (await screen.findByText('Move to another bed')).closest('section');
    expect(within(move).getByRole('option', { name: 'B01 · General Ward' })).toBeTruthy();
    expect(within(move).queryByRole('option', { name: /B03/ })).toBeNull();
    expect(screen.queryByLabelText(/Discharge summary/)).toBeNull();
    // Discharging ends the stay and frees the bed, so it asks first; "No" sends nothing.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));
    expect(confirm).toHaveBeenCalledWith(
      'Discharge Asha Inpatient from bed B02? This ends the stay and frees the bed.',
    );
    expect(calls.some((c) => c.key === 'POST /ipd/admissions/adm1/discharge')).toBe(false);
    confirm.mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /ipd/admissions/adm1/discharge')?.body).toEqual({}),
    );
  });

  it('a nurse reads the board but has no admit, discharge or setup actions', async () => {
    renderAt('/admissions', NURSE);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Bed B02: Occupied, Asha Inpatient' }),
    );
    expect(screen.queryByRole('button', { name: 'Admit patient' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discharge patient' })).toBeNull();
    expect(screen.queryByText('Ward and bed setup')).toBeNull();
    expect(screen.getAllByText('Asha Inpatient').length).toBeGreaterThan(0);
  });

  it('a manager adds a ward and beds', async () => {
    const calls = renderAt('/admissions', MANAGER, {
      'POST /ipd/wards': () => json(201, { ...WARD, id: 'w2', name: 'ICU' }),
      'POST /ipd/beds': () => json(201, { data: [] }),
    });
    const user = userEvent.setup();
    await screen.findByText('Ward and bed setup');
    await user.type(screen.getByLabelText('Ward name'), 'ICU');
    await user.selectOptions(screen.getByLabelText('Type'), 'icu');
    await user.click(screen.getByRole('button', { name: 'Add ward' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /ipd/wards')?.body).toEqual({
        name: 'ICU',
        wardType: 'icu',
        branchId: 'b1',
      }),
    );
    await user.selectOptions(screen.getByLabelText('Ward'), 'w1');
    await user.type(screen.getByLabelText('Bed codes'), 'B13, B14');
    await user.click(screen.getByRole('button', { name: 'Add beds' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /ipd/beds')?.body).toEqual({
        wardId: 'w1',
        bedCodes: ['B13', 'B14'],
      }),
    );
  });
});
