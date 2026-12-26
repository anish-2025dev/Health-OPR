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
import { GATED_MODULES, GATED_MODULE_CODES, moduleSwitches } from './modules.js';

const moduleSwitchSchema = z
  .object({ enabled: z.boolean(), reason: z.string().trim().min(5).max(500) })
  .strict();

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

  // ---------------------------------------------------------- gated module switches (D1)
  const presentSwitches = (switches) =>
    GATED_MODULE_CODES.map((code) => ({
      code,
      label: GATED_MODULES[code].label,
      enabled: switches[code],
    }));
  const organizationExists = async (orgId) =>
    Boolean(await withSystem(db, (trx) => trx('organizations').where({ id: orgId }).first('id')));

  router.get('/organizations/:id/modules', async (req, res) => {
    if (!isUuid(req.params.id) || !(await organizationExists(req.params.id)))
      throw notFound('Organization not found');
    const orgId = req.params.id;
    const switches = await withTenant(db, orgId, (trx) => moduleSwitches(trx, orgId));
    res.json({ data: presentSwitches(switches) });
  });

  // Only Suntek platform admins switch a gated module, with a reason (the review that allowed it).
  // Repeating the same change is accepted and changes nothing.
  router.put('/organizations/:id/modules/:code', async (req, res) => {
    if (!isUuid(req.params.id) || !(await organizationExists(req.params.id)))
      throw notFound('Organization not found');
    const code = req.params.code;
    if (!GATED_MODULE_CODES.includes(code)) throw notFound('Module not found');
    const body = validate(moduleSwitchSchema, req.body);
    const orgId = req.params.id;
    await refuseDemoHospital(orgId); // DEMO2 only: the shared demo hospital keeps its modules on
    const result = await withTenant(db, orgId, async (trx) => {
      const before = await moduleSwitches(trx, orgId);
      if (before[code] === body.enabled) return { switches: before, changed: false };
      await trx('organization_module_switches')
        .insert({
          organization_id: orgId,
          // The module's product (migration 42: the switch points at the module catalog).
          product_id: trx('products').select('id').where({ code: GATED_MODULES[code].productCode }),
          module_code: code,
          enabled: body.enabled,
          reason: body.reason,
          changed_by_admin_id: req.platform.adminId,
        })
        .onConflict(['organization_id', 'module_code'])
        .merge({
          enabled: body.enabled,
          reason: body.reason,
          changed_by_admin_id: req.platform.adminId,
          updated_at: trx.fn.now(),
        });
      // The hospital's own audit log shows the change (no clinical content, only the module).
      await recordAudit(trx, {
        organizationId: orgId,
        action: body.enabled ? 'module.switched_on' : 'module.switched_off',
        entityType: 'organization_module',
        reason: body.reason,
        metadata: { by: 'platform', module: code },
      });
      return { switches: { ...before, [code]: body.enabled }, changed: true };
    });
    if (result.changed) {
      await withSystem(db, (trx) =>
        platformAudit(trx, req, {
          action: 'platform.module_switched',
          organizationId: orgId,
          reason: body.reason,
          metadata: { module: code, enabled: body.enabled },
        }),
      );
    }
    const switches = result.switches;
    res.json({ data: presentSwitches(switches) });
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
