import { describe, expect, it } from 'vitest';
import {
  returnQtyRefusal,
  summarizeDispenseBatches,
} from '../src/products/opr/modules/pharmacy/pharmacy.rules.js';

describe('Pharmacy return rules', () => {
  it('prevents zero/negative returns and returning more than dispensed', () => {
    expect(returnQtyRefusal({ dispensedQty: 10, alreadyReturnedQty: 0, quantity: 0 })).toBe(
      'INVALID_QUANTITY',
    );
    expect(returnQtyRefusal({ dispensedQty: 10, alreadyReturnedQty: 6, quantity: 5 })).toBe(
      'RETURN_EXCEEDS_DISPENSED',
    );
    expect(returnQtyRefusal({ dispensedQty: 10, alreadyReturnedQty: 6, quantity: 4 })).toBeNull();
  });

  it('separates issued, returned, and net quantities per batch instead of listing signed rows', () => {
    const summary = summarizeDispenseBatches([
      {
        batch_id: 'b1',
        batch_no: 'BATCH-1',
        expiry_date: '2027-06-30',
        movement_type: 'dispense',
        qty_change: -4,
      },
      {
        batch_id: 'b1',
        batch_no: 'BATCH-1',
        expiry_date: '2027-06-30',
        movement_type: 'return',
        qty_change: 2,
      },
    ]);
    expect(summary).toEqual({
      issuedQty: 4,
      returnedQty: 2,
      netQty: 2,
      batches: [
        {
          batchId: 'b1',
          batchNo: 'BATCH-1',
          expiryDate: '2027-06-30',
          issuedQty: 4,
          returnedQty: 2,
          netQty: 2,
          qty: 2,
        },
      ],
    });
  });
});
