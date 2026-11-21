import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../core/validate.js';
import { isUuid, withSystem, withTenant } from '../../core/db.js';
import { forbidden, notFound } from '../../core/errors.js';
import { recordAudit } from '../audit/index.js';
import { PERMISSIONS, requirePermission } from '../staff-access/permissions.js';
import {
  acceptAgreement,
  createDraft,
  deleteDraft,
  getAgreement,
  listAgreementVersions,
  organizationAgreements,
  presentAgreement,
  publishAgreement,
  updateDraft,
} from './service.js';

const title = z.string().trim().min(3).max(200);
const body = z.string().trim().min(20).max(200000);

/** Platform admins write and publish agreements (mounted after the platform admin check). */
export function registerPlatformAgreementRoutes(router, { db, platformAudit }) {
  router.get('/products/:code/agreements', async (req, res) => {
    const data = await withSystem(db, (trx) => listAgreementVersions(trx, req.params.code));
    res.json({ data });
  });

  router.post('/products/:code/agreements', async (req, res) => {
    const input = validate(z.object({ title, body }).strict(), req.body);
    const row = await withSystem(db, async (trx) => {
      const a = await createDraft(trx, {
        productCode: req.params.code,
        ...input,
        adminId: req.platform.adminId,
      });
      await platformAudit(trx, req, {
        action: 'platform.agreement_draft_created',
        metadata: { product: a.product_code, version: a.version },
      });
      return a;
    });
    res.status(201).json(presentAgreement(row, { includeBody: true }));
  });

  router.patch('/agreements/:id', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Agreement not found');
    const input = validate(
      z
        .object({ title: title.optional(), body: body.optional() })
        .strict()
        .refine((v) => v.title !== undefined || v.body !== undefined, 'Nothing to change'),
      req.body,
    );
    const row = await withSystem(db, (trx) => updateDraft(trx, req.params.id, input));
    res.json(presentAgreement(row, { includeBody: true }));
  });

  router.delete('/agreements/:id', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Agreement not found');
    await withSystem(db, (trx) => deleteDraft(trx, req.params.id));
    res.status(204).end();
  });

  router.post('/agreements/:id/publish', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Agreement not found');
    const { reason } = validate(
      z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
      req.body,
    );
    const result = await withSystem(db, async (trx) => {
      const r = await publishAgreement(trx, req.params.id, req.platform.adminId);
      await platformAudit(trx, req, {
        action: 'platform.agreement_published',
        reason,
        metadata: {
          product: r.agreement.product_code,
          version: r.agreement.version,
          retiredVersion: r.retiredVersion,
        },
      });
      return r;
    });
    res.json(presentAgreement(result.agreement, { includeBody: true }));
  });

  router.get('/organizations/:id/agreements', async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Organization not found');
    const data = await withSystem(db, async (trx) => {
      const org = await trx('organizations').where({ id: req.params.id }).first('id');
      if (!org) throw notFound('Organization not found');
      return organizationAgreements(trx, org.id);
    });
    res.json({ data });
  });
}

const isOwner = (auth) => auth.roleKeys?.includes('organization_owner');

/**
 * The organization's agreements. Owners and admins can read them; only an organization owner can
 * accept (owner decision OD-1).
 */
export function agreementsRouter({ db }) {
  const router = Router();

  router.get('/', requirePermission(PERMISSIONS.ORGANIZATION_MANAGE), async (req, res) => {
    const orgId = req.auth.organizationId;
    const data = await withTenant(db, orgId, (trx) =>
      organizationAgreements(trx, orgId, { includeBody: true }),
    );
    res.json({ data, canAccept: isOwner(req.auth) });
  });

  router.post('/:id/accept', async (req, res) => {
    if (!isOwner(req.auth)) throw forbidden('Only an organization owner can accept agreements');
    if (!isUuid(req.params.id)) throw notFound('Agreement not found');
    const { version } = validate(
      z.object({ version: z.number().int().positive() }).strict(),
      req.body,
    );
    const orgId = req.auth.organizationId;
    const result = await withTenant(db, orgId, async (trx) => {
      const r = await acceptAgreement(trx, {
        organizationId: orgId,
        agreementId: req.params.id,
        version,
        userId: req.auth.userId,
        meta: { ip: req.ip, userAgent: req.get('user-agent') },
      });
      if (r.created) {
        await recordAudit(trx, {
          organizationId: orgId,
          actorUserId: req.auth.userId,
          action: 'agreement.accepted',
          entityType: 'product_agreement',
          entityId: req.params.id,
          ip: req.ip,
          requestId: req.id,
          metadata: { product: r.agreement.product_code, version },
        });
      }
      return r;
    });
    const a = await withTenant(db, orgId, (trx) => getAgreement(trx, req.params.id));
    res.status(result.created ? 201 : 200).json({
      product: a.product_code,
      version: result.acceptance.agreement_version,
      acceptedAt: result.acceptance.accepted_at,
    });
  });

  return router;
}
