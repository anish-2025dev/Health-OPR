import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional people, readings and ranges only (the ranges are test inputs, not clinical guidance).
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
const NURSE = me('nurse', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'queue.manage',
  'ipd.read',
  'nursing.read',
  'nursing.record',
]);
const MANAGER = me('clinic_manager', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'appointments.manage',
  'nursing.read',
  'nursing.record',
  'nursing.manage',
]);
const RECEPTION = me('receptionist', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'appointments.manage',
  'queue.manage',
  'ipd.read',
]);

const vitals = (extra = {}) => ({
  temperature: null,
  pulse: null,
  resp_rate: null,
  bp_systolic: null,
  bp_diastolic: null,
  spo2: null,
  pain_score: null,
  blood_sugar: null,
  ...extra,
});
const ADMISSION = {
  id: 'a1',
  status: 'admitted',
  patient: { id: 'p1', fullName: 'Asha Patient', patientNumber: 'SR-0001' },
  branch: { id: 'b1', name: 'Main' },
  ward: { id: 'w1', name: 'ICU', wardType: 'icu' },
  bed: { bedCode: 'B07' },
  attendingDoctor: 'Dr Test',
  admittedAt: '2026-12-04T04:00:00Z',
};
const OBS = {
  id: 'ob1',
  admissionId: 'a1',
  recordedAt: '2026-12-06T04:00:00Z',
  enteredAt: '2026-12-06T04:05:00Z',
  recordedBy: 'Nurse Test',
  vitals: vitals({ temperature: '38.6', pulse: 118, spo2: 95 }),
  intakeMl: null,
  outputMl: null,
  note: 'Feverish',
  flags: { temperature: 'high', pulse: 'high', spo2: 'normal' },
  alerts: 2,
  correctsId: null,
  correctionReason: null,
  correctedById: null,
};
const OBS2 = {
  ...OBS,
  id: 'ob0',
  recordedAt: '2026-12-06T00:00:00Z',
  vitals: vitals({ temperature: '37.0', pulse: 90, spo2: 97 }),
  flags: { temperature: 'normal', pulse: 'normal', spo2: 'normal' },
  alerts: 0,
  note: null,
};
const RANGES = [
  ['temperature', 'Temperature', '°C', '36.0', '38.0'],
  ['pulse', 'Pulse', '/min', '50.0', '110.0'],
  ['resp_rate', 'Respiratory rate', '/min', null, null],
  ['bp_systolic', 'BP systolic', 'mmHg', null, null],
  ['bp_diastolic', 'BP diastolic', 'mmHg', null, null],
  ['spo2', 'SpO2', '%', '92.0', null],
  ['pain_score', 'Pain score', '0–10', null, null],
  ['blood_sugar', 'Blood sugar', 'mg/dL', null, null],
].map(([vital, label, unit, low, high]) => ({
  vital,
  label,
  unit,
  low,
  high,
  note: 'Sample ranges for training; set by your clinical team',
}));

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /nursing/patients': () =>
      json(200, {
        data: [
          { admission: ADMISSION, latest: OBS, readingsLast24h: 4 },
          {
            admission: {
              ...ADMISSION,
              id: 'a2',
              patient: { id: 'p2', fullName: 'Ravi Patient', patientNumber: 'SR-0002' },
              ward: { id: 'w2', name: 'General Ward', wardType: 'general' },
              bed: { bedCode: 'B01' },
            },
            latest: null,
            readingsLast24h: 0,
          },
        ],
        rangesSet: true,
      }),
    'GET /nursing/admissions/a1/observations': () =>
      json(200, { admission: ADMISSION, data: [OBS, OBS2], ranges: RANGES }),
    'GET /nursing/ranges': () => json(200, { data: RANGES }),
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
    calls.push({
      key,
      url: String(url),
      body: init.body ? JSON.parse(init.body) : undefined,
      headers: init.headers,
    });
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

describe('Nursing station (HMS P6)', () => {
  it('a nurse sees ward patients with flags as words, and filters by ward', async () => {
    renderAt('/nursing', NURSE);
    expect(await screen.findByRole('heading', { name: 'Nursing station' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Nursing station' }).length).toBeGreaterThan(0);
    const card = (await screen.findByRole('heading', { name: 'Asha Patient' })).closest('section');
    expect(within(card).getByText('2 outside range')).toBeTruthy();
    expect(within(card).getAllByText('High')).toHaveLength(2);
    expect(within(card).getByRole('link', { name: 'Record vitals' })).toBeTruthy();
    expect(screen.getByText('No readings yet')).toBeTruthy();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Ward'), 'w2');
    expect(screen.queryByRole('heading', { name: 'Asha Patient' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Ravi Patient' })).toBeTruthy();
  });

  it('out-of-range patients come first; in-range readings fold into one line (review 2026-12-15)', async () => {
    const row = (id, name, latest) => ({
      admission: { ...ADMISSION, id, patient: { id: `p${id}`, fullName: name, patientNumber: id } },
      latest,
      readingsLast24h: 1,
    });
    renderAt('/nursing', NURSE, {
      'GET /nursing/patients': () =>
        json(200, {
          data: [
            row('a3', 'Calm Patient', OBS2),
            row('a4', 'New Patient', null),
            row('a1', 'Fever Patient', OBS),
          ],
          rangesSet: true,
        }),
    });
    await screen.findByRole('heading', { name: 'Fever Patient' });
    const order = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
      .filter((t) => t.endsWith('Patient'));
    expect(order).toEqual(['Fever Patient', 'New Patient', 'Calm Patient']);
    const calm = screen.getByRole('heading', { name: 'Calm Patient' }).closest('section');
    expect(within(calm).queryByText('Pulse')).toBeNull();
    expect(within(calm).getByRole('link', { name: 'Record vitals' })).toBeTruthy();
    await userEvent.setup().click(within(calm).getByRole('button', { name: 'Show readings' }));
    expect(within(calm).getByText('Pulse')).toBeTruthy();
    const fever = screen.getByRole('heading', { name: 'Fever Patient' }).closest('section');
    expect(within(fever).getByText('Pulse')).toBeTruthy();
  });

  it('records vitals with an Idempotency-Key', async () => {
    const calls = renderAt('/nursing/admissions/a1?record=1', NURSE, {
      'POST /nursing/admissions/a1/observations': () => json(201, { ...OBS, id: 'ob9', alerts: 1 }),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Pulse (/min)'), '112');
    await user.type(screen.getByLabelText('Temperature (°C)'), '37.4');
    await user.type(screen.getByLabelText('Nursing note'), 'Settled after paracetamol');
    await user.click(screen.getByRole('button', { name: 'Save readings' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /nursing/admissions/a1/observations');
      expect(post.body).toEqual({
        temperatureC: '37.4',
        pulse: '112',
        note: 'Settled after paracetamol',
      });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
    expect(await screen.findByText(/1 outside the alert range/)).toBeTruthy();
  });

  it('shows the chart with trend and corrects a reading with a reason', async () => {
    const calls = renderAt('/nursing/admissions/a1', NURSE, {
      'POST /nursing/observations/ob1/correct': () =>
        json(201, { ...OBS, id: 'ob10', correctsId: 'ob1', alerts: 0 }),
    });
    expect(await screen.findByRole('heading', { name: 'Asha Patient' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Pulse: 2 readings, latest 118/ })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Correct' })[0]);
    const pulse = screen.getByLabelText('Pulse (/min)');
    expect(pulse.value).toBe('118');
    await user.clear(pulse);
    await user.type(pulse, '108');
    const save = screen.getByRole('button', { name: 'Save correction' });
    expect(save.disabled).toBe(true);
    await user.type(screen.getByLabelText('Reason for the correction'), 'Typing error');
    await user.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /nursing/observations/ob1/correct')?.body).toEqual({
        temperatureC: '38.6',
        pulse: '108',
        spo2: '95',
        note: 'Feverish',
        reason: 'Typing error',
      }),
    );
    expect(await screen.findByText(/Correction saved/)).toBeTruthy();
  });

  it('a manager sets the alert ranges; a nurse only reads them', async () => {
    const calls = renderAt('/nursing?tab=ranges', MANAGER, {
      'PUT /nursing/ranges': () => json(200, { data: RANGES }),
    });
    const user = userEvent.setup();
    const high = await screen.findByLabelText('Pulse high');
    expect(high.value).toBe('110');
    await user.clear(high);
    await user.type(high, '120');
    await user.click(screen.getByRole('button', { name: 'Save ranges' }));
    await waitFor(() => {
      const put = calls.find((c) => c.key === 'PUT /nursing/ranges');
      expect(put.body.ranges.find((r) => r.vital === 'pulse')).toEqual({
        vital: 'pulse',
        low: '50',
        high: '120',
      });
      expect(put.body.ranges.find((r) => r.vital === 'resp_rate')).toEqual({
        vital: 'resp_rate',
        low: null,
        high: null,
      });
      expect(put.body.note).toBe('Sample ranges for training; set by your clinical team');
    });
    expect(await screen.findByText('Alert ranges saved.')).toBeTruthy();
  });

  it('a nurse sees the ranges read-only', async () => {
    renderAt('/nursing?tab=ranges', NURSE);
    expect(
      await screen.findByText('Sample ranges for training; set by your clinical team'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save ranges' })).toBeNull();
  });

  it('reception has no nursing station', async () => {
    renderAt('/nursing', RECEPTION);
    expect(await screen.findByText('No access')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Nursing station' })).toBeNull();
  });
});
