import { Router } from 'express';
import { AppError } from '../../../../core/errors.js';
import { validate } from '../../../../core/validate.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import { hrQuery, selfQuery } from './people-analytics.schemas.js';
import * as service from './people-analytics.service.js';

/**
 * GET /analytics/role/hr (HR, payroll, owner, admin: employees.read + attendance.read), mounted
 * under /analytics in the Suntek-HRS router only; `authenticate` runs on this route only.
 */
export function peopleAnalyticsRouter({ db, authenticate }) {
  const router = Router();
  router.get(
    '/role/hr',
    authenticate,
    requirePermission(P.EMPLOYEES_READ),
    requirePermission(P.ATTENDANCE_READ),
    async (req, res) => {
      const query = validate(hrQuery, req.query);
      res.json(await service.hrView(db, req.auth, query));
    },
  );
  // Finance's money totals (owner decision D2, 2026-12-15): approved payroll per month, totals
  // only, for the caller's branches.
  router.get(
    '/money/payroll',
    authenticate,
    requirePermission(P.FINANCE_TOTALS),
    async (req, res) => {
      validate(selfQuery, req.query);
      res.json(await service.payrollMoney(db, req.auth));
    },
  );
  return router;
}

/** GET /me/analytics: the signed-in employee's own figures (a login without one: 403). */
export function selfAnalyticsRouter({ db }) {
  const router = Router();
  router.get('/', async (req, res) => {
    if (!req.auth.employee) {
      throw new AppError(
        403,
        'NO_EMPLOYEE_PROFILE',
        'Your login is not linked to an employee profile',
      );
    }
    validate(selfQuery, req.query);
    res.json(await service.selfView(db, req.auth));
  });
  return router;
}
