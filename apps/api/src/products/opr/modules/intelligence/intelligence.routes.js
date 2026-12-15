import { Router } from 'express';
import { validate } from '../../../../core/validate.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import { intelligenceQuery, moneyQuery } from './intelligence.schemas.js';
import * as service from './intelligence.service.js';

/**
 * GET /analytics/intelligence (HMS P8), mounted under /analytics in the Suntek-OPR router only, so
 * an HR-only organization or deployment never reaches it. `authenticate` runs on this route only
 * (like the other analytics sections), so other /analytics paths are not affected.
 */
export function intelligenceRouter({ db, authenticate }) {
  const router = Router();
  router.get(
    '/intelligence',
    authenticate,
    requirePermission(P.INTELLIGENCE_READ),
    async (req, res) => {
      const query = validate(intelligenceQuery, req.query);
      res.json(await service.intelligence(db, req.auth, query));
    },
  );
  // Finance's money totals (owner decision D2, 2026-12-15): hospital collections and outstanding
  // bills as totals only, for the caller's branches.
  router.get(
    '/money/hospital',
    authenticate,
    requirePermission(P.FINANCE_TOTALS),
    async (req, res) => {
      validate(moneyQuery, req.query);
      res.json(await service.hospitalMoney(db, req.auth));
    },
  );
  return router;
}
