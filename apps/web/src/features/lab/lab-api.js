import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';

/** Lab and radiology API calls (HMS P5). A new Idempotency-Key per order form. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ).toString();

export const labApi = {
  tests: ({ kind, status } = {}) => apiFetch(`/lab/tests?${qs({ kind, status })}`),
  test: (id) => apiFetch(`/lab/tests/${id}`),
  addTest: (body) => apiFetch('/lab/tests', { method: 'POST', body }),
  updateTest: (id, body) => apiFetch(`/lab/tests/${id}`, { method: 'PATCH', body }),
  orders: ({ status, kind, patientId, limit } = {}) =>
    apiFetch(`/lab/orders?${qs({ status, kind, patientId, limit })}`),
  order: (id) => apiFetch(`/lab/orders/${id}`),
  createOrders: (body, key) =>
    apiFetch('/lab/orders', { method: 'POST', body, headers: { 'Idempotency-Key': key } }),
  act: (id, action) => apiFetch(`/lab/orders/${id}/${action}`, { method: 'POST', body: {} }),
  cancel: (id, reason) =>
    apiFetch(`/lab/orders/${id}/cancel`, { method: 'POST', body: { reason } }),
  saveResult: (id, body) => apiFetch(`/lab/orders/${id}/result`, { method: 'PUT', body }),
  branches: () => apiFetch('/branches'),
  patient: (id) => apiFetch(`/patients/${id}`),
  searchPatients: (q) => apiFetch(`/patients?status=active&q=${encodeURIComponent(q)}`),
};

/** Status, priority and flags as a word and a colour, never colour alone. */
export const ORDER_STATUS = {
  ordered: { label: 'Ordered', tone: 'slate' },
  sample_collected: { label: 'Sample collected', tone: 'brand' },
  in_progress: { label: 'In progress', tone: 'amber' },
  resulted: { label: 'Result entered', tone: 'brand' },
  released: { label: 'Released', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export const PRIORITY = {
  urgent: { label: 'Urgent', tone: 'red' },
  routine: { label: 'Routine', tone: 'slate' },
};

export const FLAG = {
  low: { label: 'Low', tone: 'amber' },
  high: { label: 'High', tone: 'red' },
  abnormal: { label: 'Abnormal', tone: 'red' },
  normal: { label: 'Normal', tone: 'green' },
};

export const KIND = { lab: 'Lab', radiology: 'Radiology' };

export const MODALITY = {
  xray: 'X-ray',
  ultrasound: 'Ultrasound',
  ct: 'CT',
  mri: 'MRI',
  other: 'Other',
};

/** What the signed-in person may do here. The API enforces every rule; this only hides actions. */
export function useLabAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    auth,
    canOrder: auth.can('lab.order') && writable,
    canProcess: auth.can('lab.process') && writable,
    canRelease: auth.can('lab.release') && writable,
    canManage: auth.can('lab.manage') && writable,
    canSeeResults: auth.can('lab.results'),
  };
}

export const useRefreshLab = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['lab'] });
    qc.invalidateQueries({ queryKey: ['billing'] });
  };
};
