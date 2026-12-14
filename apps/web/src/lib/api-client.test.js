import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, tokenStore } from './api-client';

const reply = (status, body) => ({ ok: false, status, statusText: 'x', json: async () => body });

afterEach(() => vi.restoreAllMocks());

describe('apiFetch errors', () => {
  it('shows what to fix when the API refuses the input', async () => {
    tokenStore.clear();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      reply(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: [{ field: 'mobile', message: 'Enter a valid mobile number' }],
        },
      }),
    );
    await expect(apiFetch('/hr/employees', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Enter a valid mobile number',
    });
  });

  it("keeps the API's own message for other errors", async () => {
    tokenStore.clear();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      reply(409, { error: { code: 'CONFLICT', message: 'Already in use' } }),
    );
    await expect(apiFetch('/x')).rejects.toMatchObject({ message: 'Already in use' });
  });
});
