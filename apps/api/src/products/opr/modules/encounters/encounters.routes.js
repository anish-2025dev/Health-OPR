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
  createEncounterBody,
  listEncountersQuery,
  updateEncounterBody,
} from './encounters.schemas.js';
import { createEncounter, listEncounters, updateEncounter } from './encounters.service.js';

/** Encounters (visits): read with appointments.read, open/edit with appointments.manage. */
export function encountersRouter({ db }) {
  const router = Router();

  router.get('/', requirePermission(P.APPOINTMENTS_READ), async (req, res) => {
    const query = validate(listEncountersQuery, req.query);
    res.json({ data: await listEncounters(db, req.auth, query) });
  });

  router.post('/', requirePermission(P.APPOINTMENTS_MANAGE), async (req, res) => {
    const body = validate(createEncounterBody, req.body);
    res.status(201).json(await createEncounter(db, req.auth, auditContext(req), body));
  });

  router.patch('/:id', requirePermission(P.APPOINTMENTS_MANAGE), async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound('Encounter not found');
    const body = validate(updateEncounterBody, req.body);
    res.json(await updateEncounter(db, req.auth, auditContext(req), req.params.id, body));
  });

  return router;
}
