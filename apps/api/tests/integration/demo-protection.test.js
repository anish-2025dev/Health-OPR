import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

// DEMO2 ONLY: the shared sign-ins of the public demo (src/demo/protection.js). Fictional data only.
const s = randomUUID().slice(0, 8);
const code = `dprot${s}`;
const consoleEmail = `console-${s}@${code}.test`;
const visitorAdminEmail = `visitor-${s}@platform.test`;

const on = setupTestApp({ DEMO_RESET_DAILY: 'true', DEMO_HOSPITAL_CODE: code });
const off = setupTestApp({ DEMO_RESET_DAILY: 'false', DEMO_HOSPITAL_CODE: code });
const { db } = on;

let demo; // the shared demo hospital
let visitor; // a hospital a visitor created
let demoStaff;
let visitorStaff;

const NEW_PASSWORD = 'another-horse-battery-staple';

async function platformLogin(app, email, password = PASSWORD) {
  const r = await request(app).post('/api/v1/platform/auth/login').send({ email, password });
  expect(r.status).toBe(200);
  return r.body.accessToken;
}

const failLogins = async (app, url, email, times) => {
  for (let i = 0; i < times; i += 1) {
    const r = await request(app).post(url).send({ email, password: 'wrong-password-123' });
    expect(r.status).toBe(401);
  }
};

beforeAll(async () => {
  demo = await createTenant(db, 'dprot', { slug: code });
  visitor = await createTenant(db, 'visitor');
  demoStaff = await addUser(db, demo.organization.id, ['receptionist'], 'dstaff');
  visitorStaff = await addUser(db, visitor.organization.id, ['receptionist'], 'vstaff');
  const hash = await hashPassword(PASSWORD);
  await sys(db, (x) =>
    x('platform_admins').insert([
      {
        email: consoleEmail,
        full_name: 'Console',
        password_hash: hash,
        must_change_password: false,
      },
      {
        email: visitorAdminEmail,
        full_name: 'Visitor console',
        password_hash: hash,
        must_change_password: false,
      },
    ]),
  );
});
afterAll(async () => {
  await off.db.destroy();
  await db.destroy();
});

describe('demo protection on (DEMO_RESET_DAILY=true)', () => {
  const app = on.app;

  it('a demo hospital login cannot change its password', async () => {
    const { token } = await login(app, demo.owner.email);
    const r = await request(app)
      .post('/api/v1/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('DEMO_PROTECTED');
    expect(r.body.error.message).toMatch(/create your own hospital/i);
  });

  it('wrong passwords never lock a demo hospital login (still 401)', async () => {
    await failLogins(app, '/api/v1/auth/login', demoStaff.email, 7);
    const row = await sys(db, (x) => x('users').where({ id: demoStaff.id }).first('locked_until'));
    expect(row.locked_until).toBeNull();
    await login(app, demoStaff.email); // the right password still works at once
  });

  it('demo hospital users keep their status and roles', async () => {
    const { token } = await login(app, demo.owner.email);
    const patch = await request(app)
      .patch(`/api/v1/users/${demoStaff.id}`)
      .set(bearer(token))
      .send({ status: 'disabled' });
    expect(patch.status).toBe(403);
    expect(patch.body.error.code).toBe('DEMO_PROTECTED');
    const roles = await request(app)
      .put(`/api/v1/users/${demoStaff.id}/roles`)
      .set(bearer(token))
      .send({ roles: [{ role: 'organization_admin' }] });
    expect(roles.status).toBe(403);
    expect(roles.body.error.code).toBe('DEMO_PROTECTED');
    const user = await sys(db, (x) => x('users').where({ id: demoStaff.id }).first('status'));
    expect(user.status).toBe('active');
  });

  it('the shared console login cannot change its password and is never locked', async () => {
    const token = await platformLogin(app, consoleEmail);
    const r = await request(app)
      .post('/api/v1/platform/me/password')
      .set(bearer(token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('DEMO_PROTECTED');
    await failLogins(app, '/api/v1/platform/auth/login', consoleEmail, 7);
    await platformLogin(app, consoleEmail);
  });

  it('the console cannot suspend, re-plan or reconfigure the demo hospital', async () => {
    const token = await platformLogin(app, visitorAdminEmail);
    const id = demo.organization.id;
    const before = await sys(db, (x) =>
      x('organizations').where({ id }).first('status', 'otp_sms_fallback'),
    );
    const calls = [
      request(app)
        .post(`/api/v1/platform/organizations/${id}/suspend`)
        .send({ reason: 'Trying it out' }),
      request(app)
        .post(`/api/v1/platform/organizations/${id}/reactivate`)
        .send({ reason: 'Trying it out' }),
      request(app)
        .put(`/api/v1/platform/organizations/${id}/otp-sms-fallback`)
        .send({ enabled: !before.otp_sms_fallback, reason: 'Trying it out' }),
      request(app)
        .put(`/api/v1/platform/organizations/${id}/subscriptions/SUNTEK_OPS`)
        .send({ status: 'suspended', reason: 'Trying it out' }),
      request(app)
        .post(`/api/v1/platform/organizations/${id}/invites`)
        .send({ userId: demo.owner.id }),
    ];
    for (const call of calls) {
      const r = await call.set(bearer(token));
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('DEMO_PROTECTED');
    }
    const org = await sys(db, (x) =>
      x('organizations').where({ id }).first('status', 'otp_sms_fallback'),
    );
    expect(org).toEqual(before);
  });

  it('a hospital a visitor created stays fully editable', async () => {
    const { token } = await login(app, visitor.owner.email);
    const patch = await request(app)
      .patch(`/api/v1/users/${visitorStaff.id}`)
      .set(bearer(token))
      .send({ fullName: 'Renamed Person' });
    expect(patch.status).toBe(200);
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(204);
    await failLogins(app, '/api/v1/auth/login', visitorStaff.email, 5);
    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: visitorStaff.email, password: PASSWORD });
    expect(locked.status).toBe(423);

    const ptoken = await platformLogin(app, visitorAdminEmail);
    const id = visitor.organization.id;
    const fallback = await request(app)
      .put(`/api/v1/platform/organizations/${id}/otp-sms-fallback`)
      .set(bearer(ptoken))
      .send({ enabled: true, reason: 'Trying it out' });
    expect(fallback.status).toBe(200);
    const suspend = await request(app)
      .post(`/api/v1/platform/organizations/${id}/suspend`)
      .set(bearer(ptoken))
      .send({ reason: 'Trying it out' });
    expect(suspend.status).toBe(200);
    const plan = await request(app)
      .put(`/api/v1/platform/organizations/${id}/subscriptions/SUNTEK_OPS`)
      .set(bearer(ptoken))
      .send({ status: 'suspended', reason: 'Trying it out' });
    expect(plan.status).toBe(200);
  });
});

describe('demo protection off (DEMO_RESET_DAILY=false)', () => {
  const app = off.app;

  it('the same accounts behave normally', async () => {
    const offStaff = await addUser(db, demo.organization.id, ['receptionist'], 'doff');
    await failLogins(app, '/api/v1/auth/login', offStaff.email, 5);
    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: offStaff.email, password: PASSWORD });
    expect(locked.status).toBe(423);

    const { token } = await login(app, demo.owner.email);
    const patch = await request(app)
      .patch(`/api/v1/users/${demoStaff.id}`)
      .set(bearer(token))
      .send({ fullName: 'Renamed Person' });
    expect(patch.status).toBe(200);

    const ptoken = await platformLogin(app, consoleEmail);
    const fallback = await request(app)
      .put(`/api/v1/platform/organizations/${demo.organization.id}/otp-sms-fallback`)
      .set(bearer(ptoken))
      .send({ enabled: true, reason: 'Trying it out' });
    expect(fallback.status).toBe(200);

    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(204);
    const pchanged = await request(app)
      .post('/api/v1/platform/me/password')
      .set(bearer(ptoken))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(pchanged.status).toBe(204);
  });
});
