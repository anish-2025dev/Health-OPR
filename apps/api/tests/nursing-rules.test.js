import { describe, expect, it } from 'vitest';
import {
  VITALS,
  flagsFor,
  rangeProblem,
  sameObservationRequest,
  tenths,
  vitalFlag,
} from '../src/products/opr/modules/nursing/nursing.rules.js';
import {
  correctBody,
  rangesBody,
  recordBody,
} from '../src/products/opr/modules/nursing/nursing.schemas.js';

// The ranges below are test inputs for the arithmetic only, not clinical guidance.
const RANGES = new Map([
  ['temperature', { low: '36.0', high: '38.0' }],
  ['pulse', { low: '50.0', high: '110.0' }],
  ['spo2', { low: '92.0', high: null }],
  ['pain_score', { low: null, high: '4.0' }],
]);

describe('vital flags come only from the organization ranges', () => {
  it('low below, high above, normal inside (bounds included)', () => {
    const r = { low: '36.0', high: '38.0' };
    expect(vitalFlag('35.9', r)).toBe('low');
    expect(vitalFlag('36.0', r)).toBe('normal');
    expect(vitalFlag('38', r)).toBe('normal');
    expect(vitalFlag('38.1', r)).toBe('high');
    expect(vitalFlag(37, r)).toBe('normal');
  });

  it('one-sided ranges, no range, no reading', () => {
    expect(vitalFlag(91, { low: '92', high: null })).toBe('low');
    expect(vitalFlag(100, { low: '92', high: null })).toBe('normal');
    expect(vitalFlag(5, { low: null, high: '4' })).toBe('high');
    expect(vitalFlag(120, undefined)).toBeNull();
    expect(vitalFlag(120, { low: null, high: null })).toBeNull();
    expect(vitalFlag(null, { low: '1', high: '2' })).toBeNull();
  });

  it('compares exactly in tenths (no float error)', () => {
    expect(tenths('37.8')).toBe(378);
    expect(tenths('100.0')).toBe(1000);
    expect(tenths(-1.5)).toBe(-15);
    expect(() => tenths('1e3')).toThrow();
    expect(vitalFlag('38.0', { low: null, high: '37.9' })).toBe('high');
  });

  it('flags every recorded vital of a row and counts the alerts', () => {
    const row = {
      temperature_c: '38.4',
      pulse_bpm: 118,
      resp_rate: 30,
      spo2_pct: 95,
      pain_score: 2,
      bp_systolic: null,
    };
    expect(flagsFor(row, RANGES)).toEqual({
      flags: {
        temperature: 'high',
        pulse: 'high',
        resp_rate: null, // no range set: not flagged, whatever the value
        spo2: 'normal',
        pain_score: 'normal',
      },
      alerts: 2,
    });
    expect(flagsFor(row, new Map())).toMatchObject({ alerts: 0 });
  });

  it('no early-warning score and no built-in thresholds: every vital is unflagged without ranges', () => {
    const row = Object.fromEntries(VITALS.map((v) => [v.column, v.max]));
    const { flags, alerts } = flagsFor(row, new Map());
    expect(alerts).toBe(0);
    expect(Object.values(flags).every((f) => f === null)).toBe(true);
  });
});

describe('ranges a manager sets', () => {
  it('must be numbers inside the input limits with low <= high', () => {
    expect(rangeProblem('pulse', '60', '100')).toBeNull();
    expect(rangeProblem('pulse', null, '100')).toBeNull();
    expect(rangeProblem('pulse', '100', '60')).toMatch(/low end is above/);
    expect(rangeProblem('pulse', '60.5', '100')).toMatch(/whole numbers/);
    expect(rangeProblem('spo2', '90', '101')).toMatch(/between 0 and 100/);
    expect(rangeProblem('temperature', '36.1', '37.8')).toBeNull();
    expect(rangeProblem('nope', '1', '2')).toMatch(/Unknown/);
  });

  it('the body schema refuses duplicates and bad ranges', () => {
    expect(rangesBody.safeParse({ ranges: [{ vital: 'pulse', low: 60, high: 100 }] }).success).toBe(
      true,
    );
    expect(
      rangesBody.safeParse({
        ranges: [
          { vital: 'pulse', low: 60, high: 100 },
          { vital: 'pulse', low: 50, high: 90 },
        ],
      }).success,
    ).toBe(false);
    expect(rangesBody.safeParse({ ranges: [{ vital: 'pulse', low: 100, high: 60 }] }).success).toBe(
      false,
    );
  });
});

describe('reading input bounds (typing-error guard)', () => {
  it('accepts plausible input and refuses obvious typos', () => {
    expect(recordBody.parse({ pulse: 88, temperatureC: '37.2' })).toMatchObject({
      pulse: '88',
      temperatureC: '37.2',
    });
    expect(recordBody.safeParse({ pulse: 880 }).success).toBe(false);
    expect(recordBody.safeParse({ spo2: 101 }).success).toBe(false);
    expect(recordBody.safeParse({ temperatureC: '98.6' }).success).toBe(false);
    expect(recordBody.safeParse({ painScore: 11 }).success).toBe(false);
    expect(recordBody.safeParse({ pulse: '88.5' }).success).toBe(false);
    expect(recordBody.safeParse({ bpSystolic: 80, bpDiastolic: 120 }).success).toBe(false);
    expect(recordBody.safeParse({ bpSystolic: 0, pulse: 0 }).success).toBe(true);
  });

  it('needs at least one reading or a note; a correction needs a reason', () => {
    expect(recordBody.safeParse({}).success).toBe(false);
    expect(recordBody.safeParse({ note: 'Slept well' }).success).toBe(true);
    expect(correctBody.safeParse({ pulse: 90 }).success).toBe(false);
    expect(correctBody.safeParse({ pulse: 90, reason: 'Typo in pulse' }).success).toBe(true);
  });
});

describe('idempotent retries', () => {
  const row = { admission_id: 'a1', recorded_by_user_id: 'u1', corrects_id: null };
  it('same person and admission (or corrected reading) only', () => {
    expect(sameObservationRequest(row, { admissionId: 'a1', userId: 'u1' })).toBe(true);
    expect(sameObservationRequest(row, { admissionId: 'a2', userId: 'u1' })).toBe(false);
    expect(sameObservationRequest(row, { admissionId: 'a1', userId: 'u2' })).toBe(false);
    const fix = { ...row, corrects_id: 'o1' };
    expect(sameObservationRequest(fix, { correctsId: 'o1', userId: 'u1' })).toBe(true);
    expect(sameObservationRequest(fix, { correctsId: 'o2', userId: 'u1' })).toBe(false);
  });
});
