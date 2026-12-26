import { randomUUID } from 'node:crypto';
import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { fromPaise, toPaise } from '../../../../core/money.js';
import { localParts } from '../../../../core/time.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { addLineToOpenBill } from '../billing/index.js';
import { assertDispensablePrescriptionItem } from '../clinical/index.js';
import * as repo from './pharmacy.repository.js';
import {
  DEFAULT_EXPIRY_DAYS,
  expiryStatus,
  isExpired,
  planDispense,
  quantityAfter,
  returnQtyRefusal,
  sameDispenseRequest,
  stockLevel,
  summarizeDispenseBatches,
} from './pharmacy.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');
const todayAt = (branch) => localParts(new Date(), branch?.timezone ?? 'Asia/Kolkata').date;

function translateUnique(err) {
  if (err.code !== '23505') return err;
  const c = err.constraint ?? '';
  if (c === 'inventory_items_name_strength') {
    return conflict('ITEM_EXISTS', 'This medicine and strength already exist in this branch');
  }
  if (/batch_no/.test(c)) {
    return conflict('BATCH_EXISTS', 'This batch number was already received for this medicine');
  }
  if (/idempotency_key/.test(c)) return keyReused();
  return err;
}

// ------------------------------------------------------------------------------ presenters
const label = (name, strength) => (strength ? `${name} ${strength}` : name);

const presentItem = (i, days = DEFAULT_EXPIRY_DAYS) => {
  const usable = Number(i.usable_qty ?? 0);
  const expiring =
    i.next_expiry != null && expiryStatus({ expiry_date: i.next_expiry }, i.today, days);
  return {
    id: i.id,
    name: i.name,
    genericName: i.generic_name,
    form: i.form,
    strength: i.strength,
    unit: i.unit,
    reorderLevel: i.reorder_level,
    salePrice: i.sale_price,
    active: i.active,
    branch: { id: i.branch_id, name: i.branch_name ?? null },
    totalQty: Number(i.total_qty ?? 0),
    usableQty: usable,
    expiredQty: Number(i.expired_qty ?? 0),
    batchesInStock: Number(i.batches_in_stock ?? 0),
    nextExpiry: i.next_expiry ?? null,
    stockLevel: stockLevel(usable, i.reorder_level),
    expiringSoon: expiring === 'expiring',
    createdAt: i.created_at,
  };
};

const presentBatch = (today, days) => (b) => ({
  id: b.id,
  batchNo: b.batch_no,
  expiryDate: b.expiry_date,
  qtyReceived: b.qty_received,
  qtyOnHand: b.qty_on_hand,
  purchaseCost: b.purchase_cost,
  expiryStatus: expiryStatus(b, today, days),
  receivedAt: b.received_at,
  receivedBy: b.received_by_name ?? null,
});

const presentMovement = (m) => ({
  id: m.id,
  type: m.movement_type,
  qtyChange: m.qty_change,
  qtyAfter: m.qty_after,
  reason: m.reason,
  batch: { id: m.batch_id, batchNo: m.batch_no, expiryDate: m.expiry_date },
  patient: m.patient_id
    ? { id: m.patient_id, fullName: m.patient_name, patientNumber: m.patient_number }
    : null,
  dispenseId: m.dispense_id,
  billNumber: m.bill_number ?? null,
  actor: m.actor_name ?? null,
  createdAt: m.created_at,
});

const presentDispense = (d, batches = []) => {
  const summary = summarizeDispenseBatches(batches);
  const issuedQty = summary.issuedQty || d.quantity;
  const returnedQty = summary.returnedQty;
  const netQty = issuedQty - returnedQty;
  return {
    id: d.id,
    quantity: d.quantity,
    issuedQty,
    returnedQty,
    netQty,
    unitPrice: d.unit_price,
    notes: d.notes,
    item: {
      id: d.item_id,
      name: d.item_name,
      strength: d.item_strength,
      unit: d.item_unit,
    },
    patient: { id: d.patient_id, fullName: d.patient_name, patientNumber: d.patient_number },
    branch: { id: d.branch_id, name: d.branch_name },
    bill: {
      id: d.bill_id,
      billNumber: d.bill_number,
      status: d.bill_status,
      lineId: d.bill_line_item_id,
      // Null when the line was later removed from the draft bill.
      taxRatePercent: d.tax_rate_percent ?? null,
      taxAmount: d.tax_amount ?? null,
      lineTotal: d.line_total ?? null,
    },
    batches: summary.batches,
    prescriptionItemId: d.prescription_item_id ?? null,
    dispensedBy: d.dispensed_by_name ?? null,
    dispensedAt: d.dispensed_at,
  };
};

async function dispenseView(trx, org, id) {
  const d = await repo.findDispenseView(trx, org, id);
  return presentDispense(d, await repo.listDispenseBatches(trx, org, [id]));
}

async function itemDetail(trx, org, id, days = DEFAULT_EXPIRY_DAYS) {
  const item = await repo.findItemView(trx, org, id);
  const batches = await repo.listBatches(trx, org, id);
  return { ...presentItem(item, days), batches: batches.map(presentBatch(item.today, days)) };
}

// ----------------------------------------------------------------------------------- items
export async function listItems(db, auth, query) {
  const org = auth.organizationId;
  const days = query.days ?? DEFAULT_EXPIRY_DAYS;
  const rows = await withTenant(db, org, (trx) =>
    repo.listItems(trx, org, { ...query, days }, auth.branchIds),
  );
  return rows.map((i) => presentItem(i, days));
}

export async function getItem(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const item = await repo.findItem(trx, org, id);
    if (!item || !inBranchScope(auth, item.branch_id)) throw notFound('Item not found');
    return itemDetail(trx, org, id);
  });
}

/** Locks the item row: every stock change of one item runs one at a time (item, then batches). */
async function loadItem(trx, auth, id) {
  const item = await repo.findItem(trx, auth.organizationId, id, { lock: true });
  if (!item || !inBranchScope(auth, item.branch_id)) throw notFound('Item not found');
  return item;
}

export async function createItem(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const branch = await repo.findBranch(trx, org, body.branchId);
    if (!branch || !inBranchScope(auth, body.branchId)) throw invalid('Unknown branch');
    let item;
    try {
      item = await repo.insertItem(trx, {
        organization_id: org,
        branch_id: body.branchId,
        name: body.name,
        generic_name: body.genericName ?? null,
        form: body.form,
        strength: body.strength ?? null,
        unit: body.unit,
        reorder_level: body.reorderLevel,
        sale_price: body.salePrice,
        created_by_user_id: auth.userId,
      });
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'pharmacy.item_created',
      entityType: 'inventory_item',
      entityId: item.id,
      metadata: { name: item.name, strength: item.strength, salePrice: item.sale_price },
    });
    return itemDetail(trx, org, item.id);
  });
}

const ITEM_FIELDS = {
  name: 'name',
  genericName: 'generic_name',
  form: 'form',
  strength: 'strength',
  unit: 'unit',
  reorderLevel: 'reorder_level',
  salePrice: 'sale_price',
  active: 'active',
};

/** Changes item details. A new price applies to later dispenses; billed lines keep theirs. */
export async function updateItem(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const item = await loadItem(trx, auth, id);
    const patch = {};
    const changes = {};
    for (const [key, column] of Object.entries(ITEM_FIELDS)) {
      if (body[key] === undefined || body[key] === item[column]) continue;
      patch[column] = body[key];
      changes[key] = { from: item[column], to: body[key] };
    }
    if (Object.keys(patch).length) {
      try {
        await repo.updateItem(trx, org, id, patch);
      } catch (err) {
        throw translateUnique(err);
      }
      await recordAudit(trx, {
        ...audit,
        action: 'pharmacy.item_updated',
        entityType: 'inventory_item',
        entityId: id,
        metadata: { changes },
      });
    }
    return itemDetail(trx, org, id);
  });
}

export async function listMovements(db, auth, itemId, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const item = await repo.findItem(trx, org, itemId);
    if (!item || !inBranchScope(auth, item.branch_id)) throw notFound('Item not found');
    return (await repo.listMovements(trx, org, itemId, query)).map(presentMovement);
  });
}

// ----------------------------------------------------------------------------------- stock
/**
 * The earlier stock change with this Idempotency-Key (same kind, item and person), or null. Any
 * other request reusing the key is refused.
 */
async function movementReplay(trx, org, key, expected) {
  if (!key) return null;
  const existing = await repo.findMovementByKey(trx, org, key);
  if (!existing) return null;
  const same =
    existing.movement_type === expected.type &&
    existing.item_id === expected.itemId &&
    existing.actor_user_id === expected.userId &&
    (expected.batchId === undefined || existing.batch_id === expected.batchId) &&
    (expected.qtyChange === undefined || existing.qty_change === expected.qtyChange);
  if (!same) throw keyReused();
  return existing;
}

/** Receives a new batch of an item: the batch and its 'receive' ledger row, in one transaction. */
export async function receiveStock(db, auth, audit, itemId, body, key) {
  const org = auth.organizationId;
  const expected = { type: 'receive', itemId, userId: auth.userId, qtyChange: body.quantity };
  return withTenant(db, org, async (trx) => {
    const replayed = async (m) => ({
      item: await itemDetail(trx, org, itemId),
      batchId: m.batch_id,
      replayed: true,
    });
    const earlier = await movementReplay(trx, org, key, expected);
    if (earlier) return replayed(earlier);
    const item = await loadItem(trx, auth, itemId);
    const committed = await movementReplay(trx, org, key, expected);
    if (committed) return replayed(committed);
    if (!item.active)
      throw conflict('ITEM_INACTIVE', 'This item is switched off; switch it on first');
    const today = todayAt(await repo.findBranch(trx, org, item.branch_id));
    if (isExpired({ expiry_date: body.expiryDate }, today)) {
      throw invalid('This batch has already expired; do not receive it into stock');
    }
    if (await repo.findBatchByNumber(trx, org, itemId, body.batchNo)) {
      throw conflict('BATCH_EXISTS', 'This batch number was already received for this medicine');
    }
    try {
      const batch = await repo.insertBatch(trx, {
        organization_id: org,
        branch_id: item.branch_id,
        item_id: itemId,
        batch_no: body.batchNo,
        expiry_date: body.expiryDate,
        qty_received: body.quantity,
        qty_on_hand: body.quantity,
        purchase_cost: body.purchaseCost ?? null,
        received_by_user_id: auth.userId,
      });
      await repo.insertMovements(trx, [
        {
          organization_id: org,
          branch_id: item.branch_id,
          item_id: itemId,
          batch_id: batch.id,
          movement_type: 'receive',
          qty_change: body.quantity,
          qty_after: body.quantity,
          idempotency_key: key ?? null,
          actor_user_id: auth.userId,
        },
      ]);
      await recordAudit(trx, {
        ...audit,
        action: 'pharmacy.stock_received',
        entityType: 'inventory_item',
        entityId: itemId,
        metadata: {
          batchId: batch.id,
          batchNo: batch.batch_no,
          expiryDate: batch.expiry_date,
          quantity: body.quantity,
        },
      });
      return { item: await itemDetail(trx, org, itemId), batchId: batch.id, replayed: false };
    } catch (err) {
      throw translateUnique(err);
    }
  });
}

/** Locks the item, then the batch; returns both. */
async function loadBatch(trx, auth, batchId) {
  const org = auth.organizationId;
  const found = await repo.findBatch(trx, org, batchId);
  if (!found || !inBranchScope(auth, found.branch_id)) throw notFound('Batch not found');
  const item = await loadItem(trx, auth, found.item_id);
  const batch = await repo.findBatch(trx, org, batchId, { lock: true });
  return { item, batch };
}

/**
 * Corrects a batch's count (stock-take, breakage) with a reason. The quantity never goes below
 * zero (409 INSUFFICIENT_STOCK).
 */
export async function adjustBatch(db, auth, audit, batchId, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const { item, batch } = await loadBatch(trx, auth, batchId);
    const expected = {
      type: 'adjust',
      itemId: item.id,
      batchId,
      userId: auth.userId,
      qtyChange: body.change,
    };
    const earlier = await movementReplay(trx, org, key, expected);
    if (earlier) return { item: await itemDetail(trx, org, item.id), replayed: true };
    const next = quantityAfter(batch.qty_on_hand, body.change);
    if (next === null) {
      throw conflict(
        'INSUFFICIENT_STOCK',
        `Only ${batch.qty_on_hand} on hand in batch ${batch.batch_no}; the count cannot go below zero`,
        { details: { onHand: batch.qty_on_hand } },
      );
    }
    try {
      await repo.setBatchQty(trx, org, batchId, next);
      await repo.insertMovements(trx, [
        {
          organization_id: org,
          branch_id: batch.branch_id,
          item_id: item.id,
          batch_id: batchId,
          movement_type: 'adjust',
          qty_change: body.change,
          qty_after: next,
          reason: body.reason,
          idempotency_key: key ?? null,
          actor_user_id: auth.userId,
        },
      ]);
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'pharmacy.stock_adjusted',
      entityType: 'inventory_item',
      entityId: item.id,
      reason: body.reason,
      metadata: { batchId, batchNo: batch.batch_no, change: body.change, qtyAfter: next },
    });
    return { item: await itemDetail(trx, org, item.id), replayed: false };
  });
}

/** Writes off what is left of an expired batch (its expiry date is today or earlier). */
export async function expireBatch(db, auth, audit, batchId, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const { item, batch } = await loadBatch(trx, auth, batchId);
    const expected = { type: 'expire', itemId: item.id, batchId, userId: auth.userId };
    const earlier = await movementReplay(trx, org, key, expected);
    if (earlier) return { item: await itemDetail(trx, org, item.id), replayed: true };
    const today = todayAt(await repo.findBranch(trx, org, batch.branch_id));
    if (!isExpired(batch, today)) {
      throw conflict(
        'BATCH_NOT_EXPIRED',
        `Batch ${batch.batch_no} expires on ${batch.expiry_date}. To remove stock before then, record an adjustment with a reason.`,
      );
    }
    if (batch.qty_on_hand === 0) {
      throw conflict('NOTHING_TO_EXPIRE', 'This batch has no stock left');
    }
    try {
      await repo.setBatchQty(trx, org, batchId, 0);
      await repo.insertMovements(trx, [
        {
          organization_id: org,
          branch_id: batch.branch_id,
          item_id: item.id,
          batch_id: batchId,
          movement_type: 'expire',
          qty_change: -batch.qty_on_hand,
          qty_after: 0,
          reason: body.reason ?? null,
          idempotency_key: key ?? null,
          actor_user_id: auth.userId,
        },
      ]);
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'pharmacy.batch_expired',
      entityType: 'inventory_item',
      entityId: item.id,
      reason: body.reason ?? null,
      metadata: { batchId, batchNo: batch.batch_no, quantity: batch.qty_on_hand },
    });
    return { item: await itemDetail(trx, org, item.id), replayed: false };
  });
}

// ------------------------------------------------------------------------------- dispensing
async function dispenseReplay(trx, org, key, expected) {
  const existing = await repo.findDispenseByKey(trx, org, key);
  if (!existing) return null;
  if (!sameDispenseRequest(existing, expected)) throw keyReused();
  return existing;
}

/**
 * Dispenses medicine to a patient in ONE transaction:
 *  1. check the Idempotency-Key (a retry returns the first dispense);
 *  2. lock the item, check the key again under the lock (a parallel retry then sees the first);
 *  3. lock the item's batches and pick them first-expiry-first-out, never an expired batch;
 *     not enough usable stock -> 409 INSUFFICIENT_STOCK (nothing changes);
 *  4. add a pharmacy line (with its GST rule) to the patient's open bill at the item's branch,
 *     opening one if needed (owner decision 2026-12-06); no tax rule -> 422 and everything rolls
 *     back, stock included;
 *  5. write the dispense, reduce the batches, append the ledger rows and the audit entry.
 */
export async function dispense(db, auth, audit, body, key) {
  const org = auth.organizationId;
  const expected = {
    patientId: body.patientId,
    itemId: body.itemId,
    quantity: body.quantity,
    prescriptionItemId: body.prescriptionItemId ?? null,
    userId: auth.userId,
  };
  return withTenant(db, org, async (trx) => {
    const earlier = await dispenseReplay(trx, org, key, expected);
    if (earlier) return { dispense: await dispenseView(trx, org, earlier.id), replayed: true };

    const item = await loadItem(trx, auth, body.itemId);
    const committed = await dispenseReplay(trx, org, key, expected);
    if (committed) return { dispense: await dispenseView(trx, org, committed.id), replayed: true };

    if (!item.active) throw conflict('ITEM_INACTIVE', 'This item is switched off');
    const patient = await repo.findPatient(trx, org, body.patientId);
    if (!patient) throw notFound('Patient not found');
    if (patient.status !== 'active') {
      throw conflict('PATIENT_INACTIVE', 'This patient record is not active');
    }
    if (body.prescriptionItemId) {
      await assertDispensablePrescriptionItem(trx, org, {
        prescriptionItemId: body.prescriptionItemId,
        patientId: body.patientId,
      });
    }
    const today = todayAt(await repo.findBranch(trx, org, item.branch_id));
    const batches = await repo.lockBatchesOfItem(trx, org, item.id);
    const { picks, available } = planDispense(batches, body.quantity, today);
    if (!picks) {
      throw conflict(
        'INSUFFICIENT_STOCK',
        `Only ${available} ${item.unit} of ${label(item.name, item.strength)} in date; ${body.quantity} asked`,
        { details: { available, requested: body.quantity } },
      );
    }

    const dispenseId = randomUUID();
    const charge = await addLineToOpenBill(trx, {
      organizationId: org,
      branchId: item.branch_id,
      patientId: body.patientId,
      category: 'pharmacy',
      description: label(item.name, item.strength).slice(0, 200),
      qty: String(body.quantity),
      unitPrice: item.sale_price,
      actorUserId: auth.userId,
      sourceRef: `pharmacy_dispense:${dispenseId}`,
    });
    try {
      await repo.insertDispense(trx, {
        id: dispenseId,
        organization_id: org,
        branch_id: item.branch_id,
        item_id: item.id,
        patient_id: body.patientId,
        quantity: body.quantity,
        unit_price: item.sale_price,
        bill_id: charge.billId,
        bill_line_item_id: charge.lineId,
        notes: body.notes ?? null,
        prescription_item_id: body.prescriptionItemId ?? null,
        idempotency_key: key,
        dispensed_by_user_id: auth.userId,
      });
    } catch (err) {
      // The same key used at the same moment for a dispense of another item.
      throw translateUnique(err);
    }
    const rows = [];
    for (const { batch, qty } of picks) {
      const after = batch.qty_on_hand - qty;
      await repo.setBatchQty(trx, org, batch.id, after);
      rows.push({
        organization_id: org,
        branch_id: item.branch_id,
        item_id: item.id,
        batch_id: batch.id,
        movement_type: 'dispense',
        qty_change: -qty,
        qty_after: after,
        patient_id: body.patientId,
        dispense_id: dispenseId,
        bill_line_item_id: charge.lineId,
        actor_user_id: auth.userId,
      });
    }
    await repo.insertMovements(trx, rows);
    await recordAudit(trx, {
      ...audit,
      action: 'pharmacy.dispensed',
      entityType: 'pharmacy_dispense',
      entityId: dispenseId,
      metadata: {
        itemId: item.id,
        patientId: body.patientId,
        quantity: body.quantity,
        prescriptionItemId: body.prescriptionItemId ?? undefined,
        batches: picks.map((p) => ({ batchId: p.batch.id, qty: p.qty })),
        billId: charge.billId,
        billLineId: charge.lineId,
      },
    });
    return { dispense: await dispenseView(trx, org, dispenseId), replayed: false };
  });
}

export async function listDispenses(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rows = await repo.listDispenses(trx, org, query, auth.branchIds);
    if (!rows.length) return [];
    const batches = await repo.listDispenseBatches(
      trx,
      org,
      rows.map((d) => d.id),
    );
    return rows.map((d) =>
      presentDispense(
        d,
        batches.filter((b) => b.dispense_id === d.id),
      ),
    );
  });
}

// ---------------------------------------------------------------------------------- alerts
/** Low stock (usable quantity below the reorder level), batches expiring soon, expired stock. */
export async function alerts(db, auth, { branchId, days = DEFAULT_EXPIRY_DAYS }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const low = await repo.listLowStock(trx, org, { branchId }, auth.branchIds);
    const soon = await repo.listExpiringBatches(trx, org, { branchId, days }, auth.branchIds);
    const batch = (b) => ({
      id: b.id,
      batchNo: b.batch_no,
      expiryDate: b.expiry_date,
      qtyOnHand: b.qty_on_hand,
      item: { id: b.item_id, name: b.item_name, strength: b.item_strength, unit: b.item_unit },
      branch: { id: b.branch_id, name: b.branch_name },
    });
    return {
      days,
      lowStock: low.map((i) => presentItem(i, days)),
      expiring: soon.filter((b) => !isExpired(b, b.today)).map(batch),
      expired: soon.filter((b) => isExpired(b, b.today)).map(batch),
    };
  });
}

// --------------------------------------------------------------------------------- returns
/** Returns previously dispensed units back into their original batch (`movement_type = 'return'`). */
export async function returnStock(db, auth, audit, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const formatMovement = (m, meta = {}) => ({
      id: m.id,
      itemId: m.item_id,
      batchId: m.batch_id,
      movementType: m.movement_type,
      qtyChange: m.qty_change,
      qtyAfter: m.qty_after,
      reason: m.reason,
      dispenseId: m.dispense_id,
      patientId: m.patient_id,
      billingAction: meta.billingAction ?? 'no_charge_line',
      billId: meta.billId ?? null,
      billStatus: meta.billStatus ?? null,
      adjustmentLineId: meta.adjustmentLineId ?? null,
      expiredBatchWarning: Boolean(meta.expiredBatchWarning),
      createdAt: m.created_at,
    });
    const existing = await repo.findMovementByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        existing.movement_type !== 'return' ||
        existing.dispense_id !== body.dispenseId ||
        existing.batch_id !== body.batchId ||
        existing.qty_change !== body.quantity ||
        existing.actor_user_id !== auth.userId
      ) {
        throw keyReused();
      }
      const prevDispense = await repo.findDispense(trx, org, existing.dispense_id);
      const prevBill = prevDispense?.bill_id
        ? await repo.findDispenseBill(trx, org, prevDispense.bill_id)
        : null;
      const adjLine = await repo.findBillLineBySource(trx, org, `pharmacy_return:${existing.id}`);
      const prevBatch = await repo.findBatchForUpdate(trx, org, existing.batch_id);
      const today = todayAt(await repo.findBranch(trx, org, existing.branch_id));
      const billingAction = adjLine
        ? 'draft_adjusted'
        : prevBill?.status === 'cancelled'
          ? 'bill_cancelled'
          : prevBill && prevBill.status !== 'draft'
            ? 'credit_pending'
            : 'no_charge_line';
      return {
        movement: formatMovement(existing, {
          billingAction,
          billId: prevBill?.id ?? null,
          billStatus: prevBill?.status ?? null,
          adjustmentLineId: adjLine?.id ?? null,
          expiredBatchWarning: prevBatch ? isExpired(prevBatch, today) : false,
        }),
        replayed: true,
      };
    }

    const dsp = await repo.findDispense(trx, org, body.dispenseId);
    if (!dsp || !inBranchScope(auth, dsp.branch_id)) throw notFound('Dispense not found');
    const batch = await repo.findBatchForUpdate(trx, org, body.batchId);
    if (!batch || batch.item_id !== dsp.item_id) throw notFound('Batch not found for dispense');

    const totals = await repo.dispenseBatchReturnTotals(trx, org, dsp.id, batch.id);
    if (totals.dispensedQty === 0) throw notFound('This batch was not part of the dispense');
    const refusal = returnQtyRefusal({
      dispensedQty: totals.dispensedQty,
      alreadyReturnedQty: totals.returnedQty,
      quantity: body.quantity,
    });
    if (refusal) {
      throw conflict(
        refusal,
        `Cannot return ${body.quantity}; only ${totals.dispensedQty - totals.returnedQty} remaining from this dispense`,
      );
    }

    const today = todayAt(await repo.findBranch(trx, org, dsp.branch_id));
    const expiredBatchWarning = isExpired(batch, today);
    const after = batch.qty_on_hand + body.quantity;
    await repo.setBatchQty(trx, org, batch.id, after);
    let movement;
    try {
      [movement] = await repo.insertMovements(trx, [
        {
          organization_id: org,
          branch_id: dsp.branch_id,
          item_id: dsp.item_id,
          batch_id: batch.id,
          movement_type: 'return',
          qty_change: body.quantity,
          qty_after: after,
          reason: body.reason,
          patient_id: dsp.patient_id,
          dispense_id: dsp.id,
          idempotency_key: key,
          actor_user_id: auth.userId,
        },
      ]);
    } catch (err) {
      throw translateUnique(err);
    }

    // Reconcile the patient's bill: automatically post a negative adjustment on a draft bill when
    // the original line is still present, or flag finalized/paid bills for a credit decision.
    let billingAction = 'no_charge_line';
    let billStatus = null;
    let adjustmentLineId = null;
    if (dsp.bill_id) {
      const bill = await repo.findDispenseBill(trx, org, dsp.bill_id, { lock: true });
      billStatus = bill?.status ?? null;
      if (bill?.status === 'draft') {
        const origLine = dsp.bill_line_item_id
          ? await repo.findBillLine(trx, org, dsp.bill_line_item_id)
          : null;
        if (origLine && toPaise(dsp.unit_price) > 0n) {
          const item = await repo.findItemSummary(trx, org, dsp.item_id);
          const adj = await addLineToOpenBill(trx, {
            organizationId: org,
            branchId: dsp.branch_id,
            patientId: dsp.patient_id,
            category: 'pharmacy',
            description: `Return: ${label(item?.name ?? 'Medicine', item?.strength ?? null)}`.slice(
              0,
              200,
            ),
            qty: String(body.quantity),
            unitPrice: fromPaise(-toPaise(dsp.unit_price)),
            actorUserId: auth.userId,
            sourceRef: `pharmacy_return:${movement.id}`,
          });
          billingAction = 'draft_adjusted';
          adjustmentLineId = adj.lineId;
        }
      } else if (bill?.status === 'cancelled') {
        billingAction = 'bill_cancelled';
      } else if (bill) {
        billingAction = 'credit_pending';
      }
    }

    await recordAudit(trx, {
      ...audit,
      action: 'pharmacy.stock_returned',
      entityType: 'inventory_batch',
      entityId: batch.id,
      reason: body.reason,
      metadata: {
        dispenseId: dsp.id,
        itemId: dsp.item_id,
        quantity: body.quantity,
        after,
        billId: dsp.bill_id ?? null,
        billStatus,
        billingAction,
        adjustmentLineId,
        expiredBatchWarning,
      },
    });
    return {
      movement: formatMovement(movement, {
        billingAction,
        billId: dsp.bill_id ?? null,
        billStatus,
        adjustmentLineId,
        expiredBatchWarning,
      }),
      replayed: false,
    };
  });
}
