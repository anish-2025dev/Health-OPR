/**
 * Database access for pharmacy items, batches, dispenses and the stock ledger. SQL only; every
 * query filters on organization_id and runs inside the caller's withTenant transaction (RLS is the
 * second layer). `branchIds` is the caller's branch scope (null = every branch).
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
// "Today" is the branch-local date: (now() AT TIME ZONE br.timezone)::date, written inline below
// because the raw-SQL scanner rejects any interpolation (stock expiry is a calendar date at the branch).
const like = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// ------------------------------------------------------------------------------------ items
/** Stock per item: on hand, usable (unexpired), expired, and the next expiry date. */
const stockByItem = (trx, org) =>
  trx.raw(
    `(SELECT b.item_id,
        sum(b.qty_on_hand)::int AS total_qty,
        coalesce(sum(b.qty_on_hand) FILTER (WHERE b.expiry_date > (now() AT TIME ZONE br.timezone)::date), 0)::int
          AS usable_qty,
        coalesce(sum(b.qty_on_hand) FILTER (WHERE b.expiry_date <= (now() AT TIME ZONE br.timezone)::date), 0)::int
          AS expired_qty,
        min(b.expiry_date) FILTER (WHERE b.qty_on_hand > 0 AND b.expiry_date > (now() AT TIME ZONE br.timezone)::date)
          AS next_expiry,
        count(*) FILTER (WHERE b.qty_on_hand > 0)::int AS batches_in_stock
      FROM inventory_batches b
      JOIN branches br ON br.id = b.branch_id AND br.organization_id = b.organization_id
      WHERE b.organization_id = ?
      GROUP BY b.item_id) AS s`,
    [org],
  );

const itemsQuery = (trx, org) =>
  trx('inventory_items as i')
    .join('branches as br', on('br', 'branch_id', 'i'))
    .leftJoin(stockByItem(trx, org), 's.item_id', 'i.id')
    .where('i.organization_id', org)
    .select(
      'i.*',
      'br.name as branch_name',
      trx.raw(`(now() AT TIME ZONE br.timezone)::date AS today`),
      trx.raw('coalesce(s.total_qty, 0) AS total_qty'),
      trx.raw('coalesce(s.usable_qty, 0) AS usable_qty'),
      trx.raw('coalesce(s.expired_qty, 0) AS expired_qty'),
      trx.raw('coalesce(s.batches_in_stock, 0) AS batches_in_stock'),
      's.next_expiry',
    );

export function listItems(trx, org, { branchId, q, status, days, limit }, branchIds) {
  const query = itemsQuery(trx, org)
    .orderBy([{ column: 'i.name' }, { column: 'i.strength' }])
    .limit(limit);
  if (branchId) query.where('i.branch_id', branchId);
  if (q) {
    query.where((w) => w.whereILike('i.name', like(q)).orWhereILike('i.generic_name', like(q)));
  }
  if (status === 'inactive') query.where('i.active', false);
  else if (status !== 'all') query.where('i.active', true);
  if (status === 'low') {
    query.whereRaw('coalesce(s.usable_qty, 0) > 0 AND coalesce(s.usable_qty, 0) < i.reorder_level');
  }
  if (status === 'out') query.whereRaw('coalesce(s.usable_qty, 0) = 0');
  if (status === 'expiring') {
    query.whereRaw(`s.next_expiry <= (now() AT TIME ZONE br.timezone)::date + ?::int`, [days]);
  }
  return scoped(query, 'i.branch_id', branchIds);
}

/** Active items whose usable stock is below their reorder level (out of stock included). */
export const listLowStock = (trx, org, { branchId }, branchIds) => {
  const query = itemsQuery(trx, org)
    .where('i.active', true)
    .whereRaw('coalesce(s.usable_qty, 0) < i.reorder_level')
    .orderByRaw('coalesce(s.usable_qty, 0), i.name');
  if (branchId) query.where('i.branch_id', branchId);
  return scoped(query, 'i.branch_id', branchIds);
};

export const findItemView = (trx, org, id) => itemsQuery(trx, org).where('i.id', id).first();

export function findItem(trx, org, id, { lock = false } = {}) {
  const q = trx('inventory_items').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export async function insertItem(trx, row) {
  const [item] = await trx('inventory_items').insert(row).returning('*');
  return item;
}

export const updateItem = (trx, org, id, patch) =>
  trx('inventory_items')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

// ---------------------------------------------------------------------------------- batches
export const listBatches = (trx, org, itemId) =>
  trx('inventory_batches as b')
    .leftJoin('users as u', on('u', 'received_by_user_id', 'b'))
    .where({ 'b.organization_id': org, 'b.item_id': itemId })
    .select('b.*', 'u.full_name as received_by_name')
    .orderBy([{ column: 'b.expiry_date' }, { column: 'b.received_at' }, { column: 'b.id' }]);

/** Every batch of the item, locked (the caller already holds the item lock). */
export const lockBatchesOfItem = (trx, org, itemId) =>
  trx('inventory_batches')
    .where({ organization_id: org, item_id: itemId })
    .orderBy('id')
    .forUpdate();

export function findBatch(trx, org, id, { lock = false } = {}) {
  const q = trx('inventory_batches').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const findBatchByNumber = (trx, org, itemId, batchNo) =>
  trx('inventory_batches')
    .where({ organization_id: org, item_id: itemId })
    .whereRaw('lower(batch_no) = lower(?)', [batchNo])
    .first();

export async function insertBatch(trx, row) {
  const [batch] = await trx('inventory_batches').insert(row).returning('*');
  return batch;
}

export const setBatchQty = (trx, org, id, qty) =>
  trx('inventory_batches')
    .where({ organization_id: org, id })
    .update({ qty_on_hand: qty, updated_at: trx.fn.now() });

/** Batches with stock that expire within `days` (or are already expired), soonest first. */
export function listExpiringBatches(trx, org, { branchId, days }, branchIds) {
  const query = trx('inventory_batches as b')
    .join('inventory_items as i', on('i', 'item_id', 'b'))
    .join('branches as br', on('br', 'branch_id', 'b'))
    .where('b.organization_id', org)
    .where('b.qty_on_hand', '>', 0)
    .whereRaw(`b.expiry_date <= (now() AT TIME ZONE br.timezone)::date + ?::int`, [days])
    .select(
      'b.*',
      'i.name as item_name',
      'i.strength as item_strength',
      'i.unit as item_unit',
      'br.name as branch_name',
      trx.raw(`(now() AT TIME ZONE br.timezone)::date AS today`),
    )
    .orderBy([{ column: 'b.expiry_date' }, { column: 'i.name' }]);
  if (branchId) query.where('b.branch_id', branchId);
  return scoped(query, 'b.branch_id', branchIds);
}

// -------------------------------------------------------------------------------- movements
export async function insertMovements(trx, rows) {
  return trx('inventory_movements').insert(rows).returning('*');
}

export const findMovementByKey = (trx, org, key) =>
  trx('inventory_movements').where({ organization_id: org, idempotency_key: key }).first();

export const listMovements = (trx, org, itemId, { limit }) =>
  trx('inventory_movements as m')
    .join('inventory_batches as b', on('b', 'batch_id', 'm'))
    .leftJoin('patients as p', on('p', 'patient_id', 'm'))
    .leftJoin('users as u', on('u', 'actor_user_id', 'm'))
    .leftJoin('pharmacy_dispenses as d', on('d', 'dispense_id', 'm'))
    .leftJoin('patient_bills as pb', on('pb', 'bill_id', 'd'))
    .where({ 'm.organization_id': org, 'm.item_id': itemId })
    .select(
      'm.*',
      'b.batch_no',
      'b.expiry_date',
      'p.full_name as patient_name',
      'p.patient_number',
      'u.full_name as actor_name',
      'pb.bill_number',
    )
    .orderBy([
      { column: 'm.created_at', order: 'desc' },
      { column: 'm.id', order: 'desc' },
    ])
    .limit(limit);

// -------------------------------------------------------------------------------- dispenses
export const findDispenseByKey = (trx, org, key) =>
  trx('pharmacy_dispenses').where({ organization_id: org, idempotency_key: key }).first();

export async function insertDispense(trx, row) {
  const [dispense] = await trx('pharmacy_dispenses').insert(row).returning('*');
  return dispense;
}

const dispensesQuery = (trx, org) =>
  trx('pharmacy_dispenses as d')
    .join('inventory_items as i', on('i', 'item_id', 'd'))
    .join('patients as p', on('p', 'patient_id', 'd'))
    .join('branches as br', on('br', 'branch_id', 'd'))
    .join('patient_bills as pb', on('pb', 'bill_id', 'd'))
    .leftJoin('bill_line_items as l', on('l', 'bill_line_item_id', 'd'))
    .leftJoin('users as u', on('u', 'dispensed_by_user_id', 'd'))
    .where('d.organization_id', org)
    .select(
      'd.*',
      'i.name as item_name',
      'i.strength as item_strength',
      'i.unit as item_unit',
      'p.full_name as patient_name',
      'p.patient_number',
      'br.name as branch_name',
      'pb.bill_number',
      'pb.status as bill_status',
      'l.tax_rate_percent',
      'l.tax_amount',
      'l.line_total',
      'u.full_name as dispensed_by_name',
    );

export const findDispenseView = (trx, org, id) =>
  dispensesQuery(trx, org).where('d.id', id).first();

export function listDispenses(trx, org, { patientId, itemId, branchId, limit }, branchIds) {
  const query = dispensesQuery(trx, org)
    .orderBy([
      { column: 'd.dispensed_at', order: 'desc' },
      { column: 'd.id', order: 'desc' },
    ])
    .limit(limit);
  if (patientId) query.where('d.patient_id', patientId);
  if (itemId) query.where('d.item_id', itemId);
  if (branchId) query.where('d.branch_id', branchId);
  return scoped(query, 'd.branch_id', branchIds);
}

/** The batches a dispense took from and any later returns (its ledger rows). */
export const listDispenseBatches = (trx, org, dispenseIds) =>
  trx('inventory_movements as m')
    .join('inventory_batches as b', on('b', 'batch_id', 'm'))
    .where('m.organization_id', org)
    .whereIn('m.dispense_id', dispenseIds)
    .select(
      'm.dispense_id',
      'm.batch_id',
      'm.movement_type',
      'm.qty_change',
      'b.batch_no',
      'b.expiry_date',
    )
    .orderBy([{ column: 'b.expiry_date' }, { column: 'm.id' }]);

export const findDispense = (trx, org, id) =>
  trx('pharmacy_dispenses').where({ organization_id: org, id }).first();

export function findDispenseBill(trx, org, billId, { lock = false } = {}) {
  const q = trx('patient_bills')
    .where({ organization_id: org, id: billId })
    .first('id', 'status', 'bill_number');
  if (lock) q.forUpdate();
  return q;
}

export const findBillLine = (trx, org, lineId) =>
  trx('bill_line_items').where({ organization_id: org, id: lineId }).first('id');

export const findBillLineBySource = (trx, org, sourceRef) =>
  trx('bill_line_items').where({ organization_id: org, source_ref: sourceRef }).first('id');

export const findItemSummary = (trx, org, id) =>
  trx('inventory_items').where({ organization_id: org, id }).first('name', 'strength');

export const findBatchForUpdate = (trx, org, id) =>
  trx('inventory_batches').where({ organization_id: org, id }).forUpdate().first();

export async function dispenseBatchReturnTotals(trx, org, dispenseId, batchId) {
  const row = await trx('inventory_movements')
    .where({ organization_id: org, dispense_id: dispenseId, batch_id: batchId })
    .first(
      trx.raw(
        "coalesce(-sum(qty_change) FILTER (WHERE movement_type = 'dispense'), 0)::int AS dispensed_qty",
      ),
      trx.raw(
        "coalesce(sum(qty_change) FILTER (WHERE movement_type = 'return'), 0)::int AS returned_qty",
      ),
    );
  return {
    dispensedQty: Number(row?.dispensed_qty ?? 0),
    returnedQty: Number(row?.returned_qty ?? 0),
  };
}

// ------------------------------------------------------------------------------- references
export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name', 'timezone');

export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');
