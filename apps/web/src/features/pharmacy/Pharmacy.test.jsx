import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional medicines and people only. Prices and the GST rate are fixtures.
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
const PHARMACIST = me('pharmacist', [
  'branches.read',
  'holidays.read',
  'patients.read',
  'pharmacy.read',
  'pharmacy.manage',
  'pharmacy.dispense',
]);
const NURSE = me('nurse', ['patients.read', 'appointments.read', 'ipd.read', 'pharmacy.read']);
const RECEPTION = me('receptionist', ['patients.read', 'appointments.read', 'billing.read']);

const item = (id, extra) => ({
  id,
  name: 'Amoxicillin',
  genericName: 'Amoxicillin trihydrate',
  form: 'capsule',
  strength: '500 mg',
  unit: 'capsule',
  reorderLevel: 20,
  salePrice: '10.00',
  active: true,
  branch: { id: 'b1', name: 'Main' },
  totalQty: 112,
  usableQty: 12,
  expiredQty: 100,
  batchesInStock: 2,
  nextExpiry: '2027-01-10',
  stockLevel: 'low',
  expiringSoon: true,
  ...extra,
});
const ITEMS = [
  item('i1'),
  item('i2', {
    name: 'Cetirizine',
    strength: '10 mg',
    unit: 'tablet',
    usableQty: 80,
    expiredQty: 0,
    stockLevel: 'ok',
    expiringSoon: false,
    nextExpiry: '2027-11-01',
  }),
];
const DETAIL = {
  ...ITEMS[0],
  batches: [
    {
      id: 'bt1',
      batchNo: 'AMX-OLD',
      expiryDate: '2026-11-01',
      qtyReceived: 100,
      qtyOnHand: 100,
      expiryStatus: 'expired',
    },
    {
      id: 'bt2',
      batchNo: 'AMX-22',
      expiryDate: '2027-01-10',
      qtyReceived: 30,
      qtyOnHand: 12,
      expiryStatus: 'expiring',
    },
  ],
};
const MOVES = [
  {
    id: 'm1',
    type: 'dispense',
    qtyChange: -5,
    qtyAfter: 12,
    reason: null,
    batch: { id: 'bt2', batchNo: 'AMX-22' },
    patient: { id: 'p1', fullName: 'Asha Patient', patientNumber: 'SR-0001' },
    billNumber: 'BILL-000007',
    actor: 'Test Staff',
    createdAt: '2026-12-05T05:00:00Z',
  },
];
const patient = { id: 'p1', fullName: 'Asha Patient', patientNumber: 'SR-0001' };
const DISPENSE = {
  id: 'd1',
  quantity: 5,
  unitPrice: '10.00',
  item: { id: 'i1', name: 'Amoxicillin', strength: '500 mg', unit: 'capsule' },
  patient,
  bill: {
    id: 'bill7',
    billNumber: 'BILL-000007',
    status: 'draft',
    taxRatePercent: '12.00',
    lineTotal: '56.00',
  },
  batches: [{ batchNo: 'AMX-22', qty: 5 }],
  dispensedAt: '2026-12-05T05:00:00Z',
};

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /pharmacy/items': () => json(200, { data: ITEMS }),
    'GET /pharmacy/items/i1': () => json(200, DETAIL),
    'GET /pharmacy/items/i1/movements': () => json(200, { data: MOVES }),
    'GET /pharmacy/dispenses': () => json(200, { data: [DISPENSE] }),
    'GET /pharmacy/alerts': () =>
      json(200, {
        days: 60,
        lowStock: [ITEMS[0]],
        expiring: [
          {
            id: 'bt2',
            batchNo: 'AMX-22',
            expiryDate: '2027-01-10',
            qtyOnHand: 12,
            item: ITEMS[0],
          },
        ],
        expired: [
          {
            id: 'bt1',
            batchNo: 'AMX-OLD',
            expiryDate: '2026-11-01',
            qtyOnHand: 100,
            item: ITEMS[0],
          },
        ],
      }),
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

describe('Pharmacy (HMS P4)', () => {
  it('a pharmacist lands on the pharmacy and sees stock levels in words', async () => {
    const calls = renderAt('/', PHARMACIST);
    expect(await screen.findByRole('heading', { name: 'Pharmacy' })).toBeTruthy();
    const row = (await screen.findByRole('link', { name: 'Amoxicillin 500 mg' })).closest('tr');
    // Plain words, not trade jargon ("In date"), for stock that has not expired (review LOW).
    expect(screen.getByRole('columnheader', { name: 'Usable stock' })).toBeTruthy();
    expect(within(row).getByText('Low stock')).toBeTruthy();
    expect(within(row).getByText(/Expires soon/)).toBeTruthy();
    expect(within(row).getByText('+ 100 expired')).toBeTruthy();
    const ok = screen.getByRole('link', { name: 'Cetirizine 10 mg' }).closest('tr');
    expect(within(ok).getByText('In stock')).toBeTruthy();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Show medicines'), 'low');
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === 'GET /pharmacy/items' && c.url.includes('status=low')),
      ).toBe(true),
    );
  });

  it('dispenses to a patient with an Idempotency-Key and shows the bill it went on', async () => {
    const calls = renderAt('/pharmacy?tab=dispense', PHARMACIST, {
      'POST /pharmacy/dispenses': () => json(201, DISPENSE),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByPlaceholderText('Name or patient number'), 'Asha');
    await user.click(await screen.findByRole('button', { name: /Asha Patient/ }));
    await screen.findByRole('option', { name: /Amoxicillin 500 mg/ });
    await user.selectOptions(screen.getByLabelText('Medicine'), 'i1');
    await user.clear(screen.getByLabelText('Quantity'));
    await user.type(screen.getByLabelText('Quantity'), '5');
    await user.click(screen.getByRole('button', { name: 'Dispense' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /pharmacy/dispenses');
      expect(post.body).toEqual({ patientId: 'p1', itemId: 'i1', quantity: 5 });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
    expect(await screen.findByText(/Added to bill/)).toBeTruthy();
    expect(screen.getAllByText(/BILL-000007/).length).toBeGreaterThan(0);
    expect(screen.getByText(/incl\. 12\.00 % GST/)).toBeTruthy();
  });

  it('receives a new batch', async () => {
    const calls = renderAt('/pharmacy?tab=receive', PHARMACIST, {
      'POST /pharmacy/items/i2/batches': () =>
        json(201, { item: { ...ITEMS[1], batches: [] }, batchId: 'bt9' }),
    });
    const user = userEvent.setup();
    await screen.findByRole('option', { name: 'Cetirizine 10 mg' });
    await user.selectOptions(screen.getByLabelText('Medicine'), 'i2');
    await user.type(screen.getByLabelText('Batch number'), 'CTZ-31');
    await user.type(screen.getByLabelText('Expiry date'), '2028-03-31');
    await user.type(screen.getByLabelText('Quantity (units)'), '200');
    await user.type(screen.getByLabelText(/Cost per unit/), '1.8');
    await user.click(screen.getByRole('button', { name: 'Receive stock' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /pharmacy/items/i2/batches')?.body).toEqual({
        batchNo: 'CTZ-31',
        expiryDate: '2028-03-31',
        quantity: 200,
        purchaseCost: '1.80',
      }),
    );
    expect(await screen.findByText(/200 received in batch CTZ-31/)).toBeTruthy();
  });

  it('item detail: batches by expiry, the ledger, and an adjustment with a reason', async () => {
    const calls = renderAt('/pharmacy/items/i1', PHARMACIST, {
      'POST /pharmacy/batches/bt2/adjust': () => json(200, DETAIL),
    });
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'Amoxicillin 500 mg' })).toBeTruthy();
    const old = screen.getByText('AMX-OLD').closest('tr');
    expect(within(old).getByText(/Expired/)).toBeTruthy();
    expect(within(old).getByRole('button', { name: 'Write off batch AMX-OLD' })).toBeTruthy();
    expect(await screen.findByText(/Asha Patient · SR-0001 · BILL-000007/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Adjust batch AMX-22' }));
    await user.type(screen.getByLabelText('Change (units)'), '-2');
    await user.type(screen.getByLabelText('Reason'), 'Strips damaged');
    await user.click(screen.getByRole('button', { name: 'Save adjustment' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /pharmacy/batches/bt2/adjust');
      expect(post.body).toEqual({ change: -2, reason: 'Strips damaged' });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
  });

  it('alerts list low stock, expiring and expired batches', async () => {
    renderAt('/pharmacy?tab=alerts', PHARMACIST);
    expect(await screen.findByText('Low stock (1)')).toBeTruthy();
    expect(screen.getByText('Expiring within 60 days (1)')).toBeTruthy();
    expect(screen.getByText('Expired, still on the shelf (1)')).toBeTruthy();
    expect(screen.getByText('AMX-OLD')).toBeTruthy();
  });

  it('a nurse reads stock but cannot dispense, receive or adjust', async () => {
    renderAt('/pharmacy', NURSE);
    expect(await screen.findByRole('link', { name: 'Amoxicillin 500 mg' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Dispense' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Receive stock' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add medicine' })).toBeNull();
  });

  it('a nurse sees no stock actions on an item', async () => {
    renderAt('/pharmacy/items/i1', NURSE);
    expect(await screen.findByRole('heading', { name: 'Amoxicillin 500 mg' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Adjust batch/ })).toBeNull();
    expect(screen.queryByText('Receive stock (new batch)')).toBeNull();
  });

  it('reception has no pharmacy page', async () => {
    renderAt('/pharmacy', RECEPTION);
    expect(await screen.findByText('No access')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Amoxicillin 500 mg' })).toBeNull();
  });
});
