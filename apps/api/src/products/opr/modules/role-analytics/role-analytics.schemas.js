import { z } from 'zod';
import { DEFAULT_RANGE, RANGES } from '../../../../core/ranges.js';

/**
 * GET /analytics/role/<view>: one of three fixed ranges (today by hour, 14 days by day, 6 months by
 * month), so no caller can ask for an unbounded period, and an optional branch in scope.
 */
export const roleQuery = z
  .object({
    range: z.enum(RANGES).default(DEFAULT_RANGE),
    branchId: z.string().uuid().optional(),
  })
  .strict();

/** The doctor view is always the caller's own numbers: no branch or doctor can be chosen. */
export const doctorQuery = z.object({ range: z.enum(RANGES).default(DEFAULT_RANGE) }).strict();
