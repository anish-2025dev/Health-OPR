import { AppError, conflict } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { scheduleOnRepaid } from './attachments.js';

/**
 * Loans and salary advances (owner decisions 2026-11-21, OD-8).
 *
 * - The owner switches loans and advances on or off separately and sets the most HR may approve for
 *   each. Owners do not approve; they see the analytics.
 * - HR approves an amount up to the limit and a number of months. The monthly instalment is a fixed
 *   amount (the last month takes the remainder) and is stored with the limit on the request, so later
 *   setting changes never alter a loan already given.
 * - A finance user records the single payout: an expected date, then the paid date and bank reference.
 * - Repayment is deducted in payroll automatically, starting the month after the payout. The deduction
 *   is recorded when the payroll run is approved, at most once per request per payroll month.
 * Money is paise (bigint / numeric strings); never JS floats.
 */
export const LOAN_TYPES = Object.freeze(['loan', 'salary_advance']);
export const isLoanType = (type) => LOAN_TYPES.includes(type);
const LABEL = { loan: 'Loan repayment', salary_advance: 'Salary advance repayment' };
const SETTING = {
  loan: { enabled: 'loans_enabled', limit: 'loan_hr_limit' },
  salary_advance: { enabled: 'advances_enabled', limit: 'advance_hr_limit' },
};

export async function getLoanSettings(trx, orgId) {
  return trx('organizations')
    .where({ id: orgId })
    .first('loans_enabled', 'advances_enabled', 'loan_hr_limit', 'advance_hr_limit');
}

export const presentLoanSettings = (s) => ({
  loans: { enabled: Boolean(s?.loans_enabled), hrLimit: s?.loan_hr_limit ?? null },
  advances: { enabled: Boolean(s?.advances_enabled), hrLimit: s?.advance_hr_limit ?? null },
});

/** Refuses a new loan/advance request while the owner has that option switched off. */
export async function assertRequestAllowed(trx, orgId, claimType) {
  if (!isLoanType(claimType)) return;
  const s = await getLoanSettings(trx, orgId);
  if (!s?.[SETTING[claimType].enabled]) {
    throw new AppError(
      403,
      claimType === 'loan' ? 'LOANS_DISABLED' : 'ADVANCES_DISABLED',
      claimType === 'loan'
        ? 'Loans are not available in your organization'
        : 'Salary advances are not available in your organization',
    );
  }
}

/** Fixed monthly instalment: floor(amount / months); the last month takes the remainder. */
export function instalmentFor(amountPaise, months) {
  const amount = BigInt(amountPaise);
  const n = BigInt(months);
  if (amount <= 0n)
    throw new AppError(400, 'INVALID_AMOUNT', 'The approved amount must be positive');
  if (n < 1n) throw new AppError(400, 'INVALID_MONTHS', 'Use at least one month');
  const instalment = amount / n;
  if (instalment <= 0n) {
    throw new AppError(400, 'INVALID_MONTHS', 'Too many months for this amount');
  }
  return instalment;
}

/** First day of the month after `date` (YYYY-MM-DD), as YYYY-MM-DD. */
export function nextMonthStart(date) {
  const [y, m] = date.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/**
 * The approval fields for a loan/advance: HR up to the limit in force now, the owner any amount.
 * The limit and instalment are stored on the request.
 */
export async function loanApproval(trx, orgId, claim, { approvedAmount, approvedMonths }, auth) {
  const owner = Boolean(auth.roleKeys?.includes('organization_owner'));
  if (!owner && !auth.roleKeys?.includes('hr_manager')) {
    throw new AppError(
      403,
      'HR_ONLY',
      'Only HR or the owner can decide loan and salary advance requests',
    );
  }
  const s = await getLoanSettings(trx, orgId);
  const limit = s?.[SETTING[claim.claim_type].limit];
  const amount = BigInt(approvedAmount ?? claim.requested_amount ?? 0);
  // HR approves up to the owner's limit; the owner may approve any amount (owner decision
  // 2026-11-24, report B09: above the limit nobody could approve before).
  if (!owner) {
    if (limit === null || limit === undefined) {
      throw new AppError(
        403,
        'NO_APPROVAL_LIMIT',
        'The owner has not set an HR approval limit for this request type. The owner can approve it.',
      );
    }
    if (amount > BigInt(limit)) {
      throw new AppError(
        403,
        'ABOVE_APPROVAL_LIMIT',
        'This is more than HR may approve. The owner can approve it, or approve a lower amount.',
        { details: { limit: String(limit) } },
      );
    }
  }
  const months = approvedMonths ?? claim.duration_months;
  if (!months) {
    throw new AppError(400, 'MONTHS_REQUIRED', 'Enter the number of months for repayment');
  }
  return {
    approved_amount: amount.toString(),
    approved_months: months,
    instalment_amount: instalmentFor(amount, months).toString(),
    approval_limit: limit === null || limit === undefined ? null : String(limit),
    payment_status: 'awaiting_payment',
  };
}

/** Deductions due for one employee in the payroll month starting `periodStart`. */
export async function dueLoanDeductions(trx, orgId, employeeId, periodStart) {
  const claims = await trx('employee_claims as c')
    .where({ 'c.organization_id': orgId, 'c.employee_id': employeeId, 'c.status': 'approved' })
    .whereIn('c.claim_type', LOAN_TYPES)
    .where({ 'c.payment_status': 'paid', 'c.repayment_complete': false })
    .where('c.repayment_start', '<=', periodStart)
    .whereNotExists(function alreadyThisMonth() {
      this.select(trx.raw('1'))
        .from('claim_repayments as r')
        .whereRaw('r.claim_id = c.id')
        .where('r.period_start', periodStart);
    })
    .orderBy('c.paid_on')
    .select(
      'c.id',
      'c.claim_type',
      'c.approved_amount',
      'c.approved_months',
      'c.repaid_amount',
      'c.instalment_amount',
    );
  const out = [];
  for (const c of claims) {
    const outstanding = BigInt(c.approved_amount) - BigInt(c.repaid_amount);
    if (outstanding <= 0n) continue;
    const instalment = BigInt(c.instalment_amount);
    // The last instalment takes the remainder, so the amount is recovered in the approved months.
    const remainder = BigInt(c.approved_amount) - instalment * BigInt(c.approved_months);
    const due = outstanding <= instalment + remainder ? outstanding : instalment;
    out.push({
      claimId: c.id,
      claimType: c.claim_type,
      label: LABEL[c.claim_type],
      amount: due.toString(),
    });
  }
  return out;
}

async function applyRepayment(trx, orgId, claimId, amount) {
  const claim = await trx('employee_claims')
    .where({ organization_id: orgId, id: claimId })
    .forUpdate()
    .first('approved_amount', 'repaid_amount', 'repayment_complete', 'employee_id');
  const repaid = BigInt(claim.repaid_amount) + amount;
  const approved = BigInt(claim.approved_amount);
  if (claim.repayment_complete || repaid > approved) return null;
  const complete = repaid >= approved;
  await trx('employee_claims').where({ organization_id: orgId, id: claimId }).update({
    repaid_amount: repaid.toString(),
    repayment_complete: complete,
    updated_at: trx.fn.now(),
  });
  if (complete) await scheduleOnRepaid(trx, orgId, claimId);
  return { claim, repaid, complete };
}

/**
 * Called inside the payroll approval transaction: records each loan deduction on the run's payslips.
 * Refuses (and so rolls back the approval) if a balance changed after the run was calculated.
 */
export async function postPayrollRepayments(trx, { organizationId, run, actorUserId }) {
  const items = await trx('payroll_items')
    .where({ organization_id: organizationId, payroll_run_id: run.id })
    .select('id', 'employee_id', 'calculation_snapshot');
  let posted = 0;
  for (const item of items) {
    for (const d of item.calculation_snapshot?.inputs?.loanDeductions ?? []) {
      const amount = BigInt(d.amount);
      const already = await trx('claim_repayments')
        .where({ claim_id: d.claimId, period_start: run.period_start })
        .first('id');
      const applied = already ? null : await applyRepayment(trx, organizationId, d.claimId, amount);
      if (!applied) {
        throw conflict(
          'LOAN_BALANCE_CHANGED',
          'A loan or advance balance changed after this payroll was calculated. Recalculate it, then approve.',
        );
      }
      await trx('claim_repayments').insert({
        organization_id: organizationId,
        claim_id: d.claimId,
        employee_id: item.employee_id,
        amount: amount.toString(),
        source: 'payroll',
        period_start: run.period_start,
        payroll_run_id: run.id,
        payroll_item_id: item.id,
        recorded_by_user_id: actorUserId,
      });
      await recordAudit(trx, {
        organizationId,
        actorUserId,
        action: 'claim.repayment_recorded',
        entityType: 'employee_claim',
        entityId: d.claimId,
        metadata: {
          source: 'payroll',
          payrollRunId: run.id,
          amount: amount.toString(),
          totalRepaid: applied.repaid.toString(),
          repaymentComplete: applied.complete,
        },
      });
      posted += 1;
    }
  }
  return posted;
}

/** Finance: record the expected payout date, or the payout itself (once; immutable afterwards). */
export async function recordPayout(trx, orgId, claim, body, auth) {
  if (claim.payment_status === 'paid') {
    throw conflict('ALREADY_PAID', 'The payout has already been recorded');
  }
  if (claim.decided_by_user_id === auth.userId) {
    throw new AppError(
      403,
      'SEPARATION_OF_DUTIES',
      'The person who approved this request cannot record its payment',
    );
  }
  const patch = body.paidOn
    ? {
        payment_status: 'paid',
        paid_on: body.paidOn,
        payment_reference: body.reference,
        repayment_start: nextMonthStart(body.paidOn),
      }
    : { payment_status: 'scheduled', expected_payment_date: body.expectedPaymentDate };
  await trx('employee_claims')
    .where({ organization_id: orgId, id: claim.id })
    .update({
      ...patch,
      payment_recorded_by_user_id: auth.userId,
      payment_recorded_at: trx.fn.now(),
      updated_at: trx.fn.now(),
    });
  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId: auth.userId,
    action: body.paidOn ? 'claim.payout_recorded' : 'claim.payout_scheduled',
    entityType: 'employee_claim',
    entityId: claim.id,
    // The bank reference is kept on the request, not in the audit log.
    metadata: body.paidOn
      ? { paidOn: body.paidOn, repaymentStart: patch.repayment_start }
      : { expectedPaymentDate: body.expectedPaymentDate },
  });
}
