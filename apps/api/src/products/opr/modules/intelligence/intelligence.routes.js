import { Router } from 'express';
import { validate } from '../../../../core/validate.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import { intelligenceQuery } from './intelligence.schemas.js';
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
  return router;
}
