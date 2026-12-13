import { notFound, AppError, conflict } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { assertRequestAllowed, isLoanType, loanApproval } from './loans.js';
import { scheduleOnDecision, scheduleOnRepaid } from './attachments.js';

export function presentClaim(c) {
  const approved = c.approved_amount ? BigInt(c.approved_amount) : 0n;
  const repaid = c.repaid_amount ? BigInt(c.repaid_amount) : 0n;
  const outstanding = approved > repaid ? approved - repaid : 0n;

  return {
    id: c.id,
    claimType: c.claim_type,
    claimTypeLabel: c.claim_type_label,
    requestedAmount: c.requested_amount ? String(c.requested_amount) : null,
    purpose: c.purpose,
    requestedDate: c.requested_date,
    durationMonths: c.duration_months,
    repaymentNotes: c.repayment_notes,
    supportingDocumentUrl: c.supporting_document_url,
    additionalComments: c.additional_comments,
    status: c.status,
    approvedAmount: c.approved_amount ? String(c.approved_amount) : null,
    repaidAmount: String(c.repaid_amount || '0'),
    outstandingAmount: String(outstanding),
    repaymentComplete: Boolean(c.repayment_complete),
    approvedMonths: c.approved_months ?? null,
    instalmentAmount: c.instalment_amount ? String(c.instalment_amount) : null,
    payment: c.payment_status
      ? {
          status: c.payment_status,
          expectedDate: c.expected_payment_date ?? null,
          paidOn: c.paid_on ?? null,
          reference: c.payment_reference ?? null,
          repaymentStartsOn: c.repayment_start ?? null,
        }
      : null,
    employee: c.employee_id
      ? {
          id: c.employee_id,
          fullName: c.employee_name,
          employeeNumber: c.employee_number,
          department: c.department_name,
          branchId: c.branch_id,
        }
      : null,
    decidedBy: c.decided_by_user_id
      ? {
          id: c.decided_by_user_id,
          fullName: c.decider_name,
        }
      : null,
    decidedAt: c.decided_at,
    decisionComment: c.decision_comment,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}

export function baseClaimQuery(trx, orgId) {
  return trx('employee_claims as c')
    .join('employees as e', 'e.id', 'c.employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .leftJoin('users as u', 'u.id', 'c.decided_by_user_id')
    .where('c.organization_id', orgId)
    .select(
      'c.*',
      'e.full_name as employee_name',
      'e.employee_number',
      'e.branch_id',
      'd.name as department_name',
      'u.full_name as decider_name',
    );
}

export async function getClaimById(trx, orgId, claimId) {
  const row = await baseClaimQuery(trx, orgId).where('c.id', claimId).first();
  if (!row) throw notFound('Claim request not found');
  return row;
}

export async function submitClaim(trx, orgId, employeeId, data) {
  // Check employee belongs to org and is active/on_notice
  const emp = await trx('employees')
    .where({ organization_id: orgId, id: employeeId })
    .whereIn('employment_status', ['active', 'on_notice'])
    .first('id', 'branch_id');
  if (!emp) throw notFound('Active employee not found');
  await assertRequestAllowed(trx, orgId, data.claimType);

  // A retry with the same key returns the original claim, but only to the employee who sent it.
  const replay = async () => {
    const existing = await trx('employee_claims')
      .where({ organization_id: orgId, idempotency_key: data.idempotencyKey })
      .first('id', 'employee_id');
    if (!existing) return null;
    if (existing.employee_id !== employeeId) {
      throw conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'This request key was already used for another request',
      );
    }
    return getClaimById(trx, orgId, existing.id);
  };
  if (data.idempotencyKey) {
    const earlier = await replay();
    if (earlier) return earlier;
  }

  // ON CONFLICT DO NOTHING waits for a parallel insert with the same key; if that one commits,
  // no row comes back and the committed claim is returned instead of a unique-violation 500 (QA Q5).
  const [row] = await trx('employee_claims')
    .insert({
      organization_id: orgId,
      employee_id: employeeId,
      claim_type: data.claimType,
      claim_type_label: data.claimTypeLabel || null,
      requested_amount: data.requestedAmount || null,
      purpose: data.purpose,
      requested_date: data.requestedDate || trx.raw('CURRENT_DATE'),
      duration_months: data.durationMonths || null,
      repayment_notes: data.repaymentNotes || null,
      supporting_document_url: data.supportingDocumentUrl || null,
      additional_comments: data.additionalComments || null,
      idempotency_key: data.idempotencyKey || null,
      status: 'pending',
    })
    .onConflict(['organization_id', 'idempotency_key'])
    .ignore()
    .returning('*');
  if (!row) {
    const committed = await replay();
    if (committed) return committed;
    throw conflict('CONFLICT', 'Please try again');
  }

  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId: null,
    action: 'claim.submitted',
    entityType: 'employee_claim',
    entityId: row.id,
    metadata: {
      claimType: row.claim_type,
      requestedAmount: row.requested_amount,
      employeeId,
    },
  });

  return getClaimById(trx, orgId, row.id);
}

/** Row lock so two simultaneous decisions or repayments can't both apply. */
async function lockClaim(trx, orgId, claimId) {
  await trx('employee_claims')
    .where({ organization_id: orgId, id: claimId })
    .forUpdate()
    .first('id');
}

export async function decideClaim(trx, orgId, claimId, decision, auth) {
  const actorUserId = auth.userId;
  await lockClaim(trx, orgId, claimId);
  const claim = await getClaimById(trx, orgId, claimId);
  if (claim.status !== 'pending') {
    throw conflict('CLAIM_ALREADY_DECIDED', 'This claim has already been decided');
  }

  const patch = {
    status: decision.status,
    decision_comment: decision.decisionComment || null,
    decided_by_user_id: actorUserId,
    decided_at: trx.fn.now(),
    updated_at: trx.fn.now(),
  };

  if (isLoanType(claim.claim_type)) {
    // HR decides up to its approval limit; the organization owner decides any amount (B09).
    if (!auth.roleKeys?.includes('hr_manager') && !auth.roleKeys?.includes('organization_owner')) {
      throw new AppError(
        403,
        'HR_ONLY',
        'Only HR or the owner can decide loan and salary advance requests',
      );
    }
    if (decision.status === 'approved') {
      Object.assign(patch, await loanApproval(trx, orgId, claim, decision, auth));
    }
  } else if (decision.status === 'approved') {
    patch.approved_amount = decision.approvedAmount || claim.requested_amount || 0;
  }

  await trx('employee_claims').where({ organization_id: orgId, id: claimId }).update(patch);
  await scheduleOnDecision(trx, orgId, claim, decision.status);

  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId,
    action: `claim.${decision.status}`,
    entityType: 'employee_claim',
    entityId: claimId,
    metadata: {
      status: decision.status,
      approvedAmount: patch.approved_amount,
      approvedMonths: patch.approved_months,
      approvalLimit: patch.approval_limit,
      claimType: claim.claim_type,
      employeeId: claim.employee_id,
    },
  });

  return getClaimById(trx, orgId, claimId);
}

export async function recordRepayment(trx, orgId, claimId, amountPaise, actorUserId) {
  await lockClaim(trx, orgId, claimId);
  const claim = await getClaimById(trx, orgId, claimId);
  if (claim.status !== 'approved') {
    throw new AppError(400, 'CLAIM_NOT_APPROVED', 'Can only record repayment for approved claims');
  }
  if (!isLoanType(claim.claim_type)) {
    throw new AppError(400, 'NOT_REPAYABLE', 'Repayments apply only to loans and salary advances');
  }
  if (claim.payment_status !== 'paid') {
    throw new AppError(400, 'NOT_PAID_OUT', 'Nothing can be repaid before the money is paid out');
  }

  const approved = BigInt(claim.approved_amount || 0);
  const currentRepaid = BigInt(claim.repaid_amount || 0);
  const additional = BigInt(amountPaise);
  if (additional <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Repayment amount must be positive');
  }

  if (claim.repayment_complete || currentRepaid >= approved) {
    throw conflict('REPAYMENT_COMPLETE', 'This request has already been fully repaid');
  }
  if (currentRepaid + additional > approved) {
    throw new AppError(
      400,
      'REPAYMENT_EXCEEDS_OUTSTANDING',
      'The repayment is more than the outstanding amount',
    );
  }

  const newRepaid = currentRepaid + additional;
  const isComplete = newRepaid >= approved;

  await trx('employee_claims').where({ organization_id: orgId, id: claimId }).update({
    repaid_amount: newRepaid.toString(),
    repayment_complete: isComplete,
    updated_at: trx.fn.now(),
  });
  await trx('claim_repayments').insert({
    organization_id: orgId,
    claim_id: claimId,
    employee_id: claim.employee_id,
    amount: additional.toString(),
    source: 'manual',
    recorded_by_user_id: actorUserId,
  });
  if (isComplete) await scheduleOnRepaid(trx, orgId, claimId);

  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId,
    action: 'claim.repayment_recorded',
    entityType: 'employee_claim',
    entityId: claimId,
    metadata: {
      source: 'manual',
      additionalRepayment: additional.toString(),
      totalRepaid: newRepaid.toString(),
      repaymentComplete: isComplete,
    },
  });

  return getClaimById(trx, orgId, claimId);
}
