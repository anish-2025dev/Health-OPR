import { Router } from 'express';
import { validate } from '../../../../core/validate.js';
import { isUuid } from '../../../../core/db.js';
import { notFound } from '../../../../core/errors.js';
import { auditContext } from '../../../../shared/audit/index.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import {
  createClaimBody,
  createPayerBody,
  idempotencyKey,
  linkClaimBillBody,
  listClaimsQuery,
  listPayersQuery,
  settleClaimBody,
  updateStageBody,
} from './insurance.schemas.js';
import * as service from './insurance.service.js';

const idParam = (req, name, what) => {
  if (!isUuid(req.params[name])) throw notFound(`${what} not found`);
  return req.params[name];
};

/** Patient TPA & insurance claims (Suntek-OPR). Distinct from HR employee claims. */
export function insuranceRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.INSURANCE_READ);
  const manage = requirePermission(P.INSURANCE_MANAGE);
  const settle = requirePermission(P.INSURANCE_SETTLE);

  router.get('/payers', read, async (req, res) => {
    const query = validate(listPayersQuery, req.query);
    res.json({ data: await service.listPayers(db, req.auth, query) });
  });
  router.post('/payers', manage, async (req, res) => {
    const body = validate(createPayerBody, req.body);
    res.status(201).json(await service.createPayer(db, req.auth, auditContext(req), body));
  });

  router.get('/claims', read, async (req, res) => {
    const query = validate(listClaimsQuery, req.query);
    res.json(await service.listClaims(db, req.auth, query));
  });
  router.post('/claims', manage, async (req, res) => {
    const body = validate(createClaimBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { claim, replayed } = await service.createClaim(
      db,
      req.auth,
      auditContext(req),
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(claim);
  });
  router.get('/claims/:id', read, async (req, res) => {
    res.json(await service.getClaim(db, req.auth, idParam(req, 'id', 'Claim')));
  });
  router.post('/claims/:id/bill', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Claim');
    const body = validate(linkClaimBillBody, req.body);
    res.json(await service.linkClaimBill(db, req.auth, auditContext(req), id, body));
  });
  router.post('/claims/:id/stage', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Claim');
    const body = validate(updateStageBody, req.body);
    res.json(await service.updateClaimStage(db, req.auth, auditContext(req), id, body));
  });
  router.post('/claims/:id/settle', settle, async (req, res) => {
    const id = idParam(req, 'id', 'Claim');
    const body = validate(settleClaimBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { claim, replayed } = await service.settleClaim(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 200).json(claim);
  });

  return router;
}
