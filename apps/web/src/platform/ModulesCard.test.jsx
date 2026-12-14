import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ModulesCard } from './ModulesCard';

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

afterEach(() => vi.restoreAllMocks());

describe('platform console: modules that need a review (D1)', () => {
  it('shows both modules off and switches one on with a reason', async () => {
    const puts = [];
    let nursing = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
      if ((init.method ?? 'GET') === 'PUT') {
        puts.push({ url: String(url), body: JSON.parse(init.body) });
        nursing = true;
      }
      return json(200, {
        data: [
          { code: 'nursing', label: 'Nursing station', enabled: nursing },
          { code: 'clinical', label: 'Consultation notes and prescriptions', enabled: false },
        ],
      });
    });
    const user = userEvent.setup();
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ModulesCard orgId="org-1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Nursing station')).toBeTruthy();
    expect(screen.getAllByText('Off')).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: 'Switch on…' })[0]);
    const submit = screen.getByRole('button', { name: 'Switch on' });
    expect(submit).toBeDisabled(); // a reason is required
    await user.type(screen.getByLabelText(/Reason/), 'DPDP review passed');
    await user.click(submit);

    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].url).toMatch(/\/platform\/organizations\/org-1\/modules\/nursing$/);
    expect(puts[0].body).toEqual({ enabled: true, reason: 'DPDP review passed' });
    expect(await screen.findByText('On')).toBeTruthy();
    expect(await screen.findByText('Nursing station: switched on.')).toBeTruthy();
  });
});
