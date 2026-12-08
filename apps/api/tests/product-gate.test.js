import { beforeEach, describe, expect, it, vi } from 'vitest';

// The gate's failure paths (plan M1b, finding G1, decision 13): a product missing from the catalog
// is refused with 503 PRODUCT_NOT_CONFIGURED and an error log; a database error stays an error.
// Neither lets the request through. `log` mode (the rollback switch) only logs.
const access = vi.fn();
vi.mock('../src/core/db.js', () => ({ withTenant: (_db, _org, fn) => fn({}) }));
vi.mock('../src/modules/subscriptions/access.js', () => ({ productAccess: () => access() }));
const { withProductGate, productWriteAllowed, patientReadOnlyError } =
  await import('../src/modules/subscriptions/gate.js');

const logger = { error: vi.fn(), warn: vi.fn() };
const authenticate = (req, _res, next) => {
  req.auth = { organizationId: 'org-1' };
  next();
};
const ACTIVE = { visible: true, writable: true, reason: null };

/** Runs the staff gate once; resolves with what it passed to `next`. */
function runGate(mode, method = 'POST') {
  const gate = withProductGate(authenticate, {
    db: {},
    config: { ENTITLEMENT_MODE: mode },
    logger,
    productCode: 'SUNTEK_OPS',
  });
  return new Promise((resolve) => gate({ method, originalUrl: '/x' }, {}, resolve));
}

beforeEach(() => {
  access.mockReset();
  logger.error.mockReset();
});

describe('staff gate', () => {
  it('lets an active product through', async () => {
    access.mockResolvedValue(ACTIVE);
    expect(await runGate('enforce')).toBeUndefined();
  });

  it.each(['GET', 'POST'])(
    'refuses %s for a product missing from the catalog with 503 and an error log',
    async (method) => {
      access.mockResolvedValue(null);
      const err = await runGate('enforce', method);
      expect(err).toMatchObject({ status: 503, code: 'PRODUCT_NOT_CONFIGURED' });
      expect(logger.error).toHaveBeenCalledOnce();
    },
  );

  it('passes a database error on as an error, never as "allowed"', async () => {
    access.mockRejectedValue(new Error('connection lost'));
    const err = await runGate('enforce', 'GET');
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('connection lost');
  });

  it('log mode logs a missing product and lets the request through', async () => {
    access.mockResolvedValue(null);
    expect(await runGate('log')).toBeUndefined();
    expect(logger.error).toHaveBeenCalledOnce();
  });
});

describe('patient and WhatsApp write check', () => {
  const check = (mode) =>
    productWriteAllowed(
      {},
      {
        config: { ENTITLEMENT_MODE: mode },
        logger,
        organizationId: 'org-1',
        productCode: 'SUNTEK_OPS',
        where: 'test',
      },
    );

  it('refuses a product missing from the catalog, with an error log; patients get 503', async () => {
    access.mockResolvedValue(null);
    const gate = await check('enforce');
    expect(gate).toMatchObject({ allowed: false, notConfigured: true });
    expect(logger.error).toHaveBeenCalledOnce();
    const err = patientReadOnlyError(gate);
    expect(err).toMatchObject({ status: 503, code: 'PRODUCT_NOT_CONFIGURED' });
    // Patients see the same message as for a read-only hospital; the cause is not revealed.
    expect(err.message).toBe(patientReadOnlyError({ allowed: false }).message);
  });

  it('a database error is thrown, never turned into "allowed"', async () => {
    access.mockRejectedValue(new Error('connection lost'));
    await expect(check('enforce')).rejects.toThrow('connection lost');
  });

  it('log mode logs a missing product and allows', async () => {
    access.mockResolvedValue(null);
    expect((await check('log')).allowed).toBe(true);
    expect(logger.error).toHaveBeenCalledOnce();
  });
});
