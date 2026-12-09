/**
 * Database access for tax rules, bills, bill lines and payments. SQL only; every query filters on
 * organization_id and runs inside the caller's withTenant transaction (RLS is the second layer).
 * `branchIds` is the caller's branch scope (null = every branch).
 */
const on = (alias, column, from) =>
  function joinOn() {
    this.on(`${alias}.id`, '=', `${from}.${column}`).andOn(
      `${alias}.organization_id`,
      '=',
      `${from}.organization_id`,
    );
  };

const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

// -------------------------------------------------------------------------------- tax rules
const taxRulesQuery = (trx, org) =>
  trx('tax_rules as r')
    .leftJoin('users as c', on('c', 'created_by_user_id', 'r'))
    .leftJoin('users as a', on('a', 'approved_by_user_id', 'r'))
    .where('r.organization_id', org)
    .select('r.*', 'c.full_name as created_by_name', 'a.full_name as approved_by_name');

export function listTaxRules(trx, org, { status }) {
  const q = taxRulesQuery(trx, org).orderBy([
    { column: 'r.category' },
    { column: 'r.effective_from', order: 'desc' },
  ]);
  if (status !== 'all') q.where('r.approval_status', status);
  return q;
}

export const findTaxRuleView = (trx, org, id) => taxRulesQuery(trx, org).where('r.id', id).first();

export function findTaxRule(trx, org, id, { lock = false } = {}) {
  const q = trx('tax_rules').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export async function insertTaxRule(trx, row) {
  const [rule] = await trx('tax_rules').insert(row).returning('*');
  return rule;
}

export const updateTaxRule = (trx, org, id, patch) =>
  trx('tax_rules')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

export const deleteTaxRule = (trx, org, id) =>
  trx('tax_rules').where({ organization_id: org, id }).delete();

/**
 * Serializes approvals of one category in one organization (transaction-scoped advisory lock), so
 * two overlapping versions can never both be approved.
 */
export const lockTaxCategory = (trx, org, category, jurisdiction) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `tax_rules:${org}:${category}:${jurisdiction}`,
  ]);

/** An approved rule of the category whose dates overlap [from, to] (to null = open-ended). */
export function findOverlappingApproved(trx, org, { category, jurisdiction, from, to, exceptId }) {
  const q = trx('tax_rules')
    .where({ organization_id: org, category, jurisdiction, approval_status: 'approved' })
    .where((w) => w.whereNull('effective_to').orWhere('effective_to', '>=', from))
    .whereNot('id', exceptId)
    .first('id', 'effective_from', 'effective_to');
  if (to) q.where('effective_from', '<=', to);
  return q;
}

/** The approved rule in force for a category on a date (latest start wins if data overlaps). */
export const findRuleInForce = (trx, org, { category, jurisdiction, date }) =>
  trx('tax_rules')
    .where({ organization_id: org, category, jurisdiction, approval_status: 'approved' })
    .where('effective_from', '<=', date)
    .where((w) => w.whereNull('effective_to').orWhere('effective_to', '>=', date))
    .orderBy('effective_from', 'desc')
    .first();

// ------------------------------------------------------------------------------------ bills
const billsQuery = (trx, org) =>
  trx('patient_bills as b')
    .join('patients as p', on('p', 'patient_id', 'b'))
    .join('branches as br', on('br', 'branch_id', 'b'))
    .leftJoin('ipd_admissions as a', on('a', 'admission_id', 'b'))
    .leftJoin('beds as bd', on('bd', 'bed_id', 'a'))
    .where('b.organization_id', org)
    .select(
      'b.*',
      'p.full_name as patient_name',
      'p.patient_number',
      'br.name as branch_name',
      'a.status as admission_status',
      'a.admitted_at',
      'bd.bed_code',
    );

export function listBills(
  trx,
  org,
  { status, branchId, patientId, admissionId, q, limit },
  branchIds,
) {
  const query = billsQuery(trx, org).orderBy('b.created_at', 'desc').limit(limit);
  if (status === 'open') query.whereIn('b.status', ['draft', 'finalized', 'partially_paid']);
  else if (status !== 'all') query.where('b.status', status);
  if (branchId) query.where('b.branch_id', branchId);
  if (patientId) query.where('b.patient_id', patientId);
  if (admissionId) query.where('b.admission_id', admissionId);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query.where((w) =>
      w
        .whereILike('b.bill_number', like)
        .orWhereILike('p.full_name', like)
        .orWhereILike('p.patient_number', like),
    );
  }
  return scoped(query, 'b.branch_id', branchIds);
}

export const findBillView = (trx, org, id) => billsQuery(trx, org).where('b.id', id).first();

export function findBill(trx, org, id, { lock = false } = {}) {
  const q = trx('patient_bills').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export function findDraftBill(trx, org, { branchId, patientId }) {
  return trx('patient_bills')
    .where({ organization_id: org, branch_id: branchId, patient_id: patientId, status: 'draft' })
    .forUpdate()
    .first();
}

/**
 * Serializes "find or open the draft bill" for one patient at one branch, so two charges at the same
 * moment never try to open two drafts (the partial unique index is the backstop).
 */
export const lockPatientDraft = (trx, org, branchId, patientId) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `patient_bills:draft:${org}:${branchId}:${patientId}`,
  ]);

/** Next bill number of the organization; the counter row stays locked until the transaction ends. */
export async function nextBillNumber(trx, org) {
  const { rows } = await trx.raw(
    `INSERT INTO bill_number_counters (organization_id, last_number) VALUES (?, 1)
     ON CONFLICT (organization_id)
       DO UPDATE SET last_number = bill_number_counters.last_number + 1, updated_at = now()
     RETURNING last_number`,
    [org],
  );
  return BigInt(rows[0].last_number);
}

export async function insertBill(trx, row) {
  const [bill] = await trx('patient_bills').insert(row).returning('*');
  return bill;
}

export const updateBill = (trx, org, id, patch) =>
  trx('patient_bills')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

// ------------------------------------------------------------------------------------ lines
export const listLines = (trx, org, billId) =>
  trx('bill_line_items')
    .where({ organization_id: org, bill_id: billId })
    .orderBy([{ column: 'created_at' }, { column: 'id' }]);

export async function insertLine(trx, row) {
  const [line] = await trx('bill_line_items').insert(row).returning('*');
  return line;
}

export const findLine = (trx, org, billId, id) =>
  trx('bill_line_items').where({ organization_id: org, bill_id: billId, id }).first();

export const findLineBySource = (trx, org, sourceRef) =>
  trx('bill_line_items').where({ organization_id: org, source_ref: sourceRef }).first();

export const deleteLine = (trx, org, id) =>
  trx('bill_line_items').where({ organization_id: org, id }).delete();

// --------------------------------------------------------------------------------- payments
export const listPayments = (trx, org, billId) =>
  trx('bill_payments as y')
    .leftJoin('users as u', on('u', 'received_by_user_id', 'y'))
    .where({ 'y.organization_id': org, 'y.bill_id': billId })
    .select('y.*', 'u.full_name as received_by_name')
    .orderBy([{ column: 'y.received_at' }, { column: 'y.id' }]);

export const findPaymentByKey = (trx, org, key) =>
  trx('bill_payments').where({ organization_id: org, idempotency_key: key }).first();

export async function insertPayment(trx, row) {
  const [payment] = await trx('bill_payments').insert(row).returning('*');
  return payment;
}

// ------------------------------------------------------------------------------- references
export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name', 'timezone');

export const findAdmission = (trx, org, id) =>
  trx('ipd_admissions')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id', 'encounter_id', 'status');

export const findEncounter = (trx, org, id) =>
  trx('encounters').where({ organization_id: org, id }).first('id', 'patient_id', 'branch_id');
