import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';

/** Nursing station API calls (HMS P6). A new Idempotency-Key per form submission. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ).toString();

export const nursingApi = {
  patients: ({ wardId } = {}) => apiFetch(`/nursing/patients?${qs({ wardId })}`),
  chart: (admissionId) => apiFetch(`/nursing/admissions/${admissionId}/observations`),
  record: (admissionId, body, key) =>
    apiFetch(`/nursing/admissions/${admissionId}/observations`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  correct: (observationId, body, key) =>
    apiFetch(`/nursing/observations/${observationId}/correct`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  ranges: () => apiFetch('/nursing/ranges'),
  saveRanges: (body) => apiFetch('/nursing/ranges', { method: 'PUT', body }),
  mar: (admissionId) => apiFetch(`/nursing/admissions/${admissionId}/mar`),
  recordMar: (admissionId, body, key) =>
    apiFetch(`/nursing/admissions/${admissionId}/mar`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
};

/**
 * The readings on the form, in display order. `key` is the vital key the API flags by; `field` is
 * the request field. Units only; when a reading is low or high is the organization's own data.
 */
export const VITAL_FIELDS = [
  {
    key: 'temperature',
    field: 'temperatureC',
    label: 'Temperature',
    short: 'Temp',
    unit: '°C',
    step: '0.1',
  },
  { key: 'pulse', field: 'pulse', label: 'Pulse', short: 'Pulse', unit: '/min' },
  { key: 'resp_rate', field: 'respRate', label: 'Respiratory rate', short: 'Resp', unit: '/min' },
  { key: 'bp_systolic', field: 'bpSystolic', label: 'BP systolic', short: 'BP sys', unit: 'mmHg' },
  {
    key: 'bp_diastolic',
    field: 'bpDiastolic',
    label: 'BP diastolic',
    short: 'BP dia',
    unit: 'mmHg',
  },
  { key: 'spo2', field: 'spo2', label: 'SpO2', short: 'SpO2', unit: '%' },
  { key: 'pain_score', field: 'painScore', label: 'Pain score (0–10)', short: 'Pain', unit: '' },
  { key: 'blood_sugar', field: 'bloodSugar', label: 'Blood sugar', short: 'Sugar', unit: 'mg/dL' },
];
export const FLUID_FIELDS = [
  { field: 'intakeMl', label: 'Intake (ml)' },
  { field: 'outputMl', label: 'Output (ml)' },
];

/** A flag as a word and a colour, never colour alone. */
export const FLAG = {
  low: { label: 'Low', tone: 'amber' },
  high: { label: 'High', tone: 'red' },
  normal: { label: 'In range', tone: 'green' },
};

export const RANGE_SOURCE_HINT =
  'Alert ranges are set by your clinical team; readings outside them are flagged. No score is calculated.';

/** What the signed-in person may do here. The API enforces every rule; this only hides actions. */
export function useNursingAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    auth,
    canRecord: auth.can('nursing.record') && writable,
    canManage: auth.can('nursing.manage') && writable,
  };
}

export const useRefreshNursing = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['nursing'] });
};

/** "37.80" -> "37.8", 118 -> "118"; null stays empty. */
export const showValue = (v) => (v === null || v === undefined ? '' : String(Number(v)));
