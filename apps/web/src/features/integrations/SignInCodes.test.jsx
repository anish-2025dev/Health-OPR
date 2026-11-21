import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SignInCodesCard } from './MessagingPage';

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const wrap = (ui) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
afterEach(() => vi.restoreAllMocks());

describe('employee sign-in codes card', () => {
  it('lets an owner turn SMS fallback off', async () => {
    const calls = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method, body: init.body });
      return json(200, { otpSmsFallback: false });
    });
    wrap(<SignInCodesCard info={{ whatsappReady: true, smsFallback: true, canChange: true }} />);
    expect(screen.getByText(/WhatsApp codes are switched on/)).toBeInTheDocument();
    expect(screen.getByText('SMS fallback on')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off SMS fallback' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].url).toMatch(/\/organizations\/current$/);
    expect(calls[0].method).toBe('PATCH');
    expect(JSON.parse(calls[0].body)).toEqual({ otpSmsFallback: false });
  });

  it('shows the setting but no switch to someone who is not an owner', () => {
    wrap(<SignInCodesCard info={{ whatsappReady: false, smsFallback: false, canChange: false }} />);
    expect(screen.getByText(/codes go by SMS/)).toBeInTheDocument();
    expect(screen.getByText('SMS fallback off')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/Only an organization owner can change this/)).toBeInTheDocument();
  });
});
