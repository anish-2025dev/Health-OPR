import { z } from 'zod';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** GET /analytics/intelligence: optional branch and reporting period (defaults: last 30 days). */
export const intelligenceQuery = z
  .object({
    branchId: z.string().uuid().optional(),
    from: DATE.optional(),
    to: DATE.optional(),
  })
  .strict();

/** GET /analytics/money/hospital: no options. */
export const moneyQuery = z.object({}).strict();
