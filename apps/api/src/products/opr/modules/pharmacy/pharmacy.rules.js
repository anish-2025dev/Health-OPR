/**
 * Pharmacy stock rules, pure so they are unit-tested without a database.
 *
 * Expiry: a batch can be dispensed only while its expiry date is AFTER the branch's today. On its
 * expiry date and later it is expired (patient safety: never hand out a batch on or past the date
 * printed on it). Quantities are whole units (tablets, bottles, vials).
 */
export const ITEM_FORMS = Object.freeze([
  'tablet',
  'capsule',
  'syrup',
  'suspension',
  'injection',
  'infusion',
  'ointment',
  'cream',
  'drops',
  'inhaler',
  'powder',
  'consumable',
  'other',
]);
export const MOVEMENT_TYPES = Object.freeze(['receive', 'dispense', 'adjust', 'expire', 'return']);
/** Expiry warning window when none is asked for (days). */
export const DEFAULT_EXPIRY_DAYS = 60;
export const MAX_QTY = 100_000;

/** 'YYYY-MM-DD' strings compare correctly as strings. */
export const isExpired = (batch, today) => batch.expiry_date <= today;

/** Days from `today` to `date` (both 'YYYY-MM-DD'); negative when the date is past. */
export function daysUntil(date, today) {
  const ms = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** 'expired', 'expiring' (within `days`) or 'ok'. */
export function expiryStatus(batch, today, days = DEFAULT_EXPIRY_DAYS) {
  if (isExpired(batch, today)) return 'expired';
  return daysUntil(batch.expiry_date, today) <= days ? 'expiring' : 'ok';
}

/**
 * First expiry, first out: the order batches are dispensed in. Earliest expiry first; for the same
 * expiry the batch received first; then by id so the order is always the same.
 */
export function fefoOrder(batches) {
  return [...batches].sort(
    (a, b) =>
      (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : 0) ||
      new Date(a.received_at) - new Date(b.received_at) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * Which batches a dispense of `quantity` units takes from, FEFO, never an expired or empty batch.
 * Returns { picks: [{ batch, qty }], available } where `picks` is null when the usable stock is
 * less than asked (nothing is taken then).
 */
export function planDispense(batches, quantity, today) {
  if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('quantity must be > 0');
  const usable = fefoOrder(batches.filter((b) => b.qty_on_hand > 0 && !isExpired(b, today)));
  const available = usable.reduce((sum, b) => sum + b.qty_on_hand, 0);
  if (available < quantity) return { picks: null, available };
  const picks = [];
  let left = quantity;
  for (const batch of usable) {
    if (left === 0) break;
    const qty = Math.min(left, batch.qty_on_hand);
    picks.push({ batch, qty });
    left -= qty;
  }
  return { picks, available };
}

/** Quantity after an adjustment, or null when it would go below zero. */
export function quantityAfter(onHand, change) {
  const next = onHand + change;
  return next < 0 ? null : next;
}

/** Stock level of an item from its usable (unexpired) quantity: 'out', 'low' or 'ok'. */
export function stockLevel(usableQty, reorderLevel) {
  if (usableQty <= 0) return 'out';
  return usableQty < reorderLevel ? 'low' : 'ok';
}

/** A retry with the same Idempotency-Key must be the same dispense by the same person. */
export function sameDispenseRequest(existing, expected) {
  return (
    existing.patient_id === expected.patientId &&
    existing.item_id === expected.itemId &&
    existing.quantity === expected.quantity &&
    (existing.prescription_item_id ?? null) === (expected.prescriptionItemId ?? null) &&
    existing.dispensed_by_user_id === expected.userId
  );
}

/** Why a pharmacy return against a dispense batch cannot be recorded, or null. */
export function returnQtyRefusal({ dispensedQty, alreadyReturnedQty, quantity }) {
  if (!Number.isInteger(quantity) || quantity <= 0) return 'INVALID_QUANTITY';
  if (alreadyReturnedQty + quantity > dispensedQty) return 'RETURN_EXCEEDS_DISPENSED';
  return null;
}

/**
 * Summarizes dispense and return inventory movements per batch so API callers see issued,
 * returned, and net quantities separately instead of mixed signed rows.
 */
export function summarizeDispenseBatches(movements) {
  const byBatch = new Map();
  let totalIssued = 0;
  let totalReturned = 0;
  for (const m of movements) {
    let entry = byBatch.get(m.batch_id);
    if (!entry) {
      entry = {
        batchId: m.batch_id,
        batchNo: m.batch_no,
        expiryDate: m.expiry_date,
        issuedQty: 0,
        returnedQty: 0,
        netQty: 0,
        qty: 0,
      };
      byBatch.set(m.batch_id, entry);
    }
    if (m.movement_type === 'return') {
      entry.returnedQty += m.qty_change;
      totalReturned += m.qty_change;
    } else {
      const issued = -m.qty_change;
      entry.issuedQty += issued;
      totalIssued += issued;
    }
    entry.netQty = entry.issuedQty - entry.returnedQty;
    entry.qty = entry.netQty;
  }
  return {
    batches: [...byBatch.values()],
    issuedQty: totalIssued,
    returnedQty: totalReturned,
    netQty: totalIssued - totalReturned,
  };
}
