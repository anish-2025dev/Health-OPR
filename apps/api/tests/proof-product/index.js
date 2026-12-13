import { Router } from 'express';
import { withTenant } from '../../src/core/db.js';
import { requirePermission } from '../../src/shared/staff-access/permissions.js';
import product from './product.js';
import { permissions } from './permissions.js';

/** The proof product as the registry sees it: the same fixed export names as a real product. */
export { product };

export const createServices = () => ({});

/** One route: the organization's proof notes. `deps.authenticate` already checks the product. */
export function createRouter({ db, authenticate }) {
  const router = Router();
  router.get(
    '/notes',
    authenticate,
    requirePermission(permissions.PROOF_NOTES_READ),
    async (req, res) => {
      const rows = await withTenant(db, req.auth.organizationId, (trx) =>
        trx('proof_notes').select('id', 'body').orderBy('body'),
      );
      res.json({ data: rows });
    },
  );
  return router;
}

export const jobs = Object.freeze([]);
