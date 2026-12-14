import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  apiError,
  callsTo,
  fixture,
  freezeClock,
  json,
  mockApi,
  renderStaff,
} from '@/test/harness';

// Platform console (Suntek operator) with responses recorded from the real API: hospitals list,
// one hospital (counts only) and product agreements.

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}
const hospitalOf = (fx) =>
  Object.entries(fx.routes).find(([k]) => /^GET \/platform\/organizations\/[^/]+$/.test(k))[1];

describe('platform sign-in', () => {
  it('shows the API error for a wrong password', async () => {
    const { user } = await open('platform-hospitals', {
      'POST /platform/auth/refresh': () => apiError(401, 'UNAUTHENTICATED', 'No session'),
      'POST /platform/auth/login': () =>
        apiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect'),
    });
    await user.type(await screen.findByLabelText('Email'), 'platform@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email or password is incorrect')).toBeVisible();
  });
});

// Wording: the console says "client" (plan M7, D4; owner delegated the choice 2026-12-12).
describe('clients', () => {
  it('onboards a client and shows the one-time owner link', async () => {
    const { calls, user } = await open('platform-hospitals', {
      'POST /platform/organizations': () =>
        json(201, {
          organization: { id: 'o9', name: 'New Test Hospital', code: 'new-test' },
          invite: {
            url: 'http://localhost:5173/invite?token=test-token',
            expiresAt: '2026-12-01T00:00:00Z',
          },
        }),
    });
    await user.click(await screen.findByRole('button', { name: 'Onboard a client' }));
    await user.type(screen.getByLabelText('Client name'), 'New Test Hospital');
    // The code is suggested from the name; the operator may change it.
    expect(screen.getByLabelText('Client code')).toHaveValue('new-test-hospital');
    await user.clear(screen.getByLabelText('Client code'));
    await user.type(screen.getByLabelText('Client code'), 'new-test');
    await user.type(screen.getByLabelText("Owner's full name"), 'Neha Newowner');
    await user.type(screen.getByLabelText("Owner's email (their login)"), 'neha@example.test');
    await user.click(screen.getByRole('button', { name: 'Create client' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /platform/organizations')[0]?.body).toMatchObject({
        name: 'New Test Hospital',
        code: 'new-test',
      }),
    );
    expect(await screen.findByText('http://localhost:5173/invite?token=test-token')).toBeVisible();
  });

  it('suspends a client only with a reason and issues a new sign-in link', async () => {
    const { fx, calls, user } = await open('platform-hospital');
    const o = hospitalOf(fx);
    const prompt = vi
      .spyOn(window, 'prompt')
      .mockReturnValueOnce(null)
      .mockReturnValueOnce('Unpaid invoice');
    await user.click(await screen.findByRole('button', { name: 'Suspend' }));
    expect(callsTo(calls, `POST /platform/organizations/${o.id}/suspend`)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Suspend' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /platform/organizations/${o.id}/suspend`)[0]?.body).toEqual({
        reason: 'Unpaid invoice',
      }),
    );
    expect(prompt.mock.calls[0][0]).toMatch(/Everyone will be signed out/);

    await user.click(screen.getByRole('button', { name: 'New sign-in link' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /platform/organizations/${o.id}/invites`)).toHaveLength(1),
    );
  });

  it('says a reason is needed when it is left empty, and sends nothing', async () => {
    const { fx, calls, user } = await open('platform-hospital');
    const o = hospitalOf(fx);
    vi.spyOn(window, 'prompt').mockReturnValue('   ');
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await user.click(await screen.findByRole('button', { name: 'Suspend' }));
    expect(alert).toHaveBeenCalledWith('A reason is needed. Nothing was changed.');
    expect(callsTo(calls, `POST /platform/organizations/${o.id}/suspend`)).toHaveLength(0);
  });

  it('turns SMS fallback off with a reason', async () => {
    const { fx, calls, user } = await open('platform-hospital');
    const o = hospitalOf(fx);
    vi.spyOn(window, 'prompt').mockReturnValue('WhatsApp only for this client');
    await user.click(await screen.findByRole('button', { name: 'Turn off SMS fallback' }));
    await waitFor(() =>
      expect(
        callsTo(calls, `PUT /platform/organizations/${o.id}/otp-sms-fallback`)[0]?.body,
      ).toEqual({ enabled: false, reason: 'WhatsApp only for this client' }),
    );
  });

  it('changes a product subscription with a reason', async () => {
    const { fx, calls, user } = await open('platform-hospital');
    const o = hospitalOf(fx);
    await user.click((await screen.findAllByRole('button', { name: 'Change' }))[0]);
    await user.type(screen.getByLabelText('Reason (kept in the history)'), 'Pilot extended');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key.startsWith(`PUT /platform/organizations/${o.id}/subscriptions/`))
          ?.body,
      ).toMatchObject({ reason: 'Pilot extended' }),
    );
    expect(await screen.findByText(/\. Saved\.$/)).toBeVisible();
  });
});

describe('agreements', () => {
  it('publishes a draft with a reason and deletes only after confirming', async () => {
    const { fx, calls, user } = await open('platform-agreements');
    const draft = fx.routes['GET /platform/products/SUNTEK_MGT/agreements'].data[0];
    vi.spyOn(window, 'prompt').mockReturnValue('First version');
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /platform/agreements/${draft.id}/publish`)[0]?.body).toEqual({
        reason: 'First version',
      }),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: 'Delete draft' }));
    expect(callsTo(calls, `DELETE /platform/agreements/${draft.id}`)).toHaveLength(0);
  });

  it('edits a draft agreement', async () => {
    const { fx, calls, user } = await open('platform-agreements');
    const draft = fx.routes['GET /platform/products/SUNTEK_MGT/agreements'].data[0];
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const title = screen.getByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Suntek-HRS agreement (test edit)');
    await user.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /platform/agreements/${draft.id}`)[0]?.body).toMatchObject({
        title: 'Suntek-HRS agreement (test edit)',
      }),
    );
  });
});
