import { createHash } from 'node:crypto';
import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { fromPaise, toPaise } from '../../../../core/money.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { recordPaymentInTransaction } from '../billing/index.js';
import * as repo from './insurance.repository.js';
import {
  TERMINAL_STAGES,
  formatClaimNumber,
  sameClaimRequest,
  stageChangeRefusal,
} from './insurance.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');

const REFUSAL_MESSAGES = {
  CLAIM_CLOSED: 'This claim is already closed (paid or rejected)',
  INVALID_STAGE_TRANSITION: 'That stage transition is not allowed from the current stage',
  QUERY_NOTE_REQUIRED: 'Add a note (at least 3 characters) describing the insurer query',
  REJECTION_REASON_REQUIRED: 'Add a reason (at least 3 characters) for rejecting the claim',
  APPROVED_AMOUNT_INVALID: 'Approved amount must be greater than zero',
  APPROVED_EXCEEDS_CLAIMED: 'Approved amount cannot exceed the claimed amount',
  CLAIM_BILL_REQUIRED: 'Link a finalized or partially paid bill before marking the claim paid',
  BILL_ALREADY_LINKED: 'This claim is already linked to another bill',
  CLAIM_NOT_APPROVED: 'Approve the claim before marking it paid',
  PAID_AMOUNT_INVALID: 'Paid amount must be greater than zero',
  PAID_EXCEEDS_APPROVED: 'Paid amount cannot exceed the approved amount',
};
const refused = (code) => conflict(code, REFUSAL_MESSAGES[code]);
const derivedKey = (prefix, key) => `${prefix}-${createHash('sha256').update(key).digest('hex')}`;

const presentPayer = (p) => ({
  id: p.id,
  name: p.name,
  payerType: p.payer_type,
  code: p.code,
  contactPhone: p.contact_phone,
  contactEmail: p.contact_email,
  active: p.active,
  createdAt: p.created_at,
});

const presentClaim = (c) => ({
  id: c.id,
  claimNumber: c.claim_number,
  stage: c.stage,
  patient: { id: c.patient_id, fullName: c.patient_name, patientNumber: c.patient_number },
  branch: { id: c.branch_id, name: c.branch_name },
  bill: c.bill_id
    ? { id: c.bill_id, billNumber: c.bill_number ?? null, status: c.bill_status ?? null }
    : null,
  admissionId: c.admission_id,
  payerId: c.payer_id,
  payerType: c.payer_type ?? null,
  insurerName: c.insurer_name,
  policyNumber: c.policy_number,
  claimedAmount: c.claimed_amount,
  approvedAmount: c.approved_amount,
  paidAmount: c.paid_amount,
  settlementPaymentId: c.settlement_payment_id,
  notes: c.notes,
  createdBy: c.created_by_name ?? null,
  createdAt: c.created_at,
  updatedAt: c.updated_at,
});

const presentEvent = (e) => ({
  id: e.id,
  fromStage: e.from_stage,
  toStage: e.to_stage,
  amount: e.amount,
  note: e.note,
  actor: e.actor_name ?? null,
  createdAt: e.created_at,
});

async function claimDetail(trx, org, id) {
  const claim = await repo.findClaimView(trx, org, id);
  const events = await repo.listEvents(trx, org, id);
  return { ...presentClaim(claim), events: events.map(presentEvent) };
}

async function resolveBranchId(trx, auth, requested) {
  const org = auth.organizationId;
  if (requested) {
    if (!inBranchScope(auth, requested)) throw notFound('Branch not found');
    const br = await repo.findBranch(trx, org, requested);
    if (!br) throw notFound('Branch not found');
    return br.id;
  }
  if (auth.branchIds && auth.branchIds.length === 1) return auth.branchIds[0];
  const branches = await trx('branches')
    .where({ organization_id: org })
    .orderBy('created_at')
    .select('id');
  if (!branches.length) throw conflict('NO_BRANCH', 'Create a branch first');
  if (branches.length === 1 && inBranchScope(auth, branches[0].id)) return branches[0].id;
  throw new AppError(400, 'VALIDATION_ERROR', 'Choose a branch');
}

export async function listPayers(db, auth, query) {
  const org = auth.organizationId;
  return (await withTenant(db, org, (trx) => repo.listPayers(trx, org, query))).map(presentPayer);
}

export async function createPayer(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    let payer;
    try {
      payer = await repo.insertPayer(trx, {
        organization_id: org,
        name: body.name,
        payer_type: body.payerType,
        code: body.code ?? null,
        contact_phone: body.contactPhone ?? null,
        contact_email: body.contactEmail ?? null,
      });
    } catch (err) {
      if (err.code === '23505') throw conflict('PAYER_EXISTS', 'A payer with that name exists');
      throw err;
    }
    await recordAudit(trx, {
      ...audit,
      action: 'insurance.payer_created',
      entityType: 'insurance_payer',
      entityId: payer.id,
      metadata: { name: payer.name, payerType: payer.payer_type },
    });
    return presentPayer(payer);
  });
}

export async function listClaims(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rows = await repo.listClaims(trx, org, query, auth.branchIds);
    const summary = await repo.claimSummary(trx, org, auth.branchIds, query.branchId);
    return {
      data: rows.map(presentClaim),
      summary: {
        totalClaims: Number(summary?.total_claims ?? 0),
        pendingClaims: Number(summary?.pending_claims ?? 0),
        pendingPaise: String(summary?.pending_paise ?? '0'),
        approvedPaise: String(summary?.approved_paise ?? '0'),
        paidPaise: String(summary?.paid_paise ?? '0'),
      },
    };
  });
}

export async function getClaim(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const claim = await repo.findClaim(trx, org, id);
    if (!claim || !inBranchScope(auth, claim.branch_id)) throw notFound('Claim not found');
    return claimDetail(trx, org, id);
  });
}

export async function createClaim(db, auth, audit, body, key) {
  const org = auth.organizationId;
  const claimedPaise = toPaise(body.claimedAmount);
  if (claimedPaise <= 0n) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Claimed amount must be greater than zero');
  }
  return withTenant(db, org, async (trx) => {
    const existing = await repo.findClaimByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        !sameClaimRequest(existing, {
          patientId: body.patientId,
          branchId: existing.branch_id,
          billId: body.billId ?? null,
          admissionId: body.admissionId ?? null,
          payerId: body.payerId ?? null,
          policyNumber: body.policyNumber ?? null,
          insurerName: body.insurerName,
          claimedAmountPaise: claimedPaise,
          userId: auth.userId,
        }) ||
        (body.branchId && body.branchId !== existing.branch_id)
      ) {
        throw keyReused();
      }
      return { claim: await claimDetail(trx, org, existing.id), replayed: true };
    }

    const patient = await repo.findPatient(trx, org, body.patientId);
    if (!patient) throw notFound('Patient not found');
    if (patient.status !== 'active') {
      throw conflict('PATIENT_INACTIVE', 'Claims can only be opened for active patients');
    }
    let branchId = body.branchId ?? null;
    if (body.billId) {
      const bill = await repo.findBill(trx, org, body.billId);
      if (!bill || bill.patient_id !== body.patientId) throw notFound('Bill not found for patient');
      if (bill.status !== 'finalized' && bill.status !== 'partially_paid') {
        throw conflict(
          'BILL_NOT_CLAIMABLE',
          'Only a finalized or partially paid bill can be linked to a claim',
        );
      }
      if (branchId && branchId !== bill.branch_id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Bill belongs to a different branch');
      }
      branchId = bill.branch_id;
    }
    if (body.admissionId) {
      const adm = await repo.findAdmission(trx, org, body.admissionId);
      if (!adm || adm.patient_id !== body.patientId) {
        throw notFound('Admission not found for patient');
      }
      if (branchId && branchId !== adm.branch_id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Admission belongs to a different branch');
      }
      branchId = branchId ?? adm.branch_id;
    }
    branchId = await resolveBranchId(trx, auth, branchId);
    if (!inBranchScope(auth, branchId)) throw notFound('Branch not found');

    if (body.payerId) {
      const payer = await repo.findPayer(trx, org, body.payerId);
      if (!payer || !payer.active) throw notFound('Active payer not found');
    }

    const seq = await repo.nextClaimNumber(trx, org);
    const claimNumber = formatClaimNumber(seq);
    let claim;
    try {
      claim = await repo.insertClaim(trx, {
        organization_id: org,
        branch_id: branchId,
        patient_id: body.patientId,
        bill_id: body.billId ?? null,
        admission_id: body.admissionId ?? null,
        payer_id: body.payerId ?? null,
        insurer_name: body.insurerName,
        policy_number: body.policyNumber ?? null,
        claim_number: claimNumber,
        stage: 'preauthorization',
        claimed_amount: fromPaise(claimedPaise),
        approved_amount: '0.00',
        paid_amount: '0.00',
        notes: body.notes ?? null,
        idempotency_key: key,
        created_by_user_id: auth.userId,
        updated_by_user_id: auth.userId,
      });
    } catch (err) {
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await repo.insertEvent(trx, {
      organization_id: org,
      claim_id: claim.id,
      from_stage: null,
      to_stage: 'preauthorization',
      amount: claim.claimed_amount,
      note: body.notes ?? 'Preauthorization initiated',
      actor_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'insurance.claim_created',
      entityType: 'insurance_claim',
      entityId: claim.id,
      metadata: {
        claimNumber: claim.claim_number,
        insurerName: claim.insurer_name,
        claimedAmount: claim.claimed_amount,
      },
    });
    return { claim: await claimDetail(trx, org, claim.id), replayed: false };
  });
}

export async function updateClaimStage(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const claim = await repo.findClaim(trx, org, id, { lock: true });
    if (!claim || !inBranchScope(auth, claim.branch_id)) throw notFound('Claim not found');

    const approvedPaise = body.approvedAmount ? toPaise(body.approvedAmount) : null;
    const refusal = stageChangeRefusal({
      claim,
      toStage: body.stage,
      approvedAmountPaise: approvedPaise,
      note: body.note ?? null,
    });
    if (refusal) throw refused(refusal);

    const patch = { stage: body.stage, updated_by_user_id: auth.userId };
    let eventAmount = null;
    if (body.stage === 'approved') {
      const nextApproved = approvedPaise ?? toPaise(claim.claimed_amount);
      patch.approved_amount = fromPaise(nextApproved);
      eventAmount = patch.approved_amount;
    }

    await repo.updateClaim(trx, org, claim.id, patch);
    await repo.insertEvent(trx, {
      organization_id: org,
      claim_id: claim.id,
      from_stage: claim.stage,
      to_stage: body.stage,
      amount: eventAmount,
      note: body.note ?? null,
      actor_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'insurance.claim_stage_changed',
      entityType: 'insurance_claim',
      entityId: claim.id,
      metadata: {
        claimNumber: claim.claim_number,
        from: claim.stage,
        to: body.stage,
        amount: eventAmount,
      },
    });
    return claimDetail(trx, org, claim.id);
  });
}

export async function linkClaimBill(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const claim = await repo.findClaim(trx, org, id, { lock: true });
    if (!claim || !inBranchScope(auth, claim.branch_id)) throw notFound('Claim not found');
    if (TERMINAL_STAGES.includes(claim.stage)) throw refused('CLAIM_CLOSED');
    if (claim.bill_id === body.billId) return claimDetail(trx, org, claim.id);
    if (claim.bill_id) throw refused('BILL_ALREADY_LINKED');

    const bill = await repo.findBill(trx, org, body.billId);
    if (!bill || bill.patient_id !== claim.patient_id) throw notFound('Bill not found for patient');
    if (bill.branch_id !== claim.branch_id) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Bill belongs to a different branch');
    }
    if (bill.status !== 'finalized' && bill.status !== 'partially_paid') {
      throw conflict(
        'BILL_NOT_CLAIMABLE',
        'Only a finalized or partially paid bill can be linked to a claim',
      );
    }

    await repo.updateClaim(trx, org, claim.id, {
      bill_id: bill.id,
      updated_by_user_id: auth.userId,
    });
    await repo.insertEvent(trx, {
      organization_id: org,
      claim_id: claim.id,
      from_stage: claim.stage,
      to_stage: claim.stage,
      amount: null,
      note: `Linked bill ${bill.bill_number}`,
      actor_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'insurance.claim_bill_linked',
      entityType: 'insurance_claim',
      entityId: claim.id,
      metadata: { claimNumber: claim.claim_number, billId: bill.id, billNumber: bill.bill_number },
    });
    return claimDetail(trx, org, claim.id);
  });
}

export async function settleClaim(db, auth, audit, id, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const settled = await repo.findClaimBySettlementKey(trx, org, key);
    if (settled) {
      if (
        !inBranchScope(auth, settled.branch_id) ||
        settled.id !== id ||
        settled.updated_by_user_id !== auth.userId ||
        (body.paidAmount && toPaise(body.paidAmount) !== toPaise(settled.paid_amount))
      ) {
        throw keyReused();
      }
      return { claim: await claimDetail(trx, org, settled.id), replayed: true };
    }

    const claim = await repo.findClaim(trx, org, id, { lock: true });
    if (!claim || !inBranchScope(auth, claim.branch_id)) throw notFound('Claim not found');

    const paidPaise = body.paidAmount ? toPaise(body.paidAmount) : null;
    const refusal = stageChangeRefusal({
      claim,
      toStage: 'paid',
      paidAmountPaise: paidPaise,
      note: body.note ?? null,
    });
    if (refusal) throw refused(refusal);

    const nextPaid = fromPaise(paidPaise ?? toPaise(claim.approved_amount));
    const settlement = await recordPaymentInTransaction(trx, {
      auth,
      audit,
      billId: claim.bill_id,
      amount: nextPaid,
      method: 'insurance_tpa',
      reference: body.reference ?? claim.claim_number,
      idempotencyKey: derivedKey('tpa', key),
    });
    const patch = {
      stage: 'paid',
      paid_amount: nextPaid,
      settlement_idempotency_key: key,
      settlement_payment_id: settlement.payment.id,
      updated_by_user_id: auth.userId,
    };

    try {
      await repo.updateClaim(trx, org, claim.id, patch);
    } catch (err) {
      if (err.code === '23505' && /settlement/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await repo.insertEvent(trx, {
      organization_id: org,
      claim_id: claim.id,
      from_stage: claim.stage,
      to_stage: 'paid',
      amount: nextPaid,
      note: body.note ?? null,
      actor_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'insurance.claim_stage_changed',
      entityType: 'insurance_claim',
      entityId: claim.id,
      metadata: {
        claimNumber: claim.claim_number,
        from: claim.stage,
        to: 'paid',
        amount: nextPaid,
      },
    });
    return { claim: await claimDetail(trx, org, claim.id), replayed: false };
  });
}
