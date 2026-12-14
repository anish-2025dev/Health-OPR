import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional tests, ranges and people only.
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
const LAB_TECH = me('lab_technician', [
  'branches.read',
  'holidays.read',
  'patients.read',
  'lab.read',
  'lab.results',
  'lab.process',
  'lab.release',
]);
const RECEPTION = me('receptionist', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'appointments.manage',
  'queue.manage',
  'billing.read',
  'lab.read',
  'lab.order',
]);
const MANAGER = me('clinic_manager', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'lab.read',
  'lab.results',
  'lab.order',
  'lab.process',
  'lab.release',
  'lab.manage',
]);
const PHARMACIST = me('pharmacist', ['patients.read', 'pharmacy.read']);

const PARAMS = [
  {
    id: 'p1',
    position: 1,
    name: 'Haemoglobin',
    unit: 'g/dL',
    valueType: 'numeric',
    refLow: '13.0000',
    refHigh: '17.0000',
    refText: '13.0–17.0',
  },
  {
    id: 'p2',
    position: 2,
    name: 'Smear',
    unit: null,
    valueType: 'text',
    refLow: null,
    refHigh: null,
    refText: 'Normocytic',
  },
];
const CBC = {
  id: 't1',
  code: 'CBC',
  name: 'Complete blood count',
  kind: 'lab',
  sampleType: 'Blood (EDTA)',
  modality: null,
  price: '350.00',
  active: true,
  branch: null,
  parameters: PARAMS,
};
const XRAY = {
  id: 't2',
  code: 'XR-CHEST',
  name: 'X-ray chest PA',
  kind: 'radiology',
  sampleType: null,
  modality: 'xray',
  price: '450.00',
  active: true,
  branch: null,
  parameters: [],
};
const patient = { id: 'pa1', fullName: 'Asha Patient', patientNumber: 'SR-0001' };
const order = (id, extra) => ({
  id,
  kind: 'lab',
  status: 'ordered',
  priority: 'routine',
  price: '350.00',
  test: { id: 't1', code: 'CBC', name: 'Complete blood count', sampleType: 'Blood (EDTA)' },
  patient,
  branch: { id: 'b1', name: 'Main' },
  orderedBy: 'Dr Test',
  orderedAt: '2026-12-06T04:00:00Z',
  bill: { id: 'bill7', billNumber: 'BILL-000007', status: 'draft', lineTotal: '350.00' },
  actions: ['collect', 'cancel'],
  hasResult: false,
  abnormalCount: 0,
  ...extra,
});
const RESULT = {
  values: [
    {
      parameterId: 'p1',
      name: 'Haemoglobin',
      unit: 'g/dL',
      refLow: '13.0000',
      refHigh: '17.0000',
      refText: '13.0–17.0',
      value: '10.2',
      flag: 'low',
      abnormal: true,
    },
    {
      parameterId: 'p2',
      name: 'Smear',
      unit: null,
      refText: 'Normocytic',
      refLow: null,
      refHigh: null,
      value: 'Normocytic',
      flag: null,
      abnormal: false,
    },
  ],
  comment: null,
};
const ORDERS = [
  order('o1', { priority: 'urgent' }),
  order('o2', {
    status: 'released',
    actions: [],
    hasResult: true,
    abnormalCount: 1,
    result: RESULT,
  }),
];

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /lab/orders': () => json(200, { data: ORDERS, counts: { ordered: 1, released: 1 } }),
    'GET /lab/orders/o1': () => json(200, ORDERS[0]),
    'GET /lab/orders/o2': () => json(200, ORDERS[1]),
    'GET /lab/tests': () => json(200, { data: [CBC, XRAY] }),
    'GET /lab/tests/t1': () => json(200, CBC),
    'GET /branches': () => json(200, { data: [{ id: 'b1', name: 'Main' }] }),
    'GET /patients': () => json(200, { data: [patient], total: 1 }),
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

describe('Lab & radiology (HMS P5)', () => {
  it('a lab technician lands on the worklist; status, priority and flags are words', async () => {
    const calls = renderAt('/', LAB_TECH);
    expect(await screen.findByRole('heading', { name: 'Lab & radiology' })).toBeTruthy();
    const [urgent, released] = await screen.findAllByRole('link', { name: 'Complete blood count' });
    const row = urgent.closest('tr');
    expect(within(row).getByText('Urgent')).toBeTruthy();
    expect(within(row).getByText('Ordered')).toBeTruthy();
    expect(within(released.closest('tr')).getByText('Released')).toBeTruthy();
    expect(within(released.closest('tr')).getByText('1 abnormal')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'New order' })).toBeNull();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Show orders'), 'released');
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === 'GET /lab/orders' && c.url.includes('status=released')),
      ).toBe(true),
    );
  });

  it('reception orders tests with an Idempotency-Key and sees the bill', async () => {
    const calls = renderAt('/lab?tab=order', RECEPTION, {
      'POST /lab/orders': () => json(201, { data: [order('o9'), order('o10')] }),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByPlaceholderText('Name or patient number'), 'Asha');
    await user.click(await screen.findByRole('button', { name: /Asha Patient/ }));
    await user.click(await screen.findByRole('checkbox', { name: /Complete blood count/ }));
    await user.click(screen.getByRole('checkbox', { name: /X-ray chest PA/ }));
    expect(screen.getByText(/2 chosen, ₹800/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Priority'), 'urgent');
    await user.click(screen.getByRole('button', { name: 'Order tests' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /lab/orders');
      expect(post.body).toEqual({
        patientId: 'pa1',
        branchId: 'b1',
        testIds: ['t1', 't2'],
        priority: 'urgent',
      });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
    expect(await screen.findByText(/Ordered 2 tests for Asha Patient/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'BILL-000007' })).toBeTruthy();
  });

  it('reception sees the status of a result but not its values', async () => {
    renderAt('/lab/orders/o2', { ...RECEPTION });
    expect(await screen.findByRole('heading', { name: 'Complete blood count' })).toBeTruthy();
    expect(screen.getByText(/shown to clinical and lab staff only/)).toBeTruthy();
    expect(screen.queryByText('Haemoglobin')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Collect sample' })).toBeNull();
  });

  it('a lab technician collects the sample', async () => {
    const calls = renderAt('/lab/orders/o1', LAB_TECH, {
      'POST /lab/orders/o1/collect': () => json(200, order('o1', { status: 'sample_collected' })),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Collect sample' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /lab/orders/o1/collect')).toBe(true),
    );
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull();
  });

  it('after collection the next step says what it starts', async () => {
    const calls = renderAt('/lab/orders/o1', LAB_TECH, {
      'GET /lab/orders/o1': () =>
        json(200, order('o1', { status: 'sample_collected', actions: ['start', 'cancel'] })),
      'POST /lab/orders/o1/start': () => json(200, order('o1', { status: 'in_progress' })),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start processing' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /lab/orders/o1/start')).toBe(true),
    );
  });

  it('enters lab values: the flag shows as a word while typing', async () => {
    ORDERS[0] = order('o1', { status: 'in_progress', actions: ['result'] });
    const calls = renderAt('/lab/orders/o1', LAB_TECH, {
      'PUT /lab/orders/o1/result': () =>
        json(200, order('o1', { status: 'resulted', actions: ['result', 'release'] })),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Haemoglobin'), '10.2');
    expect(screen.getByText('Low')).toBeTruthy();
    await user.type(screen.getByLabelText('Smear'), 'Target cells');
    await user.click(screen.getByRole('checkbox', { name: 'Abnormal' }));
    // The checkbox label and the flag badge.
    expect(screen.getAllByText('Abnormal')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PUT /lab/orders/o1/result')?.body).toEqual({
        values: [
          { parameterId: 'p1', value: '10.2' },
          { parameterId: 'p2', value: 'Target cells', abnormal: true },
        ],
        comment: null,
      }),
    );
    ORDERS[0] = order('o1', { priority: 'urgent' });
  });

  it('asks before releasing a result, because a released result cannot be changed', async () => {
    const resulted = order('o1', {
      status: 'resulted',
      actions: ['result', 'release'],
      hasResult: true,
      result: RESULT,
    });
    const calls = renderAt('/lab/orders/o1', LAB_TECH, {
      'GET /lab/orders/o1': () => json(200, resulted),
      'POST /lab/orders/o1/release': () => json(200, { ...resulted, status: 'released' }),
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release result' }));
    expect(confirm).toHaveBeenCalledWith(
      'Release this result? It cannot be changed after release; a correction needs a new order.',
    );
    expect(calls.some((c) => c.key === 'POST /lab/orders/o1/release')).toBe(false);
    confirm.mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Release result' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /lab/orders/o1/release')).toBe(true),
    );
  });

  it('shows who entered the result, also when asking to release it', async () => {
    const result = { ...RESULT, enteredBy: 'Lata Lab', enteredAt: '2026-12-06T06:00:00Z' };
    const resulted = order('o1', {
      status: 'resulted',
      actions: ['release'],
      hasResult: true,
      result,
    });
    renderAt('/lab/orders/o1', LAB_TECH, { 'GET /lab/orders/o1': () => json(200, resulted) });
    expect(await screen.findByText(/^Entered by Lata Lab · 6 Dec 2026/)).toBeTruthy();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Release result' }));
    expect(confirm).toHaveBeenCalledWith(
      'Release this result entered by Lata Lab? It cannot be changed after release; a correction needs a new order.',
    );
  });

  it('a released result shows flags in words and cannot be edited', async () => {
    renderAt('/lab/orders/o2', LAB_TECH);
    expect(await screen.findByText('Released result')).toBeTruthy();
    const row = screen.getByText('Haemoglobin').closest('tr');
    expect(within(row).getByText('Low')).toBeTruthy();
    expect(screen.getByText(/cannot be changed/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save result' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Release result' })).toBeNull();
  });

  it('writes a radiology report', async () => {
    const rad = order('o3', {
      kind: 'radiology',
      status: 'in_progress',
      actions: ['result'],
      test: { id: 't2', code: 'XR-CHEST', name: 'X-ray chest PA', modality: 'xray' },
    });
    const calls = renderAt('/lab/orders/o3', LAB_TECH, {
      'GET /lab/orders/o3': () => json(200, rad),
      'PUT /lab/orders/o3/result': () => json(200, { ...rad, status: 'resulted' }),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Findings'), 'Clear lung fields.');
    await user.type(screen.getByLabelText('Impression'), 'No active disease.');
    await user.click(screen.getByRole('button', { name: 'Save report' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PUT /lab/orders/o3/result')?.body).toEqual({
        findings: 'Clear lung fields.',
        impression: 'No active disease.',
      }),
    );
  });

  it('a clinic manager adds a test with result fields', async () => {
    const calls = renderAt('/lab?tab=tests', MANAGER, {
      'POST /lab/tests': () => json(201, CBC),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add test' }));
    await user.type(screen.getByLabelText(/^Code/), 'fbs');
    await user.type(screen.getByLabelText('Name'), 'Fasting blood sugar');
    await user.type(screen.getByLabelText('Price (₹)'), '120');
    await user.type(screen.getByLabelText('Field 1 name'), 'Glucose');
    await user.type(screen.getByLabelText('Field 1 unit'), 'mg/dL');
    await user.type(screen.getByLabelText('Field 1 low'), '70');
    await user.type(screen.getByLabelText('Field 1 high'), '99');
    await user.click(screen.getByRole('button', { name: 'Save test' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /lab/tests')?.body).toEqual({
        code: 'FBS',
        name: 'Fasting blood sugar',
        kind: 'lab',
        price: '120.00',
        sampleType: null,
        parameters: [
          {
            name: 'Glucose',
            unit: 'mg/dL',
            valueType: 'numeric',
            refLow: '70',
            refHigh: '99',
            refText: null,
          },
        ],
      }),
    );
  });

  it('a pharmacist has no lab page', async () => {
    renderAt('/lab', PHARMACIST);
    expect(await screen.findByText('No access')).toBeTruthy();
  });
});
