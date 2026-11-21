import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// P3d: the hospital's public routes follow Suntek-ops access (read-only when not entitled).
const { app, db, sms, whatsapp, config } = setupTestApp();
const PHONE_NUMBER_ID = '5550001112223';
const PATIENT = '+919844455501';
let t;
let owner;
let patientToken;
let seq = 0;

const portal = (url) => `/api/v1/public/clinics/${t.organization.slug}${url}`;
const asPatient = (req) => req.set(bearer(patientToken));
const setOps = (status) =>
  sys(db, async (x) => {
    const ops = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
    await x('organization_subscriptions')
      .where({ organization_id: t.organization.id, product_id: ops.id })
      .update({ status });
  });

async function whatsappText(from, text) {
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  id: `wamid.gate.${++seq}`,
                  from: from.replace('+', ''),
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac('sha256', config.WHATSAPP_APP_SECRET).update(body).digest('hex')}`;
  await request(app)
    .post('/api/v1/webhooks/whatsapp')
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', signature)
    .send(body)
    .expect(200);
  await app.locals.whatsappProcessor.drain();
  return whatsapp.lastTo(from)?.text ?? '';
}

beforeAll(async () => {
  t = await createTenant(db, 'pubgate');
  owner = (await login(app, t.owner.email)).token;
  const notice = await request(app).post('/api/v1/privacy/notices').set(bearer(owner)).send({
    version: '2026.1',
    title: 'Notice',
    content: 'Placeholder privacy notice for tests only.',
  });
  await request(app).post(`/api/v1/privacy/notices/${notice.body.id}/publish`).set(bearer(owner));
  await sys(db, (x) =>
    x('whatsapp_channels').insert({
      organization_id: t.organization.id,
      phone_number_id: PHONE_NUMBER_ID,
      status: 'active',
    }),
  );
  await request(app).post('/api/v1/patient-auth/otp/request').send({ phone: PATIENT }).expect(202);
  patientToken = (
    await request(app)
      .post('/api/v1/patient-auth/otp/verify')
      .send({ phone: PATIENT, code: sms.lastCodeFor(PATIENT) })
  ).body.accessToken;
});
afterAll(() => db.destroy());

describe('patient website follows Suntek-ops access', () => {
  it('joining a hospital is refused while it is read-only, with a message that hides the reason', async () => {
    await setOps('suspended');
    const res = await asPatient(request(app).post('/api/v1/patient/clinics')).send({
      code: t.organization.slug,
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRODUCT_READ_ONLY');
    expect(res.body.error.message).toMatch(/not available right now/);
    expect(JSON.stringify(res.body)).not.toMatch(/suspended/);
    await setOps('active');
    expect(
      (
        await asPatient(request(app).post('/api/v1/patient/clinics')).send({
          code: t.organization.slug,
        })
      ).status,
    ).toBe(201);
  });

  it('while read-only, a joined patient can view but cannot register, book or change anything', async () => {
    const self = await asPatient(request(app).post(portal('/patients'))).send({
      fullName: 'Gate Patient',
      dateOfBirth: '1990-01-01',
      relationship: 'self',
      privacyNoticeAcknowledged: true,
    });
    expect(self.status).toBe(201);

    await setOps('suspended');
    expect((await asPatient(request(app).get(portal('/me')))).status).toBe(200);
    expect((await asPatient(request(app).get(portal('/appointments')))).status).toBe(200);
    const family = await asPatient(request(app).post(portal('/patients'))).send({
      fullName: 'Gate Parent',
      dateOfBirth: '1960-01-01',
      relationship: 'parent',
      privacyNoticeAcknowledged: true,
    });
    expect(family.status).toBe(403);
    expect(family.body.error.code).toBe('PRODUCT_READ_ONLY');
    const consent = await asPatient(
      request(app).post(portal(`/patients/${self.body.id}/consents`)),
    ).send({
      whatsappService: true,
    });
    expect(consent.status).toBe(403);
    await setOps('active');
  });
});

describe('WhatsApp bot follows Suntek-ops access', () => {
  it('replies "not available" and does nothing else while the hospital is read-only', async () => {
    await setOps('suspended');
    const reply = await whatsappText('+919844455599', 'Hi');
    expect(reply).toMatch(/not available right now/);
    const created = await sys(db, (x) =>
      x('contacts')
        .where({ organization_id: t.organization.id, phone_e164: '+919844455599' })
        .first('id'),
    );
    expect(created).toBeUndefined();
    await setOps('active');
    expect(await whatsappText('+919844455599', 'Hi')).not.toMatch(/not available right now/);
  });
});
