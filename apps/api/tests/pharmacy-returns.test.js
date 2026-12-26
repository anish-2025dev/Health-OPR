import { describe, expect, it } from 'vitest';
import { returnQtyRefusal } from '../src/products/opr/modules/pharmacy/pharmacy.rules.js';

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
});
