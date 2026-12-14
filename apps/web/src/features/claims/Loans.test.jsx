import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoanPayoutsPage, LoanSettingsCard, PaymentLine } from './LoanPages';

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const wrap = (ui) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
function mockApi(routes) {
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
afterEach(() => vi.restoreAllMocks());

const ROW = {
  id: 'c1',
  claimType: 'loan',
  employee: { fullName: 'Wendy Worker', employeeNumber: 'EMP-0002' },
  approvedAmount: '1000000',
  approvedMonths: 3,
  instalmentAmount: '333333',
  approvedAt: '2026-11-01T05:00:00Z',
  approvedBy: 'Hari HR',
  status: 'awaiting_payment',
  expectedPaymentDate: null,
  paidOn: null,
  reference: null,
  repaymentStartsOn: null,
};

describe('Finance: loan payouts', () => {
  it('records the payment after confirmation', async () => {
    const calls = mockApi({
      'GET /hr/claims/payouts': () => json(200, { data: [ROW] }),
      'POST /hr/claims/c1/payout': () => json(200, { status: 'paid' }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    wrap(<LoanPayoutsPage />);
    expect(await screen.findByText(/₹3,333.33 a month for 3 months/)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Payment details' }));
    const pay = screen.getByRole('button', { name: 'Record payment' });
    expect(pay).toBeDisabled();
    await user.type(screen.getByLabelText('Paid on'), '2026-11-20');
    await user.type(screen.getByLabelText('Bank reference'), 'UTR-FAKE-1');
    await user.click(pay);
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /hr/claims/c1/payout')?.body).toEqual({
        paidOn: '2026-11-20',
        reference: 'UTR-FAKE-1',
      }),
    );
    expect(await screen.findByText('Payment recorded: ₹10,000 to Wendy Worker.')).toBeTruthy();
  });

  it('says what is empty for each filter', async () => {
    mockApi({ 'GET /hr/claims/payouts': () => json(200, { data: [] }) });
    wrap(<LoanPayoutsPage />);
    expect(await screen.findByText('Nothing waiting for payment.')).toBeTruthy();
  });
});

describe('owner: loan settings', () => {
  it('needs a limit before switching loans on, then saves in paise', async () => {
    const calls = mockApi({
      'GET /hr/claims/loan-settings': () =>
        json(200, {
          loans: { enabled: false, hrLimit: null },
          advances: { enabled: false, hrLimit: null },
          canChange: true,
        }),
      'PUT /hr/claims/loan-settings': () =>
        json(200, {
          loans: { enabled: true, hrLimit: '5000000' },
          advances: { enabled: false, hrLimit: null },
          canChange: true,
        }),
    });
    wrap(<LoanSettingsCard />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Employee loans'), 'on');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled(); // no limit yet
    await user.type(screen.getAllByLabelText('Most HR can approve (₹)')[0], '50000');
    await user.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PUT /hr/claims/loan-settings')?.body).toEqual({
        loans: { enabled: true, hrLimit: '5000000' },
        advances: { enabled: false, hrLimit: null },
      }),
    );
  });

  it('is read-only for someone who is not the owner', async () => {
    mockApi({
      'GET /hr/claims/loan-settings': () =>
        json(200, {
          loans: { enabled: true, hrLimit: '5000000' },
          advances: { enabled: false, hrLimit: null },
          canChange: false,
        }),
    });
    wrap(<LoanSettingsCard />);
    expect(await screen.findByText(/Only an organization owner can change/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByLabelText('Employee loans')).toBeDisabled();
  });
});

describe('employee: payment status', () => {
  it('shows paid date, monthly deduction and start month', () => {
    render(
      <PaymentLine
        claim={{
          instalmentAmount: '333333',
          approvedMonths: 3,
          payment: {
            status: 'paid',
            paidOn: '2026-01-20',
            reference: 'UTR-1',
            repaymentStartsOn: '2026-02-01',
          },
        }}
      />,
    );
    expect(
      screen.getByText(/₹3,333.33 a month from salary for 3 months, starting February 2026/),
    ).toBeTruthy();
  });
});
