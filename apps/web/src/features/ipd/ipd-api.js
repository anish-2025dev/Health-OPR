import { apiFetch } from '@/lib/api-client';

/** Inpatient (IPD) API calls. A new Idempotency-Key per form makes a double click harmless. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const ipdApi = {
  wards: () => apiFetch('/ipd/wards'),
  beds: () => apiFetch('/ipd/beds'),
  admissions: (status) => apiFetch(`/ipd/admissions?status=${status}`),
  doctors: () => apiFetch('/doctors'),
  branches: () => apiFetch('/branches'),
  searchPatients: (q) => apiFetch(`/patients?status=active&q=${encodeURIComponent(q)}`),
  addWard: (body) => apiFetch('/ipd/wards', { method: 'POST', body }),
  addBeds: (body) => apiFetch('/ipd/beds', { method: 'POST', body }),
  setBedStatus: (id, status) => apiFetch(`/ipd/beds/${id}`, { method: 'PATCH', body: { status } }),
  admit: (body, key) =>
    apiFetch('/ipd/admissions', { method: 'POST', body, headers: { 'Idempotency-Key': key } }),
  discharge: (id, body) => apiFetch(`/ipd/admissions/${id}/discharge`, { method: 'POST', body }),
  transfer: (id, body, key) =>
    apiFetch(`/ipd/admissions/${id}/transfer`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
};

/** Status shown as a word and a colour, never colour alone. */
export const BED_STATUS = {
  available: { label: 'Free', tile: 'border-success-500 bg-success-50 text-success-800' },
  occupied: { label: 'Occupied', tile: 'border-danger-500 bg-danger-50 text-danger-800' },
  maintenance: { label: 'Maintenance', tile: 'border-warning-400 bg-warning-50 text-warning-900' },
};

export const WARD_TYPE = {
  general: 'General',
  icu: 'ICU',
  private: 'Private',
  emergency: 'Emergency',
};

export const ADMISSION_STATUS = {
  admitted: { label: 'Admitted', tone: 'brand' },
  discharged: { label: 'Discharged', tone: 'green' },
  transferred: { label: 'Moved to another bed', tone: 'slate' },
};
