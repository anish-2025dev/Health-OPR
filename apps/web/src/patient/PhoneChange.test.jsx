import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PhoneChangeCard } from './PhoneChange';
import { setPatientToken } from './patient-api';

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
afterEach(() => vi.restoreAllMocks());

function setup(verifyResponses) {
  const calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '');
    calls.push({ path, body: init.body ? JSON.parse(init.body) : undefined });
    if (path === '/patient/phone/request')
      return json(202, { sentTo: '+91 ••••••0002', expiresInSeconds: 300 });
    if (path === '/patient/phone/verify') return verifyResponses.shift()();
    return json(404, { error: { code: 'NOT_MOCKED', message: path } });
  });
  setPatientToken('t');
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PhoneChangeCard currentPhone="+91 ••••••0001" />
    </QueryClientProvider>,
  );
  return calls;
}

describe('patient: change phone number', () => {
  it('walks through sent → incorrect → expired → verified, replacing the old number by default', async () => {
    const calls = setup([
      () => json(400, { error: { code: 'OTP_INVALID', message: 'x' } }),
      () => json(400, { error: { code: 'OTP_EXPIRED', message: 'x' } }),
      () => json(200, { phone: '+91 ••••••0002', verified: true, clinics: 1 }),
    ]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Change number' }));
    expect(screen.getByText(/Not verified yet/)).toBeTruthy();
    await user.type(screen.getByLabelText('New mobile number'), '9855000002');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText(/Verification pending/)).toBeTruthy();

    await user.type(screen.getByLabelText('6-digit code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify new number' }));
    expect(await screen.findByText(/Incorrect code/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Verify new number' }));
    expect(await screen.findByText(/This code has expired/)).toBeTruthy();
    // An expired code needs a new one: the main button now sends a code.
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/patient/phone/request')).toHaveLength(2),
    );

    await user.clear(screen.getByLabelText('6-digit code'));
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify new number' }));
    expect(await screen.findByText(/Verified. Your number is now/)).toBeTruthy();
    expect(calls.filter((c) => c.path === '/patient/phone/verify').at(-1).body).toEqual({
      phone: '9855000002',
      code: '123456',
      removeOldNumber: true,
    });
  });

  it('keeps the old number when the patient unticks "remove"', async () => {
    const calls = setup([() => json(200, { phone: '+91 ••••••0002', verified: true })]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Change number' }));
    await user.type(screen.getByLabelText('New mobile number'), '9855000002');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify new number' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/patient/phone/verify')?.body.removeOldNumber).toBe(
        false,
      ),
    );
  });

  it('shows "too many attempts"', async () => {
    setup([() => json(429, { error: { code: 'OTP_TOO_MANY_ATTEMPTS', message: 'x' } })]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Change number' }));
    await user.type(screen.getByLabelText('New mobile number'), '9855000002');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify new number' }));
    expect(await screen.findByText(/Too many wrong attempts/)).toBeTruthy();
  });
});
