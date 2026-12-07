import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';

/** Clinical consultations API calls (HMS P7). */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
  ).toString();

export const clinicalApi = {
  worklist: ({ date } = {}) => apiFetch(`/clinical/worklist?${qs({ date })}`),
  start: (body) => apiFetch('/clinical/consultations', { method: 'POST', body }),
  notes: ({ patientId, status, mine, limit } = {}) =>
    apiFetch(`/clinical/notes?${qs({ patientId, status, mine, limit })}`),
  note: (id) => apiFetch(`/clinical/notes/${id}`),
  save: (id, body) => apiFetch(`/clinical/notes/${id}`, { method: 'PUT', body }),
  sign: (id) => apiFetch(`/clinical/notes/${id}/sign`, { method: 'POST', body: {} }),
  addendum: (id, text, key) =>
    apiFetch(`/clinical/notes/${id}/addenda`, {
      method: 'POST',
      body: { text },
      headers: { 'Idempotency-Key': key },
    }),
  prescriptions: ({ status = 'pending', patientId } = {}) =>
    apiFetch(`/clinical/prescriptions?${qs({ status, patientId })}`),
  timeline: (patientId) => apiFetch(`/clinical/patients/${patientId}/timeline`),
  pharmacyItems: () => apiFetch('/pharmacy/items?status=all'),
};

/** The note sections in display order (free text written by the doctor). */
export const SECTIONS = [
  { field: 'chiefComplaint', label: 'Chief complaint', rows: 2, max: 1000 },
  { field: 'history', label: 'History', rows: 4, max: 8000 },
  { field: 'examination', label: 'Examination', rows: 4, max: 8000 },
  { field: 'assessment', label: 'Assessment / diagnosis', rows: 3, max: 4000 },
  { field: 'plan', label: 'Plan', rows: 4, max: 8000 },
];

/** Prescription line fields after the medicine name (all free text). */
export const ITEM_FIELDS = [
  { field: 'dose', label: 'Dose', max: 60 },
  { field: 'frequency', label: 'Frequency', max: 60 },
  { field: 'duration', label: 'Duration', max: 60 },
  { field: 'route', label: 'Route', max: 40 },
  { field: 'instructions', label: 'Instructions', max: 300 },
];

export const NOTE_STATUS = {
  draft: { label: 'Draft', tone: 'amber' },
  signed: { label: 'Signed', tone: 'green' },
};

export const CLINICAL_SAFETY_HINT =
  'Everything here is written by the doctor. The system suggests no diagnosis and checks no doses or interactions.';

/** "Sample tablet · 1 tablet · twice daily · 5 days · oral" */
export const itemSummary = (i) =>
  [i.medicineName, i.dose, i.frequency, i.duration, i.route].filter(Boolean).join(' · ');

/** What the signed-in person may do. The API enforces every rule (and authorship); this only hides actions. */
export function useClinicalAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    auth,
    canRead: auth.can('clinical.read'),
    canWrite: auth.can('clinical.write') && writable,
    canSign: auth.can('clinical.sign') && writable,
  };
}

export const useRefreshClinical = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['clinical'] });
};
