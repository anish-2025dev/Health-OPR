import express, { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../../../core/validate.js';
import { isUuid, withTenant } from '../../../../core/db.js';
import { notFound, forbidden } from '../../../../core/errors.js';
import { PERMISSIONS, requirePermission } from '../../../../shared/staff-access/permissions.js';
import {
  baseClaimQuery,
  decideClaim,
  getClaimById,
  presentClaim,
  recordRepayment,
  submitClaim,
} from './service.js';
import { calculateClaimStats } from './calc.js';
import { LOAN_TYPES, getLoanSettings, presentLoanSettings, recordPayout } from './loans.js';
import { recordAudit, auditContext } from '../../../../shared/audit/index.js';
import {
  MAX_PDF_BYTES,
  addAttachment,
  attachmentsFor,
  getAttachment,
  removeAttachment,
  sendAttachment,
} from './attachments.js';

// Files arrive as the raw request body (one file per request); the type is checked from its bytes.
const rawFile = express.raw({ type: () => true, limit: MAX_PDF_BYTES });
const withFiles = async (trx, orgId, rows) => {
  const map = await attachmentsFor(
    trx,
    orgId,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({ ...presentClaim(r), attachments: map[r.id] ?? [] }));
};

const P = PERMISSIONS;

/** Separation of duties: nobody decides or records repayments on their own request. */
function assertNotOwnRequest(auth, claim) {
  if (auth.employee?.id && auth.employee.id === claim.employee_id) {
    throw forbidden('You cannot act on your own request. Another HR user must handle it.');
  }
}
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const CLAIM_TYPES = ['insurance', 'salary_advance', 'loan', 'other'];
const CLAIM_STATUSES = ['pending', 'approved', 'rejected'];

// Money in paise (string of digits or integer)
const amountSchema = z
  .union([z.string().regex(/^\d+$/, 'Must be an integer amount in paise'), z.number().int().min(0)])
  .transform((v) => String(v));

const submitClaimSchema = z
  .object({
    claimType: z.enum(CLAIM_TYPES),
    claimTypeLabel: z.string().trim().max(100).optional(),
    requestedAmount: amountSchema.optional(),
    purpose: z.string().trim().min(3).max(1000),
    requestedDate: DATE.optional(),
    durationMonths: z.number().int().min(1).max(60).optional(),
    repaymentNotes: z.string().trim().max(1000).optional(),
    // https only: the link is shown to HR, so javascript:, data: and other schemes are refused.
    supportingDocumentUrl: z
      .string()
      .trim()
      .max(1000)
      .url()
      .refine((v) => /^https:\/\//i.test(v), 'Use an https:// link')
      .optional(),
    additionalComments: z.string().trim().max(2000).optional(),
    idempotencyKey: z.string().trim().max(100).optional(),
  })
  .strict();

const decideClaimSchema = z
  .object({
    status: z.enum(['approved', 'rejected']),
    decisionComment: z.string().trim().max(1000).optional(),
    approvedAmount: amountSchema.optional(),
    // Loans and salary advances: number of monthly payroll deductions (HR decides at approval).
    approvedMonths: z.number().int().min(1).max(120).optional(),
  })
  .strict();

const limitSchema = amountSchema.nullable();
const loanSettingsSchema = z
  .object({
    loans: z.object({ enabled: z.boolean(), hrLimit: limitSchema }).strict(),
    advances: z.object({ enabled: z.boolean(), hrLimit: limitSchema }).strict(),
  })
  .strict()
  .refine(
    (v) =>
      (!v.loans.enabled || BigInt(v.loans.hrLimit ?? 0) > 0n) &&
      (!v.advances.enabled || BigInt(v.advances.hrLimit ?? 0) > 0n),
    { message: 'Set an HR approval limit above zero before switching an option on' },
  );

const payoutSchema = z.union([
  z.object({ expectedPaymentDate: DATE }).strict(),
  z.object({ paidOn: DATE, reference: z.string().trim().min(2).max(100) }).strict(),
]);

const isOwner = (auth) => auth.roleKeys?.includes('organization_owner');

const repayClaimSchema = z
  .object({
    amount: amountSchema,
  })
  .strict();

const listQuerySchema = z.object({
  status: z.enum([...CLAIM_STATUSES, 'all']).default('all'),
  claimType: z.enum([...CLAIM_TYPES, 'all']).default('all'),
  employeeId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export function claimsRouter({ db, storage }) {
  const router = Router();

  // Loan and advance options: everyone who works with claims can read them; only the owner changes them.
  router.get('/loan-settings', async (req, res) => {
    if (!isOwner(req.auth) && !req.auth.permissions.has(P.CLAIMS_READ)) throw forbidden();
    const orgId = req.auth.organizationId;
    const s = await withTenant(db, orgId, (trx) => getLoanSettings(trx, orgId));
    res.json({ ...presentLoanSettings(s), canChange: isOwner(req.auth) });
  });

  router.put('/loan-settings', async (req, res) => {
    if (!isOwner(req.auth)) throw forbidden('Only an organization owner can change loan settings');
    const body = validate(loanSettingsSchema, req.body);
    const orgId = req.auth.organizationId;
    const s = await withTenant(db, orgId, async (trx) => {
      const [row] = await trx('organizations')
        .where({ id: orgId })
        .update({
          loans_enabled: body.loans.enabled,
          loan_hr_limit: body.loans.hrLimit,
          advances_enabled: body.advances.enabled,
          advance_hr_limit: body.advances.hrLimit,
          updated_at: trx.fn.now(),
        })
        .returning(['loans_enabled', 'advances_enabled', 'loan_hr_limit', 'advance_hr_limit']);
      await recordAudit(trx, {
        ...auditContext(req),
        action: 'loan_settings.changed',
        entityType: 'organization',
        entityId: orgId,
        metadata: presentLoanSettings(row),
      });
      return row;
    });
    res.json({ ...presentLoanSettings(s), canChange: true });
  });

  // Finance: approved loans/advances only, with the minimum fields needed to pay them.
  router.get('/payouts', requirePermission(P.CLAIMS_DISBURSE), async (req, res) => {
    const { status } = validate(
      z.object({ status: z.enum(['open', 'paid', 'all']).default('open') }),
      req.query,
    );
    const orgId = req.auth.organizationId;
    const rows = await withTenant(db, orgId, (trx) => {
      const q = baseClaimQuery(trx, orgId)
        .where('c.status', 'approved')
        .whereIn('c.claim_type', LOAN_TYPES)
        .orderBy('c.decided_at');
      if (req.auth.branchIds !== null) q.whereIn('e.branch_id', req.auth.branchIds);
      if (status === 'open') q.whereIn('c.payment_status', ['awaiting_payment', 'scheduled']);
      if (status === 'paid') q.where('c.payment_status', 'paid');
      return q;
    });
    res.json({
      data: rows.map((c) => ({
        id: c.id,
        claimType: c.claim_type,
        employee: { fullName: c.employee_name, employeeNumber: c.employee_number },
        approvedAmount: String(c.approved_amount),
        approvedMonths: c.approved_months,
        instalmentAmount: c.instalment_amount ? String(c.instalment_amount) : null,
        approvedAt: c.decided_at,
        approvedBy: c.decider_name,
        status: c.payment_status,
        expectedPaymentDate: c.expected_payment_date,
        paidOn: c.paid_on,
        reference: c.payment_reference,
        repaymentStartsOn: c.repayment_start,
      })),
    });
  });

  router.post('/:id/payout', requirePermission(P.CLAIMS_DISBURSE), async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const body = validate(payoutSchema, req.body);
    const orgId = req.auth.organizationId;
    const claim = await withTenant(db, orgId, async (trx) => {
      await trx('employee_claims')
        .where({ organization_id: orgId, id: req.params.id })
        .forUpdate()
        .first('id');
      const c = await getClaimById(trx, orgId, req.params.id);
      // Finance never sees pending, rejected or non-loan requests.
      if (c.status !== 'approved' || !LOAN_TYPES.includes(c.claim_type)) throw notFound();
      if (req.auth.branchIds !== null && !req.auth.branchIds.includes(c.branch_id))
        throw notFound();
      assertNotOwnRequest(req.auth, c);
      await recordPayout(trx, orgId, c, body, req.auth);
      return getClaimById(trx, orgId, c.id);
    });
    res.json({
      id: claim.id,
      status: claim.payment_status,
      expectedPaymentDate: claim.expected_payment_date,
      paidOn: claim.paid_on,
      reference: claim.payment_reference,
      repaymentStartsOn: claim.repayment_start,
    });
  });

  // HR / Owner list all claims
  router.get('/', requirePermission(P.CLAIMS_READ), async (req, res) => {
    const q = validate(listQuerySchema, req.query);
    const orgId = req.auth.organizationId;

    const result = await withTenant(db, orgId, async (trx) => {
      let query = baseClaimQuery(trx, orgId);

      if (req.auth.branchIds !== null) {
        query = query.whereIn('e.branch_id', req.auth.branchIds);
      }
      if (q.status !== 'all') {
        query = query.where('c.status', q.status);
      }
      if (q.claimType !== 'all') {
        query = query.where('c.claim_type', q.claimType);
      }
      if (q.employeeId) {
        query = query.where('c.employee_id', q.employeeId);
      }
      if (q.departmentId) {
        query = query.where('e.department_id', q.departmentId);
      }
      if (q.branchId) {
        query = query.where('e.branch_id', q.branchId);
      }

      const countResult = await query.clone().clearSelect().count({ total: '*' }).first();
      const total = Number(countResult?.total ?? 0);

      const rows = await query.orderBy('c.created_at', 'desc').limit(q.limit).offset(q.offset);

      return {
        total,
        data: await withFiles(trx, orgId, rows),
      };
    });

    res.json(result);
  });

  // Owner Financial Dashboard & Analytics (§9.4, §11.5)
  router.get('/analytics', requirePermission(P.CLAIMS_READ), async (req, res) => {
    const orgId = req.auth.organizationId;

    const stats = await withTenant(db, orgId, async (trx) => {
      let query = baseClaimQuery(trx, orgId);
      if (req.auth.branchIds !== null) {
        query = query.whereIn('e.branch_id', req.auth.branchIds);
      }
      const claims = await query;
      return calculateClaimStats(claims);
    });

    res.json(stats);
  });

  // HR view single claim
  router.get('/:id', requirePermission(P.CLAIMS_READ), async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const orgId = req.auth.organizationId;

    const claim = await withTenant(db, orgId, async (trx) => {
      const c = await getClaimById(trx, orgId, req.params.id);
      if (req.auth.branchIds !== null && !req.auth.branchIds.includes(c.branch_id)) {
        throw forbidden();
      }
      return (await withFiles(trx, orgId, [c]))[0];
    });

    res.json(claim);
  });

  // HR (or the owner/admin auditing) opens an evidence file of a request in their scope.
  router.get('/:id/attachments/:attId', requirePermission(P.CLAIMS_READ), async (req, res) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.attId)) throw notFound();
    const orgId = req.auth.organizationId;
    const attachment = await withTenant(db, orgId, async (trx) => {
      const c = await getClaimById(trx, orgId, req.params.id);
      if (req.auth.branchIds !== null && !req.auth.branchIds.includes(c.branch_id)) {
        throw forbidden();
      }
      const a = await getAttachment(trx, orgId, c.id, req.params.attId);
      await recordAudit(trx, {
        ...auditContext(req),
        action: 'claim.attachment_viewed',
        entityType: 'employee_claim',
        entityId: c.id,
        metadata: { attachmentId: a.id },
      });
      return a;
    });
    await sendAttachment(res, { storage, attachment });
  });

  // HR approve / reject claim
  router.post('/:id/decide', requirePermission(P.CLAIMS_MANAGE), async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const body = validate(decideClaimSchema, req.body);
    const orgId = req.auth.organizationId;

    const claim = await withTenant(db, orgId, async (trx) => {
      const c = await getClaimById(trx, orgId, req.params.id);
      if (req.auth.branchIds !== null && !req.auth.branchIds.includes(c.branch_id)) {
        throw forbidden();
      }
      assertNotOwnRequest(req.auth, c);
      return decideClaim(trx, orgId, req.params.id, body, req.auth);
    });

    res.json(presentClaim(claim));
  });

  // HR record loan/advance repayment
  router.post('/:id/repay', requirePermission(P.CLAIMS_MANAGE), async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const body = validate(repayClaimSchema, req.body);
    const orgId = req.auth.organizationId;

    const claim = await withTenant(db, orgId, async (trx) => {
      const c = await getClaimById(trx, orgId, req.params.id);
      if (req.auth.branchIds !== null && !req.auth.branchIds.includes(c.branch_id)) {
        throw forbidden();
      }
      assertNotOwnRequest(req.auth, c);
      return recordRepayment(trx, orgId, req.params.id, body.amount, req.auth.userId);
    });

    res.json(presentClaim(claim));
  });

  return router;
}

/**
 * Self-service financial requests for normal employees (§9.1, §9.2).
 */
export function selfClaimsRouter({ db, storage }) {
  const router = Router();

  const requireEmployee = (req) => {
    if (!req.auth.employee) throw notFound('No employee profile linked to this login');
    return req.auth.employee.id;
  };

  // Which request types the owner has switched on (the form hides the others).
  router.get('/options', async (req, res) => {
    requireEmployee(req);
    const orgId = req.auth.organizationId;
    const s = await withTenant(db, orgId, (trx) => getLoanSettings(trx, orgId));
    res.json({
      loansEnabled: Boolean(s?.loans_enabled),
      advancesEnabled: Boolean(s?.advances_enabled),
      uploadsAvailable: Boolean(storage?.provider && storage.provider !== 'none'),
    });
  });

  // Employee list own claims
  router.get('/', async (req, res) => {
    const me = requireEmployee(req);
    const orgId = req.auth.organizationId;

    const data = await withTenant(db, orgId, async (trx) =>
      withFiles(
        trx,
        orgId,
        await baseClaimQuery(trx, orgId).where('c.employee_id', me).orderBy('c.created_at', 'desc'),
      ),
    );

    res.json({ data });
  });

  // Employee submit financial request
  router.post('/', async (req, res) => {
    const me = requireEmployee(req);
    const body = validate(submitClaimSchema, req.body);
    const orgId = req.auth.organizationId;

    const claim = await withTenant(db, orgId, (trx) => submitClaim(trx, orgId, me, body));

    res.status(201).json(presentClaim(claim));
  });

  // Employee view specific claim
  router.get('/:id', async (req, res) => {
    const me = requireEmployee(req);
    if (!isUuid(req.params.id)) throw notFound();
    const orgId = req.auth.organizationId;

    const claim = await withTenant(db, orgId, async (trx) => {
      const c = await getClaimById(trx, orgId, req.params.id);
      if (c.employee_id !== me) throw forbidden('You can only view your own claims');
      return (await withFiles(trx, orgId, [c]))[0];
    });

    res.json(claim);
  });

  const ownClaim = async (trx, orgId, me, id) => {
    if (!isUuid(id)) throw notFound();
    const c = await getClaimById(trx, orgId, id);
    // Someone else's request looks like it does not exist.
    if (c.employee_id !== me) throw notFound('Claim request not found');
    return c;
  };

  // Employee adds a bill or letter to their own pending request (one file per call, at most 3).
  router.post('/:id/attachments', rawFile, async (req, res) => {
    const me = requireEmployee(req);
    const orgId = req.auth.organizationId;
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const attachment = await withTenant(db, orgId, async (trx) =>
      addAttachment(trx, {
        storage,
        orgId,
        claim: await ownClaim(trx, orgId, me, req.params.id),
        auth: req.auth,
        body,
        fileName: req.get('x-file-name'),
        ip: req.ip ?? null,
        requestId: req.id,
      }),
    );
    res.status(201).json(attachment);
  });

  router.get('/:id/attachments/:attId', async (req, res) => {
    const me = requireEmployee(req);
    const orgId = req.auth.organizationId;
    if (!isUuid(req.params.attId)) throw notFound();
    const attachment = await withTenant(db, orgId, async (trx) => {
      const c = await ownClaim(trx, orgId, me, req.params.id);
      return getAttachment(trx, orgId, c.id, req.params.attId);
    });
    await sendAttachment(res, { storage, attachment });
  });

  router.delete('/:id/attachments/:attId', async (req, res) => {
    const me = requireEmployee(req);
    const orgId = req.auth.organizationId;
    if (!isUuid(req.params.attId)) throw notFound();
    await withTenant(db, orgId, async (trx) =>
      removeAttachment(trx, {
        storage,
        orgId,
        claim: await ownClaim(trx, orgId, me, req.params.id),
        attachmentId: req.params.attId,
        auth: req.auth,
        ip: req.ip ?? null,
        requestId: req.id,
      }),
    );
    res.status(204).end();
  });

  return router;
}
