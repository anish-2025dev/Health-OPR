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
  correctBody,
  idempotencyKey,
  marBody,
  marQuery,
  observationsQuery,
  rangesBody,
  recordBody,
  wardPatientsQuery,
} from './nursing.schemas.js';
import * as service from './nursing.service.js';

const idParam = (req, what) => {
  if (!isUuid(req.params.id)) throw notFound(`${what} not found`);
  return req.params.id;
};

/** Nursing station (HMS P6): ward patients, vital signs, corrections, alert ranges. Suntek-OPR gate. */
export function nursingRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.NURSING_READ);
  const record = requirePermission(P.NURSING_RECORD);
  const manage = requirePermission(P.NURSING_MANAGE);

  router.get('/patients', read, async (req, res) => {
    const query = validate(wardPatientsQuery, req.query);
    res.json(await service.listWardPatients(db, req.auth, query));
  });

  router.get('/admissions/:id/observations', read, async (req, res) => {
    const id = idParam(req, 'Admission');
    const query = validate(observationsQuery, req.query);
    res.json(await service.listObservations(db, req.auth, id, query));
  });
  router.post('/admissions/:id/observations', record, async (req, res) => {
    const id = idParam(req, 'Admission');
    const body = validate(recordBody, req.body);
    const key = idempotencyKey(req);
    const { observation, replayed } = await service.recordObservation(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(observation);
  });
  router.post('/observations/:id/correct', record, async (req, res) => {
    const id = idParam(req, 'Observation');
    const body = validate(correctBody, req.body);
    const key = idempotencyKey(req);
    const { observation, replayed } = await service.correctObservation(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(observation);
  });

  router.get('/admissions/:id/mar', read, async (req, res) => {
    const id = idParam(req, 'Admission');
    const query = validate(marQuery, req.query);
    res.json(await service.listMar(db, req.auth, id, query));
  });
  router.post('/admissions/:id/mar', record, async (req, res) => {
    const id = idParam(req, 'Admission');
    const body = validate(marBody, req.body);
    const key = idempotencyKey(req);
    const { entry, replayed } = await service.recordMar(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(entry);
  });

  router.get('/ranges', read, async (req, res) => {
    res.json({ data: await service.getRanges(db, req.auth) });
  });
  router.put('/ranges', manage, async (req, res) => {
    const body = validate(rangesBody, req.body);
    res.json({ data: await service.updateRanges(db, req.auth, auditContext(req), body) });
  });

  return router;
}
