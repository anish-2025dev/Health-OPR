import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { withTenant } from '../../src/core/db.js';
import { createAuthService } from '../../src/modules/authentication/auth.service.js';
import { createTokenService } from '../../src/modules/authentication/tokens.js';
import { addUser, bearer, CSRF, createTenant, login, setupTestApp, sys } from './helpers.js';

/** Owner decision 2026-11-22: at most two active employee sessions; a third sign-in ends the oldest. */
const { app, db, config, sms } = setupTestApp();

let t;
let other;
let employee;

const refreshCookie = (res) => res.headers['set-cookie']?.find((c) => c.startsWith('hos_refresh='));

async function employeeSignIn(company, mobile, extra = {}) {
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
  const res = await request(app)
    .post('/api/v1/auth/employee/verify-otp')
    .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`), ...extra });
  expect(res.status).toBe(200);
  return { token: res.body.accessToken, cookie: refreshCookie(res) };
}

const activeSessions = (userId) =>
  sys(db, (x) =>
    x('auth_sessions')
      .where({ user_id: userId })
      .whereNull('revoked_at')
      .whereNull('rotated_at')
      .where('expires_at', '>', x.fn.now())
      .count({ n: '*' })
      .first(),
  ).then((r) => Number(r.n));

beforeAll(async () => {
  t = await createTenant(db, 'sess');
  other = await createTenant(db, 'sessb');
  const hr = (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email))
    .token;
  const created = await request(app).post('/api/v1/hr/employees').set(bearer(hr)).send({
    fullName: 'Sana Session',
    mobile: '9630000001',
    branchId: t.branch.id,
    joiningDate: '2026-01-01',
  });
  employee = created.body;
});

afterAll(() => db.destroy());

describe('employee session limit (two active sessions)', () => {
  let first;
  let second;
  let third;
  let userId;

  it('a third sign-in ends the oldest session; the two newest keep working', async () => {
    first = await employeeSignIn(t.organization.slug, '9630000001');
    second = await employeeSignIn(t.organization.slug, '9630000001');
    userId = (await sys(db, (x) => x('employees').where({ id: employee.id }).first('user_id')))
      .user_id;
    expect(await activeSessions(userId)).toBe(2);

    third = await employeeSignIn(t.organization.slug, '9630000001');
    expect(await activeSessions(userId)).toBe(2);

    // The oldest is ended at once: its access token and its refresh token stop working.
    expect((await request(app).get('/api/v1/auth/me').set(bearer(first.token))).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').set('Cookie', first.cookie).set(CSRF))
        .status,
    ).toBe(401);
    // The two newest keep working.
    expect((await request(app).get('/api/v1/auth/me').set(bearer(second.token))).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(third.token))).status).toBe(200);
  });

  it('refreshing a session keeps it the same session (it does not count as a new one)', async () => {
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', second.cookie)
      .set(CSRF);
    expect(refreshed.status).toBe(200);
    expect(await activeSessions(userId)).toBe(2);
    // A new sign-in now ends `second` (older family), even though it was just refreshed.
    const fourth = await employeeSignIn(t.organization.slug, '9630000001');
    expect(
      (await request(app).get('/api/v1/auth/me').set(bearer(refreshed.body.accessToken))).status,
    ).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(third.token))).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(fourth.token))).status).toBe(200);
  });

  it('records why sessions ended, in the audit log and on the session', async () => {
    const reasons = await sys(db, (x) =>
      x('auth_sessions')
        .where({ user_id: userId })
        .whereNotNull('revoked_at')
        .pluck('revoke_reason'),
    );
    expect(reasons.length).toBeGreaterThanOrEqual(2);
    expect(new Set(reasons)).toEqual(new Set(['session_limit']));
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: userId, action: 'auth.session_limit_revoked' }).count({
        n: '*',
      }),
    );
    expect(Number(audit[0].n)).toBe(2);
  });

  it('concurrent sign-ins never leave more than two active sessions', async () => {
    const tokens = createTokenService(config);
    const auth = createAuthService({ db, config, tokens });
    const user = { id: userId, organization_id: t.organization.id };
    await Promise.all(
      Array.from({ length: 5 }, () =>
        withTenant(db, t.organization.id, (trx) =>
          auth.startSession(trx, user, { ip: null }, { maxSessions: 2 }),
        ),
      ),
    );
    expect(await activeSessions(userId)).toBe(2);
  });

  it('staff password sign-ins are not limited (decision covers employee sessions)', async () => {
    const staff = await addUser(db, other.organization.id, ['hr_manager'], 'staff');
    for (let i = 0; i < 3; i++) await login(app, staff.email);
    expect(await activeSessions(staff.id)).toBe(3);
  });
});
