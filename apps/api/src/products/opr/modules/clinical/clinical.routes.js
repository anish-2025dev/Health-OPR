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
  addendumBody,
  idempotencyKey,
  listNotesQuery,
  prescriptionsQuery,
  saveBody,
  startBody,
  timelineQuery,
  worklistQuery,
} from './clinical.schemas.js';
import * as service from './clinical.service.js';

const idParam = (req, what) => {
  if (!isUuid(req.params.id)) throw notFound(`${what} not found`);
  return req.params.id;
};

/**
 * Clinical consultations (HMS P7): the doctor's worklist, consultation notes (draft -> signed,
 * then addenda), prescriptions for the pharmacy and the patient timeline. Suntek-OPR gate.
 */
export function clinicalRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.CLINICAL_READ);
  const write = requirePermission(P.CLINICAL_WRITE);
  const sign = requirePermission(P.CLINICAL_SIGN);

  router.get('/worklist', write, async (req, res) => {
    const query = validate(worklistQuery, req.query);
    res.json(await service.worklist(db, req.auth, query));
  });

  router.post('/consultations', write, async (req, res) => {
    const body = validate(startBody, req.body);
    const { note, created } = await service.startConsultation(
      db,
      req.auth,
      auditContext(req),
      body,
    );
    res.status(created ? 201 : 200).json(note);
  });

  router.get('/notes', read, async (req, res) => {
    const query = validate(listNotesQuery, req.query);
    res.json({ data: await service.listNotes(db, req.auth, query) });
  });
  router.get('/notes/:id', read, async (req, res) => {
    res.json(await service.getNote(db, req.auth, idParam(req, 'Note')));
  });
  router.put('/notes/:id', write, async (req, res) => {
    const id = idParam(req, 'Note');
    const body = validate(saveBody, req.body);
    res.json(await service.saveDraft(db, req.auth, auditContext(req), id, body));
  });
  router.post('/notes/:id/sign', sign, async (req, res) => {
    const id = idParam(req, 'Note');
    const { note } = await service.signNote(db, req.auth, auditContext(req), id);
    res.json(note);
  });
  router.post('/notes/:id/addenda', write, async (req, res) => {
    const id = idParam(req, 'Note');
    const body = validate(addendumBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { addendum, replayed } = await service.addAddendum(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(addendum);
  });

  // Signed prescriptions for the pharmacy: medicines only, never the note text.
  router.get('/prescriptions', requirePermission(P.PRESCRIPTIONS_READ), async (req, res) => {
    const query = validate(prescriptionsQuery, req.query);
    res.json({ data: await service.listPrescriptions(db, req.auth, query) });
  });
  router.get(
    '/prescriptions/:id/pdf',
    requirePermission(P.PRESCRIPTIONS_READ),
    async (req, res) => {
      const id = idParam(req, 'Prescription');
      const { buffer, fileName } = await service.getPrescriptionPdf(db, req.auth, id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      res.send(buffer);
    },
  );

  // Patient history: every section is filtered by the viewer's permissions in the service.
  router.get('/patients/:id/timeline', requirePermission(P.PATIENTS_READ), async (req, res) => {
    const id = idParam(req, 'Patient');
    const query = validate(timelineQuery, req.query);
    res.json(await service.timeline(db, req.auth, id, query));
  });

  return router;
}
