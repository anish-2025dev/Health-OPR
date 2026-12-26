/**
 * Database access for TPA & insurance payers, claims, and immutable stage events.
 * SQL only; every query filters on organization_id inside the caller's withTenant transaction.
 */
import { PENDING_STAGES } from './insurance.rules.js';

const on = (alias, column, from) =>
  function joinOn() {
    this.on(`${alias}.id`, '=', `${from}.${column}`).andOn(
      `${alias}.organization_id`,
      '=',
      `${from}.organization_id`,
    );
  };

const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

// --------------------------------------------------------------------------------- payers
export function listPayers(trx, org, { activeOnly }) {
  const q = trx('insurance_payers').where({ organization_id: org }).orderBy('name');
  if (activeOnly) q.where({ active: true });
  return q;
}

export const findPayer = (trx, org, id) =>
  trx('insurance_payers').where({ organization_id: org, id }).first();

export async function insertPayer(trx, row) {
  const [payer] = await trx('insurance_payers').insert(row).returning('*');
  return payer;
}

// --------------------------------------------------------------------------------- claims
export async function nextClaimNumber(trx, org) {
  const { rows } = await trx.raw(
    `INSERT INTO insurance_claim_counters (organization_id, last_number) VALUES (?, 1)
     ON CONFLICT (organization_id)
       DO UPDATE SET last_number = insurance_claim_counters.last_number + 1, updated_at = now()
     RETURNING last_number`,
    [org],
  );
  return BigInt(rows[0].last_number);
}

const claimsQuery = (trx, org) =>
  trx('insurance_claims as c')
    .join('patients as p', on('p', 'patient_id', 'c'))
    .join('branches as br', on('br', 'branch_id', 'c'))
    .leftJoin('patient_bills as b', on('b', 'bill_id', 'c'))
    .leftJoin('insurance_payers as py', on('py', 'payer_id', 'c'))
    .leftJoin('users as u', on('u', 'created_by_user_id', 'c'))
    .where('c.organization_id', org)
    .select(
      'c.*',
      'p.full_name as patient_name',
      'p.patient_number',
      'br.name as branch_name',
      'b.bill_number',
      'b.status as bill_status',
      'py.payer_type',
      'u.full_name as created_by_name',
    );

export function listClaims(trx, org, { stage, branchId, patientId, q, limit }, branchIds) {
  const query = claimsQuery(trx, org).orderBy('c.created_at', 'desc').limit(limit);
  if (stage === 'open') query.whereIn('c.stage', PENDING_STAGES);
  else if (stage !== 'all') query.where('c.stage', stage);
  if (branchId) query.where('c.branch_id', branchId);
  if (patientId) query.where('c.patient_id', patientId);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query.where((w) =>
      w
        .whereILike('c.claim_number', like)
        .orWhereILike('c.insurer_name', like)
        .orWhereILike('p.full_name', like)
        .orWhereILike('p.patient_number', like),
    );
  }
  return scoped(query, 'c.branch_id', branchIds);
}

export const findClaimView = (trx, org, id) => claimsQuery(trx, org).where('c.id', id).first();

export function findClaim(trx, org, id, { lock = false } = {}) {
  const q = trx('insurance_claims').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const findClaimByKey = (trx, org, key) =>
  trx('insurance_claims').where({ organization_id: org, idempotency_key: key }).first();

export const findClaimBySettlementKey = (trx, org, key) =>
  trx('insurance_claims')
    .where({ organization_id: org, settlement_idempotency_key: key })
    .first();

export async function insertClaim(trx, row) {
  const [claim] = await trx('insurance_claims').insert(row).returning('*');
  return claim;
}

export const updateClaim = (trx, org, id, patch) =>
  trx('insurance_claims')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

export function claimSummary(trx, org, branchIds, branchId) {
  const q = trx('insurance_claims').where({ organization_id: org });
  if (branchId) q.where('branch_id', branchId);
  return scoped(q, 'branch_id', branchIds).first(
    trx.raw('count(*)::int AS total_claims'),
    trx.raw(
      "count(*) FILTER (WHERE stage IN ('preauthorization', 'submitted', 'query_raised', 'approved'))::int AS pending_claims",
    ),
    trx.raw(
      "coalesce((sum(claimed_amount) FILTER (WHERE stage IN ('preauthorization', 'submitted', 'query_raised', 'approved')) * 100)::bigint, 0)::text AS pending_paise",
    ),
    trx.raw(
      "coalesce((sum(approved_amount) FILTER (WHERE stage IN ('approved', 'paid')) * 100)::bigint, 0)::text AS approved_paise",
    ),
    trx.raw(
      "coalesce((sum(paid_amount) FILTER (WHERE stage = 'paid') * 100)::bigint, 0)::text AS paid_paise",
    ),
  );
}

// --------------------------------------------------------------------------------- events
export const listEvents = (trx, org, claimId) =>
  trx('insurance_claim_events as e')
    .leftJoin('users as u', on('u', 'actor_user_id', 'e'))
    .where({ 'e.organization_id': org, 'e.claim_id': claimId })
    .select('e.*', 'u.full_name as actor_name')
    .orderBy([{ column: 'e.created_at' }, { column: 'e.id' }]);

export async function insertEvent(trx, row) {
  const [event] = await trx('insurance_claim_events').insert(row).returning('*');
  return event;
}

// ----------------------------------------------------------------------------- references
export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

export const findBill = (trx, org, id) =>
  trx('patient_bills')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id', 'status');

export const findAdmission = (trx, org, id) =>
  trx('ipd_admissions')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id');
