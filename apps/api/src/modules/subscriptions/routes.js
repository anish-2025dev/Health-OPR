import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../core/validate.js';
import { isUuid, withSystem, withTenant } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import { recordAudit } from '../audit/index.js';
import { PERMISSIONS, requirePermission } from '../staff-access/permissions.js';
import { STORED_STATUSES } from './calc.js';
import {
  changeSubscription,
  listProducts,
  organizationEntitlements,
  presentProduct,
  subscriptionHistory,
} from './service.js';

const changeSchema = z
  .object({
    status: z.enum(STORED_STATUSES),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    expiresAt: z.iso.datetime({ offset: true }).optional(),
    graceUntil: z.iso.datetime({ offset: true }).optional(),
    reason: z.string().trim().min(3).max(500),
    expectedVersion: z.number().int().min(0).optional(),
  })
  .strict();

/**
 * Platform-admin routes (mounted inside the platform router, after its admin check). Only Suntek
 * platform admins can change subscriptions; organization owners cannot change their own.
 */
export function registerPlatformSubscriptionRoutes(
  router,
  { db, platformAudit, refuseDemoHospital = async () => {} },
) {
  router.get('/products', async (req, res) => {
    const rows = await withSystem(db, (trx) => listProducts(trx));
    res.json({ data: rows.map(presentProduct) });
  });

  router.get('/organizations/:id/subscriptions', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Organization not found');
    const result = await withSystem(db, async (trx) => {
      const org = await trx('organizations').where({ id: req.params.id }).first('id');
      if (!org) throw notFound('Organization not found');
      const warnings = await trx('subscription_notifications as n')
        .join('organization_subscriptions as s', 's.id', 'n.subscription_id')
        .join('products as p', 'p.id', 's.product_id')
        .where('n.organization_id', org.id)
        .orderBy('n.created_at', 'desc')
        .limit(50)
        .select(
          'p.code',
          'n.kind',
          'n.expires_at',
          'n.status',
          'n.recipients',
          'n.last_error',
          'n.sent_at',
        );
      return {
        data: await organizationEntitlements(trx, org.id),
        history: await subscriptionHistory(trx, org.id),
        warnings: warnings.map((w) => ({
          product: w.code,
          kind: w.kind,
          expiresAt: w.expires_at,
          status: w.status,
          recipients: w.recipients,
          note: w.last_error,
          sentAt: w.sent_at,
        })),
      };
    });
    res.json(result);
  });

  router.put('/organizations/:id/subscriptions/:productCode', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Organization not found');
    const change = validate(changeSchema, req.body);
    const orgId = req.params.id;
    await refuseDemoHospital(orgId); // DEMO2 only: the shared demo hospital keeps its plan
    const result = await withSystem(db, async (trx) => {
      const r = await changeSubscription(trx, {
        organizationId: orgId,
        productCode: req.params.productCode,
        change,
        adminId: req.platform.adminId,
      });
      await platformAudit(trx, req, {
        action: 'platform.subscription_changed',
        organizationId: orgId,
        reason: change.reason,
        metadata: {
          product: r.product.code,
          from: r.before?.status ?? 'none',
          to: r.after.status,
          expiresAt: r.after.expires_at,
        },
      });
      return r;
    });
    // The organization's own audit log shows the change too.
    await withTenant(db, orgId, (trx) =>
      recordAudit(trx, {
        organizationId: orgId,
        action: 'subscription.changed',
        entityType: 'organization_subscription',
        entityId: result.after.id,
        reason: change.reason,
        metadata: {
          by: 'platform',
          product: result.product.code,
          from: result.before?.status ?? 'none',
          to: result.after.status,
        },
      }),
    );
    res.json(result.entitlement);
  });
}

/** The organization's own products and subscription status (read-only, owner/admin). */
export function subscriptionsRouter({ db }) {
  const router = Router();
  router.get('/', requirePermission(PERMISSIONS.ORGANIZATION_MANAGE), async (req, res) => {
    const orgId = req.auth.organizationId;
    const data = await withTenant(db, orgId, (trx) => organizationEntitlements(trx, orgId));
    res.json({ data });
  });
  return router;
}
