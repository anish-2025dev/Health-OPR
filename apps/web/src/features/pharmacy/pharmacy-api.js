import { apiFetch } from '@/lib/api-client';

/** Pharmacy API calls (HMS P4). A new Idempotency-Key per dispense form. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ).toString();

export const pharmacyApi = {
  items: ({ status, q } = {}) => apiFetch(`/pharmacy/items?${qs({ status, q })}`),
  item: (id) => apiFetch(`/pharmacy/items/${id}`),
  movements: (id) => apiFetch(`/pharmacy/items/${id}/movements?limit=100`),
  addItem: (body) => apiFetch('/pharmacy/items', { method: 'POST', body }),
  updateItem: (id, body) => apiFetch(`/pharmacy/items/${id}`, { method: 'PATCH', body }),
  receive: (itemId, body, key) =>
    apiFetch(`/pharmacy/items/${itemId}/batches`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  adjust: (batchId, body, key) =>
    apiFetch(`/pharmacy/batches/${batchId}/adjust`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  expire: (batchId, body, key) =>
    apiFetch(`/pharmacy/batches/${batchId}/expire`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  dispense: (body, key) =>
    apiFetch('/pharmacy/dispenses', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  dispenses: ({ patientId, limit = 20 } = {}) =>
    apiFetch(`/pharmacy/dispenses?${qs({ patientId, limit })}`),
  alerts: (days) => apiFetch(`/pharmacy/alerts?${qs({ days })}`),
  branches: () => apiFetch('/branches'),
  searchPatients: (q) => apiFetch(`/patients?status=active&q=${encodeURIComponent(q)}`),
};

/** Stock level and expiry shown as a word and a colour, never colour alone. */
export const STOCK_LEVEL = {
  out: { label: 'Out of stock', tone: 'red' },
  low: { label: 'Low stock', tone: 'amber' },
  ok: { label: 'In stock', tone: 'green' },
};

export const EXPIRY_STATUS = {
  expired: { label: 'Expired', tone: 'red' },
  expiring: { label: 'Expires soon', tone: 'amber' },
  ok: { label: 'In date', tone: 'green' },
};

export const MOVEMENT_TYPE = {
  receive: 'Received',
  dispense: 'Dispensed',
  adjust: 'Adjusted',
  expire: 'Written off (expired)',
  return: 'Returned',
};

export const FORMS = [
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
];

export const itemLabel = (i) => (i.strength ? `${i.name} ${i.strength}` : i.name);
