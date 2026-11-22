import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AgreementsPage } from './AgreementsPage';

const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});

const row = (extra) => ({
  product: { code: 'SUNTEK_MGT', name: 'Suntek-HRS' },
  status: 'pending',
  agreement: {
    id: 'ag-2',
    version: 2,
    title: 'Terms',
    body: 'PLACEHOLDER TEXT',
    status: 'published',
  },
  acceptance: null,
  lastAcceptedVersion: 1,
  ...extra,
});

function renderPage(canAccept, posts) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    if ((init.method ?? 'GET') === 'POST') {
      posts.push({ url: String(url), body: JSON.parse(init.body) });
      return json(201, {});
    }
    return json(200, { data: [row()], canAccept });
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AgreementsPage />
    </QueryClientProvider>,
  );
}

describe('agreements (organization owner)', () => {
  it('asks to accept a new version; Accept needs the box ticked and sends the version shown', async () => {
    const posts = [];
    renderPage(true, posts);
    expect(await screen.findByText(/changed since you accepted version 1/)).toBeInTheDocument();
    const accept = screen.getByRole('button', { name: 'Accept' });
    expect(accept).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/I have read this agreement/));
    await user.click(accept);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toMatch(/\/agreements\/ag-2\/accept$/);
    expect(posts[0].body).toEqual({ version: 2 });
  });

  it('non-owners can read but not accept', async () => {
    renderPage(false, []);
    expect(await screen.findByText('Only an organization owner can accept.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });
});
