import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProductsCard } from './ProductsCard';

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const product = (code, name, status = 'active') => ({
  code,
  name,
  description: '',
  category: 'x',
  status,
  version: '1',
});
const entitlement = (p, extra = {}) => ({
  product: p,
  status: 'none',
  effectiveStatus: 'none',
  hasAccess: false,
  startsAt: null,
  expiresAt: null,
  graceUntil: null,
  reason: null,
  version: 0,
  updatedAt: null,
  allowedStatuses: p.status === 'active' ? ['trial', 'active'] : [],
  ...extra,
});

describe('platform console: products and subscriptions', () => {
  it('shows each product status and saves a change with the version check', async () => {
    const puts = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
      if ((init.method ?? 'GET') === 'GET') {
        return json(200, {
          data: [
            entitlement(product('SUNTEK_MGT', 'Suntek-HRS'), {
              status: 'active',
              effectiveStatus: 'active',
              hasAccess: true,
              startsAt: '2026-12-14T02:02:00Z',
              version: 3,
              allowedStatuses: ['active', 'grace_period', 'suspended', 'cancelled', 'none'],
            }),
            entitlement(product('SUNTEK_OPS', 'Suntek-OPR')),
            entitlement(product('SUNTEK_TRANSPORT', 'Suntek-transport', 'planned')),
          ],
          history: [],
        });
      }
      puts.push({ url: String(url), body: JSON.parse(init.body) });
      return json(200, {});
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProductsCard orgId="org-1" />
      </QueryClientProvider>,
    );
    const mgt = (await screen.findByText('Suntek-HRS')).closest('li');
    expect(within(mgt).getByText('Active')).toBeInTheDocument();
    // Dates read as "14 Dec 2026, 7:32 am" (India time), not "14/12/2026, 7:32:00 am".
    expect(
      within(mgt).getByText(/From 14 Dec 2026, 7:32\sam · until no end date/),
    ).toBeInTheDocument();
    const transport = screen.getByText('Suntek-transport').closest('li');
    expect(within(transport).queryByRole('button', { name: 'Change' })).toBeNull();
    expect(within(transport).getByText(/cannot be assigned yet/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(within(mgt).getByRole('button', { name: 'Change' }));
    await user.selectOptions(within(mgt).getByLabelText('Status'), 'suspended');
    await user.type(within(mgt).getByLabelText('Reason (kept in the history)'), 'Unpaid invoice');
    await user.click(within(mgt).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].url).toMatch(/\/platform\/organizations\/org-1\/subscriptions\/SUNTEK_MGT$/);
    expect(puts[0].body).toMatchObject({
      status: 'suspended',
      reason: 'Unpaid invoice',
      expectedVersion: 3,
    });
  });
});
