import { z } from 'zod';
import { ENCOUNTER_STATUSES, VISIT_TYPES } from './encounters.rules.js';

const department = z.string().trim().min(2).max(120);

export const listEncountersQuery = z.object({
  patientId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  visitType: z.enum(VISIT_TYPES).optional(),
  status: z.enum([...ENCOUNTER_STATUSES, 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const createEncounterBody = z
  .object({
    patientId: z.string().uuid(),
    branchId: z.string().uuid(),
    visitType: z.enum(['opd', 'emergency']),
    doctorId: z.string().uuid().nullable().optional(),
    appointmentId: z.string().uuid().nullable().optional(),
    queueEntryId: z.string().uuid().nullable().optional(),
    departmentName: department.nullable().optional(),
  })
  .strict();

export const updateEncounterBody = z
  .object({
    doctorId: z.string().uuid().nullable().optional(),
    departmentName: department.nullable().optional(),
    status: z.enum(['open', 'closed']).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' });
