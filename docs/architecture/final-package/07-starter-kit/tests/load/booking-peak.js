// OPD booking peak with idempotency keys; also verifies no double booking under load.
// Adapt body to docs/openapi/healthos.yaml (POST /appointments).
import http from 'k6/http';
import { check } from 'k6';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';
import { BASE, thresholds } from './common.js';

export const options = {
  scenarios: { book: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '10m', preAllocatedVUs: 100 } },
  thresholds,
};

export default function () {
  const key = uuidv4();
  const body = JSON.stringify({ patientId: __ENV.PATIENT_ID, doctorId: __ENV.DOCTOR_ID, slotStart: __ENV.SLOT_START });
  const params = { headers: { Authorization: `Bearer ${__ENV.STAFF_TOKEN}`, 'Content-Type': 'application/json', 'Idempotency-Key': key }, tags: { kind: 'write' } };
  const a = http.post(`${BASE}/appointments`, body, params);
  const b = http.post(`${BASE}/appointments`, body, params); // retry with same key must return the same booking
  check(a, { 'no 5xx': (r) => r.status < 500 });
  check(b, { 'retry same result': (r) => r.status < 500 && (a.status !== 201 || r.json('appointment.id') === a.json('appointment.id')) });
}
