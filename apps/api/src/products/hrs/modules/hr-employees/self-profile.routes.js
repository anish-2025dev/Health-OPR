import { Router } from 'express';
import { getOwnProfile } from './self-profile.service.js';

/**
 * Employee self-service: `GET /me/profile`. No parameters are accepted; the record is the one
 * linked to the login. Changes go through `POST /me/profile-requests` (HR approves them).
 */
export function selfProfileRouter({ db }) {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json(await getOwnProfile(db, req.auth));
  });
  return router;
}
