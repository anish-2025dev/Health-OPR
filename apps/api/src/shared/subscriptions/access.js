import { effectiveStatus, hasAccess } from './calc.js';

/**
 * Effective product access for one organization (Suntek Part 2 §7.2, owner decisions 2026-11-22).
 *
 * - `writable`: the subscription is trial/active inside its dates AND the currently published
 *   agreement (if any) has been accepted by an owner. Only then can users create or change data.
 * - Otherwise the product is **read-only** (owner decision): existing records can be viewed, nothing
 *   can be created or changed. `reason` says why.
 * - `visible`: the organization uses the product. Never bought (`none`) and cancelled ("we don't
 *   use it", owner decision 2026-11-24) are invisible: no menus, no dashboard cards, and the API
 *   answers 404 as if the product did not exist (an HRMS-only organization never learns that the
 *   hospital product exists). Suspended, expired, grace period and trial stay visible.
 *
 * No published agreement means nothing to accept: it does not block (owner decision: Suntek starts
 * with a simple agreement and publishes it when ready).
 */
/** Statuses in which a product does not exist for the organization's users at all. */
export const INVISIBLE_STATUSES = Object.freeze(['none', 'cancelled']);
export const isVisible = (subscription) =>
  Boolean(subscription && !INVISIBLE_STATUSES.includes(subscription.status));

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
    visible: isVisible(subscription),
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

/**
 * Product codes the organization uses (plan decision 12): the visible ones, or every product when
 * entitlement is not enforced (`log`/`off` rollback switch). A product missing from the catalog is
 * never in the list, so roles of an unknown product grant nothing.
 */
export function usedProductCodes(accessList, mode = 'enforce') {
  return new Set(accessList.filter((a) => mode !== 'enforce' || a.visible).map((a) => a.product));
}

export async function productAccess(trx, organizationId, productCode, now = new Date()) {
  const all = await organizationAccess(trx, organizationId, now);
  return all.find((a) => a.product === productCode) ?? null;
}
