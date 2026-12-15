import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional data only. Rates here are fixtures, not real GST rates.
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
  'appointments.read',
  'ipd.read',
  'billing.read',
  'billing.manage',
  'billing.pay',
]);
const DOCTOR = me('doctor', ['patients.read', 'appointments.read', 'billing.read']);
const NURSE = me('nurse', ['patients.read', 'appointments.read', 'ipd.read']);
const OWNER = me('organization_owner', [
  'branches.read',
  'billing.read',
  'billing.manage',
  'billing.pay',
  'tax_rules.manage',
]);

const patient = { id: 'p1', fullName: 'Asha Patient', patientNumber: 'SR-0001' };
const line = (id, extra) => ({
  id,
  category: 'consultation',
  description: 'OPD consultation',
  serviceDate: '2026-12-05',
  quantity: '1.00',
  unitPrice: '500.00',
  taxableAmount: '500.00',
  taxRuleId: 'r1',
  taxRatePercent: '0.00',
  taxAmount: '0.00',
  lineTotal: '500.00',
  ...extra,
});
const BILL = {
  id: 'bill1',
  billNumber: 'BILL-000001',
  status: 'draft',
  patient,
  branch: { id: 'b1', name: 'Main' },
  admission: null,
  subtotalAmount: '1500.00',
  taxAmount: '12.00',
  totalAmount: '1512.00',
  paidAmount: '0.00',
  balanceAmount: '1512.00',
  createdAt: '2026-12-05T05:00:00Z',
  finalizedAt: null,
  lines: [
    line('l1'),
    line('l2', {
      category: 'pharmacy',
      description: 'Paracetamol strip',
      unitPrice: '100.00',
      taxableAmount: '100.00',
      taxRatePercent: '12.00',
      taxAmount: '12.00',
      lineTotal: '112.00',
    }),
  ],
  taxSummary: [
    { ratePercent: '0.00', taxableAmount: '1400.00', taxAmount: '0.00' },
    { ratePercent: '12.00', taxableAmount: '100.00', taxAmount: '12.00' },
  ],
  payments: [],
};
const FINAL = { ...BILL, status: 'finalized', finalizedAt: '2026-12-05T06:00:00Z' };
const RULES = [
  {
    id: 'r1',
    category: 'pharmacy',
    jurisdiction: 'IN',
    ratePercent: '12.00',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    sourceReference: 'Fixture source',
    approvalStatus: 'approved',
  },
];

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /billing/bills': () => json(200, { data: [BILL] }),
    'GET /billing/bills/bill1': () => json(200, BILL),
    'GET /billing/tax-rules': () => json(200, { data: RULES }),
    'GET /branches': () => json(200, { data: [{ id: 'b1', name: 'Main' }] }),
    'GET /patients': () => json(200, { data: [patient], total: 1 }),
    'GET /ipd/admissions': () => json(200, { data: [] }),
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

describe('Billing & payments (HMS P3)', () => {
  it('reception lists bills with status in words and filters them', async () => {
    const calls = renderAt('/billing', RECEPTION);
    const user = userEvent.setup();
    expect(await screen.findByRole('link', { name: 'BILL-000001' })).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getAllByText('₹1,512').length).toBe(2);
    await user.selectOptions(screen.getByLabelText('Show bills'), 'paid');
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === 'GET /billing/bills' && c.url.includes('status=paid')),
      ).toBe(true),
    );
  });

  it('the list opens with what is due and shows 25 bills first (review 2026-12-15)', async () => {
    const bills = Array.from({ length: 27 }, (_, i) => ({
      ...BILL,
      id: `bill${i}`,
      billNumber: `BILL-${String(i).padStart(6, '0')}`,
      status: i < 20 ? 'draft' : i < 25 ? 'finalized' : 'partially_paid',
      balanceAmount: i < 25 ? '100.50' : '1000.00',
    }));
    renderAt('/billing', RECEPTION, { 'GET /billing/bills': () => json(200, { data: bills }) });
    expect(
      await screen.findByText('27 bills · 20 drafts · 5 unpaid · 2 part paid · ₹4,512.50 due'),
    ).toBeVisible();
    expect(screen.getAllByRole('link', { name: /^BILL-/ })).toHaveLength(25);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show more (2 not shown)' }));
    expect(screen.getAllByRole('link', { name: /^BILL-/ })).toHaveLength(27);
  });

  it('reception opens a new bill for a patient', async () => {
    const calls = renderAt('/billing', RECEPTION, {
      'POST /billing/bills': () => json(201, BILL),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New bill' }));
    await user.type(screen.getByPlaceholderText('Name or patient number'), 'Asha');
    await user.click(await screen.findByRole('button', { name: /Asha Patient/ }));
    await user.click(screen.getByRole('button', { name: 'Open bill' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /billing/bills')?.body).toEqual({
        patientId: 'p1',
        branchId: 'b1',
      }),
    );
  });

  it('adds a charge (GST comes from the rule) and finalizes a draft', async () => {
    const calls = renderAt('/billing/bills/bill1', RECEPTION, {
      'POST /billing/bills/bill1/lines': () => json(201, BILL),
      'POST /billing/bills/bill1/finalize': () => json(200, FINAL),
    });
    const user = userEvent.setup();
    expect(await screen.findByText('Bill BILL-000001')).toBeTruthy();
    expect(screen.getByText('Paracetamol strip')).toBeTruthy();
    // No payment while it is a draft.
    expect(screen.queryByText('Record a payment')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Type'), 'bed');
    await user.type(screen.getByLabelText('Description'), 'General ward bed');
    await user.clear(screen.getByLabelText('Quantity'));
    await user.type(screen.getByLabelText('Quantity'), '2');
    await user.type(screen.getByLabelText(/Price per unit/), '1500.5');
    await user.click(screen.getByRole('button', { name: 'Add charge' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /billing/bills/bill1/lines')?.body).toEqual({
        category: 'bed',
        description: 'General ward bed',
        quantity: '2',
        unitPrice: '1500.50',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Finalize bill' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /billing/bills/bill1/finalize')).toBe(true),
    );
  });

  it('records a payment on a finalized bill with an Idempotency-Key', async () => {
    const calls = renderAt('/billing/bills/bill1', RECEPTION, {
      'GET /billing/bills/bill1': () => json(200, FINAL),
      'POST /billing/bills/bill1/payments': () =>
        json(201, { payment: { id: 'pay1' }, bill: { ...FINAL, status: 'partially_paid' } }),
    });
    const user = userEvent.setup();
    const amount = await screen.findByLabelText('Amount (₹)');
    expect(screen.queryByText('Add a charge')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    await user.clear(amount);
    await user.type(amount, '500');
    await user.selectOptions(screen.getByLabelText('Paid by'), 'upi');
    await user.type(screen.getByLabelText('Reference (optional)'), 'UPI-1234');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /billing/bills/bill1/payments');
      expect(post.body).toEqual({ amount: '500.00', method: 'upi', reference: 'UPI-1234' });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
  });

  it('a doctor reads a bill but has no billing actions; a nurse has no billing page', async () => {
    renderAt('/billing/bills/bill1', DOCTOR, {
      'GET /billing/bills/bill1': () => json(200, FINAL),
    });
    expect(await screen.findByText('Bill BILL-000001')).toBeTruthy();
    expect(screen.queryByText('Record a payment')).toBeNull();
    expect(screen.queryByText('Cancel bill')).toBeNull();
    expect(screen.queryByText('Add a charge')).toBeNull();
  });

  it('a nurse is refused the billing page', async () => {
    renderAt('/billing', NURSE);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'BILL-000001' })).toBeNull());
    expect(screen.queryByRole('heading', { name: 'Billing & payments' })).toBeNull();
  });

  it('the printable view shows the lines, GST by rate and totals', async () => {
    renderAt('/billing/bills/bill1/print', RECEPTION, {
      'GET /billing/bills/bill1': () => json(200, FINAL),
    });
    expect(await screen.findByText('Bill BILL-000001')).toBeTruthy();
    expect(screen.getByText('GST by rate')).toBeTruthy();
    expect(screen.getByText('12.00 % · ₹12')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print / save as PDF' })).toBeTruthy();
  });

  it('the printable view lists each payment with its reference and date', async () => {
    const payment = {
      id: 'p1',
      amount: '50.00',
      method: 'upi',
      reference: 'UPI-TEST-0001',
      receivedAt: '2026-12-05T07:00:00Z',
      receivedBy: 'Rita Reception',
    };
    renderAt('/billing/bills/bill1/print', RECEPTION, {
      'GET /billing/bills/bill1': () => json(200, { ...FINAL, payments: [payment] }),
    });
    // Reference and when it was received (IST), so the paper bill can be matched to a payment.
    expect(await screen.findByText(/₹50 UPI · UPI-TEST-0001 · 5 Dec 2026, 12:30/)).toBeTruthy();
  });

  it('tax rules: billing staff read them; an owner adds a draft', async () => {
    renderAt('/billing/tax-rules', RECEPTION);
    expect(await screen.findByText('Fixture source')).toBeTruthy();
    expect(screen.queryByText('Add a tax rule (draft)')).toBeNull();
  });

  it('an owner drafts a tax rule with its source', async () => {
    const calls = renderAt('/billing/tax-rules', OWNER, {
      'POST /billing/tax-rules': () => json(201, { ...RULES[0], id: 'r2' }),
    });
    const user = userEvent.setup();
    await screen.findByText('Add a tax rule (draft)');
    await user.selectOptions(screen.getByLabelText('Charge type'), 'other');
    await user.type(screen.getByLabelText('GST rate (%)'), '18');
    await user.type(screen.getByLabelText('From'), '2026-04-01');
    await user.type(screen.getByLabelText('Source reference'), 'Adviser note 2026-03');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /billing/tax-rules')?.body).toEqual({
        category: 'other',
        ratePercent: '18',
        effectiveFrom: '2026-04-01',
        effectiveTo: null,
        sourceReference: 'Adviser note 2026-03',
      }),
    );
  });
});
