import { apiFetch } from '@/lib/api-client';

/** Patient billing API calls (HMS P3). A new Idempotency-Key per payment form. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ).toString();

export const billingApi = {
  bills: ({ status, q }) => apiFetch(`/billing/bills?${qs({ status, q })}`),
  bill: (id) => apiFetch(`/billing/bills/${id}`),
  openBill: (body) => apiFetch('/billing/bills', { method: 'POST', body }),
  addLine: (id, body) => apiFetch(`/billing/bills/${id}/lines`, { method: 'POST', body }),
  removeLine: (id, lineId) =>
    apiFetch(`/billing/bills/${id}/lines/${lineId}`, { method: 'DELETE' }),
  finalize: (id) => apiFetch(`/billing/bills/${id}/finalize`, { method: 'POST', body: {} }),
  cancel: (id, reason) =>
    apiFetch(`/billing/bills/${id}/cancel`, { method: 'POST', body: { reason } }),
  pay: (id, body, key) =>
    apiFetch(`/billing/bills/${id}/payments`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  summary: () => apiFetch('/billing/summary'),
  deposits: (patientId) => apiFetch(`/billing/deposits?${qs({ patientId })}`),
  addDeposit: (body, key) =>
    apiFetch('/billing/deposits', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  refund: (id, body, key) =>
    apiFetch(`/billing/bills/${id}/refunds`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  taxRules: () => apiFetch('/billing/tax-rules'),
  addTaxRule: (body) => apiFetch('/billing/tax-rules', { method: 'POST', body }),
  approveTaxRule: (id) =>
    apiFetch(`/billing/tax-rules/${id}/approve`, { method: 'POST', body: {} }),
  endTaxRule: (id, effectiveTo) =>
    apiFetch(`/billing/tax-rules/${id}/end`, { method: 'POST', body: { effectiveTo } }),
  deleteTaxRule: (id) => apiFetch(`/billing/tax-rules/${id}`, { method: 'DELETE' }),
  branches: () => apiFetch('/branches'),
  searchPatients: (q) => apiFetch(`/patients?status=active&q=${encodeURIComponent(q)}`),
  admissionsOf: (patientId) =>
    apiFetch(`/ipd/admissions?status=admitted&patientId=${encodeURIComponent(patientId)}`),
};

/** Status shown as a word and a colour, never colour alone. */
export const BILL_STATUS = {
  draft: { label: 'Draft', tone: 'amber' },
  finalized: { label: 'Unpaid', tone: 'red' },
  partially_paid: { label: 'Part paid', tone: 'brand' },
  paid: { label: 'Paid', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const CATEGORY = {
  consultation: 'Consultation',
  diagnostic: 'Diagnostics',
  bed: 'Bed charges',
  procedure: 'Procedure',
  pharmacy: 'Pharmacy',
  other: 'Other',
};

export const PAYMENT_METHOD = {
  cash: 'Cash',
  card: 'Card',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  insurance_tpa: 'Insurance / TPA',
  other: 'Other',
};

/** Methods offered for manual counter receipts; TPA credits post only via claim settlement. */
export const MANUAL_PAYMENT_METHOD = Object.fromEntries(
  Object.entries(PAYMENT_METHOD).filter(([key]) => key !== 'insurance_tpa'),
);

export const TAX_RULE_STATUS = {
  draft: { label: 'Draft (not used yet)', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  retired: { label: 'Retired', tone: 'slate' },
};
