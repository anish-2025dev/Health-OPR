import { Router } from 'express';
import { validate } from '../../../../core/validate.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import { doctorQuery, roleQuery } from './role-analytics.schemas.js';
import * as service from './role-analytics.service.js';

/**
 * GET /analytics/role/<view>: read-only role dashboards of the hospital product, mounted under
 * /analytics in the Suntek-OPR router only (an HR-only organization or deployment never reaches
 * them). `authenticate` runs on these routes only, so other /analytics paths are not affected.
 *
 * View -> permission: clinic intelligence.read (owner, admin, clinic manager); doctor
 * clinical.write (doctors, own numbers only); nursing nursing.read; pharmacy pharmacy.read;
 * lab lab.read; reception appointments.read.
 */
const VIEWS = [
  ['clinic', P.INTELLIGENCE_READ, roleQuery, service.clinicView],
  ['doctor', P.CLINICAL_WRITE, doctorQuery, service.doctorView],
  ['nursing', P.NURSING_READ, roleQuery, service.nursingView],
  ['pharmacy', P.PHARMACY_READ, roleQuery, service.pharmacyView],
  ['lab', P.LAB_READ, roleQuery, service.labView],
  ['reception', P.APPOINTMENTS_READ, roleQuery, service.receptionView],
];

export function roleAnalyticsRouter({ db, authenticate }) {
  const router = Router();
  for (const [view, permission, schema, handler] of VIEWS) {
    router.get(`/role/${view}`, authenticate, requirePermission(permission), async (req, res) => {
      const query = validate(schema, req.query);
      res.json(await handler(db, req.auth, query));
    });
  }
  return router;
}
