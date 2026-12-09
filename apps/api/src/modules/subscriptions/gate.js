import { withTenant } from '../../core/db.js';
import { AppError } from '../../core/errors.js';
import { productAccess } from './access.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const MESSAGES = {
  no_subscription: 'Your organization does not have this product.',
  expired: 'Your subscription to this product has expired.',
  scheduled: 'Your subscription to this product has not started yet.',
  suspended: 'Your subscription to this product is suspended.',
  cancelled: 'Your subscription to this product was cancelled.',
  grace_period: 'Your subscription to this product is in a grace period.',
  agreement_pending: 'An owner of your organization must accept the product agreement first.',
  product_unavailable: 'This product is not available.',
};

/**
 * Wraps an `authenticate` middleware so every request through it also checks the organization's
 * access to `productCode` (Suntek Part 2 §7.2, §8.2). A product the organization never bought or
 * cancelled is invisible: every request answers 404. When it is visible but not writable
 * (suspended, expired, agreement pending), reads still work and every create/change is refused
 * with 403 PRODUCT_READ_ONLY (owner decision: read-only).
 * A product missing from the catalog is a deployment error, never "allowed": 503
 * PRODUCT_NOT_CONFIGURED with an error log (plan decision 13, finding G1). A database error stays an
 * error (500). In `log` mode (the rollback switch) both are only logged.
 * The result is kept on `req.productAccess` for handlers that need it. `label` is the product's
 * slug shown in the error (`error.product`); the registry passes it from the product's data.
 */
export function withProductGate(authenticate, { db, config, logger, productCode, label }) {
  const mode = config.ENTITLEMENT_MODE ?? 'enforce';
  if (mode === 'off') return authenticate;
  return (req, res, next) =>
    authenticate(req, res, async (err) => {
      if (err) return next(err);
      try {
        const orgId = req.auth?.organizationId;
        if (!orgId) return next();
        const access = await withTenant(db, orgId, (trx) => productAccess(trx, orgId, productCode));
        req.productAccess = { ...(req.productAccess ?? {}), [productCode]: access };
        // Never bought or cancelled: the product does not exist for this organization. Leave this
        // product's router so shared routes still work elsewhere and everything else ends in 404.
        if (!access) {
          (req.log ?? logger)?.error(
            { product: productCode, method: req.method, path: req.originalUrl },
            'product missing from the catalog',
          );
          if (mode === 'log') return next();
          return next(notConfiguredError(productCode, 'This product is not configured.'));
        }
        if (!access.visible && mode === 'enforce') return next('router');
        if (access.writable || SAFE_METHODS.has(req.method)) return next();
        if (mode === 'log') {
          (req.log ?? logger)?.warn(
            {
              product: productCode,
              reason: access.reason,
              method: req.method,
              path: req.originalUrl,
            },
            'entitlement would block this request (log mode)',
          );
          return next();
        }
        return next(
          new AppError(
            403,
            'PRODUCT_READ_ONLY',
            `${MESSAGES[access.reason] ?? 'This product is not available.'} You can view existing records but not change them.`,
            {
              product: label ?? productCode,
              details: { product: productCode, reason: access.reason, expiresAt: access.expiresAt },
            },
          ),
        );
      } catch (e) {
        return next(e);
      }
    });
}

const notConfiguredError = (productCode, message) =>
  new AppError(503, 'PRODUCT_NOT_CONFIGURED', message, { details: { product: productCode } });

/** Shown to patients when the hospital's product is read-only. The billing reason is not revealed. */
export const PATIENT_UNAVAILABLE =
  'Online services for this hospital are not available right now. Please contact the hospital.';

/**
 * For routes outside the staff gate (patient website, WhatsApp bot): may this organization change
 * data in `productCode` right now? Honours ENTITLEMENT_MODE (`log` logs and allows, `off` allows).
 * A product missing from the catalog is refused (`notConfigured: true`) with an error log.
 */
export async function productWriteAllowed(
  trx,
  { config, logger, organizationId, productCode, where },
) {
  const mode = config?.ENTITLEMENT_MODE ?? 'enforce';
  if (mode === 'off') return { allowed: true, access: null };
  const access = await productAccess(trx, organizationId, productCode);
  if (!access) {
    logger?.error({ product: productCode, where }, 'product missing from the catalog');
    if (mode === 'log') return { allowed: true, access };
    return { allowed: false, access, notConfigured: true };
  }
  if (access.writable) return { allowed: true, access };
  if (mode === 'log') {
    logger?.warn(
      { product: productCode, reason: access.reason, where },
      'entitlement would block this request (log mode)',
    );
    return { allowed: true, access };
  }
  return { allowed: false, access };
}

/**
 * The refusal for a patient-facing write: 403 when the hospital product is read-only, 503 when the
 * product is missing from the catalog. Patients see the same message either way.
 */
export const patientReadOnlyError = (gate) =>
  gate?.notConfigured
    ? notConfiguredError('SUNTEK_OPS', PATIENT_UNAVAILABLE)
    : new AppError(403, 'PRODUCT_READ_ONLY', PATIENT_UNAVAILABLE, {
        product: 'suntek-ops',
        details: { product: 'SUNTEK_OPS' },
      });
