// Live queue screens poll every 5 s (web). 100 screens across hospitals.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE, headers, thresholds } from './common.js';

export const options = {
  scenarios: { screens: { executor: 'constant-vus', vus: 100, duration: '10m' } },
  thresholds,
};

export default function () {
  const res = http.get(`${BASE}/queue/summary`, { ...headers(__ENV.STAFF_TOKEN), tags: { kind: 'read' } });
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(5);
}
