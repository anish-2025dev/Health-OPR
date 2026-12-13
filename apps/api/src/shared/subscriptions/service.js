import { AppError, notFound } from '../../core/errors.js';
import {
  STORED_STATUSES,
  canTransition,
  effectiveStatus,
  hasAccess,
  validateChange,
} from './calc.js';

const MESSAGES = {
  INVALID_TRANSITION: 'That status change is not allowed from the current status',
  INVALID_DATES: 'The expiry must be after the start',
  TRIAL_NEEDS_EXPIRY: 'A trial needs an expiry date',
  GRACE_NEEDS_FUTURE_END: 'A grace period needs an end date in the future',
};

const iso = (v) => (v ? new Date(v).toISOString() : null);

export function presentProduct(p) {
  return {
    code: p.code,
    name: p.name,
    description: p.description,
    category: p.category,
    status: p.status,
    version: p.version,
  };
}

/** One row per product: the stored subscription (if any) plus the effective status right now. */
export function presentEntitlement(product, sub, now = new Date()) {
  const effective = effectiveStatus(sub, now);
  return {
    product: presentProduct(product),
    status: sub?.status ?? 'none',
    effectiveStatus: effective,
    hasAccess: product.status === 'active' && hasAccess(effective),
    startsAt: iso(sub?.starts_at),
    expiresAt: iso(sub?.expires_at),
    graceUntil: iso(sub?.grace_until),
    reason: sub?.reason ?? null,
    version: sub?.version ?? 0,
    // For the console's status picker; the server checks every change again.
    allowedStatuses:
      product.status === 'active'
        ? STORED_STATUSES.filter((to) => canTransition(sub?.status ?? 'none', to))
        : [],
    updatedAt: iso(sub?.updated_at),
  };
}

export const listProducts = (trx) => trx('products').orderBy('code');

/** Entitlements of one organization, for every product in the catalog. */
export async function organizationEntitlements(trx, organizationId, now = new Date()) {
  const products = await listProducts(trx);
  const subs = await trx('organization_subscriptions').where({ organization_id: organizationId });
  const byProduct = new Map(subs.map((s) => [s.product_id, s]));
  return products.map((p) => presentEntitlement(p, byProduct.get(p.id), now));
}

export async function subscriptionHistory(trx, organizationId) {
  const rows = await trx('subscription_history as h')
    .join('products as p', 'p.id', 'h.product_id')
    .leftJoin('platform_admins as a', 'a.id', 'h.admin_id')
    .where('h.organization_id', organizationId)
    .orderBy('h.created_at', 'desc')
    .limit(200)
    .select('h.*', 'p.code as product_code', 'a.full_name as admin_name');
  return rows.map((h) => ({
    product: h.product_code,
    fromStatus: h.from_status,
    toStatus: h.to_status,
    startsAt: iso(h.starts_at),
    expiresAt: iso(h.expires_at),
    graceUntil: iso(h.grace_until),
    reason: h.reason,
    by: h.admin_name,
    at: iso(h.created_at),
  }));
}

/**
 * Sets an organization's subscription to a product (platform admins only; caller runs this in the
 * system context). Locks the row, checks the transition and an optional expected version, writes the
 * new state and an append-only history row. Returns { before, after }.
 */
export async function changeSubscription(trx, { organizationId, productCode, change, adminId }) {
  const org = await trx('organizations').where({ id: organizationId }).first('id');
  if (!org) throw notFound('Organization not found');
  const product = await trx('products').where({ code: productCode }).first();
  if (!product) throw notFound('Product not found');
  if (product.status !== 'active') {
    throw new AppError(409, 'PRODUCT_NOT_AVAILABLE', `${product.name} is not available yet`);
  }

  const current = await trx('organization_subscriptions')
    .where({ organization_id: organizationId, product_id: product.id })
    .forUpdate()
    .first();
  if (change.expectedVersion !== undefined && (current?.version ?? 0) !== change.expectedVersion) {
    throw new AppError(
      409,
      'VERSION_CONFLICT',
      'Someone else changed this subscription. Reload and try again.',
    );
  }
  const problem = validateChange(current, change);
  if (problem) throw new AppError(400, problem, MESSAGES[problem]);

  const values = {
    status: change.status,
    starts_at: change.startsAt ?? null,
    expires_at: change.expiresAt ?? null,
    grace_until: change.status === 'grace_period' ? change.graceUntil : null,
    reason: change.reason,
    updated_by_admin_id: adminId,
    updated_at: trx.fn.now(),
  };

  let row;
  if (current) {
    [row] = await trx('organization_subscriptions')
      .where({ id: current.id })
      .update({ ...values, version: current.version + 1 })
      .returning('*');
  } else {
    try {
      [row] = await trx('organization_subscriptions')
        .insert({ ...values, organization_id: organizationId, product_id: product.id, version: 1 })
        .returning('*');
    } catch (err) {
      if (err.code === '23505') {
        throw new AppError(409, 'VERSION_CONFLICT', 'Someone else just created this subscription');
      }
      throw err;
    }
  }

  await trx('subscription_history').insert({
    organization_id: organizationId,
    subscription_id: row.id,
    product_id: product.id,
    from_status: current?.status ?? null,
    to_status: row.status,
    starts_at: row.starts_at,
    expires_at: row.expires_at,
    grace_until: row.grace_until,
    reason: change.reason,
    admin_id: adminId,
  });

  return {
    product,
    before: current ?? null,
    after: row,
    entitlement: presentEntitlement(product, row),
  };
}
