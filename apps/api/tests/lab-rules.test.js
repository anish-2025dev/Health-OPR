import { describe, expect, it } from 'vitest';
import {
  allowedActions,
  evaluateValues,
  isAbnormal,
  nextStatus,
  rangeFlag,
  refusal,
  sameOrderRequest,
  scaled,
} from '../src/products/opr/modules/lab/lab.rules.js';

// HMS P5: fictional parameters and ranges (test inputs, not clinical reference values).
describe('lab order status machine', () => {
  it('a lab order goes ordered -> sample collected -> in progress -> resulted -> released', () => {
    expect(nextStatus('lab', 'ordered', 'collect')).toBe('sample_collected');
    expect(nextStatus('lab', 'sample_collected', 'start')).toBe('in_progress');
    expect(nextStatus('lab', 'in_progress', 'result')).toBe('resulted');
    expect(nextStatus('lab', 'resulted', 'result')).toBe('resulted');
    expect(nextStatus('lab', 'resulted', 'release')).toBe('released');
  });

  it('a radiology order has no sample: ordered -> in progress -> resulted -> released', () => {
    expect(nextStatus('radiology', 'ordered', 'collect')).toBeNull();
    expect(nextStatus('radiology', 'ordered', 'start')).toBe('in_progress');
    expect(nextStatus('radiology', 'in_progress', 'result')).toBe('resulted');
    expect(nextStatus('radiology', 'resulted', 'release')).toBe('released');
    expect(refusal('radiology', 'ordered', 'collect')).toMatch(/no sample/);
  });

  it('refuses skipping steps, going back and anything after release or cancel', () => {
    expect(nextStatus('lab', 'ordered', 'start')).toBeNull();
    expect(nextStatus('lab', 'ordered', 'result')).toBeNull();
    expect(nextStatus('lab', 'sample_collected', 'result')).toBeNull();
    expect(nextStatus('lab', 'in_progress', 'release')).toBeNull();
    expect(nextStatus('lab', 'sample_collected', 'collect')).toBeNull();
    for (const action of ['collect', 'start', 'result', 'release', 'cancel']) {
      expect(nextStatus('lab', 'released', action)).toBeNull();
      expect(nextStatus('lab', 'cancelled', action)).toBeNull();
      expect(nextStatus('radiology', 'released', action)).toBeNull();
    }
    expect(refusal('lab', 'released', 'result')).toMatch(/released/);
    expect(nextStatus('lab', 'ordered', 'unknown')).toBeNull();
  });

  it('cancels only before the sample is collected (or the scan started)', () => {
    expect(nextStatus('lab', 'ordered', 'cancel')).toBe('cancelled');
    expect(nextStatus('radiology', 'ordered', 'cancel')).toBe('cancelled');
    for (const s of ['sample_collected', 'in_progress', 'resulted']) {
      expect(nextStatus('lab', s, 'cancel')).toBeNull();
      expect(nextStatus('radiology', s, 'cancel')).toBeNull();
    }
  });

  it('lists the actions possible now', () => {
    expect(allowedActions('lab', 'ordered')).toEqual(['collect', 'cancel']);
    expect(allowedActions('radiology', 'ordered')).toEqual(['start', 'cancel']);
    expect(allowedActions('lab', 'resulted')).toEqual(['result', 'release']);
    expect(allowedActions('lab', 'released')).toEqual([]);
  });
});

describe('abnormal flag', () => {
  it('flags low, high and normal against the range, bounds included', () => {
    expect(rangeFlag('12.9', '13.0', '17.0')).toBe('low');
    expect(rangeFlag('13', '13.0000', '17.0000')).toBe('normal');
    expect(rangeFlag('17.0', '13', '17')).toBe('normal');
    expect(rangeFlag('17.01', '13', '17')).toBe('high');
    expect(rangeFlag('-1', '0', null)).toBe('low');
    expect(rangeFlag('250', null, '200')).toBe('high');
    expect(rangeFlag('5', null, null)).toBeNull();
  });

  it('compares decimals exactly (no float error)', () => {
    expect(rangeFlag('0.3', '0.1', '0.3')).toBe('normal');
    expect(scaled('0.1') + scaled('0.2')).toBe(scaled('0.3'));
    expect(() => scaled('1e3')).toThrow();
  });

  const params = [
    {
      id: 'p1',
      position: 1,
      name: 'Haemoglobin',
      value_type: 'numeric',
      ref_low: '13.0000',
      ref_high: '17.0000',
    },
    {
      id: 'p2',
      position: 2,
      name: 'Platelets',
      value_type: 'numeric',
      ref_low: '150',
      ref_high: '410',
    },
    {
      id: 'p3',
      position: 3,
      name: 'Appearance',
      value_type: 'text',
      ref_low: null,
      ref_high: null,
    },
    { id: 'p4', position: 4, name: 'ESR', value_type: 'numeric', ref_low: null, ref_high: null },
  ];

  it('computes a flag per value and needs a value for every parameter', () => {
    const { rows, error } = evaluateValues(params, [
      { parameterId: 'p2', value: '95' },
      { parameterId: 'p1', value: ' 14.2 ' },
      { parameterId: 'p3', value: 'Turbid', abnormal: true },
      { parameterId: 'p4', value: '12' },
    ]);
    expect(error).toBeUndefined();
    expect(rows.map((r) => [r.parameter.name, r.valueText, r.valueNumeric, r.flag])).toEqual([
      ['Haemoglobin', '14.2', '14.2', 'normal'],
      ['Platelets', '95', '95', 'low'],
      ['Appearance', 'Turbid', null, 'abnormal'],
      ['ESR', '12', '12', null],
    ]);
    expect(rows.filter((r) => isAbnormal(r.flag))).toHaveLength(2);
  });

  it('refuses missing, non-numeric, unknown and repeated values', () => {
    const all = (over) =>
      params.map((p) => ({
        parameterId: p.id,
        value: p.value_type === 'text' ? 'Clear' : '1',
        ...over[p.id],
      }));
    expect(evaluateValues(params, all({}).slice(1)).error).toMatch(/Haemoglobin/);
    expect(evaluateValues(params, all({ p1: { value: 'high' } })).error).toMatch(
      /number for Haemoglobin/,
    );
    expect(evaluateValues(params, all({ p1: { value: '  ' } })).error).toMatch(
      /value for Haemoglobin/,
    );
    expect(evaluateValues(params, [...all({}), { parameterId: 'x', value: '1' }]).error).toMatch(
      /does not have/,
    );
    expect(evaluateValues(params, [...all({}), { parameterId: 'p1', value: '1' }]).error).toMatch(
      /only once/,
    );
  });

  it('a range decides the flag even when someone marks a value abnormal', () => {
    const { rows } = evaluateValues(params.slice(0, 1), [
      { parameterId: 'p1', value: '15', abnormal: true },
    ]);
    expect(rows[0].flag).toBe('normal');
  });
});

describe('idempotent ordering', () => {
  const existing = [
    { patient_id: 'pa', ordered_by_user_id: 'u1', test_id: 't1' },
    { patient_id: 'pa', ordered_by_user_id: 'u1', test_id: 't2' },
  ];
  it('a retry is the same patient, person and set of tests', () => {
    expect(
      sameOrderRequest(existing, { patientId: 'pa', userId: 'u1', testIds: ['t2', 't1'] }),
    ).toBe(true);
    expect(
      sameOrderRequest(existing, { patientId: 'pb', userId: 'u1', testIds: ['t1', 't2'] }),
    ).toBe(false);
    expect(
      sameOrderRequest(existing, { patientId: 'pa', userId: 'u2', testIds: ['t1', 't2'] }),
    ).toBe(false);
    expect(sameOrderRequest(existing, { patientId: 'pa', userId: 'u1', testIds: ['t1'] })).toBe(
      false,
    );
    expect(sameOrderRequest([], { patientId: 'pa', userId: 'u1', testIds: [] })).toBe(false);
  });
});
