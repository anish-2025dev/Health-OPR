// Morning attendance peak: start check-in (geofence) for many employees within 15 minutes.
// Needs staging with SMS_PROVIDER=console (codes not sent) and pre-created employee tokens in EMP_TOKENS (comma separated).
// Adapt the endpoint and body to docs/api.md (/me/attendance start -> OTP -> confirm).
import http from 'k6/http';
import { check } from 'k6';
import { BASE, thresholds } from './common.js';

const tokens = (__ENV.EMP_TOKENS || '').split(',').filter(Boolean);
export const options = {
  scenarios: { peak: { executor: 'ramping-arrival-rate', startRate: 1, timeUnit: '1s', preAllocatedVUs: 200,
    stages: [{ target: 20, duration: '5m' }, { target: 20, duration: '5m' }, { target: 0, duration: '5m' }] } },
  thresholds,
};

export default function () {
  const token = tokens[Math.floor(Math.random() * tokens.length)];
  const res = http.post(`${BASE}/me/attendance/start`,
    JSON.stringify({ latitude: Number(__ENV.LAT), longitude: Number(__ENV.LNG), accuracy: 5 }),
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, tags: { kind: 'write' } });
  check(res, { 'accepted or rate limited': (r) => [200, 201, 202, 409, 429].includes(r.status) });
}
