import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { MessagesPage, MyMessagesPage, ReadBy } from './MessagesPages';
import { tokenStore } from '@/lib/api-client';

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

describe('messages: department, priority and read status', () => {
  it('a department manager sends an important message to their department', async () => {
    const calls = mockApi({
      'GET /messages/options': () =>
        json(200, {
          categories: ['general'],
          wide: false,
          team: [],
          people: [{ id: 'e1', fullName: 'Anil Nursing', employeeNumber: 'EMP-1' }],
          departments: [{ id: 'd1', name: 'Nursing' }],
          branches: [],
          smsAlertAvailable: false,
        }),
      'GET /messages/sent': () => json(200, { data: [] }),
      'POST /messages': () => json(201, { id: 'm1', recipients: 4 }),
    });
    wrap(<MessagesPage />);
    const user = userEvent.setup();
    // Review M4: the page title is the menu label.
    expect(screen.getByRole('heading', { level: 1, name: 'Send messages' })).toBeVisible();
    expect(await screen.findByRole('option', { name: 'My department (Nursing)' })).toBeTruthy();
    await user.type(screen.getByLabelText('Title'), 'Ward meeting');
    await user.type(screen.getByLabelText('Message'), 'At 4 pm today.');
    await user.selectOptions(screen.getByLabelText('Priority'), 'important');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /messages')?.body).toMatchObject({
        audience: { type: 'department', departmentId: 'd1' },
        priority: 'important',
      }),
    );
  });

  it('the inbox marks important messages', async () => {
    mockApi({
      'GET /me/messages': () =>
        json(200, {
          unread: 1,
          data: [
            {
              id: 'm1',
              category: 'general',
              title: 'Ward meeting',
              body: 'x',
              sender: 'Dina',
              priority: 'important',
              createdAt: '2026-11-22T05:00:00Z',
              readAt: null,
            },
          ],
        }),
    });
    wrap(<MyMessagesPage />);
    expect(await screen.findByText('Important')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'My messages' })).toBeVisible();
  });

  it('the sender sees who has read it', async () => {
    mockApi({
      'GET /messages/sent/m1/recipients': () =>
        json(200, {
          data: [
            { employee: { id: 'e2', fullName: 'Bina' }, readAt: null, smsStatus: null },
            {
              employee: { id: 'e1', fullName: 'Anil' },
              readAt: '2026-11-22T06:00:00Z',
              smsStatus: 'sent',
            },
          ],
        }),
    });
    wrap(<ReadBy messageId="m1" />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Who has read it' }));
    expect(await screen.findByText('not read yet')).toBeTruthy();
    expect(screen.getByText(/^read /)).toBeTruthy();
  });
});
