import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

/**
 * Subscription-state matrix per route class (plan M1a, part 3).
 *
 * One representative route per class: staff routes of each product (root path and alias), shared
 * staff routes, the patient website and its login, the WhatsApp webhook and bot, the platform
 * console and the health probe. Each row names the product whose subscription governs it (or none)
 * and the answer expected while that product is active, suspended and cancelled. While the OTHER
 * product changes state, every row must keep its "active" answer: the products are independent.
 *
 * This records today's behaviour so the product moves (M2 onwards) cannot change it silently.
 * Fictional data only.
 */
const { app, db, sms, whatsapp, config } = setupTestApp();
const PHONE_NUMBER_ID = '6660001112224';
let admin;
let org;
let owner;
let patient;
let seq = 0;

const nextPhone = () => `+9198${String(Date.now() + ++seq).slice(-8)}`;
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY);

/** Puts one product of the organization into a state; returns a function that restores it. */
async function enterState(code, state) {
  return sys(db, async (x) => {
    const product = await x('products').where({ code }).first('id');
    const where = { organization_id: org.organization.id, product_id: product.id };
    const saved = await x('organization_subscriptions').where(where).first();
    if (state === 'missing catalog row') {
      // The gate looks products up by code: a renamed code is a catalog without this product.
      await x('products')
        .where({ id: product.id })
        .update({ code: `${code}_MISSING` });
      return () => sys(db, (y) => y('products').where({ id: product.id }).update({ code }));
    }
    if (state === 'never bought') {
      await x('organization_subscriptions').where(where).delete();
    } else if (state === 'expired') {
      await x('organization_subscriptions')
        .where(where)
        .update({ status: 'active', starts_at: ago(30), expires_at: ago(1) });
    } else {
      await x('organization_subscriptions').where(where).update({ status: state });
    }
    return () =>
      sys(db, async (y) => {
        await y('organization_subscriptions').where(where).delete();
        await y('organization_subscriptions').insert(saved);
      });
  });
}
const count = (table, where = {}) =>
  sys(db, async (x) =>
    Number(
      (
        await x(table)
          .where({ organization_id: org.organization.id, ...where })
          .count({ n: '*' })
          .first()
      ).n,
    ),
  );
const result = (res) =>
  res.body?.error?.code ? `${res.status} ${res.body.error.code}` : `${res.status}`;
const staff = {
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(owner)),
  post: (url, body) => request(app).post(`/api/v1${url}`).set(bearer(owner)).send(body),
};
const portal = (url) => `/api/v1/public/clinics/${org.organization.slug}${url}`;

async function patientLogin(phone) {
  await request(app).post('/api/v1/patient-auth/otp/request').send({ phone }).expect(202);
  return (
    await request(app)
      .post('/api/v1/patient-auth/otp/verify')
      .send({ phone, code: sms.lastCodeFor(phone) })
  ).body.accessToken;
}

/** Sends a signed WhatsApp text to the hospital's number; returns how the bot answered. */
async function botAnswer() {
  const from = nextPhone();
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
                  id: `wamid.matrix.${++seq}`,
                  from: from.slice(1),
                  type: 'text',
                  text: { body: 'Hi' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac('sha256', config.WHATSAPP_APP_SECRET).update(body).digest('hex')}`;
  const res = await request(app)
    .post('/api/v1/webhooks/whatsapp')
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', signature)
    .send(body);
  await app.locals.whatsappProcessor.drain();
  const reply = whatsapp.lastTo(from)?.text ?? '';
  return `${res.status} ${/not available right now/.test(reply) ? 'unavailable' : reply ? 'served' : 'silent'}`;
}

const NF = '404 ROUTE_NOT_FOUND';
const RO = '403 PRODUCT_READ_ONLY';
const STATES = ['suspended', 'expired', 'cancelled', 'never bought', 'missing catalog row'];
// A product missing from the catalog is refused, reads included: 503 PRODUCT_NOT_CONFIGURED
// (finding G1, decision 13; before M1b it was let through).
const NC = '503 PRODUCT_NOT_CONFIGURED';
const staffRead = {
  active: '200',
  suspended: '200',
  expired: '200',
  cancelled: NF,
  'never bought': NF,
  'missing catalog row': NC,
};
const staffWrite = {
  active: '201',
  suspended: RO,
  expired: RO,
  cancelled: NF,
  'never bought': NF,
  'missing catalog row': NC,
};
const same = (answer) => Object.fromEntries(['active', ...STATES].map((k) => [k, answer]));

// governs: the product whose subscription state decides the answer (null: none does).
// count: rows a write creates; a refused write must create none, an accepted one exactly one.
const ROWS = [
  {
    name: 'HRS staff read (root path)',
    governs: 'SUNTEK_MGT',
    run: () => staff.get('/departments').then(result),
    ...staffRead,
  },
  {
    name: 'HRS staff read (/mgt alias)',
    governs: 'SUNTEK_MGT',
    run: () => staff.get('/mgt/departments').then(result),
    ...staffRead,
  },
  {
    name: 'HRS staff write',
    governs: 'SUNTEK_MGT',
    run: () =>
      staff.post('/departments', { name: `Dept ${randomUUID().slice(0, 6)}` }).then(result),
    count: () => count('departments'),
    ...staffWrite,
  },
  {
    name: 'OPR staff read (root path)',
    governs: 'SUNTEK_OPS',
    run: () => staff.get('/doctors').then(result),
    ...staffRead,
  },
  {
    name: 'OPR staff read (/ops alias)',
    governs: 'SUNTEK_OPS',
    run: () => staff.get('/ops/doctors').then(result),
    ...staffRead,
  },
  {
    name: 'OPR staff write',
    governs: 'SUNTEK_OPS',
    run: () =>
      staff.post('/doctors', { displayName: 'Dr Matrix', branchId: org.branch.id }).then(result),
    count: () => count('doctors'),
    ...staffWrite,
  },
  {
    name: 'shared staff read (branches)',
    governs: null,
    run: () => staff.get('/branches').then(result),
    active: '200',
  },
  {
    name: 'shared staff read (/auth/me)',
    governs: null,
    run: () => staff.get('/auth/me').then(result),
    active: '200',
  },
  {
    name: 'patient login (OTP request)',
    governs: null,
    run: () =>
      request(app)
        .post('/api/v1/patient-auth/otp/request')
        .send({ phone: nextPhone() })
        .then(result),
    active: '202',
  },
  // Decided by the owner (2026-12-09): a hospital without Suntek-OPR is "not on our platform" for
  // a visitor (404, as for an unknown code), while a patient who already joined it keeps seeing it
  // and their history (the signed-in rows), read-only.
  {
    name: 'patient website, public clinic page',
    governs: 'SUNTEK_OPS',
    run: () => request(app).get(portal('')).then(result),
    ...same('200'),
    cancelled: '404 NOT_FOUND',
    'never bought': '404 NOT_FOUND',
    'missing catalog row': '404 NOT_FOUND',
  },
  {
    name: 'patient website, clinic page for a patient who joined',
    governs: 'SUNTEK_OPS',
    run: () => request(app).get(portal('')).set(bearer(patient)).then(result),
    ...same('200'),
  },
  {
    name: 'patient website, signed-in read',
    governs: 'SUNTEK_OPS',
    run: () => request(app).get(portal('/me')).set(bearer(patient)).then(result),
    ...same('200'),
  },
  {
    name: 'patient website, write (add a family member)',
    governs: 'SUNTEK_OPS',
    run: () =>
      request(app)
        .post(portal('/patients'))
        .set(bearer(patient))
        .send({
          fullName: `Matrix Parent ${++seq}`,
          dateOfBirth: '1960-01-01',
          relationship: 'parent',
          privacyNoticeAcknowledged: true,
        })
        .then(result),
    count: () => count('patients'),
    ...same(RO),
    active: '201',
    'missing catalog row': NC,
  },
  {
    name: 'WhatsApp webhook and bot',
    governs: 'SUNTEK_OPS',
    run: botAnswer,
    ...same('200 unavailable'),
    active: '200 served',
  },
  {
    name: 'platform console',
    governs: null,
    run: () =>
      request(app)
        .get(`/api/v1/platform/organizations/${org.organization.id}`)
        .set(bearer(admin))
        .then(result),
    active: '200',
  },
  {
    name: 'health probe',
    governs: null,
    run: () => request(app).get('/api/v1/health/live').then(result),
    active: '200',
  },
];

beforeAll(async () => {
  const email = `matrix-${randomUUID().slice(0, 6)}@platform.test`;
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email,
      full_name: 'Matrix Admin',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  admin = (
    await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
  ).body.accessToken;
  org = await createTenant(db, 'matrix');
  owner = (await login(app, org.owner.email)).token;
  const notice = await staff.post('/privacy/notices', {
    version: '1',
    title: 'Notice for tests',
    content: 'Placeholder privacy notice text for tests only.',
  });
  await staff.post(`/privacy/notices/${notice.body.id}/publish`);
  await sys(db, (x) =>
    x('whatsapp_channels').insert({
      organization_id: org.organization.id,
      phone_number_id: PHONE_NUMBER_ID,
      status: 'active',
    }),
  );
  patient = await patientLogin(nextPhone());
  await request(app)
    .post('/api/v1/patient/clinics')
    .set(bearer(patient))
    .send({ code: org.organization.slug })
    .expect(201);
  await request(app)
    .post(portal('/patients'))
    .set(bearer(patient))
    .send({
      fullName: 'Matrix Patient',
      dateOfBirth: '1990-01-01',
      relationship: 'self',
      privacyNoticeAcknowledged: true,
    })
    .expect(201);
});
afterAll(() => db.destroy());

/** Runs every row; for write rows also returns how many rows the request created. */
async function answers() {
  const out = {};
  const created = {};
  for (const row of ROWS) {
    const before = row.count ? await row.count() : 0;
    out[row.name] = await row.run();
    if (row.count) created[row.name] = (await row.count()) - before;
  }
  return { out, created };
}

function expectedFor(product, state) {
  const out = Object.fromEntries(
    ROWS.map((r) => [r.name, product && r.governs === product ? r[state] : r.active]),
  );
  const created = Object.fromEntries(
    ROWS.filter((r) => r.count).map((r) => [r.name, out[r.name].startsWith('2') ? 1 : 0]),
  );
  return { out, created };
}

describe('subscription-state matrix per route class', () => {
  it('with both products active, every row gives its active answer', async () => {
    expect(await answers()).toEqual(expectedFor(null));
  });

  for (const product of ['SUNTEK_MGT', 'SUNTEK_OPS']) {
    for (const state of STATES) {
      it(`${product} ${state}: its rows answer as recorded and refused writes create nothing; other rows are unaffected`, async () => {
        const restore = await enterState(product, state);
        try {
          expect(await answers()).toEqual(expectedFor(product, state));
        } finally {
          await restore();
        }
      });
    }
  }
});
