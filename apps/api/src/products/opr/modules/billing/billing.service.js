import { createHash } from 'node:crypto';
import { withTenant } from '../../../../core/db.js';
import { validate } from '../../../../core/validate.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { fromPaise, toPaise } from '../../../../core/money.js';
import { localParts } from '../../../../core/time.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import * as repo from './billing.repository.js';
import { addLineBody } from './billing.schemas.js';
import {
  balancePaise,
  billTotals,
  cancelRefusal,
  depositApplyRefusal,
  depositBalancePaise,
  finalizeRefusal,
  isEditable,
  lineAmounts,
  paymentRefusal,
  refundRefusal,
  samePaymentRequest,
  statusAfterPayment,
} from './billing.rules.js';

/** Country of the tax rules looked up for a bill line (rules are data per jurisdiction). */
const JURISDICTION = 'IN';
/** numeric(12,2) holds at most 9,999,999,999.99 rupees. */
const MAX_PAISE = 999_999_999_999n;

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');
const notDraft = () =>
  conflict('BILL_NOT_DRAFT', 'This bill is finalized or cancelled; its lines cannot change');
const absPaise = (p) => (p < 0n ? -p : p);

const MESSAGES = {
  BILL_NOT_DRAFT: 'Only a draft bill can be finalized',
  BILL_EMPTY: 'Add at least one line before finalizing',
  BILL_TOTAL_NEGATIVE: 'The bill total cannot be below zero',
  BILL_CANCELLED: 'This bill is already cancelled',
  BILL_HAS_PAYMENTS: 'A bill with payments cannot be cancelled',
  BILL_NOT_PAYABLE: 'Payments are taken only on a finalized bill with a balance',
  INVALID_AMOUNT: 'Amount must be greater than zero',
  OVERPAYMENT: 'This payment is more than the balance due',
  INSUFFICIENT_DEPOSIT: 'The patient deposit balance is lower than this amount',
  BILL_NOT_REFUNDABLE: 'Only a finalized or paid bill can be refunded',
  NOTHING_TO_REFUND: 'This bill has no refundable paid balance',
  REFUND_EXCEEDS_PAID: 'Refund amount cannot exceed the remaining paid balance',
};

/** Derives a fixed-length (<=100 char) collision-safe internal idempotency key. */
const derivedKey = (prefix, key) => `${prefix}-${createHash('sha256').update(key).digest('hex')}`;
const refused = (code) => conflict(code, MESSAGES[code]);

// ------------------------------------------------------------------------------ presenters
const presentTaxRule = (r) => ({
  id: r.id,
  category: r.category,
  jurisdiction: r.jurisdiction,
  ratePercent: r.rate_percent,
  effectiveFrom: r.effective_from,
  effectiveTo: r.effective_to,
  sourceReference: r.source_reference,
  approvalStatus: r.approval_status,
  createdBy: r.created_by_name ?? null,
  approvedBy: r.approved_by_name ?? null,
  approvedAt: r.approved_at,
  createdAt: r.created_at,
});

const presentBill = (b) => ({
  id: b.id,
  billNumber: b.bill_number,
  status: b.status,
  patient: { id: b.patient_id, fullName: b.patient_name, patientNumber: b.patient_number },
  branch: { id: b.branch_id, name: b.branch_name },
  admission: b.admission_id
    ? {
        id: b.admission_id,
        status: b.admission_status,
        bedCode: b.bed_code,
        admittedAt: b.admitted_at,
      }
    : null,
  encounterId: b.encounter_id,
  subtotalAmount: b.subtotal_amount,
  taxAmount: b.tax_amount,
  totalAmount: b.total_amount,
  paidAmount: b.paid_amount,
  balanceAmount: b.status === 'cancelled' ? '0.00' : fromPaise(balancePaise(b)),
  notes: b.notes,
  cancelReason: b.cancel_reason,
  createdAt: b.created_at,
  finalizedAt: b.finalized_at,
  cancelledAt: b.cancelled_at,
});

const presentLine = (l) => ({
  id: l.id,
  category: l.category,
  description: l.description,
  serviceDate: l.service_date,
  quantity: l.quantity,
  unitPrice: l.unit_price,
  taxableAmount: l.taxable_amount,
  taxRuleId: l.tax_rule_id,
  taxRatePercent: l.tax_rate_percent,
  taxAmount: l.tax_amount,
  lineTotal: l.line_total,
  createdAt: l.created_at,
});

const presentPayment = (p) => ({
  id: p.id,
  amount: p.amount,
  method: p.method,
  reference: p.reference,
  receivedAt: p.received_at,
  receivedBy: p.received_by_name ?? null,
});

/** Taxable amount and tax per rate, for the printed bill (sums of the rounded lines). */
function taxSummary(lines) {
  const byRate = new Map();
  for (const l of lines) {
    const row = byRate.get(l.tax_rate_percent) ?? { taxable: 0n, tax: 0n };
    row.taxable += toPaise(l.taxable_amount);
    row.tax += toPaise(l.tax_amount);
    byRate.set(l.tax_rate_percent, row);
  }
  return [...byRate.entries()]
    .sort(([a], [b]) => (toPaise(a) < toPaise(b) ? -1 : 1))
    .map(([rate, row]) => ({
      ratePercent: rate,
      taxableAmount: fromPaise(row.taxable),
      taxAmount: fromPaise(row.tax),
    }));
}

async function billDetail(trx, org, id) {
  const bill = await repo.findBillView(trx, org, id);
  const lines = await repo.listLines(trx, org, id);
  const payments = await repo.listPayments(trx, org, id);
  const refunds = await repo.listRefunds(trx, org, id);
  const refundedPaise = refunds.reduce((sum, r) => sum + toPaise(r.amount), 0n);
  return {
    ...presentBill(bill),
    refundedAmount: fromPaise(refundedPaise),
    lines: lines.map(presentLine),
    taxSummary: taxSummary(lines),
    payments: payments.map(presentPayment),
    refunds: refunds.map((r) => ({
      id: r.id,
      amount: r.amount,
      method: r.method,
      reason: r.reason,
      reference: r.reference,
      refundedAt: r.refunded_at,
      refundedBy: r.refunded_by_name ?? null,
    })),
  };
}

// ------------------------------------------------------------------------------- tax rules
export async function listTaxRules(db, auth, query) {
  const org = auth.organizationId;
  const rows = await withTenant(db, org, (trx) => repo.listTaxRules(trx, org, query));
  return rows.map(presentTaxRule);
}

/** A new rule starts as a draft; it is used for bills only after approval. */
export async function createTaxRule(db, auth, audit, body) {
  const org = auth.organizationId;
  if (body.effectiveTo && body.effectiveTo < body.effectiveFrom) {
    throw invalid('The end date is before the start date');
  }
  if (toPaise(body.ratePercent) > 10000n) throw invalid('A rate cannot be above 100 %');
  return withTenant(db, org, async (trx) => {
    const rule = await repo.insertTaxRule(trx, {
      organization_id: org,
      category: body.category,
      jurisdiction: body.jurisdiction,
      rate_percent: body.ratePercent,
      effective_from: body.effectiveFrom,
      effective_to: body.effectiveTo ?? null,
      source_reference: body.sourceReference,
      created_by_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.tax_rule_drafted',
      entityType: 'tax_rule',
      entityId: rule.id,
      metadata: {
        category: rule.category,
        jurisdiction: rule.jurisdiction,
        ratePercent: rule.rate_percent,
        effectiveFrom: rule.effective_from,
        sourceReference: rule.source_reference,
      },
    });
    return presentTaxRule(await repo.findTaxRuleView(trx, org, rule.id));
  });
}

/** Approval makes a rule live (and immutable). Overlapping approved versions are refused. */
export async function approveTaxRule(db, auth, audit, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rule = await repo.findTaxRule(trx, org, id, { lock: true });
    if (!rule) throw notFound('Tax rule not found');
    if (rule.approval_status !== 'draft') {
      throw conflict('NOT_DRAFT', 'Only draft rules can be approved');
    }
    await repo.lockTaxCategory(trx, org, rule.category, rule.jurisdiction);
    const overlap = await repo.findOverlappingApproved(trx, org, {
      category: rule.category,
      jurisdiction: rule.jurisdiction,
      from: rule.effective_from,
      to: rule.effective_to,
      exceptId: rule.id,
    });
    if (overlap) {
      throw conflict(
        'RULE_OVERLAP',
        `An approved ${rule.category} rule from ${overlap.effective_from} is still in force. End it the day before ${rule.effective_from} first.`,
      );
    }
    await repo.updateTaxRule(trx, org, id, {
      approval_status: 'approved',
      approved_by_user_id: auth.userId,
      approved_at: trx.fn.now(),
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.tax_rule_approved',
      entityType: 'tax_rule',
      entityId: id,
      metadata: {
        category: rule.category,
        ratePercent: rule.rate_percent,
        effectiveFrom: rule.effective_from,
      },
    });
    return presentTaxRule(await repo.findTaxRuleView(trx, org, id));
  });
}

/**
 * Ends an approved rule on a date. Lines already billed keep the rate they snapshotted, so ending a
 * rule never changes an existing bill.
 */
export async function endTaxRule(db, auth, audit, id, { effectiveTo }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rule = await repo.findTaxRule(trx, org, id, { lock: true });
    if (!rule) throw notFound('Tax rule not found');
    if (rule.approval_status !== 'approved') {
      throw conflict('NOT_APPROVED', 'Only approved rules can be ended');
    }
    if (effectiveTo < rule.effective_from) throw invalid('The end date is before the start date');
    await repo.updateTaxRule(trx, org, id, { effective_to: effectiveTo });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.tax_rule_ended',
      entityType: 'tax_rule',
      entityId: id,
      metadata: { from: rule.effective_to, to: effectiveTo },
    });
    return presentTaxRule(await repo.findTaxRuleView(trx, org, id));
  });
}

export async function deleteTaxRule(db, auth, audit, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rule = await repo.findTaxRule(trx, org, id, { lock: true });
    if (!rule) throw notFound('Tax rule not found');
    if (rule.approval_status !== 'draft') {
      throw conflict('RULE_APPROVED', 'Approved rules cannot be deleted; end them instead');
    }
    await repo.deleteTaxRule(trx, org, id);
    await recordAudit(trx, {
      ...audit,
      action: 'billing.tax_rule_deleted',
      entityType: 'tax_rule',
      entityId: id,
    });
  });
}

// ----------------------------------------------------------------------------------- bills
export async function listBills(db, auth, query) {
  const org = auth.organizationId;
  const rows = await withTenant(db, org, (trx) => repo.listBills(trx, org, query, auth.branchIds));
  return rows.map(presentBill);
}

export async function getBill(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bill = await repo.findBill(trx, org, id);
    if (!bill || !inBranchScope(auth, bill.branch_id)) throw notFound('Bill not found');
    return billDetail(trx, org, id);
  });
}

async function assertActivePatient(trx, org, patientId) {
  const patient = await repo.findPatient(trx, org, patientId);
  if (!patient) throw notFound('Patient not found');
  if (patient.status !== 'active') {
    throw conflict('PATIENT_INACTIVE', 'This patient record is not active');
  }
}

/** Opens a draft bill with the next bill number. The caller holds the patient's draft lock. */
async function openDraft(
  trx,
  org,
  { branchId, patientId, admissionId, encounterId, notes, userId },
) {
  const n = await repo.nextBillNumber(trx, org);
  return repo.insertBill(trx, {
    organization_id: org,
    branch_id: branchId,
    patient_id: patientId,
    admission_id: admissionId ?? null,
    encounter_id: encounterId ?? null,
    bill_number: `BILL-${String(n).padStart(6, '0')}`,
    notes: notes ?? null,
    created_by_user_id: userId,
  });
}

/**
 * Opens a draft bill for a patient at a branch, optionally linked to an admission (its branch and
 * encounter are taken from it) or an encounter. A patient has at most one draft per branch: while
 * one is open, new charges go on it (409 OPEN_BILL_EXISTS names it).
 */
export async function createBill(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    await assertActivePatient(trx, org, body.patientId);
    let branchId = body.branchId;
    let encounterId = body.encounterId ?? null;
    if (body.admissionId) {
      const admission = await repo.findAdmission(trx, org, body.admissionId);
      if (!admission || !inBranchScope(auth, admission.branch_id)) {
        throw notFound('Admission not found');
      }
      if (admission.patient_id !== body.patientId) {
        throw invalid('This admission belongs to another patient');
      }
      if (branchId && branchId !== admission.branch_id) {
        throw invalid('The admission is at another branch');
      }
      if (encounterId && encounterId !== admission.encounter_id) {
        throw invalid('The encounter is not the admission’s visit');
      }
      branchId = admission.branch_id;
      encounterId = admission.encounter_id;
    } else if (encounterId) {
      const encounter = await repo.findEncounter(trx, org, encounterId);
      if (!encounter || !inBranchScope(auth, encounter.branch_id)) {
        throw notFound('Encounter not found');
      }
      if (encounter.patient_id !== body.patientId) {
        throw invalid('This visit belongs to another patient');
      }
      if (branchId && branchId !== encounter.branch_id) {
        throw invalid('The visit is at another branch');
      }
      branchId = encounter.branch_id;
    }
    if (!branchId) throw invalid('Choose a branch');
    const branch = await repo.findBranch(trx, org, branchId);
    if (!branch || !inBranchScope(auth, branchId)) throw invalid('Unknown branch');

    await repo.lockPatientDraft(trx, org, branchId, body.patientId);
    const open = await repo.findDraftBill(trx, org, { branchId, patientId: body.patientId });
    if (open) {
      throw conflict(
        'OPEN_BILL_EXISTS',
        `This patient already has an open bill (${open.bill_number}). Add the charges to it.`,
        { details: { billId: open.id, billNumber: open.bill_number } },
      );
    }
    const bill = await openDraft(trx, org, {
      branchId,
      patientId: body.patientId,
      admissionId: body.admissionId,
      encounterId,
      notes: body.notes,
      userId: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.bill_opened',
      entityType: 'patient_bill',
      entityId: bill.id,
      metadata: { billNumber: bill.bill_number, admissionId: bill.admission_id },
    });
    return billDetail(trx, org, bill.id);
  });
}

/**
 * Adds one line to a draft bill (the bill row is locked by the caller): looks up the approved tax
 * rule for the category on the service date, snapshots its id and rate on the line, and recomputes
 * the bill totals from all lines.
 */
async function insertLine(trx, org, bill, line) {
  const rule = await repo.findRuleInForce(trx, org, {
    category: line.category,
    jurisdiction: JURISDICTION,
    date: line.serviceDate,
  });
  if (!rule) {
    throw new AppError(
      422,
      'TAX_RULE_MISSING',
      `No approved tax rule for ${line.category} on ${line.serviceDate}. An owner or admin adds it under Billing → Tax rules.`,
      { details: { category: line.category, serviceDate: line.serviceDate } },
    );
  }
  const amounts = lineAmounts({
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    ratePercent: rule.rate_percent,
  });
  if (absPaise(amounts.totalPaise) > MAX_PAISE) throw invalid('This line amount is too large');
  const created = await repo.insertLine(trx, {
    organization_id: org,
    bill_id: bill.id,
    category: line.category,
    description: line.description,
    service_date: line.serviceDate,
    quantity: line.quantity,
    unit_price: line.unitPrice,
    taxable_amount: fromPaise(amounts.taxablePaise),
    tax_rule_id: rule.id,
    tax_rate_percent: rule.rate_percent,
    tax_amount: fromPaise(amounts.taxPaise),
    line_total: fromPaise(amounts.totalPaise),
    source_ref: line.sourceRef ?? null,
    created_by_user_id: line.userId ?? null,
  });
  await retotal(trx, org, bill.id);
  return created;
}

async function retotal(trx, org, billId) {
  const totals = billTotals(await repo.listLines(trx, org, billId));
  if (absPaise(totals.totalPaise) > MAX_PAISE || absPaise(totals.subtotalPaise) > MAX_PAISE) {
    throw invalid('The bill total is too large');
  }
  await repo.updateBill(trx, org, billId, {
    subtotal_amount: fromPaise(totals.subtotalPaise),
    tax_amount: fromPaise(totals.taxPaise),
    total_amount: fromPaise(totals.totalPaise),
  });
  return totals;
}

const todayAt = (branch) => localParts(new Date(), branch?.timezone ?? 'Asia/Kolkata').date;

async function loadBill(trx, auth, id) {
  const bill = await repo.findBill(trx, auth.organizationId, id, { lock: true });
  if (!bill || !inBranchScope(auth, bill.branch_id)) throw notFound('Bill not found');
  return bill;
}

export async function addLine(db, auth, audit, billId, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bill = await loadBill(trx, auth, billId);
    if (!isEditable(bill)) throw notDraft();
    const today = todayAt(await repo.findBranch(trx, org, bill.branch_id));
    const serviceDate = body.serviceDate ?? today;
    if (serviceDate > today) throw invalid('The service date cannot be in the future');
    const line = await insertLine(trx, org, bill, {
      ...body,
      serviceDate,
      userId: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.line_added',
      entityType: 'patient_bill',
      entityId: bill.id,
      metadata: {
        lineId: line.id,
        category: line.category,
        lineTotal: line.line_total,
        taxRuleId: line.tax_rule_id,
      },
    });
    return billDetail(trx, org, bill.id);
  });
}

/** Removes a line from a draft bill (a finalized bill never changes). */
export async function removeLine(db, auth, audit, billId, lineId) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bill = await loadBill(trx, auth, billId);
    const line = await repo.findLine(trx, org, billId, lineId);
    if (!line) throw notFound('Line not found');
    if (!isEditable(bill)) throw notDraft();
    await repo.deleteLine(trx, org, lineId);
    await retotal(trx, org, billId);
    await recordAudit(trx, {
      ...audit,
      action: 'billing.line_removed',
      entityType: 'patient_bill',
      entityId: billId,
      metadata: { lineId, category: line.category, lineTotal: line.line_total },
    });
    return billDetail(trx, org, billId);
  });
}

/** Finalizes a draft: its lines and totals are frozen. A bill totalling zero is settled at once. */
export async function finalizeBill(db, auth, audit, billId) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bill = await loadBill(trx, auth, billId);
    const lines = await repo.listLines(trx, org, billId);
    const totals = billTotals(lines);
    const refusal = finalizeRefusal(bill, lines.length, totals.totalPaise);
    if (refusal) throw refused(refusal);
    await repo.updateBill(trx, org, billId, {
      status: totals.totalPaise === 0n ? 'paid' : 'finalized',
      subtotal_amount: fromPaise(totals.subtotalPaise),
      tax_amount: fromPaise(totals.taxPaise),
      total_amount: fromPaise(totals.totalPaise),
      finalized_at: trx.fn.now(),
      finalized_by_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.bill_finalized',
      entityType: 'patient_bill',
      entityId: billId,
      metadata: { billNumber: bill.bill_number, total: fromPaise(totals.totalPaise) },
    });
    return billDetail(trx, org, billId);
  });
}

/** Cancels a draft or an unpaid finalized bill (the correction for a wrong finalized bill). */
export async function cancelBill(db, auth, audit, billId, { reason }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bill = await loadBill(trx, auth, billId);
    const refusal = cancelRefusal(bill);
    if (refusal) throw refused(refusal);
    await repo.updateBill(trx, org, billId, {
      status: 'cancelled',
      cancel_reason: reason,
      cancelled_at: trx.fn.now(),
      cancelled_by_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.bill_cancelled',
      entityType: 'patient_bill',
      entityId: billId,
      reason,
      metadata: { billNumber: bill.bill_number, from: bill.status },
    });
    return billDetail(trx, org, billId);
  });
}

/**
 * Records a payment in one transaction: check the Idempotency-Key, lock the bill, check the key
 * again under the lock (a parallel retry then sees the first payment), refuse anything above the
 * balance, insert the payment, update the paid amount and status, write the audit entry.
 */
export async function recordPayment(db, auth, audit, billId, body, key) {
  const org = auth.organizationId;
  const expected = {
    billId,
    amountPaise: toPaise(body.amount),
    method: body.method,
    userId: auth.userId,
  };
  return withTenant(db, org, async (trx) => {
    const result = async (paymentId, replayed) => {
      const bill = await billDetail(trx, org, billId);
      return { payment: bill.payments.find((p) => p.id === paymentId), bill, replayed };
    };
    const replayOf = async () => {
      const existing = await repo.findPaymentByKey(trx, org, key);
      if (!existing) return null;
      if (!samePaymentRequest(existing, expected)) throw keyReused();
      return existing;
    };
    const earlier = await replayOf();
    if (earlier) return result(earlier.id, true);

    const bill = await loadBill(trx, auth, billId);
    const committed = await replayOf();
    if (committed) return result(committed.id, true);

    const refusal = paymentRefusal(bill, expected.amountPaise);
    if (refusal) throw refused(refusal);
    let payment;
    try {
      payment = await repo.insertPayment(trx, {
        organization_id: org,
        branch_id: bill.branch_id,
        bill_id: bill.id,
        amount: body.amount,
        method: body.method,
        reference: body.reference ?? null,
        idempotency_key: key,
        received_by_user_id: auth.userId,
      });
    } catch (err) {
      // The same key used at the same moment for a payment on another bill.
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    const paidPaise = toPaise(bill.paid_amount) + expected.amountPaise;
    await repo.updateBill(trx, org, bill.id, {
      paid_amount: fromPaise(paidPaise),
      status: statusAfterPayment(toPaise(bill.total_amount), paidPaise),
    });
    await recordAudit(trx, {
      ...audit,
      action: 'billing.payment_recorded',
      entityType: 'patient_bill',
      entityId: bill.id,
      metadata: { paymentId: payment.id, amount: payment.amount, method: payment.method },
    });
    return result(payment.id, false);
  });
}

/** Internal transactional payment helper reused by TPA settlement and deposit application. */
export async function recordPaymentInTransaction(
  trx,
  { auth, audit, billId, amount, method, reference = null, idempotencyKey: key },
) {
  const org = auth.organizationId;
  const amountPaise = toPaise(amount);
  const expected = { billId, amountPaise, method, userId: auth.userId };
  const existing = await repo.findPaymentByKey(trx, org, key);
  if (existing) {
    if (!samePaymentRequest(existing, expected)) throw keyReused();
    return { payment: existing, replayed: true };
  }
  const bill = await loadBill(trx, auth, billId);
  const refusal = paymentRefusal(bill, amountPaise);
  if (refusal) throw refused(refusal);
  let payment;
  try {
    payment = await repo.insertPayment(trx, {
      organization_id: org,
      branch_id: bill.branch_id,
      bill_id: bill.id,
      amount: fromPaise(amountPaise),
      method,
      reference,
      idempotency_key: key,
      received_by_user_id: auth.userId,
    });
  } catch (err) {
    if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
    throw err;
  }
  const paidPaise = toPaise(bill.paid_amount) + amountPaise;
  await repo.updateBill(trx, org, bill.id, {
    paid_amount: fromPaise(paidPaise),
    status: statusAfterPayment(toPaise(bill.total_amount), paidPaise),
  });
  await recordAudit(trx, {
    ...audit,
    action: 'billing.payment_recorded',
    entityType: 'patient_bill',
    entityId: bill.id,
    metadata: { paymentId: payment.id, amount: payment.amount, method: payment.method },
  });
  return { payment, replayed: false };
}

export async function getSummary(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const [bills, paid, refunded] = await repo.billingSummary(trx, org, auth.branchIds, query);
    return {
      paidPaise: String(paid?.paid_paise ?? '0'),
      outstandingPaise: String(bills?.outstanding_paise ?? '0'),
      outstandingBills: Number(bills?.outstanding_bills ?? 0),
      draftBills: Number(bills?.draft_bills ?? 0),
      refundedPaise: String(refunded?.refunded_paise ?? '0'),
    };
  });
}

const presentDeposit = (d) => ({
  id: d.id,
  entryType: d.entry_type,
  amount: d.amount,
  method: d.method,
  reference: d.reference,
  note: d.note,
  patient: { id: d.patient_id, fullName: d.patient_name, patientNumber: d.patient_number },
  branch: { id: d.branch_id, name: d.branch_name },
  bill: d.bill_id ? { id: d.bill_id, billNumber: d.bill_number ?? null } : null,
  recordedBy: d.recorded_by_name ?? null,
  recordedAt: d.recorded_at,
});

export async function listDeposits(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rows = await repo.listDeposits(trx, org, query, auth.branchIds);
    return rows.map(presentDeposit);
  });
}

const presentRefund = (r) => ({
  id: r.id,
  amount: r.amount,
  method: r.method,
  reason: r.reason,
  reference: r.reference,
  refundedAt: r.refunded_at,
  refundedBy: r.refunded_by_name ?? null,
});

export async function recordDeposit(db, auth, audit, body, key) {
  const org = auth.organizationId;
  const amountPaise = toPaise(body.amount);
  if (amountPaise <= 0n) throw invalid('Amount must be greater than zero');
  return withTenant(db, org, async (trx) => {
    const existing = await repo.findDepositByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        existing.entry_type !== 'deposit' ||
        existing.patient_id !== body.patientId ||
        toPaise(existing.amount) !== amountPaise ||
        existing.method !== body.method ||
        existing.recorded_by_user_id !== auth.userId
      ) {
        throw keyReused();
      }
      return {
        entry: presentDeposit(await repo.findDepositView(trx, org, existing.id)),
        replayed: true,
      };
    }
    const patient = await repo.findPatient(trx, org, body.patientId);
    if (!patient) throw notFound('Patient not found');
    if (patient.status !== 'active') {
      throw conflict('PATIENT_INACTIVE', 'Deposits can only be recorded for active patients');
    }
    let resolvedBranch = body.branchId ?? (auth.branchIds?.length === 1 ? auth.branchIds[0] : null);
    if (!resolvedBranch) {
      const branches = await trx('branches').where({ organization_id: org }).select('id');
      if (branches.length === 1) resolvedBranch = branches[0].id;
      else throw invalid('Choose a branch');
    }
    if (!inBranchScope(auth, resolvedBranch)) throw notFound('Branch not found');
    const br = await repo.findBranch(trx, org, resolvedBranch);
    if (!br) throw notFound('Branch not found');
    let entry;
    try {
      entry = await repo.insertDeposit(trx, {
        organization_id: org,
        branch_id: br.id,
        patient_id: body.patientId,
        bill_id: null,
        entry_type: 'deposit',
        amount: fromPaise(amountPaise),
        method: body.method,
        reference: body.reference ?? null,
        note: body.note ?? null,
        idempotency_key: key,
        recorded_by_user_id: auth.userId,
      });
    } catch (err) {
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await recordAudit(trx, {
      ...audit,
      action: 'billing.deposit_recorded',
      entityType: 'patient_deposit',
      entityId: entry.id,
      metadata: { patientId: body.patientId, amount: entry.amount, method: entry.method },
    });
    return {
      entry: presentDeposit(await repo.findDepositView(trx, org, entry.id)),
      replayed: false,
    };
  });
}

export async function applyDeposit(db, auth, audit, patientId, body, key) {
  const org = auth.organizationId;
  const amountPaise = toPaise(body.amount);
  if (amountPaise <= 0n) throw invalid('Amount must be greater than zero');
  return withTenant(db, org, async (trx) => {
    const existing = await repo.findDepositByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        existing.entry_type !== 'apply' ||
        !existing.bill_id ||
        existing.bill_id !== body.billId ||
        existing.patient_id !== patientId ||
        toPaise(existing.amount) !== amountPaise ||
        existing.recorded_by_user_id !== auth.userId
      ) {
        throw keyReused();
      }
      return { bill: await billDetail(trx, org, existing.bill_id), replayed: true };
    }
    const bill = await loadBill(trx, auth, body.billId);
    if (bill.patient_id !== patientId) throw notFound('Bill not found for patient');
    await repo.lockPatientDeposit(trx, org, bill.branch_id, patientId);
    const entries = await repo.listPatientDepositEntries(trx, org, patientId, bill.branch_id);
    const bal = depositBalancePaise(entries);
    const refusal = depositApplyRefusal({ bill, depositBalancePaise: bal, amountPaise });
    if (refusal) throw refused(refusal);
    try {
      await repo.insertDeposit(trx, {
        organization_id: org,
        branch_id: bill.branch_id,
        patient_id: patientId,
        bill_id: bill.id,
        entry_type: 'apply',
        amount: fromPaise(amountPaise),
        method: 'other',
        reference: bill.bill_number,
        note: body.note ?? 'Applied to bill',
        idempotency_key: key,
        recorded_by_user_id: auth.userId,
      });
    } catch (err) {
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await recordPaymentInTransaction(trx, {
      auth,
      audit,
      billId: bill.id,
      amount: fromPaise(amountPaise),
      method: 'other',
      reference: 'Deposit applied',
      idempotencyKey: derivedKey('dep', key),
    });
    return { bill: await billDetail(trx, org, bill.id), replayed: false };
  });
}

export async function recordRefund(db, auth, audit, billId, body, key) {
  const org = auth.organizationId;
  const amountPaise = toPaise(body.amount);
  if (amountPaise <= 0n) throw invalid('Amount must be greater than zero');
  return withTenant(db, org, async (trx) => {
    const existing = await repo.findRefundByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        existing.bill_id !== billId ||
        toPaise(existing.amount) !== amountPaise ||
        existing.method !== body.method ||
        existing.refunded_by_user_id !== auth.userId
      ) {
        throw keyReused();
      }
      return {
        refund: presentRefund(await repo.findRefundView(trx, org, existing.id)),
        bill: await billDetail(trx, org, existing.bill_id),
        replayed: true,
      };
    }
    const bill = await loadBill(trx, auth, billId);
    const refunds = await repo.listRefunds(trx, org, billId);
    const refundedPaise = refunds.reduce((sum, r) => sum + toPaise(r.amount), 0n);
    const refusal = refundRefusal({ bill, refundedPaise, amountPaise });
    if (refusal) throw refused(refusal);
    let refund;
    try {
      refund = await repo.insertRefund(trx, {
        organization_id: org,
        branch_id: bill.branch_id,
        bill_id: bill.id,
        amount: fromPaise(amountPaise),
        method: body.method,
        reason: body.reason,
        reference: body.reference ?? null,
        idempotency_key: key,
        refunded_by_user_id: auth.userId,
      });
    } catch (err) {
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await recordAudit(trx, {
      ...audit,
      action: 'billing.refund_recorded',
      entityType: 'patient_bill',
      entityId: bill.id,
      reason: body.reason,
      metadata: { refundId: refund.id, amount: refund.amount, method: refund.method },
    });
    return {
      refund: presentRefund(await repo.findRefundView(trx, org, refund.id)),
      bill: await billDetail(trx, org, bill.id),
      replayed: false,
    };
  });
}

/**
 * For other modules (P4 pharmacy dispense), INSIDE their own tenant transaction: adds a charge to
 * the patient's open (draft) bill at the branch, opening one if there is none. The line gets the
 * tax rule in force today for its category (422 TAX_RULE_MISSING otherwise). A `sourceRef` (for
 * example `pharmacy_dispense:<id>`) is billed once: calling again with it returns the first line.
 *
 * The caller has already checked its own permission; `trx` must come from withTenant(db,
 * organizationId, …).
 */
export async function addLineToOpenBill(
  trx,
  {
    organizationId,
    branchId,
    patientId,
    category,
    description,
    qty,
    unitPrice,
    actorUserId,
    sourceRef,
  },
) {
  const org = organizationId;
  const charge = validate(addLineBody, { category, description, quantity: qty, unitPrice });
  if (sourceRef !== undefined && sourceRef !== null && !/^.{3,200}$/.test(sourceRef)) {
    throw invalid('sourceRef must be 3–200 characters');
  }
  if (sourceRef) {
    const existing = await repo.findLineBySource(trx, org, sourceRef);
    if (existing) {
      const bill = await repo.findBill(trx, org, existing.bill_id);
      return { billId: bill.id, billNumber: bill.bill_number, lineId: existing.id, replayed: true };
    }
  }
  await assertActivePatient(trx, org, patientId);
  const branch = await repo.findBranch(trx, org, branchId);
  if (!branch) throw invalid('Unknown branch');
  await repo.lockPatientDraft(trx, org, branchId, patientId);
  let bill = await repo.findDraftBill(trx, org, { branchId, patientId });
  let opened = false;
  if (!bill) {
    bill = await openDraft(trx, org, { branchId, patientId, userId: actorUserId });
    opened = true;
  }
  const line = await insertLine(trx, org, bill, {
    ...charge,
    serviceDate: todayAt(branch),
    sourceRef,
    userId: actorUserId,
  });
  const audit = { organizationId: org, actorUserId };
  if (opened) {
    await recordAudit(trx, {
      ...audit,
      action: 'billing.bill_opened',
      entityType: 'patient_bill',
      entityId: bill.id,
      metadata: { billNumber: bill.bill_number, source: sourceRef ?? null },
    });
  }
  await recordAudit(trx, {
    ...audit,
    action: 'billing.line_added',
    entityType: 'patient_bill',
    entityId: bill.id,
    metadata: {
      lineId: line.id,
      category: line.category,
      lineTotal: line.line_total,
      taxRuleId: line.tax_rule_id,
      source: sourceRef ?? null,
    },
  });
  return { billId: bill.id, billNumber: bill.bill_number, lineId: line.id, replayed: false };
}

/**
 * For other modules (P5 lab order cancelled), INSIDE their own tenant transaction: removes the line
 * billed for `sourceRef` when its bill is still a draft. A finalized, paid or cancelled bill never
 * changes, so its line stays (the bill is corrected through billing: cancel an unpaid bill, or a
 * refund outside this system). Returns { removed, billId, billNumber, billStatus } (billId null when
 * no line carries the reference, for example it was removed by hand earlier).
 */
export async function removeLineBySource(trx, { organizationId, sourceRef, actorUserId, reason }) {
  const org = organizationId;
  const found = await repo.findLineBySource(trx, org, sourceRef);
  if (!found) return { removed: false, billId: null, billNumber: null, billStatus: null };
  const bill = await repo.findBill(trx, org, found.bill_id, { lock: true });
  const line = await repo.findLineBySource(trx, org, sourceRef);
  const out = { billId: bill.id, billNumber: bill.bill_number, billStatus: bill.status };
  if (!line || !isEditable(bill)) return { removed: false, ...out };
  await repo.deleteLine(trx, org, line.id);
  await retotal(trx, org, bill.id);
  await recordAudit(trx, {
    organizationId: org,
    actorUserId,
    action: 'billing.line_removed',
    entityType: 'patient_bill',
    entityId: bill.id,
    reason: reason ?? null,
    metadata: {
      lineId: line.id,
      category: line.category,
      lineTotal: line.line_total,
      source: sourceRef,
    },
  });
  return { removed: true, ...out };
}
