import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// P8: patient phone number add/change verification (Suntek Part 2 §12.4). Fictional numbers only.
const { app, db, sms, rateLimitStore } = setupTestApp();

const OLD = '+919855000001';
const NEW = '+919855000002';
const NEW_B = '+919855000042';
const NEW_C = '+919855000043';
const NEW_D = '+919855000044';
let t;
let other;
let token;
let otherToken;

/** Moves every OTP back a minute so the 30-second resend cooldown does not slow the tests. */
const skipCooldown = () =>
  sys(db, (x) =>
    x('patient_account_otps').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
async function signIn(phone) {
  await skipCooldown();
  await request(app).post('/api/v1/patient-auth/otp/request').send({ phone }).expect(202);
  const res = await request(app)
    .post('/api/v1/patient-auth/otp/verify')
    .send({ phone, code: sms.lastCodeFor(phone) });
  return res.body.accessToken;
}
const as = (tok) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(tok)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(tok)).send(body),
});
const portal = (org, url) => `/public/clinics/${org.organization.slug}${url}`;
const requestCode = async (tok, phone) => {
  await skipCooldown();
  return as(tok).post('/patient/phone/request', { phone });
};
const accountPhone = async (tok) => (await as(tok).get('/patient/me')).body.phone;
const linksFor = (orgId, phone) =>
  sys(db, (x) =>
    x('contact_patient_links as l')
      .join('contacts as c', 'c.id', 'l.contact_id')
      .where({ 'l.organization_id': orgId, 'c.phone_e164': phone })
      .select('l.patient_id', 'l.relationship', 'l.authorization_status', 'l.revoked_reason'),
  );
const audits = (orgId, action) =>
  sys(db, (x) => x('audit_logs').where({ organization_id: orgId, action }));

async function setupHospital(label) {
  const org = await createTenant(db, label);
  const owner = (await login(app, org.owner.email)).token;
  const notice = await request(app).post('/api/v1/privacy/notices').set(bearer(owner)).send({
    version: '2026.1',
    title: 'Notice',
    content: 'Placeholder privacy notice for tests only.',
  });
  await request(app).post(`/api/v1/privacy/notices/${notice.body.id}/publish`).set(bearer(owner));
  return org;
}
async function joinWithFamily(tok, org) {
  await as(tok).post('/patient/clinics', { code: org.organization.slug }).expect(201);
  await as(tok)
    .post(portal(org, '/patients'), {
      fullName: 'Pat Self',
      dateOfBirth: '1990-01-01',
      relationship: 'self',
      privacyNoticeAcknowledged: true,
    })
    .expect(201);
  await as(tok)
    .post(portal(org, '/patients'), {
      fullName: 'Pat Parent',
      dateOfBirth: '1960-01-01',
      relationship: 'parent',
      privacyNoticeAcknowledged: true,
    })
    .expect(201);
}

beforeAll(async () => {
  t = await setupHospital('phone');
  other = await setupHospital('phoneb');
  token = await signIn(OLD);
  await joinWithFamily(token, t);
  otherToken = await signIn('+919855000099');
  await as(otherToken).post('/patient/clinics', { code: other.organization.slug }).expect(201);
});
afterAll(() => db.destroy());
// Each test starts with fresh per-IP/per-account request limits (all test requests share one IP);
// the per-number limits and cooldown live in the database and are tested explicitly.
beforeEach(() => rateLimitStore.reset());

describe('requesting a code', () => {
  it('rejects invalid formats and the current number', async () => {
    for (const bad of ['12345', '+91abc', '0000000000', '']) {
      expect((await requestCode(token, bad)).status, bad).toBe(400);
    }
    const same = await requestCode(token, OLD);
    expect(same.body.error.code).toBe('SAME_NUMBER');
  });

  it('needs a signed-in patient', async () => {
    expect(
      (await request(app).post('/api/v1/patient/phone/request').send({ phone: NEW })).status,
    ).toBe(401);
  });

  it('sends the code to the new number only, changes nothing yet, and audits the request', async () => {
    sms.clear?.();
    const res = await requestCode(token, NEW);
    expect(res.status).toBe(202);
    expect(res.body.sentTo).toMatch(/0002$/);
    expect(JSON.stringify(res.body)).not.toMatch(/\d{6}"/); // no code in the response
    expect(sms.lastCodeFor(NEW)).toMatch(/^\d{6}$/);
    expect(await accountPhone(token)).toMatch(/0001$/);
    const rows = await audits(t.organization.id, 'portal.phone_change_requested');
    expect(rows.length).toBe(1);
    expect(JSON.stringify(rows[0].metadata)).not.toContain('9855000002');
  });

  it('applies the resend cooldown', async () => {
    await requestCode(token, NEW);
    const again = await as(token).post('/patient/phone/request', { phone: NEW });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('OTP_COOLDOWN');
  });
});

describe('verifying: binding, failures and replay', () => {
  it('a wrong code is refused, counted and audited; the old number is kept', async () => {
    await requestCode(token, NEW);
    const code = sms.lastCodeFor(NEW);
    const wrong = code === '000000' ? '111111' : '000000';
    const res = await as(token).post('/patient/phone/verify', { phone: NEW, code: wrong });
    expect(res.body.error.code).toBe('OTP_INVALID');
    expect(await accountPhone(token)).toMatch(/0001$/);
    const row = await sys(db, (x) =>
      x('patient_account_otps')
        .where({ phone_e164: NEW, purpose: 'phone_change' })
        .orderBy('created_at', 'desc')
        .first(),
    );
    expect(row.attempts).toBe(1);
    expect((await audits(t.organization.id, 'portal.phone_change_failed')).length).toBe(1);
  });

  it('a code for one number cannot verify another number', async () => {
    await requestCode(token, NEW);
    const code = sms.lastCodeFor(NEW);
    const res = await as(token).post('/patient/phone/verify', {
      phone: '+919855000003',
      code,
    });
    expect(res.body.error.code).toBe('OTP_INVALID');
  });

  it("another patient account cannot use someone else's code (IDOR)", async () => {
    await requestCode(token, NEW);
    const code = sms.lastCodeFor(NEW);
    const res = await as(otherToken).post('/patient/phone/verify', { phone: NEW, code });
    expect(res.body.error.code).toBe('OTP_INVALID');
    expect(await accountPhone(token)).toMatch(/0001$/);
  });

  it('a phone-change code cannot be used to sign in, and a sign-in code cannot change a number', async () => {
    await requestCode(token, NEW_B);
    const changeCode = sms.lastCodeFor(NEW_B);
    const signInAttempt = await request(app)
      .post('/api/v1/patient-auth/otp/verify')
      .send({ phone: NEW_B, code: changeCode });
    expect(signInAttempt.status).toBe(400);

    await skipCooldown();
    await request(app).post('/api/v1/patient-auth/otp/request').send({ phone: NEW_B }).expect(202);
    const loginCode = sms.lastCodeFor(NEW_B);
    const changeAttempt = await as(token).post('/patient/phone/verify', {
      phone: NEW_B,
      code: loginCode,
    });
    expect(changeAttempt.status).toBe(400);
    expect(await accountPhone(token)).toMatch(/0001$/);
  });

  it('an expired code is refused', async () => {
    await requestCode(token, NEW_D);
    const code = sms.lastCodeFor(NEW_D);
    await sys(db, (x) =>
      x('patient_account_otps')
        .where({ phone_e164: NEW_D, purpose: 'phone_change' })
        .whereNull('consumed_at')
        .update({ expires_at: x.raw("now() - interval '1 second'") }),
    );
    const res = await as(token).post('/patient/phone/verify', { phone: NEW_D, code });
    expect(res.body.error.code).toBe('OTP_EXPIRED');
  });

  it('five wrong attempts lock the code (brute force), even the right code afterwards', async () => {
    await requestCode(token, NEW_C);
    const code = sms.lastCodeFor(NEW_C);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await as(token).post('/patient/phone/verify', { phone: NEW_C, code: wrong });
    }
    const res = await as(token).post('/patient/phone/verify', { phone: NEW_C, code });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
    expect(await accountPhone(token)).toMatch(/0001$/);
  });

  it('limits how many codes one number can receive', async () => {
    // Earlier tests already sent several codes to NEW in this window.
    let last;
    for (let i = 0; i < 6; i++) last = await requestCode(token, NEW);
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('OTP_RATE_LIMITED');
    await sys(db, (x) =>
      x('patient_account_otps')
        .where({ phone_e164: NEW })
        .update({ created_at: x.raw("created_at - interval '1 hour'") }),
    );
  });
});

describe('a successful change', () => {
  it('keep mode: the new number gets the same profiles; family on the old number keep theirs', async () => {
    const KEEP_OLD = '+919855000011';
    const KEEP_NEW = '+919855000012';
    const tok = await signIn(KEEP_OLD);
    await joinWithFamily(tok, t);
    const before = await linksFor(t.organization.id, KEEP_OLD);
    await requestCode(tok, KEEP_NEW);
    const res = await as(tok).post('/patient/phone/verify', {
      phone: KEEP_NEW,
      code: sms.lastCodeFor(KEEP_NEW),
      removeOldNumber: false,
    });
    expect(res.status).toBe(200);
    const after = await linksFor(t.organization.id, KEEP_OLD);
    expect(after).toEqual(before); // nothing revoked
    const moved = await linksFor(t.organization.id, KEEP_NEW);
    expect(moved.map((l) => [l.relationship, l.authorization_status]).sort()).toEqual(
      before.map((l) => [l.relationship, l.authorization_status]).sort(),
    );
    expect((await audits(t.organization.id, 'portal.phone_added')).length).toBe(1);
  });

  it('replace mode: verified, old links revoked, same patients (never merged), replay refused', async () => {
    const patientsBefore = await sys(db, (x) =>
      x('patients').where({ organization_id: t.organization.id }).count({ n: '*' }).first(),
    );
    await requestCode(token, NEW);
    const code = sms.lastCodeFor(NEW);
    const res = await as(token).post('/patient/phone/verify', { phone: NEW, code });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verified: true, clinics: 1 });
    expect(await accountPhone(token)).toMatch(/0002$/);

    const contact = await sys(db, (x) =>
      x('contacts').where({ organization_id: t.organization.id, phone_e164: NEW }).first(),
    );
    expect(contact.phone_verified_at).not.toBeNull();
    const fresh = await linksFor(t.organization.id, NEW);
    expect(fresh.map((l) => l.relationship).sort()).toEqual(['parent', 'self']);
    const old = await linksFor(t.organization.id, OLD);
    expect(old.every((l) => l.authorization_status === 'revoked')).toBe(true);
    expect(old.every((l) => l.revoked_reason === 'number_replaced')).toBe(true);
    const patientsAfter = await sys(db, (x) =>
      x('patients').where({ organization_id: t.organization.id }).count({ n: '*' }).first(),
    );
    expect(patientsAfter.n).toBe(patientsBefore.n);

    // The portal shows the same profiles on the new number.
    const me = await as(token).get(portal(t, '/me'));
    expect(me.body.patients.map((p) => p.fullName).sort()).toEqual(['Pat Parent', 'Pat Self']);

    // Replay: the same code again does nothing.
    const replay = await as(token).post('/patient/phone/verify', { phone: NEW, code });
    expect(replay.body.error.code).toBe('OTP_INVALID');

    const audit = (await audits(t.organization.id, 'portal.phone_replaced'))[0];
    expect(audit.metadata).toMatchObject({ oldNumberRemoved: true, profiles: 2 });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/985500000[12]/);
  });

  it('the old number no longer opens the profiles', async () => {
    const oldTok = await signIn(OLD); // a new, empty account on the old number
    await as(oldTok).post('/patient/clinics', { code: t.organization.slug }).expect(201);
    const me = await as(oldTok).get(portal(t, '/me'));
    expect(me.body.patients).toEqual([]);
  });

  it('a number that already has its own account cannot be taken over', async () => {
    const tok = await signIn('+919855000021');
    await requestCode(tok, '+919855000099'); // the other test account's number
    const res = await as(tok).post('/patient/phone/verify', {
      phone: '+919855000099',
      code: sms.lastCodeFor('+919855000099'),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_IN_USE');
  });
});

describe('tenant isolation and read-only hospitals', () => {
  it("another hospital's contacts and audit log are untouched", async () => {
    const theirs = await sys(db, (x) =>
      x('contacts').where({ organization_id: other.organization.id }).select('phone_e164'),
    );
    expect(theirs.map((c) => c.phone_e164)).not.toContain(NEW);
    expect((await audits(other.organization.id, 'portal.phone_replaced')).length).toBe(0);
  });

  it('a change waits while a joined hospital is read-only', async () => {
    await sys(db, async (x) => {
      const ops = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
      await x('organization_subscriptions')
        .where({ organization_id: other.organization.id, product_id: ops.id })
        .update({ status: 'suspended' });
    });
    const res = await requestCode(otherToken, '+919855000031');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRODUCT_READ_ONLY');
  });
});
