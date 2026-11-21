import { effectiveStatus, hasAccess } from './calc.js';

/**
 * Effective product access for one organization (Suntek Part 2 §7.2, owner decisions 2026-11-22).
 *
 * - `writable`: the subscription is trial/active inside its dates AND the currently published
 *   agreement (if any) has been accepted by an owner. Only then can users create or change data.
 * - Otherwise the product is **read-only** (owner decision): existing records can be viewed, nothing
 *   can be created or changed. `reason` says why.
 * - `visible`: the organization has ever had a subscription to the product. A product never
 *   subscribed (`none`) is hidden from navigation (an HRMS-only organization sees no hospital menus).
 *
 * No published agreement means nothing to accept: it does not block (owner decision: Suntek starts
 * with a simple agreement and publishes it when ready).
 */
export function decideAccess({ product, subscription, publishedAgreement, acceptedCurrent }, now) {
  const effective = effectiveStatus(subscription, now);
  let reason = null;
  if (product.status !== 'active') reason = 'product_unavailable';
  else if (!subscription || subscription.status === 'none') reason = 'no_subscription';
  else if (!hasAccess(effective))
    reason = effective; // expired, scheduled, suspended, cancelled, grace_period
  else if (publishedAgreement && !acceptedCurrent) reason = 'agreement_pending';
  return {
    product: product.code,
    name: product.name,
    status: subscription?.status ?? 'none',
    effectiveStatus: effective,
    expiresAt: subscription?.expires_at ? new Date(subscription.expires_at).toISOString() : null,
    writable: reason === null,
    // Within the 3-day warning window before expiry (in-app warning for owners).
    expiresSoon:
      reason === null &&
      Boolean(subscription?.expires_at) &&
      new Date(subscription.expires_at).getTime() - (now ?? new Date()).getTime() <= 3 * 86_400_000,
    readOnly: reason !== null,
    visible: Boolean(subscription && subscription.status !== 'none'),
    reason,
    agreementVersion: publishedAgreement?.version ?? null,
  };
}

/** Access to every active or planned product, for `/auth/me` and the gate. */
export async function organizationAccess(trx, organizationId, now = new Date()) {
  const products = await trx('products').orderBy('code');
  const subs = await trx('organization_subscriptions').where({ organization_id: organizationId });
  const published = await trx('product_agreements').where({ status: 'published' });
  const accepted = await trx('agreement_acceptances')
    .where({ organization_id: organizationId })
    .pluck('agreement_id');
  const subByProduct = new Map(subs.map((s) => [s.product_id, s]));
  const agreementByProduct = new Map(published.map((a) => [a.product_id, a]));
  const acceptedIds = new Set(accepted);
  return products.map((product) => {
    const publishedAgreement = agreementByProduct.get(product.id) ?? null;
    return decideAccess(
      {
        product,
        subscription: subByProduct.get(product.id) ?? null,
        publishedAgreement,
        acceptedCurrent: publishedAgreement ? acceptedIds.has(publishedAgreement.id) : false,
      },
      now,
    );
  });
}

export async function productAccess(trx, organizationId, productCode, now = new Date()) {
  const all = await organizationAccess(trx, organizationId, now);
  return all.find((a) => a.product === productCode) ?? null;
}
