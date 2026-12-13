/**
 * Records the API responses each screen needs, for the replay-based screen tests (QA Q2).
 *
 * Run against the API on :4000 holding the fictional E2E data (after `npm run e2e`):
 *   npm run test:record-fixtures --workspace apps/web
 * Each screen is rendered as a test would render it, but `fetch` is forwarded to the real API with a
 * real token. Only GET requests reach the API (writes are answered locally), so recording never
 * changes data. Output: src/test/fixtures/<name>.json = { recordedAt, routes: { 'GET /path': body } }.
 */
import { writeFile } from 'node:fs/promises';
import nodePath from 'node:path';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, vi } from 'vitest';
import { json, renderPatient, renderStaff, routeKey } from '../harness.jsx';

const API = process.env.RECORD_API ?? 'http://localhost:4000/api/v1';
const PASSWORD = 'E2e-only-Passw0rd!'; // the throwaway E2E logins (e2e/env.js)
const realFetch = globalThis.fetch;
// Vitest runs this from apps/web.
const OUT = nodePath.resolve(process.cwd(), 'src/test/fixtures');

async function post(path, body, token) {
  const res = await realFetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function get(path, token) {
  const res = await realFetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}
const staff = async (email) =>
  (await post('/auth/login', { email, password: PASSWORD })).accessToken;
async function byCode(start, verify, body) {
  const { demoCode } = await post(start, body);
  return (await post(verify, { ...body, code: demoCode })).accessToken;
}

/** Forwards fetch to the real API and records every GET response until the screen is idle. */
function recordWith(token) {
  const routes = {};
  let inFlight = 0;
  let last = Date.now();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const key = routeKey(url, method);
    if (key.endsWith('/refresh')) return json(200, { accessToken: 'recorded', expiresIn: 900 });
    if (method !== 'GET') return json(200, {});
    inFlight++;
    try {
      const path = String(url).replace(/^.*?\/api\/v1/, '');
      const res = await realFetch(`${API}${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      });
      const type = res.headers.get('content-type') ?? '';
      if (!type.includes('json')) return res;
      const body = await res.json();
      if (res.ok) routes[key] = body;
      return json(res.status, body);
    } finally {
      inFlight--;
      last = Date.now();
    }
  });
  return {
    routes,
    async idle() {
      const until = Date.now() + 10_000;
      await act(() => new Promise((r) => setTimeout(r, 300)));
      while (Date.now() < until && (inFlight > 0 || Date.now() - last < 700))
        await act(() => new Promise((r) => setTimeout(r, 100)));
    },
  };
}

it('records the screen fixtures', async () => {
  const tokens = {
    owner: await staff('owner@e2e.test'),
    manager: await staff('manager@e2e.test'),
    doctor: await staff('doctor@e2e.test'),
    employee: await byCode('/auth/employee/request-otp', '/auth/employee/verify-otp', {
      company: 'e2e-clinic',
      mobile: '9000000101',
    }),
    patient: await byCode('/patient-auth/otp/request', '/patient-auth/otp/verify', {
      phone: '9000000201',
    }),
    platform: (
      await post('/platform/auth/login', { email: 'platform@e2e.test', password: PASSWORD })
    ).accessToken,
  };
  const o = tokens.owner;
  const run = (await get('/payroll/runs', o)).data[0].id;
  const ravi = (await get('/patients?q=Ravi%20Kumar', o)).data[0].id;
  const esha = (await get('/hr/employees?q=Esha', o)).data[0].id;
  const doctor = (await get('/doctors', o)).data[0].id;
  const queue = await get(`/queue?doctorId=${doctor}`, o);
  const tracking = queue.entries.find((e) => e.status === 'waiting')?.trackingCode;
  const hospital = (await get('/platform/organizations', tokens.platform)).data.find(
    (h) => h.code === 'e2e-clinic',
  ).id;

  const press = (name) => async (user) =>
    user.click(await screen.findByRole('button', { name }, { timeout: 5000 }));
  const tab = (name) => async (user) =>
    user.click(await screen.findByRole('tab', { name }, { timeout: 5000 }));
  const screens = [
    ['owner', 'dashboard', '/'],
    ['owner', 'owner-dashboard', '/owner'],
    ['owner', 'payroll-runs', '/payroll'],
    ['owner', 'payroll-run', `/payroll/runs/${run}`],
    ['owner', 'payroll-salaries', '/payroll/salaries'],
    ['owner', 'payroll-statutory', '/payroll/statutory'],
    ['owner', 'payroll-setup', '/payroll/setup'],
    ['owner', 'attendance', '/attendance'],
    ['owner', 'attendance-register', '/attendance/register'],
    ['owner', 'attendance-settings', '/attendance/settings'],
    ['owner', 'attendance-requests', '/attendance/requests'],
    ['owner', 'attendance-employee', `/attendance/employees/${esha}`],
    ['owner', 'requests', '/requests'],
    ['owner', 'patients', '/patients'],
    ['owner', 'patient', `/patients/${ravi}`],
    ['owner', 'patient-new', '/patients/new'],
    [
      'owner',
      'privacy',
      '/privacy',
      [
        tab('Duplicate review'),
        tab('Privacy requests'),
        tab('Privacy notices'),
        tab('Clinic QR page'),
        tab('Matching settings'),
      ],
    ],
    ['owner', 'doctors', '/doctors', [press(/^Dr\. Asha Doctor/)]],
    ['owner', 'reception', '/reception'],
    ['owner', 'clinic', '/clinic'],
    ['owner', 'analytics', '/analytics', [tab('Workforce'), tab('Clinic')]],
    ['owner', 'branches', '/branches'],
    ['owner', 'users', '/users'],
    ['owner', 'holidays', '/holidays'],
    ['owner', 'company-setup', '/company-setup'],
    ['owner', 'employees-import', '/employees/import'],
    ['owner', 'employees', '/employees'],
    ['owner', 'employee', `/employees/${esha}`],
    ['owner', 'audit', '/audit'],
    ['owner', 'messaging', '/messaging'],
    ['owner', 'claims', '/claims'],
    ['owner', 'tasks', '/tasks'],
    ['owner', 'leave', '/leave'],
    ['owner', 'messages', '/messages'],
    ['manager', 'manager-team', '/attendance/team'],
    ['manager', 'manager-requests', '/requests'],
    ['doctor', 'doctor-queue', '/reception'],
    ['employee', 'my-attendance', '/my-attendance'],
    ['employee', 'my-requests', '/my-requests'],
    ['employee', 'my-payslips', '/my-payslips'],
    ['employee', 'my-tasks', '/my-tasks'],
    ['employee', 'my-messages', '/my-messages'],
    ['employee', 'my-leave', '/my-leave'],
    ['employee', 'my-claims', '/my-claims'],
    ['owner', 'track', `/track/${tracking}`],
    ['platform', 'platform-hospitals', '/platform'],
    ['platform', 'platform-hospital', `/platform/hospitals/${hospital}`],
    ['platform', 'platform-agreements', '/platform/agreements'],
    ['patient', 'patient-home', '/', null, renderPatient],
    [
      'patient',
      'patient-clinic',
      '/clinic/e2e-clinic',
      [tab('My appointments'), tab('Family & privacy'), tab('Book')],
      renderPatient,
    ],
  ];

  // RECORD_ONLY=privacy,analytics re-records just those screens.
  const only = process.env.RECORD_ONLY?.split(',');
  const recordedAt = new Date().toISOString();
  for (const [role, name, path, actions, renderFn = renderStaff] of screens) {
    if (only && !only.includes(name)) continue;
    const recorder = recordWith(tokens[role]);
    const view = renderFn(path);
    await recorder.idle();
    const user = userEvent.setup();
    for (const action of actions ?? []) {
      await action(user);
      await recorder.idle();
    }
    view.unmount();
    vi.restoreAllMocks();
    const keys = Object.keys(recorder.routes).sort();
    await writeFile(
      nodePath.join(OUT, `${name}.json`),
      `${JSON.stringify({ recordedAt, path, routes: recorder.routes }, null, 2)}\n`,
    );
    console.log(`${name}: ${keys.length} responses`);
  }
});
