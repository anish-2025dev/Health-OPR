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
  admitBody,
  createBedsBody,
  createWardBody,
  dischargeBody,
  idempotencyKey,
  listAdmissionsQuery,
  listBedsQuery,
  listWardsQuery,
  transferBody,
  updateBedBody,
} from './ipd.schemas.js';
import * as service from './ipd.service.js';

const idParam = (req, what) => {
  if (!isUuid(req.params.id)) throw notFound(`${what} not found`);
  return req.params.id;
};

/** Wards, beds and inpatient admissions (HMS P2). Mounted under the Suntek-OPR product gate. */
export function ipdRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.IPD_READ);
  const manage = requirePermission(P.IPD_MANAGE);

  router.get('/wards', read, async (req, res) => {
    res.json({ data: await service.listWards(db, req.auth, validate(listWardsQuery, req.query)) });
  });
  router.post('/wards', manage, async (req, res) => {
    const body = validate(createWardBody, req.body);
    res.status(201).json(await service.createWard(db, req.auth, auditContext(req), body));
  });

  router.get('/beds', read, async (req, res) => {
    res.json({ data: await service.listBeds(db, req.auth, validate(listBedsQuery, req.query)) });
  });
  router.post('/beds', manage, async (req, res) => {
    const body = validate(createBedsBody, req.body);
    res.status(201).json({ data: await service.createBeds(db, req.auth, auditContext(req), body) });
  });
  router.patch('/beds/:id', manage, async (req, res) => {
    const id = idParam(req, 'Bed');
    const body = validate(updateBedBody, req.body);
    res.json(await service.updateBedStatus(db, req.auth, auditContext(req), id, body));
  });

  router.get('/admissions', read, async (req, res) => {
    const query = validate(listAdmissionsQuery, req.query);
    res.json({ data: await service.listAdmissions(db, req.auth, query) });
  });
  router.post('/admissions', manage, async (req, res) => {
    const body = validate(admitBody, req.body);
    const key = idempotencyKey(req);
    const { admission, replayed } = await service.admit(db, req.auth, auditContext(req), body, key);
    res.status(replayed ? 200 : 201).json(admission);
  });
  router.post('/admissions/:id/discharge', manage, async (req, res) => {
    const id = idParam(req, 'Admission');
    const body = validate(dischargeBody, req.body);
    res.json(await service.discharge(db, req.auth, auditContext(req), id, body));
  });
  router.post('/admissions/:id/transfer', manage, async (req, res) => {
    const id = idParam(req, 'Admission');
    const body = validate(transferBody, req.body);
    const key = idempotencyKey(req);
    const { admission, replayed } = await service.transfer(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(admission);
  });

  return router;
}
