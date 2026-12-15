import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';
import { listRoutes, recordMountPaths } from './route-inventory.js';

// QA Q6: the API contract (docs/openapi/healthos.yaml). Runs the critical flows on the real API and
// validates every response against the documented schema for its status code. A status the spec does
// not list, a missing or renamed field, a changed type or money as a JSON number fails here.
// Fictional people only.
recordMountPaths();
const { addUser, bearer, createTenant, login, setupTestApp, sys, PASSWORD, CSRF } =
  await import('./helpers.js');
const { app, db, sms } = setupTestApp();

const here = path.dirname(fileURLToPath(import.meta.url));
const spec = parse(
  fs.readFileSync(path.resolve(here, '../../../../docs/openapi/healthos.yaml'), 'utf8'),
);
const BASE = spec.servers[0].url; // /api/v1

const ajv = new Ajv2020({ strict: false, allErrors: true, validateSchema: false });
addFormats(ajv);
ajv.addSchema(spec, 'spec');

const pointer = (...parts) =>
  parts.map((p) => String(p).replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
const operations = Object.entries(spec.paths).flatMap(([template, item]) =>
  Object.keys(item).map((method) => ({
    method: method.toUpperCase(),
    template,
    regex: new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`),
  })),
);
const exercised = new Map(); // "METHOD template" -> Set of statuses seen

/** Validates a supertest response against the spec; returns it for chaining. */
function conforms(res) {
  const method = res.req.method;
  const url = new URL(res.req.path, 'http://x').pathname.slice(BASE.length);
  const op = operations.find((o) => o.method === method && o.regex.test(url));
  expect(op, `${method} ${url} is not in docs/openapi/healthos.yaml`).toBeTruthy();
  const key = `${op.method} ${op.template}`;
  if (!exercised.has(key)) exercised.set(key, new Set());
  exercised.get(key).add(res.status);

  const responses = spec.paths[op.template][op.method.toLowerCase()].responses;
  let response = responses[String(res.status)];
  expect(response, `${key} answered ${res.status}, which the spec does not list`).toBeTruthy();
  let ref = pointer('paths', op.template, op.method.toLowerCase(), 'responses', res.status);
  if (response.$ref) {
    ref = response.$ref.slice(2);
    response = response.$ref
      .slice(2)
      .split('/')
      .reduce((node, part) => node[part], spec);
  }
  if (response.content?.['application/json']) {
    const validate = ajv.getSchema(`spec#/${ref}/content/application~1json/schema`);
    const ok = validate(res.body);
    expect(ok, `${key} ${res.status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
  }
  return res;
}

let t;
let other;
let owner;
let reception;
let hr;
let payroll;
let employee;
let patientId;
let doctorId;
let leaveTypeId;

const as = (token) => ({
  get: (url) => request(app).get(`${BASE}${url}`).set(bearer(token)).then(conforms),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`${BASE}${url}`).set(bearer(token)).set(headers).send(body).then(conforms),
  // Set-up calls outside the documented contract (not validated).
  raw: (method, url, body) => request(app)[method](`${BASE}${url}`).set(bearer(token)).send(body),
});
const staff = async (roles, label) =>
  as((await login(app, (await addUser(db, t.organization.id, roles, label)).email)).token);

beforeAll(async () => {
  t = await createTenant(db, 'contract');
  other = await createTenant(db, 'contractb');
  owner = as((await login(app, t.owner.email)).token);
  reception = await staff(['receptionist'], 'rec');
  hr = await staff(['hr_manager'], 'hr');
  payroll = await staff([{ role: 'payroll_manager', branchId: t.branch.id }], 'pay');
  const notice = await owner.raw('post', '/privacy/notices', {
    version: '2026.1',
    title: 'How we use your information',
    content: 'Placeholder privacy notice text for tests. Not legal wording.',
  });
  await owner.raw('post', `/privacy/notices/${notice.body.id}/publish`);
});
afterAll(() => db.destroy());

describe('health and sign-in', () => {
  it('liveness and readiness', async () => {
    expect(conforms(await request(app).get(`${BASE}/health`)).status).toBe(200);
    expect(conforms(await request(app).get(`${BASE}/health/ready`)).status).toBe(200);
  });

  it('staff login: wrong password is 401 in the error envelope; right password gives a token', async () => {
    const send = (password) =>
      request(app)
        .post(`${BASE}/auth/login`)
        .set(CSRF)
        .send({ email: t.owner.email, password })
        .then(conforms);
    expect((await send('not-the-password')).status).toBe(401);
    expect((await send(PASSWORD)).status).toBe(200);
  });

  it('the session, and 401 without a token', async () => {
    expect((await owner.get('/auth/me')).body.organization.id).toBe(t.organization.id);
    expect(conforms(await request(app).get(`${BASE}/auth/me`)).status).toBe(401);
  });
});

describe('patients and the clinic', () => {
  it('registers, finds and reads a patient; 400 with details on bad input', async () => {
    const bad = await reception.post('/patients', {});
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.length).toBeGreaterThan(0);
    const created = await reception.post('/patients', {
      fullName: 'Kavya Contract',
      phone: '9811300001',
      dateOfBirth: '1991-02-03',
      gender: 'female',
      branchId: t.branch.id,
      privacyNoticeAcknowledged: true,
    });
    expect(created.status).toBe(201);
    patientId = created.body.id;
    expect((await reception.get('/patients?q=Kavya')).body.total).toBe(1);
    expect((await reception.get(`/patients/${patientId}`)).status).toBe(200);
  });

  it('another hospital gets 404 for the patient, not 403', async () => {
    const outsider = as((await login(app, other.owner.email)).token);
    expect((await outsider.get(`/patients/${patientId}`)).status).toBe(404);
  });

  it('doctor slots, a booking, its idempotent replay and a reused key', async () => {
    doctorId = (
      await owner.raw('post', '/doctors', { displayName: 'Dr. Contract', branchId: t.branch.id })
    ).body.id;
    await owner.raw('put', `/doctors/${doctorId}/schedule`, {
      sessions: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        dayOfWeek,
        startTime: '00:00',
        endTime: '23:55',
        slotMinutes: 5,
        patientsPerSlot: 1,
      })),
    });
    expect((await reception.get('/doctors')).body.data.map((d) => d.id)).toContain(doctorId);
    const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const slot = (await reception.get(`/doctors/${doctorId}/slots?date=${date}`)).body.slots.find(
      (s) => s.available,
    );
    const body = { patientId, doctorId, slotStart: slot.start };
    const key = { 'Idempotency-Key': 'contract-booking-01' };
    const booked = await reception.post('/appointments', body, key);
    expect(booked.status).toBe(201);
    const replay = await reception.post('/appointments', body, key);
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(booked.body.id);
    const second = await reception.post('/patients', {
      fullName: 'Arjun Contract',
      phone: '9811300002',
      branchId: t.branch.id,
      privacyNoticeAcknowledged: true,
    });
    const reused = await reception.post(
      '/appointments',
      { ...body, patientId: second.body.id },
      key,
    );
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await reception.get(`/appointments?date=${booked.body.date}`)).body.data).toHaveLength(
      1,
    );
  });

  it('a walk-in gets a token and shows in the queue', async () => {
    const entry = await reception.post('/queue/walk-ins', { patientId, doctorId });
    expect(entry.status).toBe(201);
    const queue = await reception.get(`/queue?doctorId=${doctorId}`);
    expect(queue.body.entries.map((e) => e.id)).toContain(entry.body.id);
  });
});

describe('employees: leave and financial requests', () => {
  beforeAll(async () => {
    await hr.raw('post', '/hr/employees', {
      fullName: 'Ravi Contract',
      mobile: '9300000801',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    });
    leaveTypeId = (
      await hr.raw('post', '/leave/types', {
        name: 'Casual',
        code: 'CL',
        annualQuota: 12,
        accrual: 'yearly_upfront',
      })
    ).body.id;
  });

  it('employee sign-in by code', async () => {
    await sys(db, (x) =>
      x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
    );
    const company = t.organization.slug;
    const mobile = '9300000801';
    const sent = conforms(
      await request(app)
        .post(`${BASE}/auth/employee/request-otp`)
        .set(CSRF)
        .send({ company, mobile }),
    );
    expect(sent.status).toBe(202);
    const verified = conforms(
      await request(app)
        .post(`${BASE}/auth/employee/verify-otp`)
        .set(CSRF)
        .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`) }),
    );
    expect(verified.status).toBe(200);
    employee = as(verified.body.accessToken);
  });

  it('balances, a leave request and its approval', async () => {
    const balances = await employee.get('/me/leave/balances');
    expect(balances.body.balances.find((b) => b.type.id === leaveTypeId).available).toBe(12);
    const year = balances.body.year;
    const applied = await employee.post('/me/leave/requests', {
      leaveTypeId,
      startDate: `${year}-12-15`,
      endDate: `${year}-12-15`,
      reason: 'Family function',
    });
    expect(applied.status).toBe(201);
    expect((await employee.get('/me/leave/requests')).body.data).toHaveLength(1);
    expect((await owner.get('/leave/requests')).body.data.map((r) => r.id)).toContain(
      applied.body.id,
    );
    expect((await owner.post(`/leave/requests/${applied.body.id}/approve`)).body.status).toBe(
      'approved',
    );
  });

  it('a financial request: money as strings; a retry returns the original', async () => {
    const body = {
      claimType: 'insurance',
      requestedAmount: '250000',
      purpose: 'Hospital bill (fictional)',
      idempotencyKey: 'contract-claim-01',
    };
    const first = await employee.post('/me/claims', body);
    expect(first.status).toBe(201);
    expect((await employee.post('/me/claims', body)).body.id).toBe(first.body.id);
    expect((await employee.get('/me/claims')).body.data).toHaveLength(1);
  });
});

describe('payroll runs', () => {
  it('create, calculate and list a run; a second run for the month is a conflict', async () => {
    const run = await payroll.post('/payroll/runs', { month: '2025-07', branchId: t.branch.id });
    expect(run.status).toBe(201);
    expect((await payroll.post(`/payroll/runs/${run.body.id}/calculate`)).status).toBe(200);
    expect(
      (await payroll.post('/payroll/runs', { month: '2025-07', branchId: t.branch.id })).status,
    ).toBe(409);
    const listed = (await payroll.get('/payroll/runs')).body.data.find((r) => r.id === run.body.id);
    expect(listed.status).toBe('calculated');
  });
});

describe('finance money totals (owner decision D2, 2026-12-15)', () => {
  it('Finance reads hospital and payroll totals', async () => {
    const finance = await staff(['finance_manager'], 'fin');
    expect((await finance.get('/analytics/money/hospital')).status).toBe(200);
    expect((await finance.get('/analytics/money/payroll')).status).toBe(200);
  });
});

describe('the specification itself', () => {
  it('every documented path exists in the app', () => {
    const routes = new Set(listRoutes(app).map((r) => `${r.method} ${r.path}`));
    for (const op of operations) {
      const express = `${BASE}${op.template.replace(/\{([^}]+)\}/g, ':$1')}`;
      expect(routes.has(`${op.method} ${express}`), `${op.method} ${express}`).toBe(true);
    }
  });

  it('every documented operation was exercised with a successful response', () => {
    for (const op of operations) {
      const seen = [...(exercised.get(`${op.method} ${op.template}`) ?? [])];
      expect(
        seen.some((s) => s < 300),
        `${op.method} ${op.template} never answered 2xx (saw ${seen.join(', ') || 'nothing'})`,
      ).toBe(true);
    }
  });
});
