import { z } from 'zod';

/** GET /analytics/role/hr: an optional branch in the caller's scope (six months, fixed). */
export const hrQuery = z.object({ branchId: z.string().uuid().optional() }).strict();

/** GET /me/analytics: no parameters (this month and the last six months, own records only). */
export const selfQuery = z.object({}).strict();
