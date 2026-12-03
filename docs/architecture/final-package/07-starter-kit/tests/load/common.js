// Shared settings for k6 scenarios. Run ONLY against staging with fictional data.
// k6 run -e BASE_URL=https://staging.example -e STAFF_TOKEN=... tests/load/queue-polling.js
export const BASE = __ENV.BASE_URL + '/api/v1';
export const headers = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
// Targets from the final blueprint §7.2 (owner to confirm Q-2).
export const thresholds = {
  http_req_failed: ['rate<0.001'],
  'http_req_duration{kind:read}': ['p(95)<300'],
  'http_req_duration{kind:write}': ['p(95)<800'],
};
