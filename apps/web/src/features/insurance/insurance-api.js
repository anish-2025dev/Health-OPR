import { apiFetch } from '@/lib/api-client';

/** Patient TPA & insurance claims API calls (Suntek-OPR). Separate from HR employee claims. */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ).toString();

export const insuranceApi = {
  payers: () => apiFetch('/insurance/payers'),
  createPayer: (body) => apiFetch('/insurance/payers', { method: 'POST', body }),
  branches: () => apiFetch('/branches'),
  eligibleBills: (patientId, branchId) =>
    apiFetch(`/billing/bills?${qs({ patientId, branchId, status: 'open' })}`),
  claims: ({ stage, q }) => apiFetch(`/insurance/claims?${qs({ stage, q })}`),
  claim: (id) => apiFetch(`/insurance/claims/${id}`),
  createClaim: (body, key) =>
    apiFetch('/insurance/claims', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  linkBill: (id, billId) =>
    apiFetch(`/insurance/claims/${id}/bill`, {
      method: 'POST',
      body: { billId },
    }),
  updateStage: (id, body) =>
    apiFetch(`/insurance/claims/${id}/stage`, {
      method: 'POST',
      body,
    }),
  settle: (id, body, key) =>
    apiFetch(`/insurance/claims/${id}/settle`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
  searchPatients: (q) => apiFetch(`/patients?status=active&q=${encodeURIComponent(q)}`),
};

export const CLAIM_STAGE = {
  preauthorization: { label: 'Preauthorization', tone: 'amber' },
  submitted: { label: 'Submitted', tone: 'brand' },
  query_raised: { label: 'Query raised', tone: 'red' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'slate' },
  paid: { label: 'Paid', tone: 'green' },
};

export const NEXT_STAGES = {
  preauthorization: ['submitted', 'query_raised', 'approved', 'rejected'],
  submitted: ['query_raised', 'approved', 'rejected'],
  query_raised: ['submitted', 'approved', 'rejected'],
  approved: ['query_raised', 'rejected', 'paid'],
  rejected: [],
  paid: [],
};
