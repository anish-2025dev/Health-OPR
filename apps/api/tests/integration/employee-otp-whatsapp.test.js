import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

// P4: employee sign-in codes on WhatsApp from one Suntek number, SMS fallback switched by the owner
// or Suntek (owner decision 2026-11-21). Fictional numbers only.
const SUNTEK_NUMBER_ID = '5550009990001';
const { app, db, sms, whatsapp } = setupTestApp({
  WHATSAPP_OTP_PHONE_NUMBER_ID: SUNTEK_NUMBER_ID,
  WHATSAPP_OTP_TEMPLATE: 'suntek_sign_in_code',
});
const realSendOtp = whatsapp.sendOtp;
let t;
let other;
let owner;
let orgAdmin;
let admin;

const MOBILE = '9620000001';
const E164 = `+91${MOBILE}`;
const requestCode = async (company = t.organization.slug, mobile = MOBILE) => {
  // Step past the 30-second cooldown between codes.
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  return request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
};
const lastWhatsAppCode = (to) =>
  whatsapp.sent.filter((m) => m.type === 'otp' && m.to === to).at(-1);
const lastChannel = async (orgId) =>
  (
    await sys(db, (x) =>
      x('otp_challenges').where({ organization_id: orgId }).orderBy('created_at', 'desc').first(),
    )
  ).channel;
const failWhatsApp = () => {
  whatsapp.sendOtp = async () => {
    throw new Error('provider timeout');
  };
};

beforeAll(async () => {
  t = await createTenant(db, 'waotp');
  other = await createTenant(db, 'waotpb');
  owner = (await login(app, t.owner.email)).token;
  orgAdmin = (
    await login(app, (await addUser(db, t.organization.id, ['organization_admin'], 'adm')).email)
  ).token;
  const hr = (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email))
    .token;
  await request(app)
    .post('/api/v1/hr/employees')
    .set(bearer(hr))
    .send({
      fullName: 'Wa Employee',
      mobile: MOBILE,
      branchId: t.branch.id,
      joiningDate: '2026-01-01',
    })
    .expect(201);
  const email = `waotp-${randomUUID().slice(0, 6)}@platform.test`;
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email,
      full_name: 'OTP Admin',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  admin = (
    await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
  ).body.accessToken;
});
afterAll(() => db.destroy());

describe('employee sign-in codes on WhatsApp', () => {
  it('sends the code on WhatsApp from the Suntek number, not by SMS, and it signs the employee in', async () => {
    sms.sent.splice(0);
    const res = await requestCode();
    expect(res.status).toBe(202);
    // Same answer as for an unknown number: no enumeration, and the channel is not revealed.
    const unknown = await requestCode(t.organization.slug, '9620000999');
    expect(res.body).toEqual(unknown.body);
    expect(res.body.channel).toBeUndefined();
    const msg = lastWhatsAppCode(E164);
    expect(msg).toMatchObject({ phoneNumberId: SUNTEK_NUMBER_ID, template: 'suntek_sign_in_code' });
    expect(msg.code).toMatch(/^\d{6}$/);
    expect(sms.lastCodeFor(E164)).toBeUndefined();
    expect(await lastChannel(t.organization.id)).toBe('whatsapp');

    const signIn = await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company: t.organization.slug, mobile: MOBILE, code: msg.code });
    expect(signIn.status).toBe(200);
    expect(signIn.body.accessToken).toBeTruthy();
  });

  it('falls back to SMS when WhatsApp fails and fallback is on (the default)', async () => {
    failWhatsApp();
    try {
      sms.sent.splice(0);
      expect((await requestCode()).status).toBe(202);
      expect(sms.lastCodeFor(E164)).toMatch(/^\d{6}$/);
      expect(await lastChannel(t.organization.id)).toBe('sms');
    } finally {
      whatsapp.sendOtp = realSendOtp;
    }
  });

  it('with fallback off, a WhatsApp failure sends no SMS and leaves no usable code', async () => {
    await request(app)
      .patch('/api/v1/organizations/current')
      .set(bearer(owner))
      .send({ otpSmsFallback: false })
      .expect(200);
    failWhatsApp();
    try {
      sms.sent.splice(0);
      const before = await sys(db, (x) =>
        x('otp_challenges').where({ organization_id: t.organization.id }).whereNull('consumed_at'),
      );
      const res = await requestCode();
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('OTP_SEND_FAILED');
      expect(JSON.stringify(res.body)).not.toContain(MOBILE);
      expect(sms.sent).toHaveLength(0);
      const after = await sys(db, (x) =>
        x('otp_challenges').where({ organization_id: t.organization.id }).whereNull('consumed_at'),
      );
      expect(after.length).toBe(before.length); // the failed challenge was rolled back
    } finally {
      whatsapp.sendOtp = realSendOtp;
    }
  });
});

describe('who can switch SMS fallback', () => {
  it('an organization admin cannot; the owner can, and it is audited', async () => {
    const denied = await request(app)
      .patch('/api/v1/organizations/current')
      .set(bearer(orgAdmin))
      .send({ otpSmsFallback: true });
    expect(denied.status).toBe(403);
    const ok = await request(app)
      .patch('/api/v1/organizations/current')
      .set(bearer(owner))
      .send({ otpSmsFallback: true });
    expect(ok.status).toBe(200);
    expect(ok.body.otpSmsFallback).toBe(true);
    const audit = await sys(db, (x) =>
      x('audit_logs')
        .where({ organization_id: t.organization.id, action: 'organization.updated' })
        .whereRaw("metadata->>'otpSmsFallback' = 'true'"),
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  it('the owner sees the setting on the WhatsApp & SMS page', async () => {
    const res = await request(app).get('/api/v1/integrations/whatsapp').set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.signInCodes).toEqual({
      whatsappReady: true,
      smsFallback: true,
      canChange: true,
    });
  });

  it('Suntek can switch it for one organization only, with a reason', async () => {
    const noReason = await request(app)
      .put(`/api/v1/platform/organizations/${t.organization.id}/otp-sms-fallback`)
      .set(bearer(admin))
      .send({ enabled: false });
    expect(noReason.status).toBe(400);
    const res = await request(app)
      .put(`/api/v1/platform/organizations/${t.organization.id}/otp-sms-fallback`)
      .set(bearer(admin))
      .send({ enabled: false, reason: 'Owner asked by phone' });
    expect(res.status).toBe(200);
    expect(res.body.otpSmsFallback).toBe(false);
    const rows = await sys(db, (x) =>
      x('organizations')
        .whereIn('id', [t.organization.id, other.organization.id])
        .select('id', 'otp_sms_fallback'),
    );
    const by = Object.fromEntries(rows.map((r) => [r.id, r.otp_sms_fallback]));
    expect(by[t.organization.id]).toBe(false);
    expect(by[other.organization.id]).toBe(true);
    const log = await sys(db, (x) =>
      x('platform_audit_logs').where({
        organization_id: t.organization.id,
        action: 'platform.otp_sms_fallback_changed',
      }),
    );
    expect(log).toHaveLength(1);
  });

  it('an organization user cannot call the platform route', async () => {
    const res = await request(app)
      .put(`/api/v1/platform/organizations/${t.organization.id}/otp-sms-fallback`)
      .set(bearer(owner))
      .send({ enabled: true, reason: 'not allowed' });
    expect(res.status).toBe(401);
  });
});
